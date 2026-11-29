/**
 * Publieke kwetsbaarhedenteller voor de website: hoeveel kwetsbaarheden er
 * wereldwijd per uur nieuw zijn gepubliceerd, zonder details.
 *
 * Eerlijk over wat het getal betekent: gepubliceerd is niet "bij jou gevonden".
 * Het zegt niets over de systemen van een bezoeker.
 *
 * Bronnen (voorwaarden gelezen op 29-11-2026, zie docs/kwetsbaarhedenteller.md):
 * - NCSC-NL  vulnerabilities.ncsc.nl/csaf/v2/7-days-new.csv: elke nieuw opgenomen CVE
 *            met tijdstempel. CC0, naamsvermelding niet verplicht. Bron voor het totaal.
 * - NVD      CVE API 2.0: CVSS-score per CVE, voor kritiek/hoog. Verplichte vermelding
 *            (NVD_VERMELDING). Ook terugval voor het totaal als NCSC-NL niet antwoordt.
 * - CISA KEV actief misbruikte lekken. CC0. Alleen een datum, dus per dag, niet per uur.
 * - NCSC-NL  beveiligingsadviezen (RSS): nieuwe adviezen (versie 1.00). CC0.
 *
 * Bezoekers praten nooit rechtstreeks met een bron: de server haalt op, bewaart in
 * het geheugen en serveert gecachet. Klantgegevens komen hier niet aan te pas.
 */

export const NVD_VERMELDING = 'This product uses the NVD API but is not endorsed or certified by the NVD.';

export const TELLER_BRONNEN = {
  ncsc: {
    naam: 'NCSC-NL',
    url: 'https://vulnerabilities.ncsc.nl/',
    data: 'https://vulnerabilities.ncsc.nl/csaf/v2/7-days-new.csv',
    rol: 'Aantal nieuw gepubliceerde kwetsbaarheden per uur',
    licentie: 'CC0 (ncsc.nl/copyright)',
  },
  nvd: {
    naam: 'NVD',
    url: 'https://nvd.nist.gov/',
    data: 'https://services.nvd.nist.gov/rest/json/cves/2.0',
    rol: 'Ernst (CVSS-score): kritiek en hoog',
    licentie: 'NVD API Terms of Use, vermelding verplicht',
  },
  kev: {
    naam: 'CISA KEV',
    url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
    data: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
    rol: 'Actief misbruikte kwetsbaarheden, per dag',
    licentie: 'CC0',
  },
  adviezen: {
    naam: 'NCSC-NL beveiligingsadviezen',
    url: 'https://advisories.ncsc.nl/',
    data: 'https://advisories.ncsc.nl/rss/advisories',
    rol: 'Nieuwe Nederlandse beveiligingsadviezen',
    licentie: 'CC0 (ncsc.nl/copyright)',
  },
} as const;

export type TellerBron = keyof typeof TELLER_BRONNEN;

// ---------------------------------------------------------------------------
// Lezen van de bronnen (zuivere functies, getest met echte voorbeelden)
// ---------------------------------------------------------------------------

export interface NieuweCve {
  cve: string;
  tijd: Date;
}

