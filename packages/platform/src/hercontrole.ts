import { ACTIONS, WEIGHTS } from '@qbicle/score';
import { audit, type Actor } from './audit.ts';
import { basisGrens } from './basis.ts';
import type { Platform } from './context.ts';
import { many, one } from './db.ts';
import { DEMO_DOMAIN } from './demo.ts';
import { describeDnsHost, systemHostLookup, type HostLookup } from './dnshost.ts';
import { instructionsFor } from './domains.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { dmarcAan, dmarcKaartVanDomein, dmarcVolgendeStapAan } from './dmarc.ts';
import { ontvangstAan, zoekOntvangstAdres } from './ontvangst.ts';
import { kanHercontroleren, oplosGids, type OplosContext, type RapportAdres, type OplosGids } from './oplossen.ts';
import { hit, LIMITS } from './ratelimit.ts';

/**
 * "Ik heb het gedaan, controleer nu": een hercontrole van één bevinding.
 *
 * Dat is een gewone scan in de wachtrij, maar met alleen de check van die
 * bevinding (scan.check_keys). De worker slaat het resultaat op dezelfde manier
 * op, dus een bevinding is pas opgelost als de check echt draaide en hem niet
 * meer zag. Een hercontrole telt niet als volledige scan: geen nieuwe score, geen
 * invloed op de wekelijkse planning of de afkoeltijd van "Scan nu starten".
 */

type UserActor = Actor & { userId: string };

/** Minimaal zoveel seconden tussen twee hercontroles van dezelfde bevinding. */
export const HERCONTROLE_AFKOEL_SECONDEN = 60;
/** Zo lang tonen we de uitkomst van een hercontrole op de assetpagina. */
const TOON_MINUTEN = 120;
/**
 * Zien we na "controleer nu" een DNS-wijziging nog niet, dan controleren we vanzelf nog
 * zo vaak opnieuw, na zoveel minuten. Daarna nemen we het mee in de volgende scan.
 * (Een DNS-wijziging is meestal binnen een uur overal zichtbaar; een oud "bestaat niet"
 * kan bij sommige providers langer in de cache blijven.)
 */
export const AUTO_HERCONTROLE_MINUTEN = [15, 60] as const;

/** Checks die op DNS leunen: daar speelt de vertraging van caches (TTL). */
export function isDnsCheck(checkKey: string): boolean {
  return checkKey.startsWith('mail.') || checkKey.startsWith('dns.');
}

export interface HercontroleView {
  scanId: string;
  findingId: string | null;
  status: 'wachtrij' | 'bezig' | 'klaar' | 'mislukt';
  /** Alleen bij status klaar of mislukt. */
  uitkomst: 'opgelost' | 'nog-open' | 'onbekend' | null;
  tekst: string;
  at: Date;
  /** Wat de check letterlijk zag (bijv. het DMARC-record); null = niet bekend. [] = niets gevonden. */
  gemeten: string[] | null;
  /** Is dat nog precies wat de vorige controle zag? null = geen vorige meting om mee te vergelijken. */
  zelfdeAlsVorige: boolean | null;
  /** Wanneer we vanzelf opnieuw controleren (alleen bij DNS-checks die nog open staan). */
  volgendeControle: Date | null;
}

/** Domeinchecks hangen af van DNSSEC: is die kapot, dan zijn hun antwoorden niet te vertrouwen. */
function checksVoor(checkKey: string): string[] {
  return checkKey.startsWith('mail.') || checkKey.startsWith('dns.') ? [...new Set([checkKey, 'dns.dnssec'])] : [checkKey];
}

