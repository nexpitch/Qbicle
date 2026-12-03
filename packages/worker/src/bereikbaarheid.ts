import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type pg from 'pg';
import { isPublicIp, safeLookup } from '@qbicle/scanner';
import { BEREIKBAAR_FOUTEN_VOOR_MELDING, BEREIKBAAR_MINUTEN, BUSINESS_MINUTEN, isEigenFout, isMassaUitval, many, one, websiteMeldingStand } from '@qbicle/platform';
import { meldSignalen, type WorkerContext } from './worker.ts';
import { eigenInternetOk, meldEigenFout, meldOnverstuurd, meldWebsiteGebeurtenis, ruimWebsiteMeldingOp, verstuurSamenvattingen, verwerkMeting, type WebsiteGebeurtenis } from './websitemelding.ts';

/**
 * Websites bereikbaar: elke 5 minuten één verzoek naar de homepage van elke website van
 * een klant met abonnement, zoals een bezoeker dat doet. Geen inloggen, niets uitproberen.
 *
 * - "Bereikbaar" = er komt binnen 15 seconden een antwoord dat geen serverfout (5xx) is.
 *   Een doorverwijzing of 401/403 telt als bereikbaar: de site antwoordt.
 * - Pas na BEREIKBAAR_FOUTEN_VOOR_MELDING keer op rij mis wordt het een signaal
 *   ("Direct nakijken"), zodat één hapering geen alarm geeft. Werkt het weer, dan is het
 *   signaal vanzelf hersteld.
 * - Alleen websites van bevestigde domeinen die niet op de opt-outlijst staan.
 */

/** Vaste sleutel voor het slot: twee workers controleren nooit tegelijk. */
const BEREIK_LOCK = 0x51b1c20;
const TIMEOUT_MS = 15_000;
const TEGELIJK = 8;

export interface BereikDoel {
  assetId: string;
  organizationId: string;
  url: string;
  domein: string;
  /** Vlag QBICLE_WEBSITE_MELDING aan voor deze organisatie: de nieuwe regels (websitemelding.ts). */
  nieuw?: boolean;
}

export interface BereikUitkomst {
  ok: boolean;
  status: number | null;
  ms: number;
  fout: string | null;
  /**
   * De website wijst naar een intern of gereserveerd adres: daar maken we geen verbinding mee. Dat is niet
   * "plat" en ook niet "in orde", maar niet gecontroleerd. Zo'n meting slaan we niet op.
   */
  nietGecontroleerd?: boolean;
}

/**
 * fetch voor de bereikbaarheid met dezelfde bescherming als de scanner: alleen publieke adressen
 * (safeLookup, ook bij DNS-rebinding, want het gecontroleerde adres is het adres waarmee we verbinden).
 * Volgt geen doorverwijzingen; leest geen inhoud.
 */
export const veiligeFetch = ((input: string | URL, init?: RequestInit) =>
  new Promise<Response>((resolve, reject) => {
    const u = new URL(String(input));
    // Een IP-adres in de URL gaat niet langs de lookup: zelf controleren.
    const ip = u.hostname.replace(/^\[|\]$/g, '');
    if (isIP(ip) && !isPublicIp(ip)) {
      const e = Object.assign(new Error(`${ip} is een intern of gereserveerd adres.`), { code: 'EQBICLE_PRIVATE_ADDRESS' });
      return reject(Object.assign(new Error(e.message, { cause: e }), { name: 'FetchError' }));
    }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      { method: init?.method ?? 'GET', headers: init?.headers as Record<string, string> | undefined, lookup: safeLookup as never, signal: init?.signal ?? undefined },
      (res) => {
        res.resume();
        const status = res.statusCode ?? 0;
        resolve(new Response(null, { status: status >= 200 && status <= 599 ? status : 599 }));
        res.destroy();
      },
    );
    req.once('error', (e: Error) => {
      const fout = new Error(e.message, { cause: e });
      fout.name = e.name === 'AbortError' ? 'TimeoutError' : 'FetchError';
      reject(fout);
    });
    req.end();
  })) as unknown as typeof fetch;

/**
 * Welke websites zijn aan de beurt (laatste controle langer dan `minuten` geleden of nooit).
 * Met de vlag QBICLE_WEBSITE_MELDING: Business elke minuut, en na een eerste mislukte meting na een minuut opnieuw.
 */