/** NCSC-NL 7-days-new.csv: regels als "2026/cve-2026-138383.json","2026-11-29T16:24:40.131448+00:00". */
export function leesNcscNieuw(csv: string): NieuweCve[] {
  const uit: NieuweCve[] = [];
  const gezien = new Set<string>();
  for (const regel of csv.split(/\r?\n/)) {
    const m = regel.match(/^"?[^",]*?(cve-\d{4}-\d{4,})\.json"?\s*,\s*"?([^",]+)"?/i);
    if (!m) continue;
    const cve = m[1]!.toUpperCase();
    const tijd = new Date(m[2]!.replace(/(\.\d{3})\d+/, '$1'));
    if (Number.isNaN(tijd.getTime()) || gezien.has(cve)) continue;
    gezien.add(cve);
    uit.push({ cve, tijd });
  }
  return uit;
}

export interface NvdCve {
  cve: string;
  gepubliceerd: Date;
  /** Hoogste CVSS-basisscore (v4.0, v3.1 of v3.0), of null als er nog geen is. */
  score: number | null;
}

/** NVD CVE API 2.0. Afgewezen CVE's (Rejected) tellen niet mee. NVD-tijden zijn UTC zonder zone. */
export function leesNvd(doc: unknown): { totaal: number; cves: NvdCve[] } {
  const d = doc as { totalResults?: unknown; vulnerabilities?: unknown[] } | null;
  if (!d || !Array.isArray(d.vulnerabilities)) throw new Error('Geen NVD-antwoord: veld "vulnerabilities" ontbreekt.');
  const cves: NvdCve[] = [];
  for (const raw of d.vulnerabilities) {
    const c = (raw as { cve?: Record<string, unknown> })?.cve;
    if (!c || typeof c.id !== 'string' || typeof c.published !== 'string') continue;
    if (c.vulnStatus === 'Rejected') continue;
    const pub = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(c.published) ? c.published : `${c.published}Z`);
    if (Number.isNaN(pub.getTime())) continue;
    cves.push({ cve: c.id.toUpperCase(), gepubliceerd: pub, score: hoogsteScore(c.metrics) });
  }
  return { totaal: typeof d.totalResults === 'number' ? d.totalResults : cves.length, cves };
}

function hoogsteScore(metrics: unknown): number | null {
  if (!metrics || typeof metrics !== 'object') return null;
  let max: number | null = null;
  for (const sleutel of ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30']) {
    const lijst = (metrics as Record<string, unknown>)[sleutel];
    if (!Array.isArray(lijst)) continue;
    for (const m of lijst) {
      const s = Number((m as { cvssData?: { baseScore?: unknown } })?.cvssData?.baseScore);
      if (Number.isFinite(s) && s >= 0 && s <= 10) max = max === null ? s : Math.max(max, s);
    }
  }
  return max;
}

/** CISA KEV: alleen de datums waarop lekken aan de lijst zijn toegevoegd. */
export function leesKevDatums(doc: unknown): string[] {
  const items = (doc as { vulnerabilities?: unknown[] } | null)?.vulnerabilities;
  if (!Array.isArray(items)) throw new Error('Geen KEV-catalogus: veld "vulnerabilities" ontbreekt.');
  const uit: string[] = [];
  for (const raw of items) {
    const d = (raw as { dateAdded?: unknown })?.dateAdded;
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) uit.push(d.slice(0, 10));
  }
  return uit;
}

/** NCSC-adviezen (RSS): tijdstip van elk nieuw advies. Updates ([1.01] enz.) tellen niet. */
export function leesNcscAdviezen(xml: string): Date[] {
  const uit: Date[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const titel = m[1]!.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
    const datum = m[1]!.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1];
    const versie = titel.match(/\[(\d+\.\d+)\]/)?.[1];
    if (versie && versie !== '1.00') continue;
    const t = datum ? new Date(datum.trim()) : null;
    if (t && !Number.isNaN(t.getTime())) uit.push(t);
  }
  return uit;
}

// ---------------------------------------------------------------------------
// Optellen per uur
// ---------------------------------------------------------------------------

export interface UurTelling {
  start: string;
  totaal: number;
  kritiek: number;
  hoog: number;
  overig: number;
  zonder_score: number;
  nl_advies: number;
  /** Het huidige uur: nog niet vol. */
  lopend: boolean;
}

export interface TellerAntwoord {
  bijgewerkt: string;
  venster_uren: number;
  betekenis: string;
  bron_totaal: 'NCSC-NL' | 'NVD';
  uren: UurTelling[];
  som_24u: { totaal: number; kritiek: number; hoog: number; nl_advies: number };
  actief_misbruikt: { laatste_7_dagen: number; per_dag: { datum: string; aantal: number }[] } | null;
  bronnen: { naam: string; url: string; rol: string; licentie: string; bijgewerkt: string | null; beschikbaar: boolean }[];
  vermelding: string;
}