export async function requestRecheck(p: Platform, actor: UserActor, organizationId: string, findingId: string): Promise<HercontroleView> {
  await authorize(p.pool, actor.userId, organizationId, 'scans:starten');
  if (!isUuid(findingId)) throw notFound('Deze bevinding');
  const f = await one<{
    id: string;
    check_key: string;
    title: string;
    resolved_at: Date | null;
    domain_id: string | null;
    domain_name: string | null;
    verified_at: Date | null;
    opted_out: boolean;
  }>(
    p.pool,
    `SELECT f.id, f.check_key, f.title, f.resolved_at, d.id AS domain_id, d.name AS domain_name, d.verified_at,
            EXISTS (SELECT 1 FROM scan_opt_out o WHERE o.name = d.name) AS opted_out
       FROM finding f JOIN asset a ON a.id = f.asset_id LEFT JOIN domain d ON d.id = a.domain_id
      WHERE f.id = $1 AND a.organization_id = $2`,
    [findingId, organizationId],
  );
  if (!f) throw notFound('Deze bevinding');
  if (f.resolved_at) throw new PlatformError('conflict', 'Deze bevinding is al opgelost.');
  if (!f.domain_id || !kanHercontroleren(f.check_key)) {
    throw new PlatformError('ongeldige_invoer', 'Dit kunnen we niet los controleren. Het wordt meegenomen in de volgende scan.');
  }
  if (!f.verified_at) throw new PlatformError('niet_geverifieerd', 'Bevestig eerst dat dit domein van jullie is.');
  if (f.opted_out) throw new PlatformError('conflict', 'Voor dit domein is gevraagd het niet te scannen.');

  // Loopt er al een scan van dit domein, dan neemt die deze bevinding ook mee (of het is dezelfde hercontrole).
  // Een automatische hercontrole die pas later begint, telt niet als lopend: die halen we naar voren.
  const running = await one<{ id: string; status: HercontroleView['status']; created_at: Date; finding_id: string | null; check_keys: string[] | null }>(
    p.pool,
    `SELECT id, status, created_at, finding_id, check_keys FROM scan
      WHERE domain_id = $1 AND status IN ('wachtrij', 'bezig') AND (niet_voor IS NULL OR niet_voor <= now())
      ORDER BY created_at LIMIT 1`,
    [f.domain_id],
  );
  if (running && (!running.check_keys || running.check_keys.includes(f.check_key))) {
    return leeg(running.id, f.id, running.status, running.created_at);
  }
  const recent = await one<{ wacht: number }>(
    p.pool,
    `SELECT ceil(extract(epoch FROM max(created_at) + make_interval(secs => $2) - now()))::int AS wacht
       FROM scan WHERE finding_id = $1 HAVING max(created_at) > now() - make_interval(secs => $2)`,
    [f.id, HERCONTROLE_AFKOEL_SECONDEN],
  );
  if (recent) {
    throw new PlatformError('te_veel_verzoeken', `We hebben dit net gecontroleerd. Over ${Math.max(1, recent.wacht)} seconden kun je het opnieuw laten controleren.`);
  }
  // Gratis basisaccount: een vast aantal hercontroles per 30 dagen (config/abonnementen.json, "basis").
  const basis = await basisGrens(p, p.pool, organizationId);
  if (basis) {
    const n = await one<{ n: number }>(
      p.pool,
      `SELECT count(*)::int AS n FROM scan s JOIN domain d ON d.id = s.domain_id
        WHERE d.organization_id = $1 AND s.finding_id IS NOT NULL AND s.trigger = 'handmatig' AND s.created_at > now() - interval '30 days'`,
      [organizationId],
    );
    if ((n?.n ?? 0) >= basis.hercontrolesPerMaand) {
      throw new PlatformError(
        'te_veel_verzoeken',
        `In ${basis.naam} kun je ${basis.hercontrolesPerMaand} keer per maand opnieuw laten controleren. Met een pakket kan het altijd; anders nemen we het mee in de volgende maandelijkse controle.`,
      );
    }
  }
  await hit(p.pool, LIMITS.hercontrolePerDomein, f.domain_id);
  // Stond er al een automatische hercontrole voor later klaar, dan wordt dat deze (geen dubbele).
  const naarVoren = await one<{ id: string; status: HercontroleView['status']; created_at: Date }>(
    p.pool,
    `UPDATE scan SET niet_voor = NULL, trigger = 'handmatig', requested_by = $2, created_at = now()
      WHERE finding_id = $1 AND status = 'wachtrij' AND niet_voor > now() RETURNING id, status, created_at`,
    [f.id, actor.userId],
  );
  const s =
    naarVoren ??
    (await one<{ id: string; status: HercontroleView['status']; created_at: Date }>(
      p.pool,
      `INSERT INTO scan (domain_id, trigger, max_level, requested_by, check_keys, finding_id)
       VALUES ($1, 'handmatig', 1, $2, $3, $4) RETURNING id, status, created_at`,
      [f.domain_id, actor.userId, checksVoor(f.check_key), f.id],
    ));
  await audit(p.pool, actor, {
    organizationId,
    action: 'scan.hercontrole',
    subject: s!.id,
    detail: { domein: f.domain_name, bevinding: f.title.slice(0, 200) },
  });
  return leeg(s!.id, f.id, s!.status, s!.created_at);
}