export async function bereikDoelen(
  q: pg.Pool | pg.PoolClient,
  now = new Date(),
  minuten = BEREIKBAAR_MINUTEN,
  optOut?: Set<string>,
  stand: { alles: boolean; orgs: string[] } = websiteMeldingStand(),
): Promise<BereikDoel[]> {
  const rows = await many<{ asset_id: string; organization_id: string; value: string; domein: string; nieuw: boolean }>(
    q,
    `SELECT a.id AS asset_id, a.organization_id, a.value, d.name AS domein, n.nieuw
       FROM asset a JOIN domain d ON d.id = a.domain_id
       LEFT JOIN website_bereikbaarheid b ON b.asset_id = a.id
       CROSS JOIN LATERAL (SELECT ($3::boolean OR a.organization_id = ANY($4::uuid[])) AS nieuw) n
       CROSS JOIN LATERAL (SELECT sub.plan FROM subscription sub WHERE sub.organization_id = a.organization_id
                             -- Hooguit één zo'n abonnement per organisatie (unieke index uit 0005).
                             AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd') LIMIT 1) s
      WHERE a.type = 'website' AND a.visibility <> 'alleen-ct'
        AND d.verified_at IS NOT NULL
        AND a.last_seen > $1::timestamptz - interval '14 days'
        AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
        -- Wees naar een intern adres: pas na een uur opnieuw proberen, zodat zulke websites de ronde niet vullen.
        AND NOT EXISTS (SELECT 1 FROM website_niet_gecontroleerd x WHERE x.asset_id = a.id AND x.laatst_at > $1::timestamptz - interval '1 hour')
        AND (b.laatst_at IS NULL
             OR b.laatst_at < $1::timestamptz - make_interval(secs => (CASE WHEN n.nieuw AND s.plan = 'business' THEN $5::int ELSE $2::int END) * 60 - 20)
             OR (n.nieuw AND b.herhaal_at <= $1::timestamptz))
      -- Herhaalmetingen (na een eerste fout) eerst, dan wie het langst niet gemeten is.
      ORDER BY (n.nieuw AND b.herhaal_at <= $1::timestamptz) DESC, b.laatst_at NULLS FIRST
      LIMIT 2000`,
    [now, minuten, stand.alles, stand.orgs, BUSINESS_MINUTEN],
  );
  return rows
    .filter((r) => /^https?:\/\//.test(r.value) && !optOut?.has(r.domein))
    .map((r) => ({ assetId: r.asset_id, organizationId: r.organization_id, url: r.value, domein: r.domein, nieuw: r.nieuw }));
}

/** Eén controle: HEAD, en GET als de server HEAD niet kent. */
export async function controleerBereikbaar(url: string, f: typeof fetch = veiligeFetch, klok = () => Date.now()): Promise<BereikUitkomst> {
  const start = klok();
  const vraag = (method: 'HEAD' | 'GET') =>
    f(url, { method, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'Qbicle-bereikbaarheid/1.0 (+https://www.qbicle.nl/scanner)' } });
  try {
    let res = await vraag('HEAD');
    if (res.status === 405 || res.status === 501) res = await vraag('GET');
    await res.body?.cancel().catch(() => undefined);
    const ok = res.status < 500 || res.status === 0;
    return { ok, status: res.status, ms: klok() - start, fout: ok ? null : `De server gaf een fout (${res.status}).` };
  } catch (err) {
    const naam = err instanceof Error ? err.name : '';
    const oorzaak = err instanceof Error && err.cause instanceof Error ? `${(err.cause as NodeJS.ErrnoException).code ?? ''} ${err.cause.message}` : '';
    if (/EQBICLE_PRIVATE_ADDRESS/.test(oorzaak)) {
      return { ok: false, status: null, ms: klok() - start, fout: 'Wijst naar een intern adres; niet gecontroleerd.', nietGecontroleerd: true };
    }
    const fout =
      naam === 'TimeoutError' || naam === 'AbortError'
        ? 'Geen antwoord binnen 15 seconden.'
        : /cert|ssl|tls/i.test(oorzaak)
          ? 'Het certificaat klopt niet; bezoekers krijgen een waarschuwing.'
          : /ENOTFOUND|EAI_AGAIN/i.test(oorzaak)
            ? 'Het adres is niet te vinden (DNS).'
            : 'De website gaf geen antwoord.';
    return { ok: false, status: null, ms: klok() - start, fout };
  }
}

export interface BereikRonde {
  overgeslagen?: boolean;
  gecontroleerd: number;
  neer: number;
  gemeld: number;
  hersteld: number;
}