export interface TellerInvoer {
  ncsc: NieuweCve[] | null;
  nvd: NvdCve[] | null;
  kev: string[] | null;
  adviezen: Date[] | null;
  opgehaald: Partial<Record<TellerBron, Date>>;
}

export const BETEKENIS =
  'Aantal kwetsbaarheden (CVE\'s) dat wereldwijd per uur nieuw is gepubliceerd. Dat zegt niets over jouw systemen: ' +
  'het is geen telling van lekken bij jou of bij Qbicle-klanten. Kritiek en hoog zijn een ondergrens, want veel ' +
  'kwetsbaarheden krijgen pas later een score.';

const UUR = 3600_000;

export function telPerUur(invoer: TellerInvoer, nu: Date, vensterUren = 48): TellerAntwoord {
  const huidigUur = Math.floor(nu.getTime() / UUR) * UUR;
  const eerste = huidigUur - (vensterUren - 1) * UUR;
  const uren: UurTelling[] = Array.from({ length: vensterUren }, (_, i) => ({
    start: new Date(eerste + i * UUR).toISOString(),
    totaal: 0,
    kritiek: 0,
    hoog: 0,
    overig: 0,
    zonder_score: 0,
    nl_advies: 0,
    lopend: i === vensterUren - 1,
  }));
  const vak = (t: Date) => {
    const i = Math.floor((t.getTime() - eerste) / UUR);
    return t.getTime() <= nu.getTime() && i >= 0 && i < vensterUren ? uren[i]! : null;
  };

  const scores = new Map<string, number | null>();
  for (const c of invoer.nvd ?? []) scores.set(c.cve, c.score);

  // Totaal uit één bron (nooit opgeteld over bronnen heen), ontdubbeld op CVE-nummer.
  const bronTotaal: 'NCSC-NL' | 'NVD' = invoer.ncsc ? 'NCSC-NL' : 'NVD';
  const nieuw: NieuweCve[] = invoer.ncsc ?? (invoer.nvd ?? []).map((c) => ({ cve: c.cve, tijd: c.gepubliceerd }));
  const geteld = new Set<string>();
  for (const n of nieuw) {
    const u = vak(n.tijd);
    if (!u || geteld.has(n.cve)) continue;
    geteld.add(n.cve);
    u.totaal++;
    const s = scores.get(n.cve);
    if (s === undefined || s === null) u.zonder_score++;
    else if (s >= 9) u.kritiek++;
    else if (s >= 7) u.hoog++;
    else u.overig++;
  }
  for (const t of invoer.adviezen ?? []) {
    const u = vak(t);
    if (u) u.nl_advies++;
  }

  const laatste24 = uren.slice(-24);
  const som = (k: 'totaal' | 'kritiek' | 'hoog' | 'nl_advies') => laatste24.reduce((n, u) => n + u[k], 0);

  let actief: TellerAntwoord['actief_misbruikt'] = null;
  if (invoer.kev) {
    const perDag: { datum: string; aantal: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const datum = new Date(huidigUur - i * 24 * UUR).toISOString().slice(0, 10);
      perDag.push({ datum, aantal: invoer.kev.filter((d) => d === datum).length });
    }
    actief = { laatste_7_dagen: perDag.reduce((n, d) => n + d.aantal, 0), per_dag: perDag };
  }

  const beschikbaar: Record<TellerBron, boolean> = {
    ncsc: invoer.ncsc !== null,
    nvd: invoer.nvd !== null,
    kev: invoer.kev !== null,
    adviezen: invoer.adviezen !== null,
  };
  const bronnen = (Object.keys(TELLER_BRONNEN) as TellerBron[]).map((k) => ({
    naam: TELLER_BRONNEN[k].naam,
    url: TELLER_BRONNEN[k].url,
    rol: TELLER_BRONNEN[k].rol,
    licentie: TELLER_BRONNEN[k].licentie,
    bijgewerkt: invoer.opgehaald[k]?.toISOString() ?? null,
    beschikbaar: beschikbaar[k],
  }));

  return {
    bijgewerkt: nu.toISOString(),
    venster_uren: vensterUren,
    betekenis: BETEKENIS,
    bron_totaal: bronTotaal,
    uren,
    som_24u: { totaal: som('totaal'), kritiek: som('kritiek'), hoog: som('hoog'), nl_advies: som('nl_advies') },
    actief_misbruikt: actief,
    bronnen,
    vermelding: NVD_VERMELDING,
  };
}