function leeg(scanId: string, findingId: string, status: HercontroleView['status'], at: Date): HercontroleView {
  return { scanId, findingId, status, uitkomst: null, tekst: tekstVoor(status, null), at, gemeten: null, zelfdeAlsVorige: null, volgendeControle: null };
}

/** Kloktijd in Nederland, bijv. "10:15". */
export function klokNl(d: Date): string {
  return new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).format(d);
}

export function tekstVoor(
  status: HercontroleView['status'],
  uitkomst: HercontroleView['uitkomst'],
  extra: { dns?: boolean; zelfdeAlsVorige?: boolean | null; volgendeControle?: Date | null } = {},
): string {
  if (status === 'wachtrij') return 'De controle staat klaar en begint zo.';
  if (status === 'bezig') return 'We controleren het nu. Dit duurt meestal een paar seconden.';
  if (status === 'mislukt') return 'De controle is niet gelukt door een storing. Probeer het over een paar minuten opnieuw.';
  if (uitkomst === 'opgelost') return 'Opgelost. Goed gedaan!';
  if (uitkomst === 'nog-open') {
    if (!extra.dns) return 'We zien het nog niet. Controleer of je de wijziging hebt opgeslagen en probeer het later nog eens.';
    const vanzelf = extra.volgendeControle
      ? ` We controleren om ${klokNl(extra.volgendeControle)} vanzelf opnieuw; je hoeft niets te doen.`
      : ' We nemen het vanzelf mee in de volgende scan.';
    const begin =
      extra.zelfdeAlsVorige === true
        ? 'We zien nog de oude waarde. Net aangepast? Een DNS-wijziging kan tot enkele uren duren voordat hij overal zichtbaar is.'
        : extra.zelfdeAlsVorige === false
          ? 'We zien een andere waarde dan eerst, maar die lost dit nog niet op. Vergelijk hieronder wat we zien met wat je hebt ingesteld.'
          : 'We zien het nog niet. Net aangepast? Een DNS-wijziging kan tot enkele uren duren voordat hij overal zichtbaar is.';
    return `${begin}${vanzelf}`;
  }
  return 'We konden het nu niet controleren. Dat zegt niets over of het goed staat; probeer het later nog eens.';
}

interface ScanRow {
  id: string;
  finding_id: string | null;
  status: HercontroleView['status'];
  created_at: Date;
  resolved: boolean;
  outcome: string | null;
  check_key: string;
  gemeten: unknown;
  vorige: unknown;
}

const tekstLijst = (x: unknown): string[] | null => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : null);
const normaal = (xs: string[]) => [...new Set(xs.map((x) => x.replace(/\s+/g, ' ').trim().toLowerCase()))].sort().join('\n');

