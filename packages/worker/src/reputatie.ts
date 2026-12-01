import { Resolver } from 'node:dns/promises';
import type pg from 'pg';
import {
  googleWaarschuwingTekst,
  ipsUitSpf,
  isGroteMailpartij,
  isPubliekIpv4,
  leesSpamhausDomein,
  leesSpamhausIp,
  leesWebRisk,
  mailOnvindbaarTekst,
  many,
  MAX_ADRESSEN_PER_DOMEIN,
  one,
  reputatieInstelling,
  spamhausDomeinVraag,
  spamhausIpVraag,
  webRiskUrl,
  zwarteLijstDomeinTekst,
  zwarteLijstMailTekst,
  type LijstUitkomst,
  type ReputatieInstelling,
  type ReputatieTekst,
} from '@qbicle/platform';
import { meldSignalen, type WorkerContext } from './worker.ts';

/**
 * Website en mail bereikbaar: zwarte lijsten, Google-waarschuwingen en "mail komt niet aan".
 * Draait in de worker naast de bereikbaarheid (elke 5 minuten). Alleen met QBICLE_REPUTATIE=aan.
 * Alleen een melding als er iets mis is; werkt het weer, dan sluit het signaal vanzelf.
 * Zie packages/platform/src/reputatie.ts en docs/website-en-mail-bereikbaar.md.
 */

const REPUTATIE_LOCK = 0x51b1c21;
/** Pas na zoveel rondes op rij zonder vindbare mailserver melden (één DNS-hapering geeft geen alarm). */
export const MX_FOUTEN_VOOR_MELDING = 2;
/** Hooguit zoveel websites per domein bij Google. */
const MAX_WEBSITES_PER_DOMEIN = 5;

export type DnsAntwoord = string[] | 'nxdomain' | 'fout';

export interface ReputatieDns {
  /** A-records van een naam. */
  a(naam: string): Promise<DnsAntwoord>;
  /** MX-records (namen), op volgorde van voorkeur. */
  mx(domein: string): Promise<DnsAntwoord>;
  txt(domein: string): Promise<DnsAntwoord>;
}

/** Echte DNS via de resolver van de server zelf (Spamhaus wil vragen van een eigen resolver of met sleutel). */
export function echteDns(timeoutMs = 5000): ReputatieDns {
  const r = new Resolver({ timeout: timeoutMs, tries: 2 });
  const vang = async (fn: () => Promise<string[]>): Promise<DnsAntwoord> => {
    try {
      return await fn();
    } catch (err) {
      const code = (err as { code?: string }).code;
      return code === 'ENOTFOUND' || code === 'ENODATA' ? 'nxdomain' : 'fout';
    }
  };
  return {
    a: (n) => vang(() => r.resolve4(n)),
    mx: (d) => vang(async () => (await r.resolveMx(d)).sort((x, y) => x.priority - y.priority).map((m) => m.exchange)),
    txt: (d) => vang(async () => (await r.resolveTxt(d)).map((t) => t.join(''))),
  };
}

export interface ReputatieRonde {
  uit?: boolean;
  overgeslagen?: boolean;
  domeinen: number;
  vragen: { spamhaus: number; webrisk: number };
  gelijst: number;
  gemeld: number;
  hersteld: number;
}

interface Doel {
  domainId: string;
  organizationId: string;
  domein: string;
  domeinAsset: string;
  lijstAan: boolean;
  webriskAan: boolean;
}

async function doelen(q: pg.Pool | pg.PoolClient, inst: ReputatieInstelling, now: Date, optOut?: Set<string>): Promise<Doel[]> {
  const rows = await many<{ domain_id: string; organization_id: string; name: string; asset_id: string; lijst: boolean; webrisk: boolean }>(
    q,
    `SELECT d.id AS domain_id, d.organization_id, d.name, a.id AS asset_id,
            (r.lijst_at IS NULL OR r.lijst_at < $1::timestamptz - make_interval(secs => $2 * 60 - 20)) AS lijst,
            (r.webrisk_at IS NULL OR r.webrisk_at < $1::timestamptz - make_interval(secs => $3 * 60 - 20)) AS webrisk
       FROM domain d
       JOIN asset a ON a.domain_id = d.id AND a.type = 'domein' AND a.value = d.name
       LEFT JOIN reputatie_ronde r ON r.domain_id = d.id
      WHERE d.verified_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name)
        AND EXISTS (SELECT 1 FROM subscription sub WHERE sub.organization_id = d.organization_id
                     AND sub.status IN ('proef', 'actief', 'achterstallig', 'opgezegd'))
      ORDER BY least(r.lijst_at, r.webrisk_at) NULLS FIRST
      LIMIT 500`,
    [now, inst.lijstMinuten, inst.webRiskMinuten],
  );
  return rows
    .filter((r) => !optOut?.has(r.name))
    .map((r) => ({
      domainId: r.domain_id,
      organizationId: r.organization_id,
      domein: r.name,
      domeinAsset: r.asset_id,
      // Zonder sleutel geen vragen: "niet gecontroleerd", nooit "in orde". MX kijken we wel (gewone DNS).
      lijstAan: r.lijst,
      webriskAan: r.webrisk && Boolean(inst.webRiskSleutel),
    }))
    .filter((d) => d.lijstAan || d.webriskAan);
}

