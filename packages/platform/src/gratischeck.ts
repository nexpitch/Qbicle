import {
  CHECKS,
  DnsUnavailableError,
  DomainInputError,
  DomainNotFoundError,
  normalizeDomain,
  organizationalDomain,
  OptOutError,
  platformHerkenningCheck,
  scanDomain,
  type PlatformHerkenning,
  type CheckResult,
  type Net,
  type ScanReport,
} from '@qbicle/scanner';
import type { Actor } from './audit.ts';
import { audit } from './audit.ts';
import type { Platform } from './context.ts';
import { one } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { hashToken, looksLikeToken, newToken } from './tokens.ts';

/**
 * Gratis check zonder account (kans 1 uit het productadvies, Erik 1-12-2026).
 *
 * Wie op de website een domein invult, krijgt binnen een minuut één getal en drie
 * koppen. Daarna één knop: "Bewaar je stand", een gratis basisaccount.
 *
 * Grenzen, zodat dit nooit een scanner voor derden wordt:
 * - Alleen passief: DNS en wat een gewone browser ook doet (certificaat, één pagina
 *   ophalen voor de headers). Geen Shodan, geen poortscan, geen subdomeinen, geen
 *   software- of kwetsbaarheidsdetails, en nooit iets uitproberen.
 * - Alleen een samenvatting: welke punten het zijn en hoe je ze oplost, zie je pas
 *   als je hebt bevestigd dat het domein van jou is (de gewone scan na verificatie).
 * - Altijd het hoofddomein (www.x.nl en portaal.x.nl worden x.nl), geen IP-adressen.
 * - Limieten per IP-adres, per domein en in totaal; hetzelfde domein binnen een uur
 *   opnieuw = dezelfde uitkomst, zonder het domein nog eens te benaderen.
 * - De opt-outlijst geldt ook hier.
 */

/** De controles van de gratis check, in deze volgorde. Alles niveau 0 of 1 (zie scanner/types.ts). */
export const GRATIS_CHECK_KEYS = [
  'mail.mx',
  'mail.spf',
  'mail.dmarc',
  'mail.dkim',
  'mail.mtasts',
  'dns.dnssec',
  'dns.caa',
  'tls.certificate',
  'tls.versions',
  'web.https_redirect',
  'web.headers',
] as const;

/** Zo lang bewaren we de samenvatting voor "Bewaar je stand". */
export const GRATIS_CHECK_DAGEN = 7;
/** Hetzelfde domein binnen dit aantal minuten: de vorige uitkomst, zonder opnieuw te controleren. */
export const GRATIS_CHECK_HERGEBRUIK_MINUTEN = 60;
/** Ruim binnen de beloofde minuut, met marge voor de pagina. */
export const GRATIS_CHECK_MAX_MS = 50_000;
/** Zoveel gratis checks tegelijk per server; daarboven "even druk". */
export const GRATIS_CHECK_TEGELIJK = 4;

export type KopKey = 'email' | 'website' | 'domein';
export type KopStatus = 'goed' | 'aandacht' | 'deels' | 'niet_gecontroleerd';

export interface GratisKop {
  key: KopKey;
  titel: string;
  status: KopStatus;
  /** Aantal punten dat aandacht vraagt (geen details: die komen na domeinbevestiging). */
  punten: number;
  gecontroleerd: number;
  totaal: number;
  /** Eén zin in gewone taal. */
  zin: string;
}

export type MailOnderdeelStatus = 'goed' | 'aandacht' | 'niet_gecontroleerd' | 'later';

/** Eén lampje in "Mail op orde": een gewone naam, de stand en één zin. Geen oplossing: die staat in het account. */
export interface MailOnderdeel {
  key: 'spf' | 'dkim' | 'dmarc' | 'mtasts';
  naam: string;
  status: MailOnderdeelStatus;
  zin: string;
}

/**
 * "Mail op orde" in de gratis check: één vraag ("Kan iemand mail sturen alsof die van jou
 * komt?"), één antwoord en vier lampjes. Alles wat dmarc-tools als losse schermen tonen
 * (SPF-analyse, DKIM- en DMARC-check, MTA-STS) rekent Qbicle zelf uit.
 */
export interface MailOpOrde {
  antwoord: 'nee' | 'deels' | 'ja' | 'onbekend';
  kop: string;
  zin: string;
  onderdelen: MailOnderdeel[];
}