/** Slaat één uitkomst op en maakt of sluit het signaal. Geeft terug wat er te melden is. */
export async function bewaarBereikbaarheid(
  q: pg.Pool | pg.PoolClient,
  doel: BereikDoel,
  u: BereikUitkomst,
  now = new Date(),
): Promise<{ melden?: { id: string; ernst: 'crit'; titel: string }; hersteld: boolean }> {
  const r = await one<{ fouten_op_rij: number; sinds: Date }>(
    q,
    `INSERT INTO website_bereikbaarheid AS b (asset_id, organization_id, laatst_at, ok, status, ms, fout, fouten_op_rij, sinds, controles_24u, mislukt_24u, teller_sinds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $4 THEN 0 ELSE 1 END, $3, 1, CASE WHEN $4 THEN 0 ELSE 1 END, $3)
     ON CONFLICT (asset_id) DO UPDATE SET
       laatst_at = EXCLUDED.laatst_at, ok = EXCLUDED.ok, status = EXCLUDED.status, ms = EXCLUDED.ms, fout = EXCLUDED.fout,
       fouten_op_rij = CASE WHEN EXCLUDED.ok THEN 0 ELSE b.fouten_op_rij + 1 END,
       sinds = CASE WHEN EXCLUDED.ok = b.ok THEN b.sinds ELSE EXCLUDED.laatst_at END,
       controles_24u = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN 1 ELSE b.controles_24u + 1 END,
       mislukt_24u = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN (CASE WHEN EXCLUDED.ok THEN 0 ELSE 1 END)
                          ELSE b.mislukt_24u + (CASE WHEN EXCLUDED.ok THEN 0 ELSE 1 END) END,
       teller_sinds = CASE WHEN b.teller_sinds < EXCLUDED.laatst_at - interval '24 hours' THEN EXCLUDED.laatst_at ELSE b.teller_sinds END
     RETURNING fouten_op_rij, sinds`,
    [doel.assetId, doel.organizationId, now, u.ok, u.status, u.ms, u.fout?.slice(0, 200) ?? null],
  );
  const host = doel.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (u.ok) {
    const h = await q.query(
      `UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $2
        WHERE asset_id = $1 AND feit = 'web.bereikbaar' AND status IN ('nieuw', 'niet_herkend')`,
      [doel.assetId, now],
    );
    return { hersteld: (h.rowCount ?? 0) > 0 };
  }
  if ((r?.fouten_op_rij ?? 0) < BEREIKBAAR_FOUTEN_VOOR_MELDING) return { hersteld: false };
  const titel = `${host} is niet bereikbaar`;
  const s = await one<{ id: string; nieuw: boolean }>(
    q,
    `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
     VALUES ($1, $2, 'web.bereikbaar', 'crit', $3, $4, $5, 'true', 'false', $6)
     ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend') DO UPDATE SET uitleg = EXCLUDED.uitleg
     RETURNING id, (xmax = 0) AS nieuw`,
    [
      doel.organizationId,
      doel.assetId,
      titel,
      `Niet bereikbaar sinds ${tijdNl(r!.sinds)}. We konden ${host} ${r!.fouten_op_rij} keer op rij niet openen, met ${BEREIKBAAR_MINUTEN} minuten ertussen. ${u.fout ?? ''} Bezoekers en klanten lopen hier nu waarschijnlijk ook tegenaan.`.trim(),
      'Bel of mail je webbouwer of hostingpartij. Werkt de website weer, dan zie je dat hier vanzelf binnen een paar minuten.',
      now,
    ],
  );
  // Alleen de eerste keer melden; daarna blijft hij gewoon open staan tot hij weer werkt.
  return { melden: s?.nieuw ? { id: s.id, ernst: 'crit', titel } : undefined, hersteld: false };
}

/** "09:12" (Nederlandse tijd), met datum als het niet vandaag is. */
export function tijdNl(d: Date, now = new Date()): string {
  const tz = { timeZone: 'Europe/Amsterdam' } as const;
  const tijd = new Date(d).toLocaleTimeString('nl-NL', { ...tz, hour: '2-digit', minute: '2-digit' });
  const dag = (x: Date) => x.toLocaleDateString('nl-NL', tz);
  return dag(new Date(d)) === dag(now) ? tijd : `${new Date(d).toLocaleDateString('nl-NL', { ...tz, day: 'numeric', month: 'long' })} ${tijd}`;
}

