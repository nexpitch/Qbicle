import type { NagemaaktDomein } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { addDomain } from './domains.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

type UserActor = Actor & { userId: string };

/**
 * Overzicht e-mailbescherming (30-11): nagemaakte domeinen per domein van de
 * klant, uit de laatste geslaagde scan, met het oordeel van de klant.
 * Wat Gmail of Microsoft 365 zelf aan bescherming heeft, komt uit de koppeling.
 */

export type NagemaaktOordeel = 'van_ons' | 'niet_van_ons';

export interface NagemaaktBeoordeling {
  domein: string;
  oordeel: NagemaaktOordeel;
  beoordeeldOp: Date;
  herbeoordelenOp: Date;
  /** Er veranderde iets na het oordeel (nieuwe mailservers, website). */
  veranderdOp: Date | null;
  verandering: string | null;
  /** Herbeoordelingsdatum voorbij: opnieuw vragen. */
  verlopen: boolean;
}

export interface NagemaaktOverzicht {
  /** Het domein van de klant. */
  domein: string;
  /** Asset-id van het domein, voor de link naar de bevindingen. */
  assetId: string;
  gecontroleerd: number;
  gecontroleerdOp: Date;
  /** eigen: het domein staat al bij de eigen domeinen (bijv. na "Dit domein is van ons"). */
  nagemaakt: (NagemaaktDomein & { eigen?: 'bevestigd' | 'onbevestigd' })[];
}

/** Na zoveel maanden vragen we opnieuw of het oordeel nog klopt. */
export const HERBEOORDELEN_MAANDEN = 12;

/** De bevindingen van één nagemaakt domein herkennen we aan het begin van de titel (zie scanner nagemaakt.ts). */
const titelVan = (domein: string) => `${domein} lijkt op %`;

/** Wat er aan een nagemaakt domein hing: om veranderingen te zien. */
export function nagemaaktGezien(x: Pick<NagemaaktDomein, 'mx' | 'adres' | 'spf'>): { mx: string[]; adres: boolean; spf: boolean } {
  return { mx: [...x.mx].map((h) => h.toLowerCase()).sort(), adres: Boolean(x.adres), spf: Boolean(x.spf) };
}

/** Wat er veranderde sinds het oordeel, in gewone taal; null als niets. */
export function nagemaaktVerschil(oud: Partial<ReturnType<typeof nagemaaktGezien>>, nu: ReturnType<typeof nagemaaktGezien>): string | null {
  const delen: string[] = [];
  const oudMx = new Set(oud.mx ?? []);
  const nieuw = nu.mx.filter((h) => !oudMx.has(h));
  if (nieuw.length) delen.push(`nieuwe mailservers: ${nieuw.slice(0, 3).join(', ')}`);
  if (!oud.adres && nu.adres) delen.push('er draait nu een website of server');
  if (!oud.spf && nu.spf) delen.push('er staat nu een regel om mee te mailen (SPF)');
  return delen.length ? `${delen.join('; ')}.` : null;
}

export async function nagemaakteDomeinen(p: Platform, userId: string, organizationId: string): Promise<NagemaaktOverzicht[]> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const rows = await many<{ domein: string; asset_id: string; value: { gecontroleerd?: number; nagemaakt?: NagemaaktDomein[] }; observed_at: Date }>(
    p.pool,
    `SELECT a.value AS domein, a.id AS asset_id, aa.value, aa.observed_at FROM asset_attribute aa
       JOIN asset a ON a.id = aa.asset_id AND a.type = 'domein' AND a.status = 'actief'
      WHERE a.organization_id = $1 AND aa.key = 'domein.nagemaakt'
      ORDER BY a.value`,
    [organizationId],
  );
  // Domeinen die de klant zelf al heeft: blijven zichtbaar, met "Eigen domein" erbij.
  const eigen = new Map(
    (await many<{ name: string; verified: boolean }>(p.pool, 'SELECT name, verified_at IS NOT NULL AS verified FROM domain WHERE organization_id = $1', [organizationId])).map((r) => [
      r.name,
      r.verified ? ('bevestigd' as const) : ('onbevestigd' as const),
    ]),
  );
  return rows.map((r) => ({
    domein: r.domein,
    assetId: r.asset_id,
    gecontroleerd: Number(r.value?.gecontroleerd ?? 0),
    gecontroleerdOp: r.observed_at,
    nagemaakt: (Array.isArray(r.value?.nagemaakt) ? r.value.nagemaakt : []).map((x) => (eigen.has(x.domein) ? { ...x, eigen: eigen.get(x.domein)! } : x)),
  }));
}