function toView(r: ScanRow, volgendeControle: Date | null = null): HercontroleView {
  const uitkomst: HercontroleView['uitkomst'] =
    r.status === 'klaar' ? (r.resolved ? 'opgelost' : r.outcome === 'ok' || r.outcome === 'finding' ? 'nog-open' : 'onbekend') : r.status === 'mislukt' ? 'onbekend' : null;
  const gemeten = uitkomst === 'opgelost' || uitkomst === 'nog-open' ? tekstLijst(r.gemeten) : null;
  const vorige = tekstLijst(r.vorige);
  const zelfdeAlsVorige = gemeten && vorige ? normaal(gemeten) === normaal(vorige) : null;
  const volgende = uitkomst === 'nog-open' ? volgendeControle : null;
  const dns = isDnsCheck(r.check_key);
  return {
    scanId: r.id,
    findingId: r.finding_id,
    status: r.status,
    uitkomst,
    tekst: tekstVoor(r.status, uitkomst, { dns, zelfdeAlsVorige, volgendeControle: volgende }),
    at: r.created_at,
    gemeten,
    zelfdeAlsVorige,
    volgendeControle: volgende,
  };
}

/** De letterlijke meting van een check in een scan (scan.progress), voor één asset. */
const gemetenSql = (scan: string) => `
  (SELECT x->'gemeten' FROM jsonb_array_elements(COALESCE(${scan}.progress->'controles', '[]'::jsonb)) x
    WHERE x->>'key' = f.check_key AND x->>'asset' = regexp_replace(a.value, '^https?://|/$', '', 'g') AND x ? 'gemeten' LIMIT 1)`;

const scanViewSql = (distinct = '') => `
  SELECT ${distinct} s.id, s.finding_id, s.status, s.created_at, f.check_key,
         (f.resolved_scan_id = s.id) AS resolved,
         (SELECT c.outcome FROM check_run c WHERE c.scan_id = s.id AND c.asset_id = f.asset_id AND c.check_key = f.check_key LIMIT 1) AS outcome,
         ${gemetenSql('s')} AS gemeten,
         (SELECT ${gemetenSql('v')} FROM scan v
           WHERE v.domain_id = s.domain_id AND v.status = 'klaar' AND v.id <> s.id AND v.finished_at <= COALESCE(s.started_at, now())
             AND ${gemetenSql('v')} IS NOT NULL
           ORDER BY v.finished_at DESC LIMIT 1) AS vorige
    FROM scan s JOIN finding f ON f.id = s.finding_id JOIN asset a ON a.id = f.asset_id`;

/** Automatische hercontroles die nog moeten beginnen, per bevinding. */
async function geplandeHercontroles(p: Platform, findingIds: string[]): Promise<Map<string, Date>> {
  if (!findingIds.length) return new Map();
  const rows = await many<{ finding_id: string; niet_voor: Date }>(
    p.pool,
    `SELECT finding_id, min(niet_voor) AS niet_voor FROM scan
      WHERE finding_id = ANY($1::uuid[]) AND status = 'wachtrij' AND niet_voor > now() GROUP BY finding_id`,
    [findingIds],
  );
  return new Map(rows.map((r) => [r.finding_id, r.niet_voor]));
}

/**
 * Na een hercontrole die een DNS-wijziging nog niet zag: plan vanzelf een volgende
 * (na 15 minuten, daarna na een uur). Telt niet mee voor de grens van het basisaccount.
 * Geeft het tijdstip terug, of null als er niets gepland is.
 */