/** Eén ronde: alle websites die aan de beurt zijn, met een paar tegelijk. */
export async function runBereikbaarheid(
  ctx: WorkerContext,
  opts: { fetch?: typeof fetch; now?: Date; stand?: { alles: boolean; orgs: string[] }; env?: NodeJS.ProcessEnv } = {},
): Promise<BereikRonde> {
  const client = await ctx.pool.connect();
  try {
    const lock = await one<{ ok: boolean }>(client, 'SELECT pg_try_advisory_lock($1) AS ok', [BEREIK_LOCK]);
    if (!lock?.ok) return { overgeslagen: true, gecontroleerd: 0, neer: 0, gemeld: 0, hersteld: 0 };
    try {
      const now = opts.now ?? new Date();
      const stand = opts.stand ?? websiteMeldingStand(opts.env);
      const doelen = await bereikDoelen(client, now, BEREIKBAAR_MINUTEN, ctx.optOut, stand);
      const res: BereikRonde = { gecontroleerd: 0, neer: 0, gemeld: 0, hersteld: 0 };
      const melden = new Map<string, { domein: string; m: { id: string; ernst: 'crit'; titel: string }[] }>();
      const nieuw: { d: BereikDoel; u: BereikUitkomst }[] = [];
      let i = 0;
      const werker = async () => {
        while (i < doelen.length) {
          const d = doelen[i++]!;
          const u = await controleerBereikbaar(d.url, opts.fetch);
          // Intern adres: niet gecontroleerd. Niet als plat of in orde tellen; de laatst gemeten stand blijft
          // staan ("niet gecontroleerd" is nooit "in orde"). Pas over een uur opnieuw.
          if (u.nietGecontroleerd) {
            await ctx.pool.query(
              `INSERT INTO website_niet_gecontroleerd (asset_id, organization_id, laatst_at) VALUES ($1, $2, $3)
               ON CONFLICT (asset_id) DO UPDATE SET laatst_at = EXCLUDED.laatst_at`,
              [d.assetId, d.organizationId, opts.now ?? new Date()],
            );
            continue;
          }
          res.gecontroleerd++;
          if (!u.ok) res.neer++;
          // Vlag aan: eerst alle metingen, dan pas beslissen (zijn wij het zelf?).
          if (d.nieuw) {
            nieuw.push({ d, u });
            continue;
          }
          const b = await bewaarBereikbaarheid(ctx.pool, d, u, opts.now ?? new Date());
          if (b.hersteld) res.hersteld++;
          if (b.melden) {
            res.gemeld++;
            const e = melden.get(d.organizationId) ?? { domein: d.domein, m: [] };
            e.m.push(b.melden);
            melden.set(d.organizationId, e);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(TEGELIJK, doelen.length) }, werker));
      for (const [org, e] of melden) {
        await meldSignalen(ctx, org, e.m, {
          titel: e.m.length === 1 ? e.m[0]!.titel : `${e.m.length} websites zijn niet bereikbaar`,
          inleiding: 'We konden dit een paar keer op rij niet openen:',
          slot: 'Bel of mail je webbouwer of hostingpartij. Werkt het weer, dan zie je dat in Qbicle vanzelf.',
        });
      }
      if (stand.alles || stand.orgs.length) await rondeNieuw(ctx, nieuw, res, now, stand, opts);
      if (res.neer || res.hersteld) ctx.log?.(`Bereikbaarheid: ${res.gecontroleerd} websites, ${res.neer} niet bereikbaar, ${res.gemeld} gemeld, ${res.hersteld} weer bereikbaar.`);
      return res;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [BEREIK_LOCK]);
    }
  } finally {
    client.release();
  }
}

const massaOpRij = new WeakMap<object, number>();

/** De nieuwe regels (vlag QBICLE_WEBSITE_MELDING) voor de metingen van deze ronde. */
async function rondeNieuw(
  ctx: WorkerContext,
  nieuw: { d: BereikDoel; u: BereikUitkomst }[],
  res: BereikRonde,
  now: Date,
  stand: { alles: boolean; orgs: string[] },
  opts: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv },
): Promise<void> {
  const neer = nieuw.filter((x) => !x.u.ok).length;
  const ronde = { gecontroleerd: nieuw.length, neer };
  let eigenFout = false;
  // Hoeveel rondes op rij al verdacht veel websites plat lagen (per pool, zodat tests elkaar niet raken).
  const eerder = massaOpRij.get(ctx.pool) ?? 0;
  massaOpRij.set(ctx.pool, isMassaUitval(ronde) ? eerder + 1 : 0);
  if (neer) {
    const eigen = await eigenInternetOk(opts.fetch, opts.env);
    eigenFout = isEigenFout(ronde, eigen, eerder);
    if (eigenFout) {
      ctx.log?.(`Bereikbaarheid: ${neer} van ${nieuw.length} websites niet bereikbaar; dat ligt waarschijnlijk bij ons. Geen klantmails.`);
      await meldEigenFout(ctx.pool, { gecontroleerd: nieuw.length, neer }, eigen);
    }
  }
  const gebeurtenissen: WebsiteGebeurtenis[] = [];
  for (const { d, u } of nieuw) {
    // Ligt het bij ons, dan telt een mislukte meting niet: niet opslaan, volgende ronde opnieuw.
    if (eigenFout && !u.ok) continue;
    gebeurtenissen.push(...(await verwerkMeting(ctx.pool, d, u, now)));
  }
  for (const g of gebeurtenissen) {
    const uitslag = await meldWebsiteGebeurtenis(ctx, g, now);
    if (g.soort === 'hersteld') res.hersteld++;
    else if (uitslag === 'verstuurd') res.gemeld++;
  }
  await meldOnverstuurd(ctx, stand, now);
  await verstuurSamenvattingen(ctx, stand, now);
  await ruimWebsiteMeldingOp(ctx.pool, now);
}