export async function nagemaaktBeoordelingen(p: Platform, userId: string, organizationId: string, now = new Date()): Promise<Map<string, NagemaaktBeoordeling>> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const rows = await many<{ domein: string; oordeel: NagemaaktOordeel; beoordeeld_op: Date; herbeoordelen_op: Date; veranderd_op: Date | null; verandering: string | null }>(
    p.pool,
    'SELECT domein, oordeel, beoordeeld_op, herbeoordelen_op, veranderd_op, verandering FROM nagemaakt_beoordeling WHERE organization_id = $1',
    [organizationId],
  );
  return new Map(
    rows.map((r) => [
      r.domein,
      { domein: r.domein, oordeel: r.oordeel, beoordeeldOp: r.beoordeeld_op, herbeoordelenOp: r.herbeoordelen_op, veranderdOp: r.veranderd_op, verandering: r.verandering, verlopen: r.herbeoordelen_op <= now },
    ]),
  );
}

/**
 * De klant zegt: dit nagemaakte domein is van ons, of juist niet.
 * - van_ons: het domein komt bij de eigen domeinen, onbevestigd. Het telt pas
 *   mee (pakket, scans) na bevestiging via DNS of mail, zoals elk domein.
 * - niet_van_ons: de bevinding is bekend en telt niet meer mee in de urgentie,
 *   maar blijft zichtbaar. Verandert er iets, dan gaat hij weer open.
 * Alleen domeinen die de scanner echt vond; niemand kan zo willekeurige namen toevoegen.
 */
export async function beoordeelNagemaakt(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { domein: string; oordeel: string },
  now = new Date(),
): Promise<{ domainId: string | null }> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  const domein = String(input.domein ?? '').trim().toLowerCase();
  const oordeel = input.oordeel === 'van_ons' || input.oordeel === 'niet_van_ons' ? input.oordeel : null;
  if (!oordeel) throw new PlatformError('ongeldige_invoer', 'Kies "van ons" of "niet van ons".');
  const overzicht = await nagemaakteDomeinen(p, actor.userId, organizationId);
  const x = overzicht.flatMap((o) => o.nagemaakt).find((n) => n.domein === domein);
  if (!x) throw new PlatformError('niet_gevonden', 'Dit domein staat niet (meer) in de lijst van nagemaakte domeinen.');

  let domainId: string | null = null;
  if (oordeel === 'van_ons') {
    try {
      domainId = (await addDomain(p, actor, organizationId, { name: domein })).id;
    } catch (e) {
      // Staat het al in de organisatie: prima. Andere fouten (bijv. bevestigd door een ander) gewoon tonen.
      if (!(e instanceof PlatformError && e.message === 'Dit domein staat al in je organisatie.')) throw e;
    }
  }
  const herbeoordelen = new Date(now);
  herbeoordelen.setMonth(herbeoordelen.getMonth() + HERBEOORDELEN_MAANDEN);
  await p.pool.query(
    `INSERT INTO nagemaakt_beoordeling (organization_id, domein, oordeel, beoordeeld_door, beoordeeld_op, herbeoordelen_op, gezien)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (organization_id, domein) DO UPDATE SET oordeel = EXCLUDED.oordeel, beoordeeld_door = EXCLUDED.beoordeeld_door,
       beoordeeld_op = EXCLUDED.beoordeeld_op, herbeoordelen_op = EXCLUDED.herbeoordelen_op, gezien = EXCLUDED.gezien,
       veranderd_op = NULL, verandering = NULL`,
    [organizationId, domein, oordeel, actor.userId, now, herbeoordelen, JSON.stringify(nagemaaktGezien(x))],
  );
  await p.pool.query(
    `UPDATE finding f SET accepted_at = $3, accepted_by = $4 FROM asset a
      WHERE a.id = f.asset_id AND a.organization_id = $1 AND f.finding_key = 'lookalike.mail'
        AND f.title LIKE $2 AND f.resolved_at IS NULL AND f.accepted_at IS NULL`,
    [organizationId, titelVan(domein), now, actor.userId],
  );
  await audit(p.pool, actor, { organizationId, action: 'domein.nagemaakt_beoordeeld', subject: domainId ?? undefined, detail: { domein, oordeel } });
  return { domainId };
}