export async function planAutoHercontrole(pool: Platform['pool'], scanId: string): Promise<Date | null> {
  const s = await one<{ finding_id: string | null; domain_id: string; check_keys: string[] | null; check_key: string; open: boolean; outcome: string | null }>(
    pool,
    `SELECT s.finding_id, s.domain_id, s.check_keys, f.check_key, (f.resolved_at IS NULL AND f.accepted_at IS NULL) AS open,
            (SELECT c.outcome FROM check_run c WHERE c.scan_id = s.id AND c.asset_id = f.asset_id AND c.check_key = f.check_key LIMIT 1) AS outcome
       FROM scan s JOIN finding f ON f.id = s.finding_id WHERE s.id = $1 AND s.status = 'klaar'`,
    [scanId],
  );
  // Alleen als de check echt keek en de bevinding nog zag; "niet gecontroleerd" is geen reden om te denken dat het goed staat.
  if (!s?.finding_id || !s.open || !isDnsCheck(s.check_key) || (s.outcome !== 'ok' && s.outcome !== 'finding')) return null;
  const n = await one<{ n: number }>(
    pool,
    `SELECT count(*)::int AS n FROM scan WHERE finding_id = $1 AND trigger = 'bewaking' AND created_at > now() - interval '6 hours'`,
    [s.finding_id],
  );
  const minuten = AUTO_HERCONTROLE_MINUTEN[n?.n ?? 0];
  if (minuten === undefined) return null;
  const r = await one<{ niet_voor: Date }>(
    pool,
    `INSERT INTO scan (domain_id, trigger, max_level, check_keys, finding_id, niet_voor)
     SELECT $1, 'bewaking', 1, $2::text[], $3, now() + make_interval(mins => $4)
      WHERE NOT EXISTS (SELECT 1 FROM scan WHERE finding_id = $3 AND status = 'wachtrij')
     RETURNING niet_voor`,
    [s.domain_id, s.check_keys ?? checksVoor(s.check_key), s.finding_id, minuten],
  );
  return r?.niet_voor ?? null;
}

/** Stand van één hercontrole (de assetpagina vraagt dit elke paar seconden op). */
export async function getRecheck(p: Platform, userId: string, organizationId: string, scanId: string): Promise<HercontroleView> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (!isUuid(scanId)) throw notFound('Deze controle');
  const r = await one<ScanRow>(p.pool, `${scanViewSql()} WHERE s.id = $1 AND a.organization_id = $2`, [scanId, organizationId]);
  if (!r) throw notFound('Deze controle');
  const gepland = r.finding_id ? await geplandeHercontroles(p, [r.finding_id]) : new Map<string, Date>();
  return toView(r, r.finding_id ? (gepland.get(r.finding_id) ?? null) : null);
}

// Op de assetpagina ----------------------------------------------------------------------------

export interface FindingOplossing {
  gids: OplosGids | null;
  /** Kan de klant hier "Ik heb het gedaan, controleer nu" gebruiken? */
  kanHercontrole: boolean;
  /** De laatste hercontrole van deze bevinding, als die recent was. */
  hercontrole: HercontroleView | null;
}

export interface NetOpgelost {
  /** De titel van de bevinding (die beschrijft het probleem, bijv. "DMARC staat niet aan"). */
  title: string;
  at: Date;
  /** Wat er nu goed is, in gewone taal (bijv. "DMARC staat aan"). */
  klaar: string;
  /** Dezelfde controle zag meteen de volgende stap (bijv. "alleen meekijken"): de actie daarvan. */
  volgendeStap: string | null;
  /** Wat de check letterlijk zag. */
  gemeten: string[] | null;
}

export interface AssetOplossingen {
  perBevinding: Map<string, FindingOplossing>;
  /** Bevindingen die net door een hercontrole zijn opgelost (voor de melding bovenaan). */
  netOpgelost: NetOpgelost[];
  dnsBeheer: string | null;
  /** Domein van het asset, voor de link "Waar staat mijn domein?". */
  domainId: string | null;
}

type DnsCtx = Pick<OplosContext, 'zone' | 'dns' | 'mail'>;
const dnsCache = new Map<string, { at: number; ctx: DnsCtx }>();
const CACHE_MS = 10 * 60 * 1000;
let defaultLookup: HostLookup | undefined;