async function bewaarStand(
  q: pg.Pool | pg.PoolClient,
  d: Doel,
  bron: 'spamhaus-ip' | 'spamhaus-domein' | 'webrisk' | 'mx',
  onderwerp: string,
  u: LijstUitkomst,
  now: Date,
  fout = false,
): Promise<number> {
  const r = await one<{ fouten_op_rij: number }>(
    q,
    `INSERT INTO reputatie_stand AS s (domain_id, organization_id, bron, onderwerp, stand, lijsten, laatst_at, sinds, fouten_op_rij)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, CASE WHEN $8 THEN 1 ELSE 0 END)
     ON CONFLICT (domain_id, bron, onderwerp) DO UPDATE SET
       stand = EXCLUDED.stand, lijsten = EXCLUDED.lijsten, laatst_at = EXCLUDED.laatst_at,
       sinds = CASE WHEN s.stand = EXCLUDED.stand THEN s.sinds ELSE EXCLUDED.laatst_at END,
       fouten_op_rij = CASE WHEN $8 THEN s.fouten_op_rij + 1 ELSE 0 END
     RETURNING fouten_op_rij`,
    [d.domainId, d.organizationId, bron, onderwerp.slice(0, 300), u.stand, u.lijsten, now, fout],
  );
  return r?.fouten_op_rij ?? 0;
}

type Melding = { id: string; ernst: 'crit' | 'warn'; titel: string };

/**
 * Opent of werkt een signaal bij. Heeft de klant precies deze stand al als bewust gemarkeerd
 * ("Dit klopt"), dan openen we hem niet opnieuw. Geeft een melding terug als het signaal nieuw is.
 */
async function openSignaal(q: pg.Pool | pg.PoolClient, org: string, assetId: string, t: ReputatieTekst, na: unknown, now: Date): Promise<Melding | undefined> {
  const bewust = await one<{ id: string }>(
    q,
    `SELECT id FROM bewaking_signaal WHERE asset_id = $1 AND feit = $2 AND status = 'verwacht' AND na = $3::jsonb
      ORDER BY created_at DESC LIMIT 1`,
    [assetId, t.feit, JSON.stringify(na)],
  );
  if (bewust) return undefined;
  const s = await one<{ id: string; nieuw: boolean }>(
    q,
    `INSERT INTO bewaking_signaal AS x (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8::jsonb, $9)
     ON CONFLICT (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend')
     DO UPDATE SET ernst = CASE WHEN x.status = 'niet_herkend' THEN 'crit' ELSE EXCLUDED.ernst END,
                   titel = EXCLUDED.titel, uitleg = EXCLUDED.uitleg, wat_nu = EXCLUDED.wat_nu, na = EXCLUDED.na
     RETURNING id, (xmax = 0) AS nieuw`,
    [org, assetId, t.feit, t.ernst, t.titel.slice(0, 300), t.uitleg.slice(0, 2000), t.watNu.slice(0, 2000), JSON.stringify(na), now],
  );
  return s?.nieuw ? { id: s.id, ernst: t.ernst, titel: t.titel } : undefined;
}

async function sluitSignaal(q: pg.Pool | pg.PoolClient, assetId: string, feit: string, now: Date): Promise<boolean> {
  const r = await q.query(
    `UPDATE bewaking_signaal SET status = 'vanzelf_hersteld', afgehandeld_at = $3
      WHERE asset_id = $1 AND feit = $2 AND status IN ('nieuw', 'niet_herkend')`,
    [assetId, feit, now],
  );
  return (r.rowCount ?? 0) > 0;
}

