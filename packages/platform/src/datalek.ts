import type pg from 'pg';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { txtRecordPresent } from './domains.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { eisFunctie, pakketgrens, type Pakketgrens } from './pakketfuncties.ts';

/**
 * Datalekcheck: kwamen zakelijke mailadressen van de klant voor in een bekend datalek?
 *
 * Spelregels (Erik/coördinator 1-12-2026, zie docs/datalekcheck.md):
 * - Achter de vlag QBICLE_DATALEK, standaard UIT, tot de licentie van de bron en de jurist rond zijn.
 * - Alleen voor domeinen met een TXT-record met de Qbicle-code (DATALEK_BEWIJS_SQL). Anders vragen we de bron niets.
 * - We tonen en bewaren nooit wachtwoorden of hashes. De bron levert die ook niet: alleen het deel
 *   vóór de @ en de naam van het lek. Wel zeggen we dát er wachtwoorden in het lek zaten.
 * - Gevoelige lekken (bijv. datingsites), verzonnen lekken en spamlijsten slaan we over: een werkgever
 *   hoort niet te zien dat een medewerker op zo'n site stond, en spamlijsten vragen geen actie.
 * - Geen antwoord van de bron = "niet gecontroleerd", nooit "geen lekken".
 */

/**
 * Stand van de vlag QBICLE_DATALEK:
 * - uit (standaard): niets, nergens.
 * - test: alleen voor domeinen in QBICLE_DATALEK_TESTDOMEINEN (bijv. Eriks eigen domein). Klanten zien niets:
 *   geen menu-item, geen weekmailregel, en de worker controleert alleen die domeinen.
 * - aan: voor iedereen. Pas na het HIBP-abonnement én akkoord van de jurist (zie docs/datalekcheck.md).
 */
export type DatalekStand = 'uit' | 'test' | 'aan';
export function datalekStand(env: NodeJS.ProcessEnv = process.env): DatalekStand {
  const v = (env.QBICLE_DATALEK ?? '').trim().toLowerCase();
  return v === 'aan' ? 'aan' : v === 'test' ? 'test' : 'uit';
}

/** Voor iedereen aan (menu-item tonen). In testmodus false: daar gaat het per organisatie, zie datalekZichtbaar. */
export function datalekAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return datalekStand(env) === 'aan';
}