/** Waar staat de DNS en de mail? Kort bewaard, zodat de assetpagina niet bij elke klik opnieuw opzoekt. */
async function dnsContext(p: Platform & { hostLookup?: HostLookup }, domain: string): Promise<DnsCtx> {
  const hit = dnsCache.get(domain);
  if (hit && Date.now() - hit.at < CACHE_MS && !p.hostLookup) return hit.ctx;
  const lookup = p.hostLookup ?? (defaultLookup ??= systemHostLookup());
  let ctx: DnsCtx = { zone: null, dns: null, mail: null };
  try {
    const r = await describeDnsHost(domain, lookup, instructionsFor(domain, ''));
    const dp = r.dnsBeheer.provider;
    ctx = {
      zone: r.zone,
      dns: dp && r.dnsBeheer.zekerheid === 'waarschijnlijk' ? { id: dp.id, naam: dp.naam, inlog: dp.inlog, stappen: dp.stappen } : null,
      mail: r.mail.provider ? { id: r.mail.provider.id, naam: r.mail.provider.naam } : null,
    };
  } catch {
    // Zonder opzoeking geven we de algemene uitleg.
  }
  if (!p.hostLookup) dnsCache.set(domain, { at: Date.now(), ctx });
  return ctx;
}

function assetNaam(type: string, value: string): string {
  if (type === 'website') return value.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return value;
}

/**
 * Adressen die we in voorgestelde regels zetten. DMARC-rapporten: algemeen contact, anders
 * het adres waarmee het account is aangemaakt (anders de eerste eigenaar). security.txt:
 * contact bij een urgent lek, anders hetzelfde. Live opgehaald, dus na een wijziging bij
 * Account staat meteen het nieuwe adres in de uitleg.
 */
export async function rapportAdressen(
  p: Platform,
  organizationId: string,
): Promise<{ rapportAdres: RapportAdres | null; securityAdres: RapportAdres | null }> {
  const r = await one<{ algemeen: string | null; security: string | null; account: string | null }>(
    p.pool,
    `SELECT (SELECT email::text FROM org_contact WHERE organization_id = o.id AND kind = 'algemeen') AS algemeen,
            (SELECT email::text FROM org_contact WHERE organization_id = o.id AND kind = 'security') AS security,
            COALESCE(
              (SELECT u.email::text FROM app_user u JOIN membership m ON m.user_id = u.id AND m.organization_id = o.id WHERE u.id = o.created_by),
              (SELECT u.email::text FROM membership m JOIN app_user u ON u.id = m.user_id
                WHERE m.organization_id = o.id AND m.role = 'eigenaar' ORDER BY m.created_at LIMIT 1)
            ) AS account
       FROM organization o WHERE o.id = $1`,
    [organizationId],
  );
  const rapportAdres: RapportAdres | null = r?.algemeen
    ? { email: r.algemeen, bron: 'algemeen' }
    : r?.account
      ? { email: r.account, bron: 'account' }
      : null;
  const securityAdres: RapportAdres | null = r?.security ? { email: r.security, bron: 'security' } : rapportAdres;
  return { rapportAdres, securityAdres };
}

/** MX-records (alleen de namen) van een domein, uit de e-mailassets van de laatste scan. */
async function mxHostsVanDomein(p: Platform, domainId: string): Promise<string[]> {
  const rows = await many<{ value: unknown }>(
    p.pool,
    `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.domain_id = $1 AND aa.key = 'mail.mx' AND a.status = 'actief'`,
    [domainId],
  );
  const hosts = rows.flatMap((r) => (Array.isArray(r.value) ? r.value : []).map((x: { host?: unknown }) => (typeof x?.host === 'string' ? x.host : null)));
  return [...new Set(hosts.filter((h): h is string => Boolean(h)))].sort();
}

/**
 * Mail namens jou aan (QBICLE_DMARC + ontvangstadres): de DMARC-uitleg volgt onze eigen controle
 * op de rapporten in plaats van de klant die zelf te laten doen. Uit: null, dan de gewone uitleg.
 */