// ---------------------------------------------------------------------------
// Ophalen met cache
// ---------------------------------------------------------------------------

export type Ophaler = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface TellerOpties {
  fetch?: Ophaler;
  nvdApiKey?: string;
  /** Wachten tussen NVD-pagina's (zonder sleutel max. 5 verzoeken per 30 seconden). */
  wacht?: (ms: number) => Promise<void>;
  klok?: () => Date;
  log?: (bericht: string) => void;
}

/** Hoe lang een bron vers blijft, en hoe lang een oude stand nog getoond mag worden. */
const VERS_MS: Record<TellerBron, number> = { ncsc: 10 * 60_000, nvd: 15 * 60_000, kev: 60 * 60_000, adviezen: 30 * 60_000 };
const HOOGSTENS_OUD_MS = 6 * UUR;
const MAX_BYTES = 30 * 1024 * 1024;
const USER_AGENT = 'Qbicle-kwetsbaarhedenteller/0.1';

interface Stand<T> {
  data: T;
  opgehaald: Date;
}

/**
 * Houdt de bronnen in het geheugen bij. Een verzoek krijgt altijd direct de laatste
 * stand; is die verouderd, dan wordt op de achtergrond bijgewerkt (één tegelijk).
 * Alleen bij de allereerste aanvraag wachten we op de bronnen.
 */
export class KwetsbaarhedenTeller {
  private stand: { ncsc?: Stand<NieuweCve[]>; nvd?: Stand<NvdCve[]>; kev?: Stand<string[]>; adviezen?: Stand<Date[]> } = {};
  private bezig: Promise<void> | null = null;
  private laatsteAntwoord: { minuut: number; antwoord: TellerAntwoord } | null = null;
  private readonly fetch: Ophaler;
  private readonly wacht: (ms: number) => Promise<void>;
  private readonly klok: () => Date;