export interface GratisCheckSamenvatting {
  domein: string;
  /**
   * Urgentie 0..100 (hoger = sneller iets doen). null als we te weinig konden
   * controleren om een geruststellend getal te tonen: "niet gecontroleerd" is nooit "in orde".
   */
  urgentie: number | null;
  band: { key: string; label: string } | null;
  /** Eén zin onder het getal. */
  zin: string;
  koppen: GratisKop[];
  punten: number;
  dekkingPct: number;
  gecontroleerdOp: string;
  scannerVersie: string;
  /**
   * Alleen de naam van het websiteplatform (zonder versie), voor één zin onder de uitkomst:
   * "Draait op WordPress? Verbind WordPress voor een scherpere check." Weg bij oude checks.
   */
  platform?: PlatformHerkenning | null;
  /** Mail op orde (vanaf 2-12-2026; ontbreekt bij oudere checks). */
  mail?: MailOpOrde | null;
}

export interface GratisCheck {
  token: string;
  samenvatting: GratisCheckSamenvatting;
  verlooptOp: Date;
  /** true als dit de uitkomst van een check van kort geleden is (geen nieuwe verzoeken naar het domein). */
  hergebruikt: boolean;
}

const KOPPEN: { key: KopKey; titel: string; hoort: (k: string) => boolean }[] = [
  { key: 'email', titel: 'E-mail', hoort: (k) => k.startsWith('mail.') },
  { key: 'website', titel: 'Website en certificaat', hoort: (k) => k.startsWith('tls.') || k.startsWith('web.') },
  { key: 'domein', titel: 'Domeinnaam', hoort: (k) => k.startsWith('dns.') },
];

const GEDAAN = new Set(['ok', 'finding']);

function meervoud(n: number, een: string, meer: string): string {
  return `${n} ${n === 1 ? een : meer}`;
}

function kopZin(key: KopKey, status: KopStatus, punten: number, results: CheckResult[]): string {
  if (status === 'niet_gecontroleerd') {
    if (key === 'website' && results.every((r) => r.outcome === 'not_applicable')) {
      return 'We vonden geen website op dit domein. Dit deel is dus niet gecontroleerd.';
    }
    return 'Dit konden we nu niet controleren. Dat betekent niet dat het in orde is.';
  }
  if (status === 'aandacht') {
    const wat = key === 'email' ? 'de beveiliging van je e-mail' : key === 'website' ? 'je website of certificaat' : 'je domeinnaam';
    return `${meervoud(punten, 'punt', 'punten')} bij ${wat}.`;
  }
  if (status === 'deels') return 'Deels gecontroleerd. In het deel dat we konden zien, vonden we niets.';
  return 'Geen punten gevonden in wat we van buitenaf konden zien.';
}

const NAAM: Record<MailOnderdeel['key'], string> = {
  spf: 'Wie mag mailen namens jou (SPF)',
  dkim: 'Handtekening onder je mail (DKIM)',
  dmarc: 'Nepmail tegenhouden (DMARC)',
  mtasts: 'Versleuteld ontvangen (MTA-STS)',
};

function onderdeel(key: MailOnderdeel['key'], r: CheckResult | undefined): MailOnderdeel {
  const naam = NAAM[key];
  const keys = new Set(r?.findings.map((f) => f.key) ?? []);
  if (!r || r.outcome === 'error' || (r.outcome === 'unknown' && key !== 'dkim')) {
    return { key, naam, status: 'niet_gecontroleerd', zin: 'Dit konden we nu niet controleren.' };
  }
  if (r.outcome === 'not_applicable') {
    return key === 'mtasts' && r.evidence?.mx && (r.evidence.mx as unknown[]).length
      ? { key, naam, status: 'later', zin: 'De stap ná nepmail tegenhouden. Eerst DMARC op streng.' }
      : { key, naam, status: 'later', zin: 'Niet nodig: dit domein ontvangt geen mail.' };
  }
  if (key === 'dkim' && r.outcome === 'unknown') {
    return { key, naam, status: 'niet_gecontroleerd', zin: 'Niet gevonden onder de bekende namen. In je account zoeken we verder.' };
  }
  if (r.outcome === 'ok') {
    const zin = { spf: 'Er staat een lijst met wie namens jou mag mailen.', dkim: 'Je mail wordt ondertekend.', dmarc: 'Nepmail uit jouw naam wordt tegengehouden.', mtasts: 'Mail aan jou komt altijd versleuteld binnen.' }[key];
    return { key, naam, status: 'goed', zin };
  }
  const zin =
    key === 'spf'
      ? keys.has('spf.missing') || keys.has('spf.missing_no_mail')
        ? 'Er staat geen lijst met wie namens jou mag mailen.'
        : keys.has('spf.plus_all')
          ? 'De lijst staat iedereen toe om namens jou te mailen.'
          : 'De lijst met wie namens jou mag mailen bevat een fout.'
      : key === 'dkim'
        ? 'De handtekening is te zwak.'
        : key === 'dmarc'
          ? keys.has('dmarc.missing') || keys.has('dmarc.missing_no_mail')
            ? 'Staat niet aan: nepmail uit jouw naam wordt gewoon afgeleverd.'
            : keys.has('dmarc.p_none')
              ? 'Kijkt alleen mee: nepmail wordt nog afgeleverd.'
              : 'Staat aan, maar nog niet voor alle mail.'
          : keys.has('mtasts.mx_mismatch')
            ? 'Fout in het beleid: mail aan jou kan geweigerd worden.'
            : keys.has('mtasts.missing')
              ? 'Nog niet ingesteld: de volgende stap voor jouw mail.'
              : 'Staat aan, maar nog niet helemaal goed.';
  return { key, naam, status: 'aandacht', zin };
}