async function dmarcContext(
  p: Platform,
  organizationId: string,
  a: { domain_id: string | null; domain_name: string | null; verified: boolean },
  acties: (string | undefined)[],
  metKaart: boolean,
): Promise<OplosContext['dmarc']> {
  if (!dmarcAan() || !ontvangstAan() || !a.domain_id || !a.domain_name || a.domain_name === DEMO_DOMAIN) return null;
  if (!acties.some((x) => x === 'dmarc-instellen' || x === 'dmarc-aanscherpen')) return null;
  // Alleen opzoeken: een pagina bekijken maakt geen adres aan (dat gebeurt bij Mail namens jou).
  const adres = await zoekOntvangstAdres(p.pool, organizationId, 'dmarc');
  if (!adres?.actief) return null;
  // De kaart vraagt live DNS: alleen op de assetpagina van de klant (niet voor de assistent).
  const volgendeStapAan = dmarcVolgendeStapAan();
  if (!acties.includes('dmarc-aanscherpen') || !metKaart) return { onsAdres: adres.adres, kaart: null, volgendeStapAan };
  const kaart = await dmarcKaartVanDomein(p, organizationId, a.domain_id, adres.adres);
  return { onsAdres: adres.adres, kaart, volgendeStapAan };
}

export async function getAssetOplossingen(
  p: Platform & { hostLookup?: HostLookup },
  userId: string,
  organizationId: string,
  assetId: string,
  /** DMARC-kaart met live DNS: alleen de assetpagina in de webapp zet dit aan. */
  opties: { metDmarcKaart?: boolean } = {},
): Promise<AssetOplossingen> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (!isUuid(assetId)) throw notFound('Dit asset');
  const a = await one<{ type: string; value: string; domain_id: string | null; domain_name: string | null; verified: boolean }>(
    p.pool,
    `SELECT a.type, a.value, d.id AS domain_id, d.name AS domain_name, (d.verified_at IS NOT NULL) AS verified
       FROM asset a LEFT JOIN domain d ON d.id = a.domain_id WHERE a.id = $1 AND a.organization_id = $2`,
    [assetId, organizationId],
  );
  if (!a) throw notFound('Dit asset');
  const findings = await many<{ id: string; finding_key: string; check_key: string; title: string; resolved_at: Date | null; accepted_at: Date | null }>(
    p.pool,
    'SELECT id, finding_key, check_key, title, resolved_at, accepted_at FROM finding WHERE asset_id = $1 ORDER BY first_seen DESC LIMIT 200',
    [assetId],
  );
  const open = findings.filter((f) => !f.resolved_at && !f.accepted_at);
  const dns: DnsCtx = a.domain_name && open.length ? await dnsContext(p, a.domain_name) : { zone: null, dns: null, mail: null };
  const naam = assetNaam(a.type, a.value);
  const adressen = open.length ? await rapportAdressen(p, organizationId) : { rapportAdres: null, securityAdres: null };
  // MTA-STS: het beleid maken we uit de MX-records van de laatste scan.
  const mxHosts =
    a.domain_id && open.some((f) => WEIGHTS[f.finding_key]?.action?.startsWith('mta-sts-'))
      ? await mxHostsVanDomein(p, a.domain_id)
      : undefined;

  const dmarc = await dmarcContext(p, organizationId, a, open.map((f) => WEIGHTS[f.finding_key]?.action), opties.metDmarcKaart === true);

  const scans = findings.length
    ? await many<ScanRow>(
        p.pool,
        `${scanViewSql('DISTINCT ON (s.finding_id)')}
          WHERE s.finding_id = ANY($1::uuid[]) AND s.created_at > now() - make_interval(mins => $2)
            AND (s.niet_voor IS NULL OR s.niet_voor <= now())
          ORDER BY s.finding_id, s.created_at DESC`,
        [findings.map((f) => f.id), TOON_MINUTEN],
      )
    : [];
  const gepland = await geplandeHercontroles(p, open.map((f) => f.id));
  const laatste = new Map(scans.map((s) => [s.finding_id!, toView(s, gepland.get(s.finding_id!) ?? null)]));

  const perBevinding = new Map<string, FindingOplossing>();
  for (const f of open) {
    const actionKey = WEIGHTS[f.finding_key]?.action;
    const def = actionKey ? ACTIONS[actionKey] : undefined;
    const gids = actionKey && def ? oplosGids(f.finding_key, actionKey, { naam, ...dns, ...adressen, titel: def.title, ...(mxHosts ? { mxHosts } : {}), dmarc }) : null;
    perBevinding.set(f.id, {
      gids,
      kanHercontrole: Boolean(a.domain_name && a.domain_name !== DEMO_DOMAIN && a.verified && kanHercontroleren(f.check_key)),
      hercontrole: laatste.get(f.id) ?? null,
    });
  }
  const netOpgelost: NetOpgelost[] = findings
    .filter((f) => f.resolved_at && laatste.get(f.id)?.uitkomst === 'opgelost')
    .map((f) => {
      // Zag dezelfde controle meteen iets nieuws (DMARC staat aan, maar alleen op meekijken)? Dan is dit stap 1.
      const volgende = open.find((o) => o.check_key === f.check_key && o.finding_key !== f.finding_key);
      const actie = volgende ? WEIGHTS[volgende.finding_key]?.action : undefined;
      return {
        title: f.title,
        at: f.resolved_at!,
        klaar: klaarTekst(f.finding_key, f.title),
        volgendeStap: volgende ? (actie && ACTIONS[actie] ? ACTIONS[actie].title : volgende.title) : null,
        gemeten: laatste.get(f.id)?.gemeten ?? null,
      };
    });
  return { perBevinding, netOpgelost, dnsBeheer: dns.dns?.naam ?? null, domainId: a.domain_id };
}