/** Domeinen waarvoor de testmodus geldt (kleine letters). */
export function datalekTestdomeinen(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.QBICLE_DATALEK_TESTDOMEINEN ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Bewijs van beheer voor de datalekcheck (Erik 2-12-2026): ALLEEN een TXT-record met de Qbicle-code in de DNS
 * van het domein, en dat record moet de afgelopen dagen nog gezien zijn. Een bevestiging via een mailtje naar
 * een willekeurig eigen adres is genoeg om een domein te bewaken, maar niet om te zien welke collega's in een
 * datalek staan: dan kan elke medewerker met een mailbox dat opvragen. Haalt de klant het record weg, dan
 * stopt de check binnen DATALEK_TXT_DAGEN (de worker kijkt dagelijks), niet pas na 30 dagen.
 */
export const DATALEK_TXT_DAGEN = 3;
/** SQL-voorwaarde op een `domain d`: dit domein mag de datalekcheck. Eén plek, zodat elke query hetzelfde eist. */
export const DATALEK_BEWIJS_SQL = `(d.verified_at IS NOT NULL AND d.verification_method = 'dns-txt' AND d.verification_checked_at >= now() - interval '${DATALEK_TXT_DAGEN} days')`;

/**
 * Domeinen van een organisatie met actueel DNS-bewijs (zelfde regel als de datalekcheck: TXT-record de
 * afgelopen 3 dagen nog gezien). Voor alles waar een gedeeld Qbicle-account de enige grens tussen klanten
 * is, zoals Google Search Console. Een bevestiging per e-mail of oud DNS-bewijs telt niet.
 */
export async function actueelDnsBewezenDomeinen(q: Queryable, organizationId: string): Promise<string[]> {
  const rows = await many<{ name: string }>(q, `SELECT d.name FROM domain d WHERE d.organization_id = $1 AND ${DATALEK_BEWIJS_SQL} ORDER BY d.name`, [organizationId]);
  return rows.map((r) => r.name);
}

/**
 * Per domein: is het klaar voor de datalekcheck, en zo niet, wat moet de klant doen?
 * - klaar: TXT-record staat en is onlangs gezien.
 * - txt_nodig: wel bevestigd (via mail), maar voor de datalekcheck is het TXT-record nodig.
 * - txt_weg: bevestigd via TXT, maar we zagen het record de laatste dagen niet meer.
 * - onbevestigd: nog niet bevestigd.
 */
export type DatalekBewijs = 'klaar' | 'txt_nodig' | 'txt_weg' | 'onbevestigd';
export async function datalekBewijs(
  q: Queryable,
  organizationId: string,
): Promise<{ id: string; naam: string; bewijs: DatalekBewijs; bronRegel?: { waarde: string; geverifieerd: boolean } }[]> {
  const rows = await many<{ id: string; naam: string; verified: boolean; methode: string | null; klaar: boolean; bron_txt: string | null; bron_ok: boolean | null }>(
    q,
    `SELECT d.id, d.name::text AS naam, d.verified_at IS NOT NULL AS verified, d.verification_method AS methode, ${DATALEK_BEWIJS_SQL} AS klaar,
            v.txt_waarde AS bron_txt, v.geverifieerd_at IS NOT NULL AS bron_ok
       FROM domain d LEFT JOIN datalek_bron_verificatie v ON v.domain_id = d.id
      WHERE d.organization_id = $1 ORDER BY d.name COLLATE "C"`,
    [organizationId],
  );
  return rows.map((r) => ({
    id: r.id,
    naam: r.naam,
    bewijs: r.klaar ? 'klaar' : !r.verified ? 'onbevestigd' : r.methode === 'dns-txt' ? 'txt_weg' : 'txt_nodig',
    // Tweede TXT-regel voor de bron (HIBP), alleen zolang de bron hem nog niet zag. Daarna mag hij weg.
    ...(r.bron_txt && r.bron_ok === false && r.klaar ? { bronRegel: { waarde: r.bron_txt, geverifieerd: false } } : {}),
  }));
}

/**
 * Aankondiging in de portal zolang de check nog niet aan staat: menu-item en een pagina "binnenkort beschikbaar"
 * met wat de klant nu al kan klaarzetten (het TXT-record). Belooft niets wat nog niet werkt: er wordt niets
 * gecontroleerd en er staat geen getal. Uit met QBICLE_DATALEK_AANKONDIGING=uit; de verwachte maand staat in
 * QBICLE_DATALEK_VERWACHT (standaard "medio februari 2027").
 */
export function datalekAankondiging(env: NodeJS.ProcessEnv = process.env): { verwacht: string } | null {
  if (datalekStand(env) === 'aan') return null;
  if ((env.QBICLE_DATALEK_AANKONDIGING ?? '').trim().toLowerCase() === 'uit') return null;
  const verwacht = (env.QBICLE_DATALEK_VERWACHT ?? '').trim().slice(0, 40) || 'medio februari 2027';
  return { verwacht };
}

/** Mag deze organisatie de datalekcheck zien? Aan: ja. Test: alleen met een bevestigd testdomein. */
export async function datalekZichtbaar(q: Queryable, organizationId: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const stand = datalekStand(env);
  if (stand === 'aan') return true;
  if (stand === 'uit') return false;
  const test = datalekTestdomeinen(env);
  if (!test.length) return false;
  const r = await one<{ ok: boolean }>(
    q,
    `SELECT EXISTS (SELECT 1 FROM domain d WHERE d.organization_id = $1 AND ${DATALEK_BEWIJS_SQL} AND d.name = ANY($2::text[])) AS ok`,
    [organizationId, test],
  );
  return Boolean(r?.ok);
}

/** De drie stappen tot livegang, voor de cockpit en de testmodus. Een stap is pas klaar als hij aantoonbaar gezet is. */
export interface DatalekLancering {
  stand: DatalekStand;
  stappen: { titel: string; uitleg: string; klaar: boolean }[];
}
export function datalekLancering(env: NodeJS.ProcessEnv = process.env): DatalekLancering {
  const stand = datalekStand(env);
  return {
    stand,
    stappen: [
      {
        titel: 'HIBP Pro-abonnement afnemen',
        uitleg: 'Pas na akkoord van Erik (prijs voor ons aantal domeinen). Daarna de sleutel als QBICLE_HIBP_API_KEY in de secrets.',
        klaar: Boolean(env.QBICLE_HIBP_API_KEY?.trim()),
      },
      {
        titel: 'Akkoord van de jurist',
        uitleg: 'Op de 7 vragen in docs/datalekcheck.md. Daarna QBICLE_DATALEK_JURIST=akkoord zetten.',
        klaar: (env.QBICLE_DATALEK_JURIST ?? '').trim().toLowerCase() === 'akkoord',
      },
      { titel: 'Vlag aanzetten voor klanten', uitleg: 'QBICLE_DATALEK=aan. Tot die tijd: uit, of test voor eigen domeinen.', klaar: stand === 'aan' },
    ],
  };
}

/** Eén treffer zoals de bron hem geeft, al vertaald naar gewone taal. */
export interface BronTreffer {
  alias: string;
  lek: string;
  titel: string;
  datum: string | null;
  gegevens: string[];
}

export type BronAntwoord = { status: 'ok'; treffers: BronTreffer[] } | { status: 'niet_toegestaan'; reden: string } | { status: 'mislukt'; reden: string };

export interface DatalekBron {
  /** Korte naam voor opslag en bronvermelding, bijv. 'hibp'. */
  naam: string;
  /** Bronvermelding onder het overzicht (verplicht bij HIBP, CC BY 4.0). */
  vermelding: { tekst: string; url: string };
  zoekDomein(domein: string): Promise<BronAntwoord>;
  /** Lekken van één bevestigd los adres (HIBP breachedaccount). Treffers hebben alias = het deel vóór de @. */
  zoekAdres?(adres: string): Promise<BronAntwoord>;
  /**
   * Eigen domeinverificatie van de bron (HIBP Pro: elk klantdomein apart). Zonder deze methodes is er geen
   * aparte verificatie nodig (testbron). Alleen de openbare TXT-waarde komt terug.
   */
  vraagVerificatieAan?(domein: string): Promise<{ status: 'ok'; txt: string } | { status: 'al_geverifieerd' } | { status: 'mislukt'; reden: string }>;
  controleerVerificatie?(domein: string): Promise<{ status: 'ok' } | { status: 'nog_niet' | 'mislukt'; reden: string }>;
}

/** Soorten gegevens (Engelse namen bij HIBP) in gewone taal. Onbekend = 'overige gegevens'. */
const GEGEVENS: Record<string, string> = {
  'Email addresses': 'e-mailadres',
  Passwords: 'wachtwoorden',
  'Password hints': 'wachtwoordhints',
  'Security questions and answers': 'beveiligingsvragen',
  Usernames: 'gebruikersnamen',
  Names: 'namen',
  'Phone numbers': 'telefoonnummers',
  'Physical addresses': 'adressen',
  'Dates of birth': 'geboortedata',
  'IP addresses': 'IP-adressen',
  'Credit cards': 'betaalgegevens',
  'Partial credit card data': 'betaalgegevens',
  'Bank account numbers': 'bankgegevens',
  'Auth tokens': 'inlogsessies',
  'Browser user agent details': 'apparaatgegevens',
  'Device information': 'apparaatgegevens',
};

export function gegevensInGewoneTaal(klassen: readonly string[]): string[] {
  const uit = new Set<string>();
  for (const k of klassen) uit.add(GEGEVENS[k] ?? 'overige gegevens');
  // Wachtwoorden eerst: daar hangt de actie aan.
  return [...uit].sort((a, b) => (a === 'wachtwoorden' ? -1 : b === 'wachtwoorden' ? 1 : a.localeCompare(b, 'nl')));
}

/** Zitten er inloggegevens in? Dan is de actie: wachtwoord wijzigen en tweestapsverificatie aan. */
export function bevatInlog(gegevens: readonly string[]): boolean {
  return gegevens.some((g) => g === 'wachtwoorden' || g === 'inlogsessies' || g === 'wachtwoordhints' || g === 'beveiligingsvragen');
}

interface HibpLek {
  Name: string;
  Title: string;
  BreachDate?: string;
  DataClasses?: string[];
  IsSensitive?: boolean;
  IsFabricated?: boolean;
  IsSpamList?: boolean;
  IsRetired?: boolean;
}

/**
 * Have I Been Pwned, domeinzoeken (API v3). Vereist een betaald abonnement dat zoeken voor
 * klanten toestaat, en elk klantdomein moet ook bij HIBP geverifieerd zijn. Zonder dat geeft
 * HIBP 403: dat tonen we als "nog niet gekoppeld", niet als "geen lekken".
 *   GET /api/v3/breacheddomain/{domein}   header hibp-api-key   -> { alias: [lekNaam, ...] }
 *   GET /api/v3/breaches                   (openbaar)          -> lijst lekken met details
 */
export class HibpBron implements DatalekBron {
  readonly naam = 'hibp';
  vermelding = { tekst: 'Have I Been Pwned', url: 'https://haveibeenpwned.com' };
  readonly #sleutel: string;
  readonly #fetch: typeof fetch;
  #catalogus: { at: number; lekken: Map<string, HibpLek> } | null = null;

  constructor(opts: { apiKey: string; fetch?: typeof fetch; userAgent?: string }) {
    if (!opts.apiKey?.trim()) throw new Error('QBICLE_HIBP_API_KEY ontbreekt.');
    this.#sleutel = opts.apiKey.trim();
    this.#fetch = opts.fetch ?? fetch;
  }

  toJSON(): Record<string, unknown> {
    return { bron: this.naam };
  }

  async #catalogusOphalen(): Promise<Map<string, HibpLek>> {
    if (this.#catalogus && Date.now() - this.#catalogus.at < 24 * 3600_000) return this.#catalogus.lekken;
    const res = await this.#fetch('https://haveibeenpwned.com/api/v3/breaches', {
      headers: { 'user-agent': 'Qbicle-datalekcheck', accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`lijst met lekken: HTTP ${res.status}`);
    const lijst = (await res.json()) as HibpLek[];
    const lekken = new Map(lijst.map((l) => [l.Name, l]));
    this.#catalogus = { at: Date.now(), lekken };
    return lekken;
  }

  async zoekDomein(domein: string): Promise<BronAntwoord> {
    let res: Response;
    try {
      res = await this.#fetch(`https://haveibeenpwned.com/api/v3/breacheddomain/${encodeURIComponent(domein)}`, {
        headers: { 'hibp-api-key': this.#sleutel, 'user-agent': 'Qbicle-datalekcheck', accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      return { status: 'mislukt', reden: `bron niet bereikbaar: ${(err as Error).name}` };
    }
    if (res.status === 404) return { status: 'ok', treffers: [] };
    if (res.status === 401 || res.status === 403) return { status: 'niet_toegestaan', reden: `HTTP ${res.status}: domein niet geverifieerd bij de bron of abonnement staat het niet toe` };
    if (!res.ok) return { status: 'mislukt', reden: `HTTP ${res.status}` };
    let perAlias: Record<string, string[]>;
    try {
      perAlias = (await res.json()) as Record<string, string[]>;
    } catch {
      return { status: 'mislukt', reden: 'antwoord onleesbaar' };
    }
    let catalogus: Map<string, HibpLek>;
    try {
      catalogus = await this.#catalogusOphalen();
    } catch (err) {
      return { status: 'mislukt', reden: (err as Error).message };
    }
    return { status: 'ok', treffers: vertaalHibp(perAlias, catalogus) };
  }

  zoekAdres(adres: string): Promise<BronAntwoord> {
    return hibpZoekAdres(this.#fetch, this.#sleutel, adres);
  }

  async #post(pad: string, body: unknown): Promise<{ status: number; json: unknown }> {
    const res = await this.#fetch(`https://haveibeenpwned.com/api/v3/domainVerification/${pad}`, {
      method: 'POST',
      headers: { 'hibp-api-key': this.#sleutel, 'user-agent': 'Qbicle-datalekcheck', accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* leeg of geen JSON */
    }
    return { status: res.status, json };
  }

  async vraagVerificatieAan(domein: string): Promise<{ status: 'ok'; txt: string } | { status: 'al_geverifieerd' } | { status: 'mislukt'; reden: string }> {
    try {
      const r = await this.#post('generateDnsToken', { DomainName: domein });
      const msg = String((r.json as { message?: string } | null)?.message ?? '');
      if (r.status === 400 && /already been verified/i.test(msg)) return { status: 'al_geverifieerd' };
      const txt = (r.json as { txtRecordValue?: string } | null)?.txtRecordValue;
      if (r.status === 200 && typeof txt === 'string' && /^hibp-verify=[A-Za-z0-9_-]{1,200}$/.test(txt)) return { status: 'ok', txt };
      return { status: 'mislukt', reden: `HTTP ${r.status}${msg ? `: ${msg.slice(0, 200)}` : ''}` };
    } catch (err) {
      return { status: 'mislukt', reden: `bron niet bereikbaar: ${(err as Error).name}` };
    }
  }

  async controleerVerificatie(domein: string): Promise<{ status: 'ok' } | { status: 'nog_niet' | 'mislukt'; reden: string }> {
    try {
      const r = await this.#post('verifyDnsToken', { DomainName: domein });
      const msg = String((r.json as { message?: string } | null)?.message ?? '');
      if (r.status === 200 || (r.status === 400 && /already been verified/i.test(msg))) return { status: 'ok' };
      if (r.status === 400 || r.status === 404) return { status: 'nog_niet', reden: msg.slice(0, 200) || `HTTP ${r.status}` };
      return { status: 'mislukt', reden: `HTTP ${r.status}` };
    } catch (err) {
      return { status: 'mislukt', reden: `bron niet bereikbaar: ${(err as Error).name}` };
    }
  }
}

/** Zoekt één adres op (GET /breachedaccount/{adres}?truncateResponse=false). Gevoelige lekken geeft HIBP hier niet. */
export async function hibpZoekAdres(f: typeof fetch, sleutel: string, adres: string): Promise<BronAntwoord> {
  let res: Response;
  try {
    res = await f(`https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(adres)}?truncateResponse=false`, {
      headers: { 'hibp-api-key': sleutel, 'user-agent': 'Qbicle-datalekcheck', accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    return { status: 'mislukt', reden: `bron niet bereikbaar: ${(err as Error).name}` };
  }
  if (res.status === 404) return { status: 'ok', treffers: [] };
  if (res.status === 401 || res.status === 403) return { status: 'niet_toegestaan', reden: `HTTP ${res.status}` };
  if (!res.ok) return { status: 'mislukt', reden: `HTTP ${res.status}` };
  let lijst: HibpLek[];
  try {
    lijst = (await res.json()) as HibpLek[];
  } catch {
    return { status: 'mislukt', reden: 'antwoord onleesbaar' };
  }
  const alias = adres.slice(0, adres.lastIndexOf('@'));
  const catalogus = new Map((Array.isArray(lijst) ? lijst : []).map((l) => [l.Name, l]));
  return { status: 'ok', treffers: vertaalHibp({ [alias]: [...catalogus.keys()] }, catalogus) };
}

/** Puur, voor tests: HIBP-antwoord + catalogus naar treffers, zonder gevoelige/verzonnen lekken en spamlijsten. */
export function vertaalHibp(perAlias: Record<string, string[]>, catalogus: Map<string, HibpLek>): BronTreffer[] {
  const uit: BronTreffer[] = [];
  for (const [aliasRuw, namen] of Object.entries(perAlias)) {
    const alias = aliasRuw.trim().toLowerCase();
    if (!alias || alias.length > 200 || alias.includes('@')) continue;
    for (const naam of Array.isArray(namen) ? namen : []) {
      const l = catalogus.get(naam);
      // Onbekend lek: liever niets tonen dan iets wat we niet kunnen uitleggen.
      if (!l || l.IsSensitive || l.IsFabricated || l.IsSpamList) continue;
      uit.push({
        alias,
        lek: l.Name.slice(0, 200),
        titel: (l.Title || l.Name).slice(0, 200),
        datum: /^\d{4}-\d{2}-\d{2}$/.test(l.BreachDate ?? '') ? l.BreachDate! : null,
        gegevens: gegevensInGewoneTaal(l.DataClasses ?? []),
      });
    }
  }
  return uit;
}

/**
 * Testbron met vaste, verzonnen lekken. Voor lokaal, voorbeelddata en screenshots
 * (QBICLE_DATALEK_BRON=test). Nooit in productie.
 */
export class TestDatalekBron implements DatalekBron {
  readonly naam = 'test';
  readonly vermelding = { tekst: 'testbron (verzonnen voorbeelden)', url: 'https://qbicle.nl' };
  constructor(private readonly vast: Record<string, BronTreffer[]> = {}) {}
  async zoekDomein(domein: string): Promise<BronAntwoord> {
    if (this.vast[domein]) return { status: 'ok', treffers: this.vast[domein] };
    return {
      status: 'ok',
      treffers: [
        { alias: 'info', lek: 'VoorbeeldWebwinkel', titel: 'Voorbeeld Webwinkel', datum: '2025-03-14', gegevens: ['wachtwoorden', 'e-mailadres', 'namen'] },
        { alias: 'info', lek: 'VoorbeeldForum', titel: 'Voorbeeld Forum', datum: '2023-08-02', gegevens: ['e-mailadres', 'gebruikersnamen'] },
        { alias: 'boekhouding', lek: 'VoorbeeldWebwinkel', titel: 'Voorbeeld Webwinkel', datum: '2025-03-14', gegevens: ['wachtwoorden', 'e-mailadres', 'namen'] },
      ],
    };
  }
  async zoekAdres(adres: string): Promise<BronAntwoord> {
    const alias = adres.slice(0, adres.lastIndexOf('@'));
    return { status: 'ok', treffers: [{ alias, lek: 'VoorbeeldWebwinkel', titel: 'Voorbeeld Webwinkel', datum: '2025-03-14', gegevens: ['wachtwoorden', 'e-mailadres', 'namen'] }] };
  }
}

/**
 * Nagemaakte HIBP: dezelfde antwoorden als de echte API (verzonnen lekken), zodat de hele HibpBron-code
 * (vertalen, filteren van gevoelige lekken en spamlijsten, 403/404) getest wordt zonder abonnement.
 * Domeinen met "geen-lekken" geven 404, met "niet-geverifieerd" 403.
 */
export const nepHibpFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.endsWith('/api/v3/breaches')) {
    return json([
      { Name: 'NepWebwinkel', Title: 'Nep Webwinkel (test)', BreachDate: '2025-03-14', DataClasses: ['Email addresses', 'Passwords', 'Names', 'Phone numbers'] },
      { Name: 'NepForum', Title: 'Nep Forum (test)', BreachDate: '2023-08-02', DataClasses: ['Email addresses', 'Usernames', 'IP addresses'] },
      { Name: 'NepDating', Title: 'Nep Datingsite (test)', BreachDate: '2024-05-01', DataClasses: ['Email addresses', 'Passwords'], IsSensitive: true },
      { Name: 'NepSpam', Title: 'Nep Spamlijst (test)', BreachDate: '2022-01-01', DataClasses: ['Email addresses'], IsSpamList: true },
    ]);
  }
  if (url.includes('/domainVerification/')) {
    const domein = String((JSON.parse(String(init?.body ?? '{}')) as { DomainName?: string }).DomainName ?? '');
    if (url.endsWith('/generateDnsToken')) {
      if (domein.includes('al-bij-bron')) return json({ message: 'Domain has already been verified.' }, 400);
      return json({ txtRecordValue: 'hibp-verify=dweb_nep' + domein.replace(/[^a-z0-9]/g, '') });
    }
    if (domein.includes('niet-geverifieerd')) return json({ message: 'No hibp-verify TXT records were found on the domain.' }, 400);
    return new Response(null, { status: 200 });
  }
  const acc = /\/api\/v3\/breachedaccount\/([^/?]+)/.exec(url);
  if (acc) {
    const adres = decodeURIComponent(acc[1]!);
    if (adres.startsWith('schoon')) return new Response(null, { status: 404 });
    return json([
      { Name: 'NepWebwinkel', Title: 'Nep Webwinkel (test)', BreachDate: '2025-03-14', DataClasses: ['Email addresses', 'Passwords', 'Names', 'Phone numbers'] },
      { Name: 'NepSpam', Title: 'Nep Spamlijst (test)', BreachDate: '2022-01-01', DataClasses: ['Email addresses'], IsSpamList: true },
    ]);
  }
  const m = /\/api\/v3\/breacheddomain\/([^/?]+)/.exec(url);
  if (!m) return json({ error: 'onbekend' }, 404);
  const domein = decodeURIComponent(m[1]!);
  if (domein.includes('niet-geverifieerd')) return json({ statusCode: 403 }, 403);
  if (domein.includes('geen-lekken')) return new Response(null, { status: 404 });
  return json({ info: ['NepWebwinkel', 'NepForum', 'NepSpam'], boekhouding: ['NepWebwinkel'], jan: ['NepDating'] });
};

/**
 * Kiest de bron uit de omgeving. Vlag uit: geen bron (dan gebeurt er niets).
 * QBICLE_DATALEK_BRON: hibp (standaard, echte sleutel nodig), nep-hibp (nagemaakte HIBP) of test (vaste verzonnen lekken).
 * Nagemaakte bronnen weigeren in productie.
 */
export function datalekBronFromEnv(env: NodeJS.ProcessEnv = process.env): DatalekBron | null {
  if (datalekStand(env) === 'uit') return null;
  const soort = (env.QBICLE_DATALEK_BRON ?? 'hibp').trim().toLowerCase();
  if (soort === 'test' || soort === 'nep-hibp') {
    if (env.NODE_ENV === 'production') throw new Error(`QBICLE_DATALEK_BRON=${soort} mag niet in productie.`);
    if (soort === 'test') return new TestDatalekBron();
    const b = new HibpBron({ apiKey: 'nep-sleutel', fetch: nepHibpFetch });
    return Object.assign(b, { vermelding: { tekst: 'nagemaakte Have I Been Pwned (test, verzonnen lekken)', url: 'https://haveibeenpwned.com' } });
  }
  const key = env.QBICLE_HIBP_API_KEY?.trim();
  return key ? new HibpBron({ apiKey: key }) : null;
}

export interface ControleUitkomst {
  status: 'ok' | 'mislukt' | 'niet_toegestaan' | 'onbevestigd';
  nieuw: number;
  totaal: number;
}

/**
 * Controleert één domein. Alleen als het domein op dit moment bevestigd is; anders vragen
 * we de bron niets. Treffers die niet meer terugkomen laten we staan (een lek verdwijnt niet).
 */
export async function controleerDatalekken(
  pool: pg.Pool,
  bron: DatalekBron,
  domainId: string,
  now = new Date(),
  dns?: Pick<Platform, 'dns'>,
  /** Waarom nu (datalek-planning.ts): komt in het log dat het maandbudget bewaakt. */
  reden: 'eerste' | 'nieuw_lek' | 'ritme' | 'op_verzoek' = 'eerste',
): Promise<ControleUitkomst> {
  const d = await one<{ name: string; organization_id: string; token: string; bewijs: boolean }>(
    pool,
    `SELECT d.name, d.organization_id, d.verification_token AS token, ${DATALEK_BEWIJS_SQL} AS bewijs FROM domain d WHERE d.id = $1`,
    [domainId],
  );
  if (!d) throw new PlatformError('niet_gevonden', 'Domein niet gevonden.');
  if (!d.bewijs) return { status: 'onbevestigd', nieuw: 0, totaal: 0 };
  // Vlak voor de vraag aan de bron nog één keer live kijken of het TXT-record er staat (de worker geeft DNS mee).
  if (dns && !(await txtRecordPresent(dns, d.name, d.token).catch(() => false))) return { status: 'onbevestigd', nieuw: 0, totaal: 0 };
  const antwoord = await bron.zoekDomein(d.name);
  return withTransaction(pool, async (q) => {
    // Elke vraag aan de bron telt mee voor het maandbudget (ook als hij mislukte); een openstaande aanvraag is daarmee gedaan.
    await q.query('INSERT INTO datalek_zoekopdracht (domain_id, organization_id, at, reden) VALUES ($1, $2, $3, $4)', [domainId, d.organization_id, now, reden]);
    await q.query('DELETE FROM datalek_aanvraag WHERE domain_id = $1 AND aangevraagd_at <= $2', [domainId, now]);
    await q.query(
      `INSERT INTO datalek_controle (domain_id, organization_id, bron, gecontroleerd_at, status, fout) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (domain_id) DO UPDATE SET bron = EXCLUDED.bron, gecontroleerd_at = EXCLUDED.gecontroleerd_at, status = EXCLUDED.status, fout = EXCLUDED.fout`,
      [domainId, d.organization_id, bron.naam, now, antwoord.status, antwoord.status === 'ok' ? null : antwoord.reden.slice(0, 500)],
    );
    if (antwoord.status !== 'ok') return { status: antwoord.status, nieuw: 0, totaal: 0 };
    let nieuw = 0;
    for (const t of antwoord.treffers) {
      const r = await one<{ nieuw: boolean }>(
        q,
        `INSERT INTO datalek_treffer (organization_id, domain_id, alias, lek, lek_titel, lek_datum, gegevens, eerst_gezien, laatst_gezien)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         ON CONFLICT (domain_id, alias, lek) DO UPDATE SET laatst_gezien = EXCLUDED.laatst_gezien, lek_titel = EXCLUDED.lek_titel, gegevens = EXCLUDED.gegevens
         RETURNING (xmax = 0) AS nieuw`,
        [d.organization_id, domainId, t.alias, t.lek, t.titel, t.datum, t.gegevens, now],
      );
      if (r?.nieuw) nieuw++;
    }
    return { status: 'ok', nieuw, totaal: antwoord.treffers.length };
  });
}

export interface DatalekAdres {
  adres: string;
  domein: string;
  lekken: { titel: string; datum: string | null; gegevens: string[] }[];
  /** Inloggegevens gelekt: wachtwoord wijzigen en tweestapsverificatie aan. */
  inlog: boolean;
  eerstGezien: Date;
  afgehandeld: Date | null;
}

export interface DatalekOverzicht {
  aan: boolean;
  /** 'test' = alleen voor testdomeinen, nog niet voor klanten. */
  stand: DatalekStand;
  bron: { tekst: string; url: string } | null;
  /** Het ene getal: adressen in een lek die nog niet afgehandeld zijn. */
  open: number;
  /** Leeg als het pakket geen details heeft (Qbicle Start: alleen het aantal); zie grens. */
  adressen: DatalekAdres[];
  /** Gezet als welke adressen het zijn niet in het pakket zit: zin en upgradeknop. */
  grens: Pakketgrens | null;
  domeinen: { naam: string; bevestigd: boolean; controle: { status: string; at: Date } | null }[];
}

export async function getDatalekken(p: Platform, userId: string, organizationId: string, bron: DatalekBron | null = null, env: NodeJS.ProcessEnv = process.env): Promise<DatalekOverzicht> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const domeinen = await many<{ naam: string; bevestigd: boolean; status: string | null; at: Date | null }>(
    p.pool,
    `SELECT d.name::text AS naam, ${DATALEK_BEWIJS_SQL} AS bevestigd, c.status, c.gecontroleerd_at AS at
       FROM domain d LEFT JOIN datalek_controle c ON c.domain_id = d.id
      WHERE d.organization_id = $1 ORDER BY d.name`,
    [organizationId],
  );
  const rijen = await many<{ alias: string; domein: string; lek_titel: string; lek_datum: string | null; gegevens: string[]; eerst_gezien: Date; afgehandeld_at: Date | null }>(
    p.pool,
    `SELECT t.alias, d.name::text AS domein, t.lek_titel, to_char(t.lek_datum, 'YYYY-MM-DD') AS lek_datum, t.gegevens, t.eerst_gezien, t.afgehandeld_at
       FROM datalek_treffer t JOIN domain d ON d.id = t.domain_id
      -- Alleen domeinen met een geldig TXT-record: vervalt het bewijs, dan tonen we ook niets meer.
      WHERE t.organization_id = $1 AND ${DATALEK_BEWIJS_SQL}
      ORDER BY t.lek_datum DESC NULLS LAST, t.alias`,
    [organizationId],
  );
  const perAdres = new Map<string, DatalekAdres>();
  for (const r of rijen) {
    const adres = `${r.alias}@${r.domein}`;
    const a = perAdres.get(adres) ?? { adres, domein: r.domein, lekken: [], inlog: false, eerstGezien: r.eerst_gezien, afgehandeld: r.afgehandeld_at };
    a.lekken.push({ titel: r.lek_titel, datum: r.lek_datum, gegevens: r.gegevens });
    a.inlog ||= bevatInlog(r.gegevens);
    if (r.eerst_gezien < a.eerstGezien) a.eerstGezien = r.eerst_gezien;
    // Een adres is pas afgehandeld als alle lekken afgehandeld zijn.
    a.afgehandeld = a.afgehandeld && r.afgehandeld_at ? (r.afgehandeld_at > a.afgehandeld ? r.afgehandeld_at : a.afgehandeld) : null;
    perAdres.set(adres, a);
  }
  const adressen = [...perAdres.values()].sort(
    (x, y) => Number(Boolean(x.afgehandeld)) - Number(Boolean(y.afgehandeld)) || Number(y.inlog) - Number(x.inlog) || x.adres.localeCompare(y.adres),
  );
  // Qbicle Start (Erik 1-12-2026): wel het getal, niet welke adressen het zijn.
  const grens = await pakketgrens(p, organizationId, 'datalekDetails');
  return {
    aan: datalekAan(env),
    stand: datalekStand(env),
    bron: bron?.vermelding ?? null,
    open: adressen.filter((a) => !a.afgehandeld).length,
    adressen: grens ? [] : adressen,
    grens,
    domeinen: domeinen.map((d) => ({ naam: d.naam, bevestigd: d.bevestigd, controle: d.status && d.at ? { status: d.status, at: d.at } : null })),
  };
}

/** "Gedaan": de medewerker heeft het wachtwoord gewijzigd (en tweestapsverificatie aangezet). */
export async function handelDatalekAf(p: Platform, actor: Actor & { userId: string }, organizationId: string, adres: string): Promise<{ ok: true }> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  await eisFunctie(p, organizationId, 'datalekDetails');
  const m = /^([^@\s]{1,200})@([^@\s]{1,253})$/.exec(adres.trim().toLowerCase());
  if (!m) throw new PlatformError('ongeldige_invoer', 'Onbekend adres.');
  const r = await p.pool.query(
    `UPDATE datalek_treffer t SET afgehandeld_at = now(), afgehandeld_door = $4
       FROM domain d WHERE d.id = t.domain_id AND t.organization_id = $1 AND t.alias = $2 AND d.name = $3 AND t.afgehandeld_at IS NULL`,
    [organizationId, m[1], m[2], actor.userId],
  );
  if (!r.rowCount) throw new PlatformError('niet_gevonden', 'Dit adres staat niet (meer) open.');
  // Geen adres in het audit-log: alleen dat het gebeurde.
  await audit(p.pool, actor, { organizationId, action: 'datalek.afgehandeld', subject: m[2] });
  return { ok: true };
}

/** Voor de weekmail: open adressen in een lek die sinds `sinds` voor het eerst gezien zijn. */
export async function nieuweDatalekken(q: Queryable, organizationId: string, sinds: Date): Promise<{ adressen: number; inlog: boolean }> {
  const r = await one<{ adressen: number; inlog: boolean }>(
    q,
    `SELECT count(DISTINCT (t.domain_id, t.alias))::int AS adressen,
            COALESCE(bool_or(t.gegevens && ARRAY['wachtwoorden', 'inlogsessies', 'wachtwoordhints', 'beveiligingsvragen']::text[]), false) AS inlog
       FROM datalek_treffer t JOIN domain d ON d.id = t.domain_id
      WHERE t.organization_id = $1 AND ${DATALEK_BEWIJS_SQL} AND t.afgehandeld_at IS NULL AND t.eerst_gezien >= $2`,
    [organizationId, sinds],
  );
  return r ?? { adressen: 0, inlog: false };
}

// De planning (welk domein wanneer, binnen het maandbudget) staat in datalek-planning.ts.
