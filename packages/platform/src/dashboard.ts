import { exposureFactor } from '@qbicle/inventory';
import {
  ACTIONS,
  score,
  type Certainty,
  type Finding as ScoreFinding,
  type Contribution,
  type ForWho,
  type LinkedVuln,
  type Owner,
  type Outcome,
  type ScoreResult,
  type Source,
  type Visibility,
  herinneringVoor,
  WEIGHTS,
  metNamen,
  naamLijst,
  BUITEN_SCORE_CHECKS,
  urgentieZonder,
} from '@qbicle/score';
import type { InlogSoort, ToegankelijkheidRapport, VindbaarheidRapport, WebProfiel, WpOverzicht } from '@qbicle/scanner';
import { beoordeelInventaris, inlogOmschrijving, mailAssetDeel, schoonTermijnen, wpInventarisUit, wpVindbaarheidPunten } from '@qbicle/scanner';
import type { Platform } from './context.ts';
import { many, one } from './db.ts';
import { SCAN_INTERVAL_DAYS } from './scanstatus.ts';
import { notFound } from './errors.ts';
import { platformKeuzeUit, websitePlatform, type PlatformKeuze, type WebsitePlatform } from './websiteplatform.ts';
import { authorize, isUuid } from './organizations.ts';
import { dmarcAan, dmarcKaartVanDomein } from './dmarc.ts';
import type { DmarcKaart } from './dmarckaart.ts';
import { ontvangstAan, zoekOntvangstAdres } from './ontvangst.ts';
import { bepaalKritiek, hostVan, scoreContextAan, systeemAdressen, type KritiekReden } from './bedrijfscontext.ts';

/**
 * Het klantdashboard: alles wat de hoofdpagina van een organisatie nodig heeft,
 * in één opvraging. De urgentie rekenen we live uit met het scoremodel over de
 * open bevindingen, zodat een geaccepteerde of opgeloste bevinding direct
 * zichtbaar effect heeft. De trend rekenen we op dezelfde manier terug uit de
 * geschiedenis van bevindingen (eerst gezien, opgelost, geaccepteerd).
 */

/**
 * Niveau van een bevinding of asset. "info" = Ter info: zichtbaar, maar geen
 * aandachtspunt (licht gewicht, of iets dat alleen het platform kan veranderen).
 */
export type Level = 'crit' | 'warn' | 'unk' | 'info' | 'ok';

export type AssetGroupKey = 'domeinen' | 'websites' | 'mail' | 'servers' | 'cloud' | 'netwerk' | 'apparaten';

export const ASSET_GROUPS: { key: AssetGroupKey; label: string; types: string[]; uitleg: string }[] = [
  { key: 'domeinen', label: 'Domeinen', types: ['domein', 'subdomein'], uitleg: 'Je domeinnamen en subdomeinen' },
  { key: 'websites', label: 'Websites en certificaten', types: ['website', 'certificaat'], uitleg: 'Wat bezoekers in de browser zien' },
  { key: 'mail', label: 'E-mail', types: ['mailserver'], uitleg: 'Mailservers en mailinstellingen' },
  { key: 'servers', label: 'Servers en diensten', types: ['host', 'dienst', 'ip-adres', 'ip-blok'], uitleg: 'Systemen die vanaf internet bereikbaar zijn' },
  { key: 'cloud', label: 'Cloud en accounts', types: ['cloudresource', 'account'], uitleg: 'Clouddiensten zoals Microsoft 365' },
  { key: 'netwerk', label: 'Netwerkapparatuur', types: ['netwerkapparaat'], uitleg: 'Routers, firewalls en wifi' },
  { key: 'apparaten', label: 'Apparaten', types: ['apparaat'], uitleg: 'Laptops, printers, camera’s en meer' },
];

const GROUP_OF = new Map(ASSET_GROUPS.flatMap((g) => g.types.map((t) => [t, g.key] as const)));

export const TYPE_LABELS: Record<string, string> = {
  domein: 'Domein',
  subdomein: 'Subdomein',
  host: 'Server',
  mailserver: 'E-mail',
  website: 'Website',
  certificaat: 'Certificaat',
  dienst: 'Dienst',
  apparaat: 'Apparaat',
  netwerkapparaat: 'Netwerkapparaat',
  'ip-adres': 'IP-adres',
  'ip-blok': 'IP-blok',
  account: 'Account',
  cloudresource: 'Clouddienst',
};

export const FOR_WHO_LABELS: Record<ForWho, string> = {
  zelf: 'Kun je zelf',
  'it-partner': 'Voor je IT-partner',
  webbouwer: 'Voor je webbouwer',
  hosting: 'Voor je hostingpartij',
  platform: 'Ligt bij je platform',
};

/** Vanaf dit gewicht (na alle factoren) is een bevinding rood. */
export const CRIT_WEIGHT = 30;
const TREND_WEEKS = 12;
const CHANGE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

export interface DashboardAssetRef {
  id: string;
  label: string;
  /** Onderdeel (tegel "Alles in beeld") van dit asset; gezet bij de acties, voor het filter ?onderdeel= op de pagina Acties. */
  group?: AssetGroupKey;
}

export interface DashboardAction {
  key: string;
  title: string;
  why: string;
  forWho: ForWho;
  weight: number;
  level: Level;
  findingCount: number;
  assets: DashboardAssetRef[];
  /** Gezet als de klant dit via een platform regelt (bijv. certificaat op Wix). */
  platform?: string;
  /** Urgentie als alleen deze actie is opgelost: zo zie je wat hij met het getal doet. */
  urgentieNa?: number;
  /** Gaat over een onderdeel waar het bedrijf op draait (QBICLE_SCORE_CONTEXT): de naam daarvan. */
  kritiek?: string;
}

/** Bevindingen die alleen een platform kan veranderen: geen taak, één regel per platform. */
export interface DashboardPlatform {
  naam: string;
  findingCount: number;
  assets: DashboardAssetRef[];
}

/**
 * Stand van één domein. 'in_orde' alleen als het domein bevestigd én gescand is
 * en er geen acties openstaan: niet gecontroleerd is niet hetzelfde als in orde.
 */
export interface DomeinStand {
  id: string;
  naam: string;
  stand: 'urgent' | 'aandacht' | 'in_orde' | 'niet_gescand' | 'onbevestigd';
  /** Open acties die (ook) over dit domein gaan. */
  acties: number;
  /** De zwaarste actie voor dit domein, of null. */
  belangrijkste: { title: string; level: Level; assetId: string | null } | null;
  lastScanAt: Date | null;
}

export interface DashboardAsset {
  id: string;
  type: string;
  typeLabel: string;
  group: AssetGroupKey;
  label: string;
  level: Level;
  openFindings: number;
  exposure: string;
  lastSeen: Date;
  firstSeen: Date;
  /** Namen die alleen naar deze website doorsturen (bijv. nexpitch.com -> www.nexpitch.com); getoond als één website. */
  ookAls?: string[];
  /** E-mail: de MX-records van deze maildienst (één asset per dienst, niet per record). */
  mx?: { host: string; priority: number | null }[];
  /** Website: op welk platform hij draait (WordPress, Wix ...), uit de laatste scan. */
  platform?: WebsitePlatform;
  /** Inlogpagina op deze website of dit subdomein: "Beheerscherm (phpMyAdmin)". */
  inlog?: { omschrijving: string; soort: string };
  /** Subdomein: waar we het vonden ("certificaatlogboek", "openbare DNS-gegevens" (Shodan) of "vaste lijst"). */
  gevondenVia?: string;
}

/** Alle mailservers (MX-hosts) uit de e-mailassets; oude assets (één per server) tellen met hun naam. */
export function mailHostsVan(assets: Pick<DashboardAsset, 'type' | 'label' | 'mx'>[]): string[] {
  return assets.filter((a) => a.type === 'mailserver').flatMap((a) => (a.mx ? a.mx.map((r) => r.host) : [a.label]));
}

export interface DashboardAssetGroup {
  key: AssetGroupKey;
  label: string;
  uitleg: string;
  count: number;
  withIssues: number;
  level: Level;
}

export interface TrendPoint {
  /** Begin van de dag (UTC) waarop het punt geldt. */
  at: Date;
  urgency: number;
  /** Aantal open acties op dat moment (zelfde rekenwijze als de actielijst). */
  acties: number;
  /** Diezelfde open acties per urgentie, zoals de kerncijfers ze indelen; samen precies `acties`. */
  perNiveau: { crit: number; warn: number; info: number };
  /**
   * Bevindingen sinds het vorige punt: nieuw gezien en opgelost (waarvan urgent). Bij het eerste
   * punt 0: wat daarvoor gebeurde valt buiten het verloop.
   */
  nieuw: number;
  opgelost: number;
  opgelostUrgent: number;
  /**
   * Acties die de klant (of zijn IT-partner) zelf afvinkte en die de controle sinds het vorige punt
   * bevestigde (niet meer gezien, checklist-status "bevestigd"). Alleen dit heet "opgelost met Qbicle".
   */
  bevestigd: number;
  /**
   * Volledige controles sinds het vorige punt (bij het eerste punt: de 7 dagen ervoor), per domein dat
   * toen al bewaakt werd: "volledig" als elk domein een volledige scan had, "deels" als een deel,
   * "geen" als geen enkel. Hercontroles van losse punten tellen niet. Zonder volledige controle is de
   * stand (deels) doorgetrokken, niet gemeten: nooit als "in orde" tonen.
   */
  controle: 'volledig' | 'deels' | 'geen';
  /** Wat er sinds het vorige punt opviel, belangrijkste eerst (hooguit 3). Alleen echte gebeurtenissen. */
  gebeurtenissen: TrendGebeurtenis[];
}

export interface TrendGebeurtenis {
  soort: 'urgent-gevonden' | 'urgent-opgelost' | 'domein';
  /** Korte zin in gewone taal, met de volledige naam van het asset. */
  tekst: string;
}

/** Iets met een einddatum dat je op tijd wilt zien aankomen, zoals een certificaat. */
export interface Vervaldatum {
  soort: 'certificaat';
  asset: DashboardAssetRef;
  /** Dag waarop het verloopt (of verlopen is). */
  op: Date;
}

export interface ChangeItem {
  findingId: string;
  asset: DashboardAssetRef;
  title: string;
  at: Date;
}

export interface Melding {
  level: Level;
  text: string;
  href?: string;
  linkText?: string;
}

export interface ActivityItem {
  at: Date;
  text: string;
  href?: string;
}

export interface NextStep {
  title: string;
  text: string;
  /** Over welke domeinen of assets het gaat (met extensie), als dat niet al in de titel staat. */
  voor?: string;
  /**
   * Alleen bij een actie: welke actie het is, om hoeveel onderdelen het gaat, waarom hij
   * bovenaan staat en hoeveel acties er in totaal open staan. Zo snapt een gebruiker die
   * naar zijn website kijkt waarom er iets over een router bovenaan staat (Erik, 30-11).
   */
  actie?: {
    key: string;
    level: Level;
    nummer: 1;
    totaal: number;
    waarom: string;
    assets: { id: string; label: string; soort: string; exposure: string; domein: string | null }[];
  };
  href: string;
  label: string;
}

