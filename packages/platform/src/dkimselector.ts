import { MAX_EXTRA_SELECTORS, normaliseerSelector, type DkimExtra } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';

type UserActor = Actor & { userId: string };
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { hit, LIMITS } from './ratelimit.ts';

/**
 * DKIM-namen (selectors) per domein (2-12-2026).
 *
 * Een DKIM-sleutel vind je alleen als je zijn naam weet. Andere diensten laten je daarvoor
 * een losse tool invullen. Qbicle zoekt het eerst zelf uit:
 *   1. de vaste lijst met namen van bekende mailpartijen (in de scanner);
 *   2. namen uit de DMARC-rapporten van Mail namens jou (daar staat de naam in);
 *   3. pas als dat niets oplevert: één veld "Weet je de naam?".
 * Na het invullen controleren we meteen opnieuw.
 */

export interface DkimNaam {
  selector: string;
  bron: 'opgegeven' | 'rapport';
  laatstGezien: Date;
}

/** Namen opslaan (upsert), hooguit MAX_EXTRA_SELECTORS per domein. Bestaande opgegeven namen blijven 'opgegeven'. */
export async function bewaarDkimSelectors(
  q: Queryable,
  organisatieId: string,
  domainId: string,
  selectors: string[],
  bron: 'opgegeven' | 'rapport',
  at: Date = new Date(),
  door: string | null = null,
): Promise<number> {
  let n = 0;
  for (const s of selectors) {
    const r = await one<{ ok: boolean }>(
      q,
      `INSERT INTO dkim_selector (domain_id, organization_id, selector, bron, opgegeven_door, eerst_gezien, laatst_gezien)
       SELECT $1, $2, $3, $4, $5, $6, $6
        WHERE (SELECT count(*) FROM dkim_selector WHERE domain_id = $1) < $7
           OR EXISTS (SELECT 1 FROM dkim_selector WHERE domain_id = $1 AND selector = $3)
       ON CONFLICT (domain_id, selector) DO UPDATE SET
         laatst_gezien = GREATEST(dkim_selector.laatst_gezien, EXCLUDED.laatst_gezien),
         bron = CASE WHEN dkim_selector.bron = 'opgegeven' THEN 'opgegeven' ELSE EXCLUDED.bron END,
         opgegeven_door = COALESCE(EXCLUDED.opgegeven_door, dkim_selector.opgegeven_door)
       RETURNING true AS ok`,
      [domainId, organisatieId, s, bron, door, at, MAX_EXTRA_SELECTORS],
    );
    if (r) n += 1;
  }
  return n;
}

/** Voor de scanner: de extra namen van dit domein (opgegeven eerst). */
export async function dkimSelectorsVoorScan(q: Queryable, domainId: string): Promise<DkimExtra[]> {
  const rows = await many<{ selector: string; bron: 'opgegeven' | 'rapport' }>(
    q,
    `SELECT selector, bron FROM dkim_selector WHERE domain_id = $1
      ORDER BY bron = 'opgegeven' DESC, laatst_gezien DESC LIMIT $2`,
    [domainId, MAX_EXTRA_SELECTORS],
  );
  return rows;
}

export async function dkimNamenVan(q: Queryable, domainId: string): Promise<DkimNaam[]> {
  const rows = await many<{ selector: string; bron: 'opgegeven' | 'rapport'; laatst_gezien: Date }>(
    q,
    `SELECT selector, bron, laatst_gezien FROM dkim_selector WHERE domain_id = $1 ORDER BY bron = 'opgegeven' DESC, selector LIMIT $2`,
    [domainId, MAX_EXTRA_SELECTORS],
  );
  return rows.map((r) => ({ selector: r.selector, bron: r.bron, laatstGezien: r.laatst_gezien }));
}

/**
 * De klant vult een DKIM-naam in. We bewaren hem en controleren DKIM meteen opnieuw
 * (alleen mail.dkim, bij een bevestigd domein). Geeft het id van de hercontrole terug.
 */
export async function voegDkimSelectorToe(
  p: Platform,
  actor: UserActor,
  organisatieId: string,
  domainId: unknown,
  invoer: unknown,
): Promise<{ selector: string; scanId: string | null }> {
  await authorize(p.pool, actor.userId, organisatieId, 'scans:starten');
  if (typeof domainId !== 'string' || !/^[0-9a-f-]{36}$/i.test(domainId)) throw notFound('Dit domein');
  const selector = typeof invoer === 'string' ? normaliseerSelector(invoer) : null;
  if (!selector) {
    throw new PlatformError('ongeldige_invoer', 'Vul alleen de naam in, bijvoorbeeld "s1" of "google". Je vindt hem in een mailkop achter "s=".');
  }
  const d = await one<{ id: string; name: string; verified: boolean; opted_out: boolean }>(
    p.pool,
    `SELECT d.id, d.name, d.verified_at IS NOT NULL AS verified,
            EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name) AS opted_out
       FROM domain d WHERE d.id = $1 AND d.organization_id = $2`,
    [domainId, organisatieId],
  );
  if (!d) throw notFound('Dit domein');
  if (!d.verified) throw new PlatformError('niet_geverifieerd', 'Bevestig eerst dat dit domein van jullie is.');
  const n = await bewaarDkimSelectors(p.pool, organisatieId, d.id, [selector], 'opgegeven', new Date(), actor.userId);
  if (!n) throw new PlatformError('conflict', `Er staan al ${MAX_EXTRA_SELECTORS} DKIM-namen bij dit domein.`);
  await audit(p.pool, actor, { organizationId: organisatieId, action: 'dkim.selector', subject: d.id, detail: { domein: d.name, selector } });

  if (d.opted_out) return { selector, scanId: null };
  const loopt = await one<{ id: string }>(p.pool, "SELECT id FROM scan WHERE domain_id = $1 AND status IN ('wachtrij', 'bezig') LIMIT 1", [d.id]);
  if (loopt) return { selector, scanId: loopt.id };
  await hit(p.pool, LIMITS.hercontrolePerDomein, d.id);
  const s = await one<{ id: string }>(
    p.pool,
    `INSERT INTO scan (domain_id, trigger, max_level, requested_by, check_keys) VALUES ($1, 'handmatig', 1, $2, $3) RETURNING id`,
    [d.id, actor.userId, ['mail.dkim']],
  );
  return { selector, scanId: s?.id ?? null };
}
