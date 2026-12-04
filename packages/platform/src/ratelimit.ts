import type pg from 'pg';
import type { Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import { hashKey } from './tokens.ts';

export interface Limit {
  bucket: string;
  max: number;
  windowSeconds: number;
}

/** Voorlopige limieten; bijstellen na de pilot. */
export const LIMITS = {
  inloglinkPerEmail: { bucket: 'inloglink-email', max: 5, windowSeconds: 3600 },
  inloglinkPerIp: { bucket: 'inloglink-ip', max: 20, windowSeconds: 3600 },
  inloggenPerIp: { bucket: 'inloggen-ip', max: 30, windowSeconds: 900 },
  aanmeldenViaAccountPerIp: { bucket: 'oidc-ip', max: 30, windowSeconds: 900 },
  uitnodigingPerOrg: { bucket: 'uitnodiging-org', max: 50, windowSeconds: 86400 },
  domeinPerOrg: { bucket: 'domein-org', max: 20, windowSeconds: 86400 },
  /** Mail bij websitestoring: testmails en bevestigingsmails aan contactpersonen (tegen spam via Qbicle). */
  websiteTestmailPerOrg: { bucket: 'websitemelding-test-org', max: 5, windowSeconds: 3600 },
  websiteInstellingPerOrg: { bucket: 'websitemelding-instelling-org', max: 30, windowSeconds: 3600 },
  websiteUitnodigingPerOrg: { bucket: 'websitemelding-uitnodiging-org', max: 10, windowSeconds: 86400 },
  /** Organisaties in de proefperiode: minder, zodat een nep-proefaccount weinig kan. */
  websiteUitnodigingPerProefOrg: { bucket: 'websitemelding-uitnodiging-proef', max: 3, windowSeconds: 86400 },
  websiteUitnodigingPerGebruiker: { bucket: 'websitemelding-uitnodiging-gebruiker', max: 10, windowSeconds: 86400 },
  /** Over alle klanten samen: een rem als er toch misbruik ontstaat. */
  websiteUitnodigingTotaal: { bucket: 'websitemelding-uitnodiging-totaal', max: 300, windowSeconds: 86400 },
  dnsCheckPerDomein: { bucket: 'dnscheck-domein', max: 10, windowSeconds: 3600 },
  verificatiemailPerDomein: { bucket: 'verificatiemail-domein', max: 5, windowSeconds: 86400 },
  scanPerDomein: { bucket: 'scan-domein', max: 6, windowSeconds: 86400 },
  hercontrolePerDomein: { bucket: 'hercontrole-domein', max: 30, windowSeconds: 86400 },
  wpKoppelenPerIp: { bucket: 'wp-koppelen-ip', max: 20, windowSeconds: 3600 },
  wpKoppelcodePerOrg: { bucket: 'wp-koppelcode-org', max: 30, windowSeconds: 86400 },
  // Gratis check zonder account (openbaar): per bezoeker, per domein en in totaal.
  gratisCheckPerIp: { bucket: 'gratischeck-ip', max: 5, windowSeconds: 3600 },
  gratisCheckPerIpDag: { bucket: 'gratischeck-ip-dag', max: 20, windowSeconds: 86400 },
  gratisCheckPerDomein: { bucket: 'gratischeck-domein', max: 4, windowSeconds: 86400 },
  gratisCheckTotaal: { bucket: 'gratischeck-totaal', max: 300, windowSeconds: 3600 },
  connectorKoppelenPerIp: { bucket: 'connector-koppelen-ip', max: 20, windowSeconds: 3600 },
  connectorCodePerOrg: { bucket: 'connector-code-org', max: 30, windowSeconds: 86400 },
  // Offerte-aanvraag (openbaar formulier): per bezoeker, per e-mailadres en in totaal.
  offertePerIp: { bucket: 'offerte-ip', max: 5, windowSeconds: 3600 },
  offertePerEmail: { bucket: 'offerte-email', max: 3, windowSeconds: 86400 },
  offerteTotaal: { bucket: 'offerte-totaal', max: 60, windowSeconds: 3600 },
  supportVraagPerGebruiker: { bucket: 'support-gebruiker', max: 10, windowSeconds: 3600 },
  datalekAdresmailPerOrg: { bucket: 'datalekadres-org', max: 10, windowSeconds: 86400 },
  wachtwoordcheckPerGebruiker: { bucket: 'wachtwoordcheck-gebruiker', max: 30, windowSeconds: 3600 },
  // Audit-kluis: elke poging een uploadplek te nemen telt, vóór het lezen (ook afgebroken pogingen).
  auditUploadPerGebruiker: { bucket: 'audit-upload-gebruiker', max: 60, windowSeconds: 3600 },
  auditUploadPerDeal: { bucket: 'audit-upload-deal', max: 100, windowSeconds: 3600 },
} as const satisfies Record<string, Limit>;

/**
 * Telt een poging en weigert als de limiet in het venster bereikt is.
 * Eenvoudig schuivend venster in PostgreSQL; geen extra dienst nodig.
 */
export async function hit(q: Queryable, limit: Limit, key: string): Promise<void> {
  const k = hashKey(key);
  const r = await q.query(
    `SELECT count(*)::int AS n FROM rate_limit_hit
      WHERE bucket = $1 AND key = $2 AND at > now() - make_interval(secs => $3)`,
    [limit.bucket, k, limit.windowSeconds],
  );
  if ((r.rows[0]?.n ?? 0) >= limit.max) {
    throw new PlatformError('te_veel_verzoeken', 'Te veel pogingen. Probeer het later opnieuw.');
  }
  await q.query('INSERT INTO rate_limit_hit (bucket, key) VALUES ($1, $2)', [limit.bucket, k]);
}

/** Welke limiet vol zat (bij hitAlle). */
export class LimietVol extends PlatformError {
  constructor(public bucket: string) {
    super('te_veel_verzoeken', 'Te veel pogingen. Probeer het later opnieuw.');
  }
}

/**
 * Meerdere limieten tegelijk en als harde grens: in één transactie, met een advisory lock per bucket (vaste
 * volgorde, dus geen deadlock), eerst alles tellen en pas wegschrijven als ze allemaal ruimte hebben. Zo kan
 * een volle limiet (bijv. per gebruiker) een andere (bijv. totaal) niet opmaken, en gaan gelijktijdige
 * aanvragen er niet samen overheen.
 */
export async function hitAlle(pool: pg.Pool, limieten: [Limit, string][]): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    for (const b of [...new Set(limieten.map(([l]) => l.bucket))].sort()) await c.query(`SELECT pg_advisory_xact_lock(hashtext('ratelimit:' || $1))`, [b]);
    for (const [limit, key] of limieten) {
      const r = await c.query(`SELECT count(*)::int AS n FROM rate_limit_hit WHERE bucket = $1 AND key = $2 AND at > now() - make_interval(secs => $3)`, [
        limit.bucket,
        hashKey(key),
        limit.windowSeconds,
      ]);
      if ((r.rows[0]?.n ?? 0) >= limit.max) throw new LimietVol(limit.bucket);
    }
    for (const [limit, key] of limieten) await c.query('INSERT INTO rate_limit_hit (bucket, key) VALUES ($1, $2)', [limit.bucket, hashKey(key)]);
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }
}

/** Oude tellingen weggooien (door de worker, bijv. elk uur). */
export async function pruneRateLimits(q: Queryable): Promise<number> {
  const r = await q.query(`DELETE FROM rate_limit_hit WHERE at < now() - interval '2 days'`);
  return r.rowCount ?? 0;
}