/** Wanneer de (volgende) scan komt, in gewone taal op te bouwen in de webapp. */
export interface ScanPlan {
  status: 'geen_domein' | 'niet_bevestigd' | 'bezig' | 'eerste' | 'gepland';
  /** Bij "gepland": vroegste volgende wekelijkse controle (laatste geslaagde scan + 7 dagen). */
  volgende: Date | null;
}


export interface Dashboard {
  /** Er is minstens één asset of scan, dus iets om te laten zien. */
  hasData: boolean;
  urgency: number;
  band: { key: string; label: string };
  bandRaisedByKev: boolean;
  level: Level;
  /** Urgentie op het begin van de vergelijkingsperiode, of null als we toen nog niets wisten. */
  urgencyBefore: number | null;
  coverage: { pct: number; warning: string | null } | null;
  lastScanAt: Date | null;
  /**
   * Uitkomst van de MX-opvraging in de laatste volledige scans: gevonden, zeker
   * geen MX, of onbekend (opvraging mislukt). null = nog geen scan met deze
   * controle (scans van vóór 30-11). Nodig om "geen mailservers" niet te zeggen
   * als we het gewoon niet weten.
   */
  mailMx: 'gevonden' | 'geen' | 'onbekend' | null;
  scanPlan: ScanPlan;
  domains: { total: number; verified: number; namen: string[]; onbevestigd: string[] };
  /** Stand per domein (zwaarste eerst), voor het domeinoverzicht en de samenvatting op het overzicht. */
  perDomein: DomeinStand[];
  counts: {
    assets: number;
    assetsNew: number;
    openFindings: number;
    vastgesteld: number;
    mogelijk: number;
    onbekend: number;
    actions: number;
    actionsZelf: number;
    resolved: number;
    new: number;
  };
  /** Begin van "sinds vorige keer": de periode waarover opgelost en nieuw gaan. */
  since: Date;
  actions: DashboardAction[];
  platforms: DashboardPlatform[];
  groups: DashboardAssetGroup[];
  assets: DashboardAsset[];
  trend: TrendPoint[];
  /** Certificaten met hun einddatum, eerstvolgende eerst (uit de laatste scan). */
  vervaldatums: Vervaldatum[];
  resolved: ChangeItem[];
  added: ChangeItem[];
  meldingen: Melding[];
  activity: ActivityItem[];
  nextStep: NextStep;
}

interface AssetRow {
  id: string;
  type: string;
  value: string;
  visibility: Visibility | null;
  exposure: 'internet' | 'cloud' | 'intern' | 'onbekend';
  managed: 'ja' | 'nee' | 'onbekend';
  status: string;
  domain_id: string | null;
  first_seen: Date;
  last_seen: Date;
  /** Wat de klant zelf zei over bedrijfskritisch (NULL = Qbicle bepaalt het). */
  kritiek?: 'ja' | 'nee' | null;
}

interface FindingRow {
  id: string;
  asset_id: string;
  check_key: string;
  finding_key: string;
  fingerprint: string;
  certainty: Certainty;
  title: string;
  detail: string;
  sources: Source[];
  first_seen: Date;
  last_seen: Date;
  resolved_at: Date | null;
  owner: Owner | null;
  platform: string | null;
  accepted_at: Date | null;
}

interface VulnRow {
  finding_id: string;
  cve_id: string;
  euvd_id: string | null;
  cvss: string | null;
  in_kev: boolean;
  epss: string | null;
  ransomware?: boolean;
}