interface RondeOpts {
  dns?: ReputatieDns;
  fetch?: typeof fetch;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

/** Zwarte lijsten en MX voor één domein. */
async function lijstenVoor(q: pg.Pool | pg.PoolClient, d: Doel, inst: ReputatieInstelling, dns: ReputatieDns, now: Date, res: ReputatieRonde, melden: Melding[]) {
  // 1. Mailservers: zijn ze te vinden, en welke zijn van de klant zelf?
  const mx = await dns.mx(d.domein);
  const mxNamen = Array.isArray(mx) ? mx.map((m) => m.toLowerCase().replace(/\.$/, '')).filter((m) => m && m !== '.') : [];
  const eigenIps: string[] = [];
  if (mxNamen.length) {
    let gevonden = false;
    let twijfel = false;
    for (const naam of mxNamen.slice(0, 5)) {
      const a = await dns.a(naam);
      if (Array.isArray(a) && a.length) {
        gevonden = true;
        if (!isGroteMailpartij(naam)) eigenIps.push(...a.filter(isPubliekIpv4));
      } else if (a === 'fout') twijfel = true;
    }
    if (gevonden || twijfel) {
      // Een DNS-storing is geen "niet te vinden": dan laten we een open signaal staan en tellen we niet op.
      if (gevonden) {
        await bewaarStand(q, d, 'mx', d.domein, { stand: 'schoon', lijsten: [] }, now);
        if (await sluitSignaal(q, d.domeinAsset, 'mail.onvindbaar', now)) res.hersteld++;
      }
    } else {
      const n = await bewaarStand(q, d, 'mx', d.domein, { stand: 'gelijst', lijsten: mxNamen }, now, true);
      if (n >= MX_FOUTEN_VOOR_MELDING) {
        const m = await openSignaal(q, d.organizationId, d.domeinAsset, mailOnvindbaarTekst(d.domein, mxNamen.slice(0, 5)), mxNamen.slice(0, 5), now);
        if (m) melden.push(m);
      }
    }
  }
  // Domein zonder MX (of met "null MX"): geen mail, dus ook niets te melden.

  if (!inst.spamhausSleutel) return;
  const sleutel = inst.spamhausSleutel;

  // 2. Eigen mailservers en vaste SPF-adressen op ZEN.
  const txt = await dns.txt(d.domein);
  const ips = [...new Set([...eigenIps, ...(Array.isArray(txt) ? ipsUitSpf(txt) : [])])].slice(0, MAX_ADRESSEN_PER_DOMEIN);
  const gelijst: { ip: string; uitkomst: LijstUitkomst }[] = [];
  let nietGecontroleerd = 0;
  for (const ip of ips) {
    const vraag = spamhausIpVraag(ip, sleutel);
    if (!vraag) continue;
    res.vragen.spamhaus++;
    const u = leesSpamhausIp(await dns.a(vraag));
    await bewaarStand(q, d, 'spamhaus-ip', ip, u, now);
    if (u.stand === 'gelijst') gelijst.push({ ip, uitkomst: u });
    if (u.stand === 'niet_gecontroleerd') nietGecontroleerd++;
  }
  // Adressen die niet meer bij dit domein horen, halen we weg (anders blijft een oude stand staan).
  await q.query(`DELETE FROM reputatie_stand WHERE domain_id = $1 AND bron = 'spamhaus-ip' AND NOT (onderwerp = ANY($2::text[]))`, [d.domainId, ips]);
  if (gelijst.length) {
    res.gelijst += gelijst.length;
    const na = gelijst.map((g) => ({ ip: g.ip, lijsten: g.uitkomst.lijsten }));
    const m = await openSignaal(q, d.organizationId, d.domeinAsset, zwarteLijstMailTekst(d.domein, gelijst), na, now);
    if (m) melden.push(m);
  } else if (!nietGecontroleerd && (await sluitSignaal(q, d.domeinAsset, 'mail.zwartelijst', now))) {
    res.hersteld++;
  }

  // 3. Het domein zelf op DBL.
  res.vragen.spamhaus++;
  const dbl = leesSpamhausDomein(await dns.a(spamhausDomeinVraag(d.domein, sleutel)));
  await bewaarStand(q, d, 'spamhaus-domein', d.domein, dbl, now);
  if (dbl.stand === 'gelijst') {
    res.gelijst++;
    const m = await openSignaal(q, d.organizationId, d.domeinAsset, zwarteLijstDomeinTekst(d.domein, dbl), dbl.lijsten, now);
    if (m) melden.push(m);
  } else if (dbl.stand === 'schoon' && (await sluitSignaal(q, d.domeinAsset, 'domein.zwartelijst', now))) {
    res.hersteld++;
  }
}

/** Google Web Risk voor de websites van één domein. */
async function webRiskVoor(q: pg.Pool | pg.PoolClient, d: Doel, sleutel: string, f: typeof fetch, now: Date, res: ReputatieRonde, melden: Melding[]) {
  const sites = await many<{ id: string; value: string }>(
    q,
    `SELECT id, value FROM asset WHERE domain_id = $1 AND type = 'website' AND visibility <> 'alleen-ct'
        AND last_seen > $2::timestamptz - interval '14 days' AND value ~ '^https?://'
      ORDER BY (visibility = 'primair') DESC, value LIMIT $3`,
    [d.domainId, now, MAX_WEBSITES_PER_DOMEIN],
  );
  for (const s of sites) {
    res.vragen.webrisk++;
    let u: LijstUitkomst;
    try {
      const r = await f(webRiskUrl(s.value, sleutel), { signal: AbortSignal.timeout(10_000) });
      u = leesWebRisk(r.status, r.status === 200 ? await r.json().catch(() => null) : (await r.body?.cancel().catch(() => undefined), null));
    } catch {
      u = { stand: 'niet_gecontroleerd', lijsten: [], fout: 'geen antwoord' };
    }
    await bewaarStand(q, d, 'webrisk', s.value, u, now);
    const host = s.value.replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (u.stand === 'gelijst') {
      res.gelijst++;
      const m = await openSignaal(q, d.organizationId, s.id, googleWaarschuwingTekst(host, u), u.lijsten, now);
      if (m) melden.push(m);
    } else if (u.stand === 'schoon' && (await sluitSignaal(q, s.id, 'web.googlewaarschuwing', now))) {
      res.hersteld++;
    }
  }
}

export async function runReputatie(ctx: WorkerContext, opts: RondeOpts = {}): Promise<ReputatieRonde> {
  const leeg: ReputatieRonde = { domeinen: 0, vragen: { spamhaus: 0, webrisk: 0 }, gelijst: 0, gemeld: 0, hersteld: 0 };
  const inst = reputatieInstelling(opts.env ?? process.env);
  if (!inst.aan) return { ...leeg, uit: true };
  const client = await ctx.pool.connect();
  try {
    const lock = await one<{ ok: boolean }>(client, 'SELECT pg_try_advisory_lock($1) AS ok', [REPUTATIE_LOCK]);
    if (!lock?.ok) return { ...leeg, overgeslagen: true };
    try {
      const now = opts.now ?? new Date();
      const dns = opts.dns ?? echteDns();
      const f = opts.fetch ?? fetch;
      const res: ReputatieRonde = { ...leeg, vragen: { spamhaus: 0, webrisk: 0 } };
      const perOrg = new Map<string, Melding[]>();
      for (const d of await doelen(client, inst, now, ctx.optOut)) {
        res.domeinen++;
        const melden = perOrg.get(d.organizationId) ?? [];
        try {
          if (d.lijstAan) await lijstenVoor(client, d, inst, dns, now, res, melden);
          if (d.webriskAan) await webRiskVoor(client, d, inst.webRiskSleutel!, f, now, res, melden);
        } catch (err) {
          ctx.log?.(`Zwarte lijsten: ${d.domein} niet gelukt: ${err instanceof Error ? err.message : err}`);
        }
        await client.query(
          `INSERT INTO reputatie_ronde (domain_id, organization_id, lijst_at, webrisk_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (domain_id) DO UPDATE SET lijst_at = coalesce(EXCLUDED.lijst_at, reputatie_ronde.lijst_at),
                                                 webrisk_at = coalesce(EXCLUDED.webrisk_at, reputatie_ronde.webrisk_at)`,
          [d.domainId, d.organizationId, d.lijstAan ? now : null, d.webriskAan ? now : null],
        );
        perOrg.set(d.organizationId, melden);
      }
      for (const [org, m] of perOrg) {
        if (!m.length) continue;
        res.gemeld += m.length;
        await meldSignalen(ctx, org, m, {
          titel: m.length === 1 ? m[0]!.titel : `${m.length} problemen met je website of mail`,
          inleiding: 'We zagen dit bij onze controle van buitenaf:',
          slot: 'In Qbicle staat per melding wat je kunt doen. Is het opgelost, dan zie je dat daar vanzelf.',
        });
      }
      if (res.gelijst || res.gemeld || res.hersteld) {
        ctx.log?.(`Zwarte lijsten: ${res.domeinen} domeinen, ${res.gelijst} op een lijst, ${res.gemeld} gemeld, ${res.hersteld} opgelost.`);
      }
      return res;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [REPUTATIE_LOCK]);
    }
  } finally {
    client.release();
  }
}