/** "Kan iemand mail sturen alsof die van jou komt?" uit de SPF- en DMARC-uitkomst. */
export function mailOpOrdeUit(report: Pick<ScanReport, 'checks' | 'domain'>): MailOpOrde | null {
  const van = (k: string) => report.checks.find((c) => c.checkKey === k);
  const dmarc = van('mail.dmarc');
  const spf = van('mail.spf');
  if (!dmarc && !spf) return null;
  const onderdelen = [onderdeel('spf', spf), onderdeel('dkim', van('mail.dkim')), onderdeel('dmarc', dmarc), onderdeel('mtasts', van('mail.mtasts'))];
  const dk = new Set(dmarc?.findings.map((f) => f.key) ?? []);
  const sk = new Set(spf?.findings.map((f) => f.key) ?? []);
  const d = report.domain;
  if (!dmarc || dmarc.outcome === 'unknown' || dmarc.outcome === 'error') {
    return { antwoord: 'onbekend', kop: 'Dat konden we nu niet vaststellen', zin: 'Niet gecontroleerd is niet hetzelfde als beschermd. Probeer het later opnieuw.', onderdelen };
  }
  if (sk.has('spf.plus_all') || dk.has('dmarc.missing') || dk.has('dmarc.missing_no_mail') || dk.has('dmarc.syntax') || dk.has('dmarc.multiple') || dk.has('dmarc.p_none')) {
    return {
      antwoord: 'ja',
      kop: 'Ja, dat kan nu',
      zin: `Iemand kan mail sturen die van ${d} lijkt te komen, en die wordt gewoon afgeleverd. Zo komen nepfacturen bij je klanten terecht. In je gratis account staat precies wat je moet aanpassen.`,
      onderdelen,
    };
  }
  if (dk.has('dmarc.partial') || dk.has('dmarc.sp_none')) {
    return { antwoord: 'deels', kop: 'Grotendeels niet', zin: `Nepmail uit naam van ${d} wordt meestal tegengehouden, maar nog niet altijd.`, onderdelen };
  }
  return { antwoord: 'nee', kop: 'Nee, dat wordt tegengehouden', zin: `Nepmail uit naam van ${d} wordt door ontvangers geweigerd of in de spam gezet.`, onderdelen };
}