export function assetLabel(a: { type: string; value: string }): string {
  if (a.type === 'mailserver') {
    const m = mailAssetDeel(a.value);
    if (m) return `E-mail voor ${m.domein} · ${m.naam}`;
  }
  return a.type === 'website' ? a.value.replace(/^https?:\/\//, '').replace(/\/$/, '') : a.value;
}

function mxUit(v: unknown): DashboardAsset['mx'] {
  if (!Array.isArray(v)) return undefined;
  return v
    .filter((r): r is { host: string; priority?: unknown } => typeof r?.host === 'string')
    .map((r) => ({ host: r.host, priority: typeof r.priority === 'number' ? r.priority : null }));
}

function zFor(a: AssetRow): number {
  if (a.visibility) return { primair: 1, subdomein: 0.7, 'alleen-ct': 0.5 }[a.visibility];
  return exposureFactor(a.exposure, a.managed);
}

function vulnsOf(rows: VulnRow[]): LinkedVuln[] {
  return rows.map((v) => ({
    cveId: v.cve_id,
    cvss: v.cvss === null ? undefined : Number(v.cvss),
    inKev: v.in_kev,
    epss: v.epss === null ? undefined : Number(v.epss),
    ...(v.ransomware ? { ransomware: true } : {}),
  }));
}

/** Bronnen van een bevinding: wat de scanner meegaf plus vaste bronnen per kwetsbaarheid. */
export function sourcesFor(stored: Source[], vulns: VulnRow[]): Source[] {
  const out: Source[] = [...stored];
  for (const v of vulns) {
    out.push({ name: `NVD ${v.cve_id}`, url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.cve_id)}` });
    if (v.euvd_id) out.push({ name: `EUVD ${v.euvd_id}`, url: `https://euvd.enisa.europa.eu/vulnerability/${encodeURIComponent(v.euvd_id)}` });
    if (v.in_kev) out.push({ name: 'CISA KEV (wordt actief misbruikt)', url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog' });
  }
  const seen = new Set<string>();
  return out.filter((s) => typeof s?.url === 'string' && /^https:\/\//.test(s.url) && !seen.has(s.url) && Boolean(seen.add(s.url)));
}

function toScoreFinding(f: FindingRow, a: AssetRow, vulns: VulnRow[], kritiek = false): ScoreFinding {
  return {
    key: f.finding_key,
    checkKey: f.check_key,
    asset: { type: a.type as ScoreFinding['asset']['type'], value: a.value, source: 'inventaris', visibility: a.visibility ?? 'primair' },
    certainty: f.certainty,
    title: f.title,
    detail: f.detail,
    fingerprint: f.fingerprint,
    vulns: vulnsOf(vulns),
    z: zFor(a),
    ...(f.owner ? { owner: f.owner } : {}),
    ...(f.platform ? { platform: f.platform } : {}),
    ...(kritiek ? { kritiek: true } : {}),
  };
}

/** Volgorde van acties: urgentie eerst. "Nog niet zeker" (telt niet mee) na "Mag wachten". */
const ACTIE_VOLGORDE: Record<Level, number> = { crit: 0, warn: 1, info: 2, unk: 3, ok: 4 };

function levelFromWeight(weight: number, kev: boolean): Level {
  if (kev || weight >= CRIT_WEIGHT) return 'crit';
  return weight > 0 ? 'warn' : 'unk';
}

/** Niveau van één bevinding uit zijn bijdrage aan de score (zonder herhalingskorting). */
function levelOf(c: Contribution | undefined, kev: boolean): Level {
  if (!c) return 'unk';
  const raw = c.b * c.m * c.z * c.k * c.p * (c.c ?? 1);
  if (kev || raw >= CRIT_WEIGHT) return 'crit';
  if (c.k === 0) return 'unk';
  if (c.p === 0 || c.info || raw === 0) return 'info';
  return 'warn';
}

/** Doelgroep van een actie: de eigenaar van de bevindingen als die gelijk is, anders die uit het model. */
function forWhoOf(owners: Owner[], fallback: ForWho): ForWho {
  const who = owners.map((o) => (o === 'platform' ? 'zelf' : o));
  return who.length > 0 && who.every((o) => o === who[0]) ? who[0]! : fallback;
}

/** Bij één bevinding: telt hij niet mee omdat alleen het platform het kan, dan "platform". */
function ownerLabelOf(c: Contribution): ForWho {
  return c.owner === 'platform' && c.p > 0 ? 'zelf' : c.owner;
}

function worst(levels: Level[]): Level {
  for (const l of ['crit', 'warn', 'unk', 'info'] as const) if (levels.includes(l)) return l;
  return 'ok';
}

function levelForBand(band: string): Level {
  return band === 'direct' || band === 'hoog' ? 'crit' : band === 'aandacht' ? 'warn' : 'ok';
}

interface Loaded {
  assets: AssetRow[];
  findings: FindingRow[];
  vulns: Map<string, VulnRow[]>;
  /** Bedrijfscontext (QBICLE_SCORE_CONTEXT): bedrijfskritische assets en waarom. Leeg als de vlag uit staat. */
  kritiek: Map<string, KritiekReden>;
  context: boolean;
}

async function load(p: Pick<Platform, 'pool'>, organizationId: string, historySince: Date): Promise<Loaded> {
  const assets = await many<AssetRow>(
    p.pool,
    `SELECT id, type, value, visibility, exposure, managed, status, domain_id, first_seen, last_seen, kritiek
       FROM asset WHERE organization_id = $1 ORDER BY first_seen, value`,
    [organizationId],
  );
  const findings = await many<FindingRow>(
    p.pool,
    `SELECT f.id, f.asset_id, f.check_key, f.finding_key, f.fingerprint, f.certainty, f.title, f.detail, f.sources,
            f.first_seen, f.last_seen, f.resolved_at, f.accepted_at, f.owner, f.platform
       FROM finding f JOIN asset a ON a.id = f.asset_id
      WHERE a.organization_id = $1 AND (f.resolved_at IS NULL OR f.resolved_at > $2)
      ORDER BY f.first_seen`,
    [organizationId, historySince],
  );
  const vulnRows = findings.length
    ? await many<VulnRow>(
        p.pool,
        `SELECT fv.finding_id, v.cve_id, v.euvd_id, v.cvss::text AS cvss, v.in_kev, v.epss::text AS epss, v.ransomware
           FROM finding_vuln fv JOIN vuln v ON v.cve_id = fv.cve_id WHERE fv.finding_id = ANY($1::uuid[])`,
        [findings.map((f) => f.id)],
      )
    : [];
  const vulns = new Map<string, VulnRow[]>();
  for (const v of vulnRows) vulns.set(v.finding_id, [...(vulns.get(v.finding_id) ?? []), v]);
  const context = scoreContextAan(organizationId);
  const kritiek = context
    ? bepaalKritiek({
        assets,
        findings: findings.filter((f) => !f.resolved_at && !f.accepted_at),
        systeemAdressen: await systeemAdressen(p, organizationId),
      })
    : new Map<string, KritiekReden>();
  return { assets, findings, vulns, kritiek, context };
}

/** Open op moment t: toen al gezien, nog niet opgelost en nog niet geaccepteerd. */
function openAt(f: FindingRow, t: Date): boolean {
  return f.first_seen <= t && (!f.resolved_at || f.resolved_at > t) && (!f.accepted_at || f.accepted_at > t);
}

function scoreAt(l: Loaded, byId: Map<string, AssetRow>, t: Date | null, outcomes: Outcome[]): ScoreResult {
  const open = l.findings.filter((f) => (t ? openAt(f, t) : !f.resolved_at && !f.accepted_at));
  return score({
    findings: open.flatMap((f) => {
      const a = byId.get(f.asset_id);
      return a && a.status === 'actief' ? [toScoreFinding(f, a, l.vulns.get(f.id) ?? [], l.kritiek.has(a.id))] : [];
    }),
    outcomes,
    context: l.context,
  });
}

/** Aantal verschillende acties met gewicht, zoals de actielijst ze telt. */
function openActies(r: ScoreResult): number {
  return new Set(r.contributions.filter((c) => c.weight > 0).map((c) => c.action)).size;
}

/**
 * Urgentie per actie, met dezelfde indeling als de actielijst (zie `actions` in getDashboard): per actie
 * het totale gewicht; alleen lichte punten zijn "ter info", een actief misbruikt lek is altijd urgent.
 */
export function actieNiveaus(r: ScoreResult, kevFps: ReadonlySet<string>): Map<string, 'crit' | 'warn' | 'info'> {
  const per = new Map<string, { weight: number; info: boolean; kev: boolean }>();
  for (const c of r.contributions) {
    if (c.weight <= 0) continue;
    const g = per.get(c.action) ?? { weight: 0, info: true, kev: false };
    g.weight += c.weight;
    g.info &&= c.info;
    g.kev ||= kevFps.has(c.fingerprint);
    per.set(c.action, g);
  }
  const uit = new Map<string, 'crit' | 'warn' | 'info'>();
  for (const [actie, g] of per) {
    const lvl = g.info && !g.kev && g.weight < CRIT_WEIGHT ? 'info' : levelFromWeight(g.weight, g.kev);
    uit.set(actie, lvl === 'crit' ? 'crit' : lvl === 'info' ? 'info' : 'warn');
  }
  return uit;
}

/** Open acties per urgentie; samen precies `openActies(r)`. */
export function actiesPerNiveau(r: ScoreResult, kevFps: ReadonlySet<string>): { crit: number; warn: number; info: number } {
  const uit = { crit: 0, warn: 0, info: 0 };
  for (const lvl of actieNiveaus(r, kevFps).values()) uit[lvl]++;
  return uit;
}

/** Fingerprints van bevindingen die op moment t (null = nu) open zijn op een actief asset en een actief misbruikt lek hebben. */
function kevOpen(l: Loaded, byId: Map<string, AssetRow>, t: Date | null): Set<string> {
  return new Set(
    l.findings
      .filter((f) => (t ? openAt(f, t) : !f.resolved_at && !f.accepted_at) && byId.get(f.asset_id)?.status === 'actief')
      .filter((f) => f.certainty === 'vastgesteld' && (l.vulns.get(f.id) ?? []).some((v) => v.in_kev))
      .map((f) => f.fingerprint),
  );
}

/**
 * De weekpunten van het verloop. Per punt de stand (urgentie, acties per urgentie) en wat er sinds het
 * vorige punt gebeurde. Het niveau van een opgeloste bevinding komt uit de stand van het vorige punt,
 * dat van een nieuwe uit de stand van dit punt; staat hij in geen van beide, dan telt hij niet als urgent.
 */
function trendPunten(o: {
  l: Loaded;
  byId: Map<string, AssetRow>;
  now: Date;
  firstKnown: Date | null;
  current: ScoreResult;
  outcomes: Outcome[];
  /** Afgeronde volledige scans (geen hercontroles), per domein. */
  controles: { domainId: string; at: number }[];
  /** Momenten waarop een afgevinkte actie door de controle is bevestigd. */
  bevestigingen: number[];
}): TrendPoint[] {
  const { l, byId, now } = o;
  const punten: TrendPoint[] = [];
  if (!o.firstKnown) return punten;
  const actief = (f: FindingRow) => byId.get(f.asset_id)?.status === 'actief';
  type Stand = { t: Date; r: ScoreResult; niveaus: Map<string, 'crit' | 'warn' | 'info'>; actieVan: Map<string, string> };
  // Urgent op actieniveau: de actie waar de bevinding toen onder viel was urgent (zoals de kerncijfers tellen).
  const urgentIn = (st: Stand, f: FindingRow): boolean => {
    const actie = st.actieVan.get(f.fingerprint);
    return actie !== undefined && st.niveaus.get(actie) === 'crit';
  };
  let vorige: Stand | null = null;
  for (let w = TREND_WEEKS; w >= 0; w--) {
    const t = w === 0 ? now : new Date(now.getTime() - w * 7 * DAY);
    if (t < o.firstKnown) continue;
    const r = w === 0 ? o.current : scoreAt(l, byId, t, o.outcomes);
    const kev = kevOpen(l, byId, w === 0 ? null : t);
    const nu: Stand = {
      t,
      r,
      niveaus: actieNiveaus(r, kev),
      actieVan: new Map(r.contributions.filter((c) => c.weight > 0).map((c) => [c.fingerprint, c.action])),
    };
    const van = vorige ? vorige.t : new Date(t.getTime() - 7 * DAY);
    const tussen = (d: Date | null) => d !== null && d > van && d <= t;
    let nieuw = 0;
    let opgelost = 0;
    let opgelostUrgent = 0;
    const gebeurtenissen: TrendGebeurtenis[] = [];
    if (vorige) {
      for (const f of l.findings) {
        if (!actief(f)) continue;
        const label = assetLabel(byId.get(f.asset_id)!);
        if (tussen(f.first_seen)) {
          nieuw++;
          if (urgentIn(nu, f)) gebeurtenissen.push({ soort: 'urgent-gevonden', tekst: `Urgent gevonden op ${label}: ${f.title}` });
        }
        if (tussen(f.resolved_at)) {
          opgelost++;
          if (urgentIn(vorige, f)) {
            opgelostUrgent++;
            gebeurtenissen.push({ soort: 'urgent-opgelost', tekst: `Urgent opgelost op ${label}: ${f.title}` });
          }
        }
      }
      for (const a of l.assets) {
        if (a.type === 'domein' && a.status === 'actief' && tussen(a.first_seen)) {
          gebeurtenissen.push({ soort: 'domein', tekst: `Nieuw domein in beeld: ${assetLabel(a)}` });
        }
      }
    }
    const volgorde = { 'urgent-gevonden': 0, 'urgent-opgelost': 1, domein: 2 } as const;
    gebeurtenissen.sort((x, y) => volgorde[x.soort] - volgorde[y.soort]);
    // Bewaakte domeinen: die al eens volledig gescand zijn op moment t. Elk moet in deze week een volledige scan hebben.
    const bewaakt = new Set(o.controles.filter((c) => c.at <= t.getTime()).map((c) => c.domainId));
    const gescand = new Set(o.controles.filter((c) => c.at > van.getTime() && c.at <= t.getTime()).map((c) => c.domainId));
    const controle = gescand.size === 0 ? 'geen' : [...bewaakt].every((d) => gescand.has(d)) ? 'volledig' : 'deels';
    punten.push({
      at: t,
      urgency: r.urgency,
      acties: openActies(r),
      perNiveau: actiesPerNiveau(r, kev),
      nieuw,
      opgelost,
      opgelostUrgent,
      bevestigd: vorige ? o.bevestigingen.filter((b) => b > van.getTime() && b <= t.getTime()).length : 0,
      controle,
      gebeurtenissen: gebeurtenissen.slice(0, 3),
    });
    vorige = nu;
  }
  return punten;
}

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

/**
 * Einddatum van een certificaat uit wat de scanner opschreef: "Geldig tot 12 maart 2027"
 * (geslaagde controle), "verloopt op 12 maart 2027" of "verlopen op ..." (bevinding), of
 * "verloopt over 10 dagen" (gerekend vanaf wanneer we het zagen). Anders null.
 */
export function certEinde(tekst: string | null | undefined, gezien: Date): Date | null {
  if (!tekst) return null;
  const m = tekst.match(/(?:geldig tot|verloopt op|verlopen op)\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
  if (m) {
    const maand = MAANDEN.indexOf(m[2]!.toLowerCase());
    if (maand >= 0) return new Date(Date.UTC(Number(m[3]), maand, Number(m[1])));
  }
  const n = tekst.match(/verloopt over (\d{1,3}) dag/i);
  if (n) return new Date(gezien.getTime() + Number(n[1]) * DAY);
  return null;
}

/** Samenvatting van de MX-controles over alle domeinen: één gevonden is genoeg. */
export function mailMxUit(outcomes: Outcome[]): Dashboard['mailMx'] {
  if (!outcomes.length) return null;
  if (outcomes.includes('ok') || outcomes.includes('finding')) return 'gevonden';
  if (outcomes.every((o) => o === 'not_applicable')) return 'geen';
  return 'onbekend';
}

const ACTIVITY_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  'org.aangemaakt': () => 'Organisatie aangemaakt',
  'domein.toegevoegd': (d) => `Domein ${d.domein ?? ''} toegevoegd`,
  'domein.geverifieerd': (d) => `Domein ${d.domein ?? ''} bevestigd als van jullie`,
  'domein.verwijderd': (d) => `Domein ${d.domein ?? ''} verwijderd`,
  'domein.gewijzigd': (d) => `Domein ${d.van ?? ''} gewijzigd in ${d.naar ?? ''}`,
  'domein.verplaatst': (d) => `Domein ${d.domein ?? ''} verplaatst`,
  'domein.verificatie_vervallen': (d) => `Bevestiging van ${d.domein ?? 'een domein'} is vervallen`,
  'scan.aangevraagd': (d) => `Scan aangevraagd${d.domein ? ` voor ${d.domein}` : ''}`,
  'uitnodiging.geaccepteerd': () => 'Een nieuwe collega doet mee',
  'abonnement.gestart': () => 'Abonnement gestart',
  'abonnement.geactiveerd': () => 'Abonnement betaald en actief',
  'factuur.uitgegeven': () => 'Nieuwe factuur klaar',
  'partner.toegang_verleend': () => 'IT-partner heeft toegang gekregen',
  'bevinding.geaccepteerd': () => 'Een bevinding is geaccepteerd',
};

/**
 * `metDmarcKaart`: de DMARC-actie volgt onze eigen controle (live DNS, zie dmarcActieUitControle).
 * Standaard uit: alleen Overzicht en Acties in de webapp zetten het aan. API, partnerportaal,
 * weekmail, stand-pdf en assistent doen zo geen live DNS en een trage nameserver houdt daar niets op.
 */
export async function getDashboard(p: Pick<Platform, 'pool'>, userId: string, organizationId: string, now = new Date(), opties: { metDmarcKaart?: boolean } = {}): Promise<Dashboard> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const base = `/o/${organizationId}`;
  const trendStart = new Date(now.getTime() - TREND_WEEKS * 7 * DAY);
  const since = new Date(now.getTime() - CHANGE_DAYS * DAY);
  const l = await load(p, organizationId, trendStart);
  const byId = new Map(l.assets.map((a) => [a.id, a]));

  const domains = (await one<{ total: number; verified: number; namen: string[]; onbevestigd: string[] }>(
    p.pool,
    `SELECT count(*)::int AS total, count(verified_at)::int AS verified,
            COALESCE(array_agg(name::text ORDER BY name) FILTER (WHERE name IS NOT NULL), '{}') AS namen,
            COALESCE(array_agg(name::text ORDER BY name) FILTER (WHERE verified_at IS NULL), '{}') AS onbevestigd
       FROM domain WHERE organization_id = $1`,
    [organizationId],
  ))!;
  const scans = await many<{ id: string; domain_name: string; finished_at: Date }>(
    p.pool,
    `SELECT DISTINCT ON (s.domain_id) s.id, d.name AS domain_name, s.finished_at
       FROM scan s JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.finished_at IS NOT NULL AND s.check_keys IS NULL
      ORDER BY s.domain_id, s.finished_at DESC`,
    [organizationId],
  );
  const runs = scans.length
    ? await many<{ outcome: Outcome; check_key: string }>(p.pool, 'SELECT outcome, check_key FROM check_run WHERE scan_id = ANY($1::uuid[])', [scans.map((s) => s.id)])
    : [];
  const outcomes = runs.filter((r) => !BUITEN_SCORE_CHECKS.has(r.check_key)).map((r) => r.outcome);
  const mailMx = mailMxUit(runs.filter((r) => r.check_key === 'mail.mx').map((r) => r.outcome));
  const lastScanAt = scans.reduce<Date | null>((m, s) => (!m || s.finished_at > m ? s.finished_at : m), null);

  const current = scoreAt(l, byId, null, outcomes);
  const activeAssets = l.assets.filter((a) => a.status === 'actief');
  const openFindings = l.findings.filter((f) => !f.resolved_at && !f.accepted_at && byId.get(f.asset_id)?.status === 'actief');
  const byFingerprint = new Map(openFindings.map((f) => [f.fingerprint, f]));
  const contribution = new Map(current.contributions.map((c) => [c.fingerprint, c]));

  // Niveau per asset uit de bijdragen van zijn bevindingen.
  const assetLevels = new Map<string, Level[]>();
  for (const f of openFindings) {
    const c = contribution.get(f.fingerprint);
    const kev = f.certainty === 'vastgesteld' && (l.vulns.get(f.id) ?? []).some((v) => v.in_kev);
    assetLevels.set(f.asset_id, [...(assetLevels.get(f.asset_id) ?? []), levelOf(c, kev)]);
  }
  const openPerAsset = new Map<string, number>();
  for (const f of openFindings) openPerAsset.set(f.asset_id, (openPerAsset.get(f.asset_id) ?? 0) + 1);

  // Websites die alleen doorsturen naar een andere website van ons (de scanner legt dat vast):
  // één regel, bij de bestemming, met hun eigen bevindingen (certificaat, https) erbij geteld.
  const aliasRows = await many<{ asset_id: string; doel: string }>(
    p.pool,
    `SELECT aa.asset_id, aa.value #>> '{}' AS doel FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.organization_id = $1 AND aa.key = 'web.zelfde_als' AND a.status = 'actief'`,
    [organizationId],
  );
  const websiteByValue = new Map(activeAssets.filter((a) => a.type === 'website').map((a) => [a.value, a]));
  const aliasNaar = new Map<string, string>();
  for (const r of aliasRows) {
    const doel = websiteByValue.get(r.doel);
    if (doel && doel.id !== r.asset_id) aliasNaar.set(r.asset_id, doel.id);
  }
  for (const [alias, doel] of aliasNaar) {
    assetLevels.set(doel, [...(assetLevels.get(doel) ?? []), ...(assetLevels.get(alias) ?? [])]);
    openPerAsset.set(doel, (openPerAsset.get(doel) ?? 0) + (openPerAsset.get(alias) ?? 0));
  }
  const ookAls = new Map<string, string[]>();
  for (const [alias, doel] of aliasNaar) ookAls.set(doel, [...(ookAls.get(doel) ?? []), assetLabel(byId.get(alias)!)]);
  const zichtbaar = activeAssets.filter((a) => !aliasNaar.has(a.id));

  // E-mail: de MX-records per maildienst.
  const mxRows = await many<{ asset_id: string; value: unknown }>(
    p.pool,
    `SELECT aa.asset_id, aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.organization_id = $1 AND aa.key = 'mail.mx' AND a.status = 'actief'`,
    [organizationId],
  );
  const mxVan = new Map(mxRows.map((r) => [r.asset_id, mxUit(r.value)]));

  // Websites: het platform (WordPress, Wix ...) uit het opgeslagen webprofiel.
  const profielRows = await many<{ asset_id: string; key: string; value: unknown; observed_at: Date }>(
    p.pool,
    `SELECT aa.asset_id, aa.key, aa.value, aa.observed_at FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.organization_id = $1 AND aa.key IN ('web.profiel', 'web.platform_klant') AND a.status = 'actief' AND a.type = 'website'`,
    [organizationId],
  );
  const profielVan = new Map(profielRows.filter((r) => r.key === 'web.profiel').map((r) => [r.asset_id, webProfielUit([r])]));
  // Wat de klant zelf over het platform opgaf, gaat voor op de herkenning.
  const keuzeVan = new Map(profielRows.filter((r) => r.key === 'web.platform_klant').map((r) => [r.asset_id, platformKeuzeUit(r.value)]));
  // Inlogpagina's en waar we subdomeinen vonden (de scanner legt dat vast).
  const extraRows = await many<{ asset_id: string; key: string; value: Record<string, unknown> | null }>(
    p.pool,
    `SELECT aa.asset_id, aa.key, aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.organization_id = $1 AND aa.key IN ('inlog', 'subdomein.info') AND a.status = 'actief'`,
    [organizationId],
  );
  const inlogVan = new Map<string, { omschrijving: string; soort: string }>();
  const viaVan = new Map<string, string>();
  for (const r of extraRows) {
    const v = r.value ?? {};
    if (r.key === 'inlog' && typeof v.soort === 'string') {
      inlogVan.set(r.asset_id, { soort: v.soort, omschrijving: inlogOmschrijving({ soort: v.soort as InlogSoort, product: typeof v.product === 'string' ? v.product : null }) });
    }
    if (r.key === 'subdomein.info' && Array.isArray(v.bronnen)) {
      const b = v.bronnen as string[];
      viaVan.set(r.asset_id, b.includes('certificaat') ? 'certificaatlogboek' : b.includes('shodan') ? 'openbare DNS-gegevens' : 'vaste lijst');
    }
  }

  const order: Record<Level, number> = { crit: 0, warn: 1, unk: 2, info: 3, ok: 4 };
  const assets: DashboardAsset[] = zichtbaar
    .map((a) => ({
      ...(ookAls.has(a.id) ? { ookAls: ookAls.get(a.id)!.sort() } : {}),
      ...(mxVan.get(a.id) ? { mx: mxVan.get(a.id)! } : {}),
      ...(a.type === 'website' ? { platform: websitePlatform(profielVan.get(a.id), keuzeVan.get(a.id)) } : {}),
      ...(inlogVan.get(a.id) ? { inlog: inlogVan.get(a.id)! } : {}),
      ...(viaVan.get(a.id) ? { gevondenVia: viaVan.get(a.id)! } : {}),
      id: a.id,
      type: a.type,
      typeLabel: TYPE_LABELS[a.type] ?? a.type,
      group: GROUP_OF.get(a.type) ?? 'servers',
      label: assetLabel(a),
      level: worst(assetLevels.get(a.id) ?? []),
      openFindings: openPerAsset.get(a.id) ?? 0,
      exposure: a.exposure,
      lastSeen: a.last_seen,
      firstSeen: a.first_seen,
    }))
    .sort((x, y) => order[x.level] - order[y.level] || y.openFindings - x.openFindings || x.label.localeCompare(y.label));

  const groups: DashboardAssetGroup[] = ASSET_GROUPS.map((g) => {
    const in_ = assets.filter((a) => a.group === g.key);
    return {
      key: g.key,
      label: g.label,
      uitleg: g.uitleg,
      count: in_.length,
      withIssues: in_.filter((a) => a.level === 'crit' || a.level === 'warn').length,
      level: worst(in_.map((a) => a.level)),
    };
  });

  // Alle acties (het scoremodel geeft er maximaal drie terug), zwaarste eerst.
  const grouped = new Map<string, { weight: number; fps: string[]; owners: Owner[]; info: boolean; platform?: string }>();
  for (const c of current.contributions) {
    if (c.weight <= 0) continue;
    const g = grouped.get(c.action) ?? { weight: 0, fps: [], owners: [], info: true };
    g.weight += c.weight;
    g.fps.push(c.fingerprint);
    g.owners.push(c.owner);
    g.info &&= c.info;
    if (c.owner === 'platform' && c.platform) g.platform = c.platform;
    grouped.set(c.action, g);
  }
  const domeinenVanActie = new Map<string, Set<string>>();
  const actions: DashboardAction[] = [...grouped.entries()]
    .map(([key, g]) => {
      const def = ACTIONS[key] ?? {
        title: 'Laat deze bevinding beoordelen door je IT-partner',
        why: 'We hebben iets gevonden waar nog geen vaste uitleg voor is.',
        forWho: 'it-partner' as const,
      };
      const refs = new Map<string, DashboardAssetRef>();
      let kev = false;
      let kritiek: string | undefined;
      for (const fp of g.fps) {
        const f = byFingerprint.get(fp);
        if (!f) continue;
        const a = byId.get(f.asset_id)!;
        refs.set(a.id, { id: a.id, label: assetLabel(a), group: GROUP_OF.get(a.type) ?? 'servers' });
        if (!kritiek && l.kritiek.has(a.id)) kritiek = assetLabel(a);
        kev ||= f.certainty === 'vastgesteld' && (l.vulns.get(f.id) ?? []).some((v) => v.in_kev);
      }
      const namen = [...refs.values()].map((r) => r.label);
      const doms = new Set<string>();
      for (const r of refs.values()) {
        const dom = byId.get(r.id)?.domain_id;
        if (dom) doms.add(dom);
      }
      domeinenVanActie.set(key, doms);
      return {
        key,
        title: metNamen(def.title, namen),
        why: metNamen(def.why, namen),
        forWho: forWhoOf(g.owners, def.forWho),
        weight: Math.round(g.weight * 10) / 10,
        // Alleen lichte punten (gewicht 3 of lager): ter info, geen aandachtspunt.
        level: g.info && !kev && g.weight < CRIT_WEIGHT ? ('info' as const) : levelFromWeight(g.weight, kev),
        findingCount: g.fps.length,
        assets: [...refs.values()],
        ...(g.platform ? { platform: g.platform } : {}),
        urgentieNa: urgentieZonder(current, key),
        ...(kritiek ? { kritiek } : {}),
      };
    })
    // Eerst op urgentie (Nu doen, Binnenkort, Mag wachten, Nog niet zeker), dan op gewicht
    // (Erik 3-12-2026). Alleen op gewicht kon een "Mag wachten" boven een "Nu doen" staan,
    // bijvoorbeeld een lek dat actief misbruikt wordt maar weinig weegt.
    .sort((x, y) => ACTIE_VOLGORDE[x.level] - ACTIE_VOLGORDE[y.level] || y.weight - x.weight);

  if (opties.metDmarcKaart === true) await dmarcActieUitControle(p, organizationId, actions, domeinenVanActie.get('dmarc-aanscherpen'));
  actions.sort((x, y) => ACTIE_VOLGORDE[x.level] - ACTIE_VOLGORDE[y.level] || y.weight - x.weight);

  // Stand per domein: zwaarste actie die over een asset van dat domein gaat.
  const domeinRijen = await many<{ id: string; name: string; verified_at: Date | null }>(
    p.pool,
    'SELECT id, name::text AS name, verified_at FROM domain WHERE organization_id = $1 ORDER BY name',
    [organizationId],
  );
  const scanVan = new Map(scans.map((s) => [s.domain_name, s.finished_at]));
  const standOrder: Record<DomeinStand['stand'], number> = { urgent: 0, aandacht: 1, onbevestigd: 2, niet_gescand: 3, in_orde: 4 };
  const perDomein: DomeinStand[] = domeinRijen
    .map((r) => {
      const eigen = actions.filter((a) => domeinenVanActie.get(a.key)?.has(r.id));
      const top = eigen[0];
      const lastScan = scanVan.get(r.name) ?? null;
      const stand: DomeinStand['stand'] = !r.verified_at
        ? 'onbevestigd'
        : eigen.some((a) => a.level === 'crit')
          ? 'urgent'
          : eigen.length
            ? 'aandacht'
            : lastScan
              ? 'in_orde'
              : 'niet_gescand';
      const assetVanTop = top?.assets.find((x) => byId.get(x.id)?.domain_id === r.id) ?? top?.assets[0];
      return {
        id: r.id,
        naam: r.name,
        stand,
        acties: eigen.length,
        belangrijkste: top ? { title: top.title, level: top.level, assetId: assetVanTop?.id ?? null } : null,
        lastScanAt: lastScan,
      };
    })
    .sort((x, y) => standOrder[x.stand] - standOrder[y.stand] || y.acties - x.acties || x.naam.localeCompare(y.naam));
  const platforms: DashboardPlatform[] = current.platformNotes.map((n) => {
    const refs = new Map<string, DashboardAssetRef>();
    for (const fp of n.fingerprints) {
      const f = byFingerprint.get(fp);
      const a = f ? byId.get(f.asset_id) : undefined;
      if (a) refs.set(a.id, { id: a.id, label: assetLabel(a) });
    }
    return { naam: n.platform, findingCount: n.fingerprints.length, assets: [...refs.values()] };
  });

  // Trend: wekelijks punt, teruggerekend uit de geschiedenis van bevindingen, met per week wat er
  // bij kwam, wat is opgelost en of er echt gecontroleerd is.
  const firstKnown = l.assets.reduce<Date | null>((m, a) => (!m || a.first_seen < m ? a.first_seen : m), null);
  // Volledige scans (geen hercontroles) in het venster van het verloop, plus per domein de eerste
  // volledige scan (vanaf dan geldt het domein als bewaakt). Zo blijft het aantal rijen begrensd.
  const controleRijen = await many<{ domain_id: string; finished_at: Date }>(
    p.pool,
    `SELECT s.domain_id, s.finished_at FROM scan s JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.check_keys IS NULL AND s.finished_at > $2
     UNION ALL
     SELECT s.domain_id, min(s.finished_at) FROM scan s JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.check_keys IS NULL AND s.finished_at IS NOT NULL
      GROUP BY s.domain_id`,
    [organizationId, new Date(trendStart.getTime() - 7 * DAY)],
  );
  const controles = controleRijen.map((s) => ({ domainId: s.domain_id, at: s.finished_at.getTime() }));
  const bevestigingen = (
    await many<{ confirmed_at: Date }>(
      p.pool,
      `SELECT confirmed_at FROM action_task
        WHERE organization_id = $1 AND status = 'bevestigd' AND done_at IS NOT NULL AND confirmed_at > $2`,
      [organizationId, new Date(trendStart.getTime() - 7 * DAY)],
    )
  ).map((r) => r.confirmed_at.getTime());
  const trend = trendPunten({ l, byId, now, firstKnown, current, outcomes, controles, bevestigingen });
  const urgencyBefore = firstKnown && firstKnown <= since ? scoreAt(l, byId, since, outcomes).urgency : null;

  const ref = (f: FindingRow): DashboardAssetRef => {
    const a = byId.get(f.asset_id)!;
    return { id: a.id, label: assetLabel(a) };
  };
  const resolved = l.findings
    .filter((f) => f.resolved_at && f.resolved_at > since)
    .sort((x, y) => y.resolved_at!.getTime() - x.resolved_at!.getTime())
    .map((f) => ({ findingId: f.id, asset: ref(f), title: f.title, at: f.resolved_at! }));
  const added = openFindings
    .filter((f) => f.first_seen > since)
    .sort((x, y) => y.first_seen.getTime() - x.first_seen.getTime())
    .map((f) => ({ findingId: f.id, asset: ref(f), title: f.title, at: f.first_seen }));

  // Vervaldatums: per certificaat of website de einddatum uit de laatste volledige scan,
  // anders uit een open bevinding over het verlopen.
  const certRuns = scans.length
    ? await many<{ asset_id: string; message: string | null }>(
        p.pool,
        `SELECT asset_id, message FROM check_run WHERE scan_id = ANY($1::uuid[]) AND check_key IN ('tls.certificate', 'tls') AND message IS NOT NULL`,
        [scans.map((s) => s.id)],
      )
    : [];
  const einde = new Map<string, Date>();
  for (const r of certRuns) {
    const op = certEinde(r.message, lastScanAt ?? now);
    if (op && byId.get(r.asset_id)?.status === 'actief') einde.set(r.asset_id, op);
  }
  for (const f of openFindings) {
    if (!/^cert\.(expires|expired)/.test(f.finding_key) || einde.has(f.asset_id)) continue;
    const op = certEinde(f.detail, f.last_seen);
    if (op) einde.set(f.asset_id, op);
  }
  const vervaldatums: Vervaldatum[] = [...einde.entries()]
    .map(([id, op]) => ({ soort: 'certificaat' as const, asset: { id, label: assetLabel(byId.get(id)!) }, op }))
    .sort((x, y) => x.op.getTime() - y.op.getTime());

  const counts = {
    assets: zichtbaar.length,
    assetsNew: zichtbaar.filter((a) => a.first_seen > since).length,
    openFindings: openFindings.length,
    vastgesteld: openFindings.filter((f) => f.certainty === 'vastgesteld' || f.certainty === 'opgegeven').length,
    mogelijk: openFindings.filter((f) => f.certainty === 'mogelijk').length,
    onbekend: openFindings.filter((f) => f.certainty === 'onbekend').length,
    actions: actions.length,
    actionsZelf: actions.filter((a) => a.forWho === 'zelf').length,
    resolved: resolved.length,
    new: added.length,
  };

  // Meldingen: wat aandacht vraagt naast de acties.
  const meldingen: Melding[] = [];
  const unverified = domains.total - domains.verified;
  if (domains.total === 0) {
    meldingen.push({ level: 'unk', text: 'Je hebt nog geen domein toegevoegd. Zonder domein kunnen we niets voor je bewaken.', href: `${base}/assets?onderdeel=domeinen`, linkText: 'Domein toevoegen' });
  } else if (unverified > 0) {
    meldingen.push({
      level: 'warn',
      text: `${naamLijst(domains.onbevestigd)} ${unverified === 1 ? 'is' : 'zijn'} nog niet bevestigd. Pas na bevestiging scannen we ${unverified === 1 ? 'het' : 'ze'}.`,
      href: `${base}/assets?onderdeel=domeinen`,
      linkText: 'Bevestigen',
    });
  }
  if (current.bandRaisedByKev) {
    meldingen.push({ level: 'crit', text: 'Er draait software met een lek dat nu actief wordt misbruikt. Pak dit vandaag op.', href: `${base}/acties`, linkText: 'Naar de acties' });
  }
  // Herinneringen: iets met een vervaldatum (security.txt, certificaat) verloopt binnenkort of is
  // verlopen. Bovenaan, met een directe link naar de stappen. Geen agenda nodig.
  const herinneringen = openFindings.filter((f) => herinneringVoor(f.finding_key));
  for (const f of herinneringen.slice(0, 3)) {
    const actie = WEIGHTS[f.finding_key]?.action;
    meldingen.push({
      level: 'warn',
      text: `Herinnering: ${f.title}.`,
      href: `${base}/assets/${f.asset_id}${actie ? `?uitleg=${encodeURIComponent(actie)}#uitleg` : ''}`,
      linkText: 'Zo los je het op',
    });
  }
  if (lastScanAt && current.coverageWarning) {
    meldingen.push({ level: 'unk', text: current.coverageWarning });
  }
  if (lastScanAt && now.getTime() - lastScanAt.getTime() > 14 * DAY) {
    meldingen.push({ level: 'unk', text: 'De laatste scan is meer dan twee weken oud. De cijfers kunnen achterlopen.' });
  }

  // Activiteit: logboek plus afgeronde scans, nieuwste eerst.
  const logs = await many<{ action: string; detail: Record<string, unknown> | null; at: Date }>(
    p.pool,
    `SELECT action, detail, at FROM audit_log WHERE organization_id = $1 AND action = ANY($2::text[]) ORDER BY at DESC LIMIT 12`,
    [organizationId, Object.keys(ACTIVITY_TEXT)],
  );
  const finished = await many<{ name: string; finished_at: Date }>(
    p.pool,
    `SELECT d.name, s.finished_at FROM scan s JOIN domain d ON d.id = s.domain_id
      WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.finished_at IS NOT NULL AND s.check_keys IS NULL ORDER BY s.finished_at DESC LIMIT 6`,
    [organizationId],
  );
  const activity: ActivityItem[] = [
    ...logs.map((r) => ({ at: r.at, text: ACTIVITY_TEXT[r.action]!(r.detail ?? {}).replace(/\s+/g, ' ').trim() })),
    ...finished.map((s) => ({ at: s.finished_at, text: `Scan van ${s.name} afgerond` })),
    ...resolved.slice(0, 4).map((r) => ({ at: r.at, text: `Opgelost op ${r.asset.label}: ${r.title}`, href: `${base}/assets/${r.asset.id}` })),
  ]
    .sort((x, y) => y.at.getTime() - x.at.getTime())
    .slice(0, 8);

  // Eén heldere volgende stap.
  let nextStep: NextStep;
  if (domains.total === 0) {
    nextStep = { title: 'Voeg je domein toe', text: 'Begin met het domein van je website en e-mail. Daarna zoeken we de rest erbij.', href: `${base}/assets?onderdeel=domeinen`, label: 'Domein toevoegen' };
  } else if (domains.verified === 0) {
    nextStep = { title: 'Bevestig dat het domein van jullie is', text: 'Met één DNS-regel of een mail naar admin@ of postmaster@. Daarna starten we de eerste scan.', href: `${base}/assets?onderdeel=domeinen`, label: 'Domein bevestigen' };
  } else if (!lastScanAt && actions.length === 0) {
    nextStep = { title: 'Je eerste scan komt eraan', text: 'We kijken naar alles wat van buitenaf zichtbaar is. Je krijgt een mail zodra het klaar is.', href: `${base}/assets?onderdeel=domeinen`, label: 'Bekijk je domeinen' };
  } else if (actions[0]) {
    const a = actions[0];
    const voor = naamLijst(a.assets.map((x) => x.label));
    nextStep = {
      title: a.title,
      voor: voor && !a.title.includes(a.assets[0]!.label) ? voor : undefined,
      actie: {
        key: a.key,
        level: a.level,
        nummer: 1,
        totaal: actions.length,
        waarom: waaromBovenaan(a, actions.length, a.assets.some((x) => byId.get(x.id)?.exposure === 'internet')),
        assets: a.assets.map((x) => {
          const r = byId.get(x.id);
          return {
            id: x.id,
            label: x.label,
            soort: r ? (TYPE_LABELS[r.type] ?? r.type) : 'onderdeel',
            exposure: r?.exposure ?? 'onbekend',
            domein: r?.domain_id ? (domeinRijen.find((d) => d.id === r.domain_id)?.name ?? null) : null,
          };
        }),
      },
      text: `${a.why} ${a.forWho === 'zelf' ? 'Dit kun je zelf doen.' : a.forWho === 'webbouwer' ? 'Stuur dit door naar je webbouwer.' : a.forWho === 'hosting' ? 'Stuur dit door naar je hostingpartij.' : 'Stuur dit door naar je IT-partner.'}`,
      // Eén asset: meteen naar wat we zagen. Meer assets: naar deze actie in de checklist, waar ze allemaal staan.
      href: a.assets.length === 1 ? `${base}/assets/${a.assets[0]!.id}` : `${base}/acties#actie-${encodeURIComponent(a.key)}`,
      label: a.assets.length === 1 ? 'Bekijk wat we zagen' : 'Bekijk deze actie',
    };
  } else {
    nextStep = { title: 'Alles in orde', text: 'We vonden niets dat je nu hoeft op te pakken. We blijven je systemen bewaken en melden het als er iets verandert.', href: `${base}/assets?onderdeel=domeinen`, label: 'Bekijk je domeinen' };
  }

  return {
    hasData: l.assets.length > 0 || scans.length > 0,
    urgency: current.urgency,
    band: current.band,
    bandRaisedByKev: current.bandRaisedByKev,
    level: levelForBand(current.band.key),
    urgencyBefore,
    coverage: lastScanAt ? { pct: current.coverage.pct, warning: current.coverageWarning } : null,
    lastScanAt,
    mailMx,
    scanPlan: await scanPlanFor(p, organizationId, domains),
    domains,
    perDomein,
    counts,
    since,
    actions,
    platforms,
    groups,
    assets,
    trend,
    vervaldatums,
    resolved,
    added,
    meldingen,
    activity,
    nextStep,
  };
}

async function scanPlanFor(p: Pick<Platform, 'pool'>, organizationId: string, domains: { total: number; verified: number }): Promise<ScanPlan> {
  if (!domains.total) return { status: 'geen_domein', volgende: null };
  if (!domains.verified) return { status: 'niet_bevestigd', volgende: null };
  const r = (await one<{ bezig: boolean; nooit: boolean; oudste: Date | null }>(
    p.pool,
    `SELECT bool_or(s.status IN ('wachtrij', 'bezig')) AS bezig,
            bool_or(ok.last_ok IS NULL) AS nooit,
            min(ok.last_ok) AS oudste
       FROM domain d
       LEFT JOIN LATERAL (SELECT max(k.finished_at) AS last_ok FROM scan k WHERE k.domain_id = d.id AND k.status = 'klaar' AND k.check_keys IS NULL) ok ON true
       LEFT JOIN scan s ON s.domain_id = d.id AND s.status IN ('wachtrij', 'bezig')
      WHERE d.organization_id = $1 AND d.verified_at IS NOT NULL`,
    [organizationId],
  ))!;
  if (r.bezig) return { status: 'bezig', volgende: null };
  if (r.nooit || !r.oudste) return { status: 'eerste', volgende: null };
  return { status: 'gepland', volgende: new Date(r.oudste.getTime() + SCAN_INTERVAL_DAYS * DAY) };
}

/** Het opgeslagen webprofiel, als het er is en de vorm klopt. */
export function webProfielUit(attrs: { key: string; value: unknown; observed_at: Date }[]): (WebProfiel & { gezienOp: Date }) | null {
  const a = attrs.find((x) => x.key === 'web.profiel');
  const v = a?.value as Partial<WebProfiel> | undefined;
  if (!a || !v || v.versie !== 1 || !Array.isArray(v.onderdelen) || !Array.isArray(v.maatregelen)) return null;
  return { ...(v as WebProfiel), gezienOp: a.observed_at };
}

/** Het opgeslagen toegankelijkheidsrapport van een website, als het er is en de vorm klopt. */
export function toegankelijkheidUit(attrs: { key: string; value: unknown; observed_at: Date }[]): (ToegankelijkheidRapport & { gezienOp: Date }) | null {
  const a = attrs.find((x) => x.key === 'web.toegankelijkheid');
  const v = a?.value as Partial<ToegankelijkheidRapport> | undefined;
  if (!a || !v || v.versie !== 1 || !Array.isArray(v.punten) || typeof v.beoordeeld !== 'boolean') return null;
  return { ...(v as ToegankelijkheidRapport), gezienOp: a.observed_at };
}

/** Het opgeslagen vindbaarheidsrapport van een website (zoekmachines en AI), als het er is en de vorm klopt. */
export function vindbaarheidUit(attrs: { key: string; value: unknown; observed_at: Date }[]): (VindbaarheidRapport & { gezienOp: Date }) | null {
  const a = attrs.find((x) => x.key === 'web.vindbaarheid');
  const v = a?.value as Partial<VindbaarheidRapport> | undefined;
  if (!a || !v || v.versie !== 1 || !Array.isArray(v.punten) || !Array.isArray(v.bots)) return null;
  return { ...(v as VindbaarheidRapport), gezienOp: a.observed_at };
}

/**
 * Vindbaarheid aangevuld met wat de WordPress-plug-in (0.4+) zag: de instelling "Zoekmachines
 * ontmoedigen" en geverifieerde botbezoeken. Zonder rapport van de scan maar met plug-in: alleen die punten.
 */
export function metWpVindbaarheid(
  r: (VindbaarheidRapport & { gezienOp: Date }) | null,
  attrs: { key: string; value: unknown; observed_at: Date }[],
  website: string,
  nu = new Date(),
): (VindbaarheidRapport & { gezienOp: Date }) | null {
  const a = attrs.find((x) => x.key === 'wp.inventaris');
  const wp = a ? wpInventarisUit(a.value)?.signalen?.vindbaarheid : undefined;
  if (!wp) return r;
  let host = website;
  try {
    host = new URL(website).hostname;
  } catch {
    /* laat zoals het is */
  }
  const extra = wpVindbaarheidPunten(wp, host, nu);
  if (r) return { ...r, punten: [...r.punten.filter((p) => p.key !== 'wp-instelling' && p.key !== 'botbezoeken'), ...extra] };
  return { versie: 1, website, pagina: `${website}/`, punten: extra, bots: [], gezienOp: a!.observed_at };
}

/** Het overzicht van de WordPress-plug-in, beoordeeld met de kennis van nu. */
export function wordpressUit(attrs: { key: string; value: unknown; observed_at: Date }[], now: Date): (WpOverzicht & { ontvangenOp: Date }) | null {
  const a = attrs.find((x) => x.key === 'wp.inventaris');
  const inv = a ? wpInventarisUit(a.value) : null;
  const t = attrs.find((x) => x.key === 'wp.bewaartermijnen');
  const termijnen = (t && schoonTermijnen((t.value as { termijnen?: unknown } | null)?.termijnen)) || {};
  return a && inv ? { ...beoordeelInventaris(inv, now, undefined, termijnen), ontvangenOp: a.observed_at } : null;
}

// Detail per asset ------------------------------------------------------------------------

export interface AssetFindingDetail {
  id: string;
  title: string;
  detail: string;
  certainty: Certainty;
  level: Level;
  action: { key: string; title: string; why: string; forWho: ForWho } | null;
  /** Platform of hostingpartij waar het asset draait, als de scanner die herkende. */
  platform: string | null;
  vulns: { cveId: string; cvss: number | null; inKev: boolean; epss: number | null }[];
  sources: Source[];
  firstSeen: Date;
  lastSeen: Date;
  resolvedAt: Date | null;
  acceptedAt: Date | null;
  /** "Wat we zagen": de ruwe waarden uit de laatste meting, zodat klant en IT-partner het zelf kunnen nagaan. */
  bewijs: Bewijs | null;
}

export interface Bewijs {
  /** Wanneer we dit voor het laatst zo zagen. */
  gemetenOp: Date;
  /** Wat de check zelf over de meting zei (gewone taal), als die er is. */
  meting: string | null;
  /** Ruwe waarden, bijvoorbeeld de SPF-regel of de uitgever van het certificaat. */
  waarden: { label: string; waarde: string }[];
}

/** Welke waargenomen feiten (asset_waarneming) bij welke check horen. */
export const BEWIJS_FEITEN: Record<string, { feit: string; label: string }[]> = {
  'mail.spf': [{ feit: 'mail.spf', label: 'SPF-regel' }, { feit: 'mail.mx', label: 'Mailservers (MX)' }],
  'mail.dmarc': [{ feit: 'mail.dmarc', label: 'DMARC-beleid' }],
  'mail.dkim': [{ feit: 'mail.dkim', label: 'DKIM-sleutels (selectors)' }],
  'dns.dnssec': [{ feit: 'dns.dnssec', label: 'DNSSEC' }, { feit: 'dns.ns', label: 'Naamservers' }],
  'dns.caa': [{ feit: 'dns.caa', label: 'Toegestane certificaatuitgevers (CAA)' }],
  'tls.certificate': [{ feit: 'tls.uitgever', label: 'Uitgever certificaat' }, { feit: 'tls.certificaat', label: 'Certificaat' }],
  'web.https_redirect': [{ feit: 'web.https', label: 'Doorsturen naar https' }],
  'web.headers': [{ feit: 'web.headers', label: 'Beveiligingsheaders' }],
  'web.software': [{ feit: 'web.software', label: 'Software' }, { feit: 'web.hosting', label: 'Hosting' }],
};

function bewijsWaarde(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(bewijsWaarde).filter(Boolean).join(' · ');
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${bewijsWaarde(x)}`).join(' · ');
  return String(v);
}

/** Pure functie: het bewijsblok voor één bevinding. */
export function bewijsVoor(
  checkKey: string,
  laatste: { observedAt: Date; feiten: Record<string, unknown> } | null,
  meting: { message: string | null; at: Date } | undefined,
): Bewijs | null {
  const waarden = laatste
    ? (BEWIJS_FEITEN[checkKey] ?? [])
        .filter((x) => laatste.feiten[x.feit] !== undefined)
        .map((x) => ({ label: x.label, waarde: bewijsWaarde(laatste.feiten[x.feit]).slice(0, 500) }))
        .filter((x) => x.waarde)
    : [];
  if (!waarden.length && !meting?.message) return null;
  const gemetenOp = waarden.length && laatste ? laatste.observedAt : meting!.at;
  return { gemetenOp, meting: meting?.message?.slice(0, 500) ?? null, waarden };
}

export interface AssetDetail {
  asset: DashboardAsset & { source: string; managed: string; status: string };
  attributes: { key: string; value: unknown; certainty: Certainty; observedAt: Date }[];
  components: { kind: string; vendor: string | null; product: string; version: string | null; eolDate: Date | null }[];
  /** Software en server van een website, uit de laatste scan (zie buildWebProfiles in de scanner). */
  webProfiel: (WebProfiel & { gezienOp: Date }) | null;
  /** Wat de Qbicle-plug-in voor WordPress doorgeeft, beoordeeld (null als de plug-in niet gekoppeld is). */
  wordpress: (WpOverzicht & { ontvangenOp: Date }) | null;
  /** Website: wat de klant zelf over het platform opgaf ("Klopt dat?"), of null. */
  platformKeuze: PlatformKeuze | null;
  /** Toegankelijkheid van de voorpagina (alleen websites; telt niet mee in de score). */
  toegankelijkheid: (ToegankelijkheidRapport & { gezienOp: Date }) | null;
  /** Vindbaar voor zoekmachines en AI (alleen websites; telt niet mee in de score). */
  vindbaarheid: (VindbaarheidRapport & { gezienOp: Date }) | null;
  open: AssetFindingDetail[];
  closed: AssetFindingDetail[];
  /**
   * Bedrijfscontext (alleen met QBICLE_SCORE_CONTEXT): telt dit asset als bedrijfskritisch, waarom,
   * en wat de klant er zelf over zei. null als de vlag uit staat.
   */
  bedrijfskritisch: { aan: boolean; reden: KritiekReden | null; klant: 'ja' | 'nee' | null } | null;
}

export async function getAssetDetail(p: Platform, userId: string, organizationId: string, assetId: string): Promise<AssetDetail> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (!isUuid(assetId)) throw notFound('Dit asset');
  const a = await one<AssetRow & { source: string }>(
    p.pool,
    `SELECT id, type, value, visibility, exposure, managed, status, first_seen, last_seen, source, kritiek
       FROM asset WHERE id = $1 AND organization_id = $2`,
    [assetId, organizationId],
  );
  if (!a) throw notFound('Dit asset');
  const findings = await many<FindingRow>(
    p.pool,
    `SELECT id, asset_id, check_key, finding_key, fingerprint, certainty, title, detail, sources,
            first_seen, last_seen, resolved_at, accepted_at, owner, platform
       FROM finding WHERE asset_id = $1 ORDER BY resolved_at DESC NULLS FIRST, first_seen DESC LIMIT 200`,
    [a.id],
  );
  const vulnRows = findings.length
    ? await many<VulnRow>(
        p.pool,
        `SELECT fv.finding_id, v.cve_id, v.euvd_id, v.cvss::text AS cvss, v.in_kev, v.epss::text AS epss, v.ransomware
           FROM finding_vuln fv JOIN vuln v ON v.cve_id = fv.cve_id WHERE fv.finding_id = ANY($1::uuid[])
          ORDER BY v.in_kev DESC, v.cvss DESC NULLS LAST`,
        [findings.map((f) => f.id)],
      )
    : [];
  const vulns = new Map<string, VulnRow[]>();
  for (const v of vulnRows) vulns.set(v.finding_id, [...(vulns.get(v.finding_id) ?? []), v]);

  const openRows = findings.filter((f) => !f.resolved_at && !f.accepted_at);
  const context = scoreContextAan(organizationId);
  let kritiekReden: KritiekReden | null = null;
  if (context) {
    // Inlog op afstand kan op een ander asset met dezelfde hostnaam staan (subdomein naast website).
    const opAfstand = await many<{ id: string; type: string; value: string }>(
      p.pool,
      `SELECT DISTINCT a.id, a.type, a.value FROM finding f JOIN asset a ON a.id = f.asset_id
        WHERE a.organization_id = $1 AND f.finding_key = 'inlog.op_afstand' AND f.resolved_at IS NULL AND f.accepted_at IS NULL`,
      [organizationId],
    );
    const k = bepaalKritiek({
      assets: [a, ...opAfstand.filter((x) => x.id !== a.id)],
      findings: [...openRows, ...opAfstand.map((x) => ({ asset_id: x.id, finding_key: 'inlog.op_afstand' }))],
      systeemAdressen: await systeemAdressen(p, organizationId),
    });
    kritiekReden = k.get(a.id) ?? null;
  }
  const scored = score({
    findings: openRows.map((f) => toScoreFinding(f, a, vulns.get(f.id) ?? [], kritiekReden !== null)),
    outcomes: [],
    context,
  });
  const contribution = new Map(scored.contributions.map((c) => [c.fingerprint, c]));

  const laatsteWaarneming = await one<{ observed_at: Date; feiten: Record<string, unknown> }>(
    p.pool,
    `SELECT observed_at, feiten FROM asset_waarneming WHERE asset_id = $1 ORDER BY observed_at DESC LIMIT 1`,
    [a.id],
  );
  const metingen = new Map(
    (
      await many<{ check_key: string; message: string | null; at: Date }>(
        p.pool,
        `SELECT DISTINCT ON (cr.check_key) cr.check_key, cr.message, s.finished_at AS at
           FROM check_run cr JOIN scan s ON s.id = cr.scan_id
          WHERE cr.asset_id = $1 AND s.status = 'klaar' AND s.finished_at IS NOT NULL AND cr.outcome IN ('ok', 'finding')
          ORDER BY cr.check_key, s.finished_at DESC`,
        [a.id],
      )
    ).map((r) => [r.check_key, r]),
  );
  const laatste = laatsteWaarneming ? { observedAt: laatsteWaarneming.observed_at, feiten: laatsteWaarneming.feiten } : null;
  const label = assetLabel(a);
  const detail = (f: FindingRow): AssetFindingDetail => {
    const vs = vulns.get(f.id) ?? [];
    const c = contribution.get(f.fingerprint);
    const kev = f.certainty === 'vastgesteld' && vs.some((v) => v.in_kev);
    const actionKey = c?.action;
    const def = actionKey ? ACTIONS[actionKey] : undefined;
    return {
      id: f.id,
      title: f.title,
      detail: f.detail,
      certainty: f.certainty,
      level: f.resolved_at || f.accepted_at ? 'ok' : levelOf(c, kev),
      action: actionKey && def ? { key: actionKey, title: metNamen(def.title, [label]), why: metNamen(def.why, [label]), forWho: c ? ownerLabelOf(c) : def.forWho } : null,
      platform: f.platform,
      vulns: vs.map((v) => ({ cveId: v.cve_id, cvss: v.cvss === null ? null : Number(v.cvss), inKev: v.in_kev, epss: v.epss === null ? null : Number(v.epss) })),
      sources: sourcesFor(Array.isArray(f.sources) ? f.sources : [], vs),
      firstSeen: f.first_seen,
      lastSeen: f.last_seen,
      resolvedAt: f.resolved_at,
      acceptedAt: f.accepted_at,
      // Alleen bij open bevindingen: bij een opgeloste bevinding is de laatste meting juist het bewijs dat het weg is.
      bewijs: !f.resolved_at && !f.accepted_at ? bewijsVoor(f.check_key, laatste, metingen.get(f.check_key)) : null,
    };
  };
  const open = openRows.map(detail);
  const order: Record<Level, number> = { crit: 0, warn: 1, unk: 2, info: 3, ok: 4 };
  open.sort((x, y) => order[x.level] - order[y.level]);

  const attributes = await many<{ key: string; value: unknown; certainty: Certainty; observed_at: Date }>(
    p.pool,
    'SELECT key, value, certainty, observed_at FROM asset_attribute WHERE asset_id = $1 ORDER BY key',
    [a.id],
  );
  const components = await many<{ kind: string; vendor: string | null; product: string; version: string | null; eol_date: Date | null }>(
    p.pool,
    'SELECT kind, vendor, product, version, eol_date FROM component WHERE asset_id = $1 ORDER BY kind, product',
    [a.id],
  );

  return {
    asset: {
      id: a.id,
      type: a.type,
      typeLabel: TYPE_LABELS[a.type] ?? a.type,
      group: GROUP_OF.get(a.type) ?? 'servers',
      label: assetLabel(a),
      level: worst(open.map((f) => f.level)),
      openFindings: open.length,
      exposure: a.exposure,
      lastSeen: a.last_seen,
      firstSeen: a.first_seen,
      source: a.source,
      managed: a.managed,
      status: a.status,
      ...(mxUit(attributes.find((r) => r.key === 'mail.mx')?.value) ? { mx: mxUit(attributes.find((r) => r.key === 'mail.mx')?.value)! } : {}),
      ...(a.type === 'website'
        ? { platform: websitePlatform(webProfielUit(attributes), platformKeuzeUit(attributes.find((r) => r.key === 'web.platform_klant')?.value)) }
        : {}),
    },
    platformKeuze: a.type === 'website' ? platformKeuzeUit(attributes.find((r) => r.key === 'web.platform_klant')?.value) : null,
    attributes: attributes.filter((r) => r.key !== 'web.profiel' && r.key !== 'mail.mx' && r.key !== 'wp.inventaris' && r.key !== 'wp.bewaartermijnen' && r.key !== 'web.platform_klant' && r.key !== 'web.toegankelijkheid' && r.key !== 'web.vindbaarheid').map((r) => ({ key: r.key, value: r.value, certainty: r.certainty, observedAt: r.observed_at })),
    components: components.map((c) => ({ kind: c.kind, vendor: c.vendor, product: c.product, version: c.version, eolDate: c.eol_date })),
    webProfiel: webProfielUit(attributes),
    wordpress: wordpressUit(attributes, new Date()),
    toegankelijkheid: a.type === 'website' ? toegankelijkheidUit(attributes) : null,
    vindbaarheid: a.type === 'website' ? metWpVindbaarheid(vindbaarheidUit(attributes), attributes, a.value) : null,
    open,
    closed: findings.filter((f) => f.resolved_at || f.accepted_at).map(detail),
    bedrijfskritisch: context ? { aan: kritiekReden !== null, reden: kritiekReden, klant: a.kritiek ?? null } : null,
  };
}

/**
 * Eén zin: waarom deze actie bovenaan staat. Acties staan op gewicht (ernst, zekerheid,
 * bereikbaarheid vanaf internet, actief misbruik), niet per onderdeel waar je naar kijkt.
 */
export function waaromBovenaan(a: Pick<DashboardAction, 'level' | 'kritiek'>, totaal: number, vanafInternet: boolean): string {
  const reden = a.kritiek
    ? `jullie bedrijf draait op ${a.kritiek}, dus problemen daar tellen zwaarder`
    : a.level === 'crit'
      ? 'het is ernstig en moet snel opgelost worden'
      : vanafInternet
        ? 'het is vanaf internet bereikbaar, dus ook voor aanvallers'
        : 'het is de zwaarste bevinding die we nu zien';
  if (totaal <= 1) return `Dit is je enige open actie: ${reden}.`;
  return `Staat bovenaan van je ${totaal} acties, want ${reden}.`;
}

// Waar draait je bedrijf op? (Erik, 2-12-2026: "keep it stupid and simple") ----------------

export type KernSoort = 'mail' | 'inlog-op-afstand' | 'systeem' | 'webshop' | 'website' | 'klant';

export interface KernKandidaat {
  assetId: string;
  /** Volledige naam, zoals overal in Qbicle. */
  label: string;
  soort: KernSoort;
  /** Twee à drie woorden: "Je e-mail". */
  titel: string;
  /** Eén zin in gewone taal: waarom dit ertoe doet. */
  waarom: string;
  /** Qbicle stelt dit zelf voor (zonder keuze van de klant). */
  voorstel: boolean;
  /** Telt nu zwaarder mee. */
  gekozen: boolean;
}

export interface Bedrijfskern {
  /** QBICLE_SCORE_CONTEXT staat aan voor deze organisatie. */
  aan: boolean;
  /** De klant heeft minstens één keer zelf gekozen. */
  bevestigd: boolean;
  kandidaten: KernKandidaat[];
  /** Open acties die over een gekozen onderdeel gaan: die staan daardoor hoger. */
  acties: number;
  /** De bovenste van die acties, als voorbeeld. */
  voorbeeld: string | null;
  urgentieMet: number;
  urgentieZonder: number;
  /** Acties die door deze keuze urgent worden (zonder waren ze dat niet). */
  nieuwUrgent: number;
  /** Door deze keuze gaat de urgentie naar Direct oppakken (zonder was het lager). */
  naarDirect: boolean;
  /** Daarbij speelt een vastgesteld lek dat gijzelsoftwarebendes gebruiken. */
  gijzelsoftware: boolean;
}

const KERN_TEKST: Record<KernSoort, { titel: string; waarom: string }> = {
  mail: { titel: 'Je e-mail', waarom: 'Zonder mail ligt het werk stil.' },
  'inlog-op-afstand': { titel: 'Inloggen op afstand', waarom: 'Hier loggen medewerkers van buitenaf in. Via deze deur komt gijzelsoftware het vaakst binnen.' },
  systeem: { titel: 'Een systeem van jullie', waarom: 'Je hebt dit adres zelf vastgelegd als systeem waar jullie op draaien.' },
  webshop: { titel: 'Je webshop', waarom: 'Valt die uit of lekt die, dan verkoop je niets en zijn klantgegevens in gevaar.' },
  website: { titel: 'Je website', waarom: 'Kies dit als klanten hier bestellen, boeken of inloggen.' },
  klant: { titel: 'Door jullie gekozen', waarom: 'Je hebt aangegeven dat jullie hierop draaien.' },
};

const KERN_VOLGORDE: KernSoort[] = ['mail', 'inlog-op-afstand', 'systeem', 'webshop', 'klant', 'website'];
const MAX_KANDIDATEN = 6;

/**
 * Het voorstel "waar draait je bedrijf op?": wat Qbicle zelf al ziet (mail, inloggen op afstand,
 * webshop, ...), met wat het doet: hoeveel acties daardoor hoger staan en de urgentie met en zonder.
 * Alleen met QBICLE_SCORE_CONTEXT; anders aan=false en verder leeg.
 */
export async function getBedrijfskern(p: Pick<Platform, 'pool'>, userId: string, organizationId: string): Promise<Bedrijfskern> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const leeg: Bedrijfskern = { aan: false, bevestigd: false, kandidaten: [], acties: 0, voorbeeld: null, urgentieMet: 0, urgentieZonder: 0, nieuwUrgent: 0, naarDirect: false, gijzelsoftware: false };
  if (!scoreContextAan(organizationId)) return leeg;
  const l = await load(p, organizationId, new Date());
  const actief = l.assets.filter((a) => a.status === 'actief');
  const byId = new Map(l.assets.map((a) => [a.id, a]));
  const open = l.findings.filter((f) => !f.resolved_at && !f.accepted_at);
  // Wat Qbicle zelf zou kiezen, los van eerdere keuzes van de klant.
  const voorstel = bepaalKritiek({
    assets: actief.map((a) => ({ ...a, kritiek: null })),
    findings: open,
    systeemAdressen: await systeemAdressen(p, organizationId),
  });
  // Alleen als voorstel (telt pas mee na een klik): webshop en inlogadressen herkend aan de naam.
  const NAAM_INLOG = /^(vpn|sslvpn|remote|citrix|rdp|rdweb|vdi|werkplek|thuiswerk)\d*\./i;
  const NAAM_SHOP = /shop|winkel|bestel|store/i;
  const kandidaten: KernKandidaat[] = [];
  const gezienHost = new Set<string>();
  for (const a of actief) {
    const auto = voorstel.get(a.id);
    const host = hostVan(a.value);
    const naamInlog = (a.type === 'host' || a.type === 'website') && NAAM_INLOG.test(host);
    const isWebsite = a.type === 'website';
    if (!auto && !a.kritiek && !l.kritiek.has(a.id) && !isWebsite && !naamInlog) continue;
    if (a.type !== 'mailserver' && gezienHost.has(host)) continue;
    gezienHost.add(host);
    const soort: KernSoort = auto ?? (naamInlog ? 'inlog-op-afstand' : isWebsite ? (NAAM_SHOP.test(host) ? 'webshop' : 'website') : 'klant');
    const isVoorstel = Boolean(auto) || naamInlog || soort === 'webshop';
    kandidaten.push({ assetId: a.id, label: assetLabel(a), soort, ...KERN_TEKST[soort], voorstel: isVoorstel, gekozen: l.kritiek.has(a.id) });
  }
  const bevestigd = l.assets.some((a) => a.kritiek != null);
  // Nog niet bevestigd: het voorstel staat al aangevinkt, en we laten zien wat het voorstel doet.
  if (!bevestigd) for (const k of kandidaten) k.gekozen ||= k.voorstel;
  kandidaten.sort((x, y) => Number(y.gekozen) - Number(x.gekozen) || KERN_VOLGORDE.indexOf(x.soort) - KERN_VOLGORDE.indexOf(y.soort) || x.label.localeCompare(y.label));
  const gekozen = new Map<string, KritiekReden>([...l.kritiek]);
  for (const k of kandidaten) if (k.gekozen && !gekozen.has(k.assetId)) gekozen.set(k.assetId, 'klant');
  const met = scoreAt({ ...l, kritiek: gekozen }, byId, null, []);
  const zonder = scoreAt({ ...l, kritiek: new Map() }, byId, null, []);
  const fpAsset = new Map(open.map((f) => [f.fingerprint, f.asset_id]));
  const opKern = (fp: string) => gekozen.has(fpAsset.get(fp) ?? '');
  const acties = new Set(met.contributions.filter((c) => c.weight > 0 && opKern(c.fingerprint)).map((c) => c.action));
  const top = met.topActions.find((t) => t.fingerprints.some(opKern));
  // Urgent zoals de actielijst het telt: gewicht vanaf CRIT_WEIGHT, of een vastgesteld KEV-lek (dat is het met én zonder).
  const kevFp = new Set(open.filter((f) => f.certainty === 'vastgesteld' && (l.vulns.get(f.id) ?? []).some((v) => v.in_kev)).map((f) => f.fingerprint));
  const perActie = (r: ScoreResult) => {
    const m = new Map<string, number>();
    for (const c of r.contributions) if (c.weight > 0) m.set(c.action, (m.get(c.action) ?? 0) + c.weight);
    return m;
  };
  const kevActie = new Set(met.contributions.filter((c) => kevFp.has(c.fingerprint)).map((c) => c.action));
  const wMet = perActie(met);
  const wZonder = perActie(zonder);
  const nieuwUrgent = [...wMet].filter(([a, w]) => !kevActie.has(a) && w >= CRIT_WEIGHT && (wZonder.get(a) ?? 0) < CRIT_WEIGHT).length;
  return {
    aan: true,
    bevestigd,
    kandidaten: kandidaten.slice(0, Math.max(MAX_KANDIDATEN, kandidaten.filter((k) => k.gekozen).length)),
    acties: acties.size,
    voorbeeld: top?.title ?? null,
    urgentieMet: met.urgency,
    urgentieZonder: zonder.urgency,
    nieuwUrgent,
    naarDirect: met.band.key === 'direct' && zonder.band.key !== 'direct',
    gijzelsoftware: met.bandRaisedByRansomware,
  };
}

/**
 * Mail namens jou aan: de actie "DMARC strenger zetten" volgt onze eigen controle op de rapporten
 * (Erik 4-12-2026). Kijken we nog mee en hoeft er niets, dan is het ter info ("Wij kijken mee"),
 * geen aandachtspunt. Het gewicht in het getal blijft: nog niet beschermd is niet in orde.
 * Bij meerdere domeinen telt het domein waar nu iets moet gebeuren.
 */
/** Meer domeinen met deze actie: de gewone tekst. */
const DMARC_KAART_MAX_DOMEINEN = 5;

async function dmarcActieUitControle(
  p: Pick<Platform, 'pool'> & { dns?: Platform['dns'] },
  organizationId: string,
  actions: DashboardAction[],
  domeinIds: Set<string> | undefined,
): Promise<void> {
  const actie = actions.find((a) => a.key === 'dmarc-aanscherpen');
  const dns = p.dns;
  if (!actie || !domeinIds?.size || !dns || !dmarcAan() || !ontvangstAan()) return;
  const adres = await zoekOntvangstAdres(p.pool, organizationId, 'dmarc');
  if (!adres?.actief) return;
  const doms = [...domeinIds];
  // Veel domeinen: de gewone tekst (anders bezet één dashboard de databaseverbindingen).
  if (doms.length > DMARC_KAART_MAX_DOMEINEN) return;
  // Twee tegelijk en samen binnen één tijdgrens: een trage nameserver mag het dashboard niet ophouden.
  const tot = Date.now() + 2000;
  const kaarten: DmarcKaart[] = [];
  for (let i = 0; i < doms.length; i += 2) {
    const rest = tot - Date.now();
    if (rest <= 0) return;
    const deel = await Promise.all(doms.slice(i, i + 2).map((id) => dmarcKaartVanDomein({ pool: p.pool, dns }, organizationId, id, adres.adres, rest)));
    for (const k of deel) if (k) kaarten.push(k);
  }
  // Niet gecontroleerd bij één van de domeinen: dan de gewone tekst (nooit "in orde").
  if (!kaarten.length || kaarten.length < doms.length) return;
  const volgorde = ['vraag', 'instellen', 'kan', 'meekijken-aanzetten', 'wacht'] as const;
  const k = [...kaarten].sort((x, y) => volgorde.indexOf(x.soort) - volgorde.indexOf(y.soort))[0]!;
  actie.title = k.titel;
  actie.why = k.zin;
  actie.forWho = k.forWho;
  if (k.info) actie.level = 'info';
}