  constructor(private readonly opties: TellerOpties = {}) {
    this.fetch = opties.fetch ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(25_000) }));
    this.wacht = opties.wacht ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.klok = opties.klok ?? (() => new Date());
  }

  async antwoord(): Promise<TellerAntwoord | null> {
    const nu = this.klok();
    if (this.verouderd(nu)) {
      const ronde = this.werkBij();
      // Nog niets in huis: wacht op de eerste ronde. Anders direct de oude stand.
      if (!this.stand.ncsc && !this.stand.nvd) await ronde;
    }
    const geldig = <T>(s?: Stand<T>) => (s && nu.getTime() - s.opgehaald.getTime() <= HOOGSTENS_OUD_MS ? s : undefined);
    const ncsc = geldig(this.stand.ncsc);
    const nvd = geldig(this.stand.nvd);
    if (!ncsc && !nvd) return null;
    const minuut = Math.floor(nu.getTime() / 60_000);
    if (this.laatsteAntwoord?.minuut === minuut) return this.laatsteAntwoord.antwoord;
    const kev = geldig(this.stand.kev);
    const adviezen = geldig(this.stand.adviezen);
    const antwoord = telPerUur(
      {
        ncsc: ncsc?.data ?? null,
        nvd: nvd?.data ?? null,
        kev: kev?.data ?? null,
        adviezen: adviezen?.data ?? null,
        opgehaald: { ncsc: ncsc?.opgehaald, nvd: nvd?.opgehaald, kev: kev?.opgehaald, adviezen: adviezen?.opgehaald },
      },
      nu,
    );
    this.laatsteAntwoord = { minuut, antwoord };
    return antwoord;
  }

  private verouderd(nu: Date): boolean {
    return (Object.keys(VERS_MS) as TellerBron[]).some((k) => {
      const s = this.stand[k];
      return !s || nu.getTime() - s.opgehaald.getTime() > VERS_MS[k];
    });
  }

  /** Werkt verouderde bronnen bij. Eén ronde tegelijk; een mislukte bron houdt zijn oude stand. */
  werkBij(): Promise<void> {
    if (this.bezig) return this.bezig;
    this.bezig = (async () => {
      const nu = this.klok();
      const nodig = (k: TellerBron) => {
        const s = this.stand[k];
        return !s || nu.getTime() - s.opgehaald.getTime() > VERS_MS[k];
      };
      const taken: Promise<void>[] = [];
      if (nodig('ncsc')) taken.push(this.probeer('ncsc', async () => leesNcscNieuw(await this.haal(TELLER_BRONNEN.ncsc.data))));
      if (nodig('nvd')) taken.push(this.probeer('nvd', () => this.haalNvd(nu)));
      if (nodig('kev')) taken.push(this.probeer('kev', async () => leesKevDatums(JSON.parse(await this.haal(TELLER_BRONNEN.kev.data)))));
      if (nodig('adviezen')) taken.push(this.probeer('adviezen', async () => leesNcscAdviezen(await this.haal(TELLER_BRONNEN.adviezen.data))));
      await Promise.all(taken);
      this.laatsteAntwoord = null;
    })().finally(() => {
      this.bezig = null;
    });
    return this.bezig;
  }

  private async probeer<K extends TellerBron>(k: K, haal: () => Promise<NonNullable<KwetsbaarhedenTeller['stand'][K]>['data']>): Promise<void> {
    try {
      const data = await haal();
      (this.stand as Record<TellerBron, Stand<unknown>>)[k] = { data, opgehaald: this.klok() };
    } catch (err) {
      this.opties.log?.(`Kwetsbaarhedenteller: ${TELLER_BRONNEN[k].naam} ophalen mislukt: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async haal(url: string, headers: Record<string, string> = {}): Promise<string> {
    const res = await this.fetch(url, { headers: { 'user-agent': USER_AGENT, ...headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tekst = await res.text();
    if (tekst.length > MAX_BYTES) throw new Error('antwoord te groot');
    return tekst;
  }

  /** NVD: alle CVE's gepubliceerd in de laatste 72 uur (ruim genoeg om NCSC-tijden te koppelen). */
  private async haalNvd(nu: Date): Promise<NvdCve[]> {
    const start = new Date(nu.getTime() - 72 * UUR).toISOString();
    const eind = nu.toISOString();
    const headers: Record<string, string> = this.opties.nvdApiKey ? { apiKey: this.opties.nvdApiKey } : {};
    const alles: NvdCve[] = [];
    for (let pagina = 0, index = 0; pagina < 5; pagina++) {
      if (pagina > 0) await this.wacht(this.opties.nvdApiKey ? 700 : 6500);
      const url = `${TELLER_BRONNEN.nvd.data}?pubStartDate=${encodeURIComponent(start)}&pubEndDate=${encodeURIComponent(eind)}&resultsPerPage=2000&startIndex=${index}`;
      const { totaal, cves } = leesNvd(JSON.parse(await this.haal(url, headers)));
      alles.push(...cves);
      index += 2000;
      if (index >= totaal) break;
    }
    return alles;
  }
}
