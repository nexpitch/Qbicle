import type { PoortBevinding } from '@qbicle/poortscan';
import { many, one, type Queryable } from './db.ts';
import { sorteerSignalen, type Ernst } from './bewaking-regels.ts';

/**
 * Poortbewaking: de uitkomst van een poortscan (met getekende scanopdracht, PR 43)
 * in de bewaking. Wat de klant ziet, is net als bij de andere agents alleen wat
 * afwijkt van normaal:
 *
 * - een poort die bij de vorige scan dicht was en nu open staat, wordt een signaal;
 * - bij de allereerste scan van een adres melden we alleen wat nu dicht moet (crit);
 *   de rest is "normaal" en staat al op de resultatenpagina van de poortscan;
 * - gaat een poort weer dicht, dan sluit het signaal vanzelf.
 *
 * Eén signaal per adres en poort (feit `poort.<nummer>` op het asset van het IP-adres).
 * Een gestopte of overgeslagen run telt niet: dan weten we niet wat er dicht is.
 */

export interface PoortBewaakResultaat {
  melden: { id: string; ernst: Ernst; titel: string }[];
  hersteld: number;
}

/** Het asset voor een gescand IP-adres; bestaat het nog niet, dan maken we het aan. */
async function ipAsset(q: Queryable, organizationId: string, adres: string): Promise<string> {
  const bestaand = await one<{ id: string }>(
    q,
    `SELECT id FROM asset WHERE organization_id = $1 AND type = 'ip-adres' AND value = $2 ORDER BY first_seen LIMIT 1`,
    [organizationId, adres],
  );
  if (bestaand) {
    await q.query(`UPDATE asset SET last_seen = now() WHERE id = $1`, [bestaand.id]);
    return bestaand.id;
  }
  const r = await one<{ id: string }>(
    q,
    `INSERT INTO asset (organization_id, type, value, source, exposure, first_seen, last_seen)
     VALUES ($1, 'ip-adres', $2, 'poortscan', 'internet', now(), now()) RETURNING id`,
    [organizationId, adres],
  );
  return r!.id;
}

/** Open poorten per adres uit de vorige geslaagde run van deze klant waarin dat adres echt gescand is. */
async function vorigeOpen(q: Queryable, organizationId: string, runId: string, adres: string): Promise<Set<number> | null> {
  const r = await one<{ bevindingen: PoortBevinding[] }>(
    q,
    `SELECT r.bevindingen FROM poortscan_run r JOIN scanopdracht o ON o.id = r.opdracht_id
      WHERE o.organization_id = $1 AND r.id <> $2 AND r.status = 'klaar'
        AND r.toetsing @> jsonb_build_array(jsonb_build_object('adres', $3::text, 'ok', true))
      ORDER BY r.finished_at DESC LIMIT 1`,
    [organizationId, runId, adres],
  );
  if (!r) return null;
  return new Set(r.bevindingen.filter((b) => b.adres === adres).map((b) => b.poort));
}

const feitVoor = (poort: number) => `poort.${poort}`;

export async function bewaakPoortscan(
  q: Queryable,
  run: { id: string; organizationId: string },
  gescand: string[],
  bevindingen: PoortBevinding[],
  now = new Date(),
): Promise<PoortBewaakResultaat> {
  const res: PoortBewaakResultaat = { melden: [], hersteld: 0 };
  for (const adres of gescand) {
    const assetId = await ipAsset(q, run.organizationId, adres);
    const open = bevindingen.filter((b) => b.adres === adres);
    const nuOpen = new Set(open.map((b) => b.poort));

    // Weer dicht: open signaal sluit vanzelf.
    const signalen = await many<{ id: string; feit: string }>(
      q,
      `SELECT id, feit FROM bewaking_signaal WHERE asset_id = $1 AND feit LIKE 'poort.%' AND status IN ('nieuw', 'niet_herkend')`,
      [assetId],
    );
    for (const s of signalen) {
      if (!nuOpen.has(Number(s.feit.slice(6)))) {
        await q.query(`UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $2 WHERE id = $1`, [s.id, now]);
        res.hersteld++;
      }
    }

    const vorige = await vorigeOpen(q, run.organizationId, run.id, adres);
    for (const b of open) {
      if (b.urgentie === 'info') continue;
      const nieuw = vorige ? !vorige.has(b.poort) : b.urgentie === 'crit';
      if (!nieuw) continue;
      const titel = vorige ? `${b.dienst} staat sinds kort open op ${adres} (poort ${b.poort})` : `${b.dienst} staat open op ${adres} (poort ${b.poort})`;
      const uitleg = `${b.betekenis}${vorige ? ' Bij de vorige controle was deze poort nog dicht.' : ''} We hebben alleen gekeken of de poort antwoordt; we hebben niets geprobeerd.`;
      const r = await one<{ id: string }>(
        q,
        `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET
           titel = EXCLUDED.titel, uitleg = EXCLUDED.uitleg, wat_nu = EXCLUDED.wat_nu, na = EXCLUDED.na,
           ernst = CASE WHEN x.status = 'niet_herkend' THEN 'crit' ELSE EXCLUDED.ernst END
         RETURNING id`,
        [
          run.organizationId,
          assetId,
          feitVoor(b.poort),
          b.urgentie,
          titel.slice(0, 300),
          uitleg.slice(0, 2000),
          b.actie.slice(0, 2000),
          vorige ? JSON.stringify('dicht') : null,
          JSON.stringify('open'),
          now,
        ],
      );
      res.melden.push({ id: r!.id, ernst: b.urgentie, titel });
    }
  }
  res.melden = sorteerSignalen(res.melden);
  return res;
}

export interface PoortStand {
  /** Laatste geslaagde poortscan van deze klant, of null. */
  laatst: Date | null;
  pogingen: number;
  /** Open signalen over poorten (crit/warn). */
  open: number;
  frequentie: string | null;
}

/** Voor de agent "Apparaten en open poorten" in het bewakingsoverzicht. */
export async function poortStand(q: Queryable, organizationId: string): Promise<PoortStand> {
  const r = await one<{ finished_at: Date; pogingen: number; frequentie: string }>(
    q,
    `SELECT r.finished_at, r.pogingen, o.frequentie FROM poortscan_run r JOIN scanopdracht o ON o.id = r.opdracht_id
      WHERE o.organization_id = $1 AND r.status = 'klaar' ORDER BY r.finished_at DESC LIMIT 1`,
    [organizationId],
  );
  const n = await one<{ n: number }>(
    q,
    `SELECT count(*)::int AS n FROM bewaking_signaal WHERE organization_id = $1 AND feit LIKE 'poort.%'
        AND status IN ('nieuw', 'niet_herkend') AND ernst <> 'info'`,
    [organizationId],
  );
  return { laatst: r?.finished_at ?? null, pogingen: r?.pogingen ?? 0, open: n?.n ?? 0, frequentie: r?.frequentie ?? null };
}
