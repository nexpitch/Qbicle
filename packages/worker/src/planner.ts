import type pg from 'pg';
import { BEWAKING_CHECKS, BEWAKING_RONDE_UUR, bewakingDagelijks, bewakingRitme, many, UUR_CHECKS, UUR_RONDE_MINUTEN, SCAN_INTERVAL_DAYS, SCAN_MAX_FAILURES, SCAN_RETRY_HOURS, withTransaction } from '@qbicle/platform';

/**
 * De planner zet scans in de wachtrij:
 * - een net bevestigd domein dat nog nooit gescand is: meteen (eerste scan);
 * - een domein van een klant met abonnement (proef, actief, achterstallig of
 *   opgezegd maar nog lopend): opnieuw als de laatste geslaagde scan ouder is
 *   dan het interval (standaard 7 dagen, "wekelijkse controle");
 * - na een mislukte scan: opnieuw na `retryHours`, hooguit `maxFailures` keer
 *   achter elkaar. Daarna wacht het domein tot iemand zelf een scan start.
 *
 * - dagelijks (bewaking): een korte ronde met alleen de bewakingschecks
 *   (BEWAKING_CHECKS) voor domeinen met abonnement waarvan de eerste volledige scan
 *   klaar is. Niet als er de laatste 20 uur al een ronde of volledige scan was.
 *   Een mislukte ronde proberen we de volgende dag weer; de klant ziet dan
 *   "niet gecontroleerd" (nooit "rustig").
 *
 * - elk uur (ritme 'snel', standaard; QBICLE_BEWAKING_RITME=dagelijks zet het uit): een nog
 *   kortere ronde met alleen DNS en één TLS-verbinding (UUR_CHECKS), voor dezelfde domeinen als
 *   de dagelijkse ronde. Niet als er de laatste 55 minuten al een ronde of scan was.
 *
 * - gratis basisaccount (organization.basis_since, geen abonnement): een volledige
 *   controle elke `basisIntervalDays` dagen (config/abonnementen.json, "basis";
 *   0 = alleen de eerste scan). Geen dagelijkse bewaking.
 *
 * Alleen bevestigde domeinen die niet op de opt-outlijst staan.
 */

export interface PlannerOptions {
  intervalDays: number;
  retryHours: number;
  maxFailures: number;
  /** Dagelijkse bewakingsronde (standaard aan, QBICLE_BEWAKING_DAGELIJKS=0 zet hem uit). */
  dagelijks?: boolean;
  /** Gratis basisaccount: volledige controle elke zoveel dagen; 0 of weggelaten = alleen de eerste scan. */
  basisIntervalDays?: number;
  /** Elk uur een ronde voor mail, domein en certificaten (ritme 'snel', standaard aan). */
  uurlijks?: boolean;
}

/** Zelfde regels als wat de klant ziet (packages/platform/src/scanstatus.ts). */
export const DEFAULT_PLANNER: PlannerOptions = {
  intervalDays: SCAN_INTERVAL_DAYS,
  retryHours: SCAN_RETRY_HOURS,
  maxFailures: SCAN_MAX_FAILURES,
  dagelijks: bewakingDagelijks(),
  uurlijks: bewakingRitme() === 'snel',
};

export interface PlannedScan {
  id: string;
  domain: string;
  reason: 'eerste' | 'periodiek' | 'na-fout' | 'dagelijks' | 'uurlijks';
}

/** Vaste sleutel voor het slot: twee workers plannen nooit tegelijk (geen dubbele scans). */
const PLANNER_LOCK = 0x51b1c1e;