/** Maakt van een scanrapport de samenvatting voor de gratis check: één getal, één zin, drie koppen. */
export function samenvattingUit(report: ScanReport): GratisCheckSamenvatting {
  const koppen: GratisKop[] = KOPPEN.map((k) => {
    const results = report.checks.filter((r) => k.hoort(r.checkKey));
    const relevant = results.filter((r) => r.outcome !== 'not_applicable');
    const gedaan = relevant.filter((r) => GEDAAN.has(r.outcome));
    const punten = new Set(results.flatMap((r) => r.findings.map((f) => f.fingerprint))).size;
    const status: KopStatus =
      relevant.length === 0 || gedaan.length === 0 ? 'niet_gecontroleerd' : punten > 0 ? 'aandacht' : gedaan.length < relevant.length ? 'deels' : 'goed';
    return { key: k.key, titel: k.titel, status, punten, gecontroleerd: gedaan.length, totaal: relevant.length, zin: kopZin(k.key, status, punten, results) };
  });
  const punten = koppen.reduce((n, k) => n + k.punten, 0);
  const s = report.score;
  // Ontbreekt de website, dan telt die niet mee in de dekking van de score. Voor de
  // gratis check is dat wel een gat: met een kop "niet gecontroleerd" nooit "alles goed".
  const gat = koppen.some((k) => k.status === 'niet_gecontroleerd');
  const weinigGezien = s.coverageWarning !== null || s.coverage.pct < 60;
  const geruststellend = s.urgency < 25;
  const urgentie = weinigGezien && geruststellend ? null : s.urgency;

  let zin: string;
  if (urgentie === null) {
    zin = 'We konden te weinig controleren voor een betrouwbaar getal. Niet gecontroleerd is niet in orde.';
  } else if (punten > 0) {
    zin = `${meervoud(punten, 'punt vraagt', 'punten vragen')} aandacht. Welke, en hoe je ze oplost, zie je in je gratis account.`;
  } else if (gat) {
    zin = 'Geen punten in wat we konden zien, maar niet alles was te controleren.';
  } else {
    zin = 'Geen punten gevonden aan de buitenkant van dit domein. Servers, clouddiensten en apparaten zitten niet in deze check.';
  }
  // Platform: alleen de naam uit de herkenning (telt niet mee in score of koppen).
  const platform =
    report.checks.map((c) => (c.checkKey === platformHerkenningCheck.key ? (c.evidence as { platform?: PlatformHerkenning } | undefined)?.platform : undefined)).find((x) => x?.naam) ??
    null;
  return {
    domein: report.domain,
    platform,
    urgentie,
    band: urgentie === null ? null : { key: s.band.key, label: s.band.label },
    zin,
    koppen,
    punten,
    dekkingPct: s.coverage.pct,
    gecontroleerdOp: report.finishedAt,
    scannerVersie: report.scannerVersion,
    mail: mailOpOrdeUit(report),
  };
}

let bezig = 0;

/** Voor tests: hoeveel checks er nu lopen. */
export function gratisChecksBezig(): number {
  return bezig;
}

function metTijdslimiet<T>(werk: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  const limiet = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new PlatformError('conflict', 'De check duurde langer dan een minuut. Probeer het straks nog eens.')), ms);
  });
  return Promise.race([werk, limiet]).finally(() => clearTimeout(t));
}

/** Domein uit de invoer: genormaliseerd en altijd het hoofddomein. */
export function gratisCheckDomein(input: string): string {
  try {
    return organizationalDomain(normalizeDomain(input));
  } catch (err) {
    if (err instanceof DomainInputError) throw new PlatformError('ongeldige_invoer', err.message);
    throw err;
  }
}

/**
 * Voert een gratis check uit (of geeft de uitkomst van kort geleden) en bewaart de
 * samenvatting 7 dagen onder een onraadbaar token. Gooit PlatformError met een
 * melding in gewone taal.
 */
export async function runGratisCheck(
  p: Platform,
  input: { domein: string },
  actor: Actor,
  opts: { net: Net; now?: Date; maxMs?: number },
): Promise<GratisCheck> {
  const domein = gratisCheckDomein(input.domein);
  // Eerst de bezoeker: telt ook als we een eerdere uitkomst teruggeven.
  const ip = actor.ip ?? 'onbekend';
  await hit(p.pool, LIMITS.gratisCheckPerIp, ip);
  await hit(p.pool, LIMITS.gratisCheckPerIpDag, ip);

  const optOut = await one(p.pool, 'SELECT 1 FROM scan_opt_out WHERE name = $1', [domein]);
  if (optOut) throw new PlatformError('conflict', `Voor ${domein} is gevraagd het niet te controleren. Is dit jouw domein? Neem contact met ons op.`);

  const recent = await one<{ summary: GratisCheckSamenvatting }>(
    p.pool,
    `SELECT summary FROM gratis_check WHERE domain = $1 AND created_at > now() - make_interval(mins => $2)
      ORDER BY created_at DESC LIMIT 1`,
    [domein, GRATIS_CHECK_HERGEBRUIK_MINUTEN],
  );
  if (recent) return bewaar(p, recent.summary, true, actor);

  await hit(p.pool, LIMITS.gratisCheckPerDomein, domein);
  await hit(p.pool, LIMITS.gratisCheckTotaal, 'alles');
  if (bezig >= GRATIS_CHECK_TEGELIJK) {
    throw new PlatformError('te_veel_verzoeken', 'Het is even druk. Probeer het over een minuut opnieuw.');
  }
  bezig++;
  let report: ScanReport;
  try {
    report = await metTijdslimiet(
      scanDomain(domein, {
        net: opts.net,
        now: opts.now,
        maxLevel: 1,
        // Plus de platformherkenning: zelfde paginabezoek, geen extra verzoek, telt nergens mee.
        checks: [...CHECKS.filter((c) => (GRATIS_CHECK_KEYS as readonly string[]).includes(c.key)), platformHerkenningCheck],
        verwant: false,
      }),
      opts.maxMs ?? GRATIS_CHECK_MAX_MS,
    );
  } catch (err) {
    if (err instanceof DomainNotFoundError) throw new PlatformError('ongeldige_invoer', `${domein} bestaat niet. Controleer de spelling.`);
    if (err instanceof OptOutError) throw new PlatformError('conflict', `Voor ${domein} is gevraagd het niet te controleren.`);
    if (err instanceof DnsUnavailableError) {
      throw new PlatformError('conflict', 'We konden het domein nu niet opzoeken. Dat ligt aan onze kant. Probeer het over een paar minuten opnieuw.');
    }
    throw err;
  } finally {
    bezig--;
  }
  return bewaar(p, samenvattingUit(report), false, actor);
}