/**
 * Wat er goed is nadat een bevinding is opgelost. De titel van een bevinding beschrijft het
 * probleem ("DMARC staat niet aan"); "Opgelost: DMARC staat niet aan" leest alsof het nog uit staat.
 */
const KLAAR: Record<string, string> = {
  'dmarc.missing': 'DMARC staat aan',
  'dmarc.missing_no_mail': 'DMARC staat aan',
  'dmarc.multiple': 'Er staat nu één DMARC-record',
  'dmarc.syntax': 'Het DMARC-record heeft nu een geldig beleid',
  'dmarc.p_none': 'DMARC staat strenger dan alleen meekijken',
  'dmarc.partial': 'DMARC geldt nu voor alle mail',
  'dmarc.sp_none': 'Subdomeinen zijn nu ook beschermd door DMARC',
  'dmarc.no_rua': 'Je krijgt nu DMARC-rapporten',
  'spf.missing': 'SPF staat aan',
  'spf.missing_no_mail': 'SPF staat aan',
  'spf.multiple': 'Er staat nu één SPF-record',
  'spf.syntax': 'Het SPF-record is nu geldig',
  'spf.plus_all': 'SPF laat niet meer iedereen mailen uit jouw naam',
  'spf.neutral_all': 'SPF zegt nu duidelijk wie er niet namens jou mag mailen',
  'spf.no_all': 'SPF zegt nu duidelijk wie er niet namens jou mag mailen',
  'spf.too_many_lookups': 'Het SPF-record blijft nu binnen de grens van 10 opzoekingen',
  'spf.include_broken': 'Alle verwijzingen in het SPF-record werken nu',
  'mtasts.missing': 'MTA-STS staat aan',
  'mtasts.testing': 'MTA-STS staat nu op afdwingen',
  'mtasts.mode_none': 'MTA-STS staat nu op afdwingen',
};

export function klaarTekst(findingKey: string, titel: string): string {
  return KLAAR[findingKey] ?? `Dit is verholpen: "${titel}"`;
}