export async function planScans(pool: pg.Pool, opts: PlannerOptions = DEFAULT_PLANNER, now = new Date()): Promise<PlannedScan[]> {
  return withTransaction(pool, async (q) => {
    await q.query('SELECT pg_advisory_xact_lock($1)', [PLANNER_LOCK]);
    const volledig = await many<PlannedScan>(
      q,
      `WITH stats AS (
         SELECT d.id, d.name,
                (SELECT max(s.finished_at) FROM scan s WHERE s.domain_id = d.id AND s.status = 'klaar' AND s.check_keys IS NULL) AS last_ok,
                (SELECT max(s.created_at) FROM scan s WHERE s.domain_id = d.id AND s.check_keys IS NULL) AS last_any,
                (SELECT count(*) FROM scan s WHERE s.domain_id = d.id AND s.status = 'mislukt' AND s.check_keys IS NULL
                    AND s.created_at > coalesce((SELECT max(k.finished_at) FROM scan k WHERE k.domain_id = d.id AND k.status = 'klaar' AND k.check_keys IS NULL), '-infinity')) AS failures,
                (SELECT s.status FROM scan s WHERE s.domain_id = d.id AND s.check_keys IS NULL ORDER BY s.created_at DESC LIMIT 1) AS last_status,
                EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = d.organization_id
                         AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd')) AS subscribed,
                (SELECT o.basis_since IS NOT NULL FROM organization o WHERE o.id = d.organization_id) AS basis
           FROM domain d
          WHERE d.verified_at IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
            AND NOT EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id AND s.status IN ('wachtrij', 'bezig'))
       ),
       due AS (
         SELECT id, name,
                CASE
                  WHEN last_status = 'mislukt' THEN
                    CASE WHEN failures < $4 AND last_any < $1::timestamptz - make_interval(hours => $3) THEN 'na-fout' END
                  WHEN last_ok IS NULL AND last_any IS NULL THEN 'eerste'
                  WHEN last_ok IS NULL THEN NULL
                  WHEN subscribed AND last_ok < $1::timestamptz - make_interval(days => $2) THEN 'periodiek'
                  WHEN NOT subscribed AND basis AND $5::int > 0 AND last_ok < $1::timestamptz - make_interval(days => $5::int) THEN 'periodiek'
                END AS reason
           FROM stats
       )
       INSERT INTO scan (domain_id, trigger, max_level)
       SELECT id, 'bewaking', 1 FROM due WHERE reason IS NOT NULL
       RETURNING id, (SELECT name FROM domain WHERE domain.id = scan.domain_id) AS domain,
                 (SELECT reason FROM due WHERE due.id = scan.domain_id) AS reason`,
      [now, opts.intervalDays, opts.retryHours, opts.maxFailures, opts.basisIntervalDays ?? 0],
    );
    if (!(opts.dagelijks ?? true)) return volledig;
    // Daarna de dagelijkse rondes; domeinen die net een volledige scan kregen, staan al in de wachtrij.
    const dagelijks = await many<PlannedScan>(
      q,
      `INSERT INTO scan (domain_id, trigger, max_level, check_keys)
       SELECT d.id, 'bewaking', 1, $2::text[] FROM domain d
        WHERE d.verified_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
          AND NOT EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id AND s.status IN ('wachtrij', 'bezig'))
          AND EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id AND s.status = 'klaar' AND s.check_keys IS NULL)
          AND EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = d.organization_id
                       AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd'))
          AND NOT EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id
                           AND (s.check_keys IS NULL OR s.check_keys = $2::text[])
                           AND s.created_at > $1::timestamptz - make_interval(hours => $3))
       RETURNING id, (SELECT name FROM domain WHERE domain.id = scan.domain_id) AS domain, 'dagelijks' AS reason`,
      [now, [...BEWAKING_CHECKS], BEWAKING_RONDE_UUR],
    );
    if (!(opts.uurlijks ?? false)) return [...volledig, ...dagelijks];
    // Als laatste de uurrondes: alleen DNS en één TLS-verbinding, niet vlak na een andere ronde of scan.
    const uurlijks = await many<PlannedScan>(
      q,
      `INSERT INTO scan (domain_id, trigger, max_level, check_keys)
       SELECT d.id, 'bewaking', 1, $2::text[] FROM domain d
        WHERE d.verified_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
          AND NOT EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id AND s.status IN ('wachtrij', 'bezig'))
          AND EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id AND s.status = 'klaar' AND s.check_keys IS NULL)
          AND EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = d.organization_id
                       AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd'))
          AND NOT EXISTS (SELECT 1 FROM scan s WHERE s.domain_id = d.id
                           AND s.created_at > $1::timestamptz - make_interval(mins => $3))
       RETURNING id, (SELECT name FROM domain WHERE domain.id = scan.domain_id) AS domain, 'uurlijks' AS reason`,
      [now, [...UUR_CHECKS], UUR_RONDE_MINUTEN],
    );
    return [...volledig, ...dagelijks, ...uurlijks];
  });
}