async function bewaar(p: Platform, s: GratisCheckSamenvatting, hergebruikt: boolean, actor: Actor): Promise<GratisCheck> {
  const t = newToken('gratischeck');
  const r = await one<{ id: string; expires_at: Date }>(
    p.pool,
    `INSERT INTO gratis_check (token_hash, domain, summary, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4)) RETURNING id, expires_at`,
    [t.hash.toString('hex'), s.domein, JSON.stringify(s), GRATIS_CHECK_DAGEN],
  );
  // Zonder IP-adres in het logboek: alleen dát er een check was.
  await audit(p.pool, { ...actor, ip: null }, {
    organizationId: null,
    action: 'gratis_check.uitgevoerd',
    subject: r!.id,
    detail: { domein: s.domein, hergebruikt, urgentie: s.urgentie, punten: s.punten },
  });
  return { token: t.token, samenvatting: s, verlooptOp: r!.expires_at, hergebruikt };
}

interface CheckRij {
  id: string;
  summary: GratisCheckSamenvatting;
  expires_at: Date;
  organization_id: string | null;
}

async function zoek(p: Platform, token: unknown): Promise<CheckRij | undefined> {
  if (!looksLikeToken('gratischeck', token)) return undefined;
  return one<CheckRij>(p.pool, 'SELECT id, summary, expires_at, organization_id FROM gratis_check WHERE token_hash = $1', [
    hashToken(token).toString('hex'),
  ]);
}

/** De samenvatting achter een link. Verlopen = weg (we bewaren hooguit 7 dagen). */
export async function getGratisCheck(p: Platform, token: unknown, now = new Date()): Promise<GratisCheckSamenvatting & { verlooptOp: Date; bewaard: boolean }> {
  const r = await zoek(p, token);
  if (!r) throw notFound('Deze check');
  if (r.expires_at <= now) throw new PlatformError('verlopen', 'Deze check is verlopen. Doe gerust een nieuwe; dat duurt een minuut.');
  return { ...r.summary, verlooptOp: r.expires_at, bewaard: r.organization_id !== null };
}

/** Id van een geldige, nog niet bewaarde check (voor de registratie); anders undefined. */
export async function gratisCheckIdVoorRegistratie(p: Platform, token: unknown): Promise<string | undefined> {
  if (token === undefined || token === null || token === '') return undefined;
  const r = await zoek(p, token);
  if (!r || r.expires_at <= new Date() || r.organization_id) return undefined;
  return r.id;
}

/** De bewaarde gratis check van een organisatie (voor de welkomstpagina), of undefined. */
export async function gratisCheckVanOrganisatie(p: Platform, organizationId: string): Promise<GratisCheckSamenvatting | undefined> {
  const r = await one<{ summary: GratisCheckSamenvatting }>(
    p.pool,
    'SELECT summary FROM gratis_check WHERE organization_id = $1 ORDER BY claimed_at DESC NULLS LAST LIMIT 1',
    [organizationId],
  );
  return r?.summary;
}

/** Oude checks weggooien (door de worker, samen met de limieten). */
export async function pruneGratisChecks(p: Pick<Platform, 'pool'>): Promise<number> {
  const r = await p.pool.query('DELETE FROM gratis_check WHERE expires_at < now() AND organization_id IS NULL');
  return r.rowCount ?? 0;
}