/** Oordeel terugdraaien: de bevinding telt weer mee. */
export async function herzieNagemaakt(p: Platform, actor: UserActor, organizationId: string, input: { domein: string }): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  const domein = String(input.domein ?? '').trim().toLowerCase();
  const r = await one(p.pool, 'DELETE FROM nagemaakt_beoordeling WHERE organization_id = $1 AND domein = $2 RETURNING domein', [organizationId, domein]);
  if (!r) throw new PlatformError('niet_gevonden', 'Voor dit domein is nog niets gekozen.');
  await heropen(p.pool, organizationId, domein);
  await audit(p.pool, actor, { organizationId, action: 'domein.nagemaakt_herzien', detail: { domein } });
}

async function heropen(q: Queryable, organizationId: string, domein: string): Promise<void> {
  await q.query(
    `UPDATE finding f SET accepted_at = NULL, accepted_by = NULL FROM asset a
      WHERE a.id = f.asset_id AND a.organization_id = $1 AND f.finding_key = 'lookalike.mail'
        AND f.title LIKE $2 AND f.resolved_at IS NULL AND f.accepted_at IS NOT NULL`,
    [organizationId, titelVan(domein)],
  );
}

/**
 * Na elke scan (worker, in dezelfde transactie): oordelen toepassen op de nieuwe
 * stand. Verandert er iets bij een domein dat "niet van ons" is, dan gaat de
 * bevinding weer open en melden we het. Verlopen oordelen: weer open, opnieuw vragen.
 */
export async function pasNagemaaktOordelenToe(
  q: Queryable,
  organizationId: string,
  lijst: NagemaaktDomein[],
  now: Date,
): Promise<{ domein: string; verandering: string }[]> {
  const rows = await many<{ domein: string; oordeel: NagemaaktOordeel; herbeoordelen_op: Date; gezien: Record<string, unknown> }>(
    q,
    'SELECT domein, oordeel, herbeoordelen_op, gezien FROM nagemaakt_beoordeling WHERE organization_id = $1',
    [organizationId],
  );
  const veranderd: { domein: string; verandering: string }[] = [];
  for (const r of rows) {
    const x = lijst.find((n) => n.domein === r.domein);
    if (!x) continue;
    if (r.herbeoordelen_op <= now) {
      await heropen(q, organizationId, r.domein);
      continue;
    }
    const nu = nagemaaktGezien(x);
    const verschil = nagemaaktVerschil(r.gezien as Partial<ReturnType<typeof nagemaaktGezien>>, nu);
    if (verschil) {
      await q.query('UPDATE nagemaakt_beoordeling SET gezien = $3, veranderd_op = $4, verandering = $5 WHERE organization_id = $1 AND domein = $2', [
        organizationId, r.domein, JSON.stringify(nu), now, verschil,
      ]);
      if (r.oordeel === 'niet_van_ons') {
        await heropen(q, organizationId, r.domein);
        veranderd.push({ domein: r.domein, verandering: verschil });
        continue;
      }
    }
    // Ongewijzigd (of van ons): een nieuwe episode van de bevinding blijft geaccepteerd.
    await q.query(
      `UPDATE finding f SET accepted_at = $3 FROM asset a
        WHERE a.id = f.asset_id AND a.organization_id = $1 AND f.finding_key = 'lookalike.mail'
          AND f.title LIKE $2 AND f.resolved_at IS NULL AND f.accepted_at IS NULL`,
      [organizationId, titelVan(r.domein), now],
    );
  }
  return veranderd;
}
export { nagemaaktUitleg } from '@qbicle/scanner';
