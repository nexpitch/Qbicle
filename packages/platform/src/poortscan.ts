import { Resolver } from 'node:dns/promises';
import { request } from 'node:http';
import {
  AdresFout,
  bewijsVerlopen,
  bronIps,
  controleerPeriode,
  deelIn,
  FREQUENTIES,
  impactOverzicht,
  IMPACT_VERSIE,
  magScannen,
  mailOpDomein,
  methodesVoor,
  parseAdressen,
  poortscanAan,
  PROFIELEN,
  ptrOnderDomein,
  VOORWAARDEN_VERSIE,
  WEBBESTAND_PAD,
  WEBBESTAND_PREFIX,
  webbestandKlopt,
  type BewijsMethode,
  type Frequentie,
  type ImpactOverzicht,
  type IpGegevens,
  type OpdrachtStatus,
  type PoortBevinding,
  type Profiel,
  type RdapGegevens,
  type Regel,
  type Soort,
} from '@qbicle/poortscan';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { ADMIN_MAILBOXES } from './domains.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid, resolveAccess } from './organizations.ts';
import { hashToken, looksLikeToken, newToken, newVerificationCode } from './tokens.ts';

/**
 * Poortscan met scanopdracht (ontwerp: docs/poortscan.md).
 *
 * Volgorde voor de klant:
 *   1. adressen opgeven: we zoeken op van wie elk adres is (RIPE/RDAP, reverse DNS)
 *      en sluiten CDN's, providermodems en (zonder bevestiging) gedeelde hosting uit;
 *   2. per adres bewijzen dat de klant het beheert;
 *   3. het impactoverzicht lezen en de opdracht tekenen. Tekenen kan alleen een
 *      eigenaar van de organisatie zelf (niet via een IT-partner), die verklaart
 *      dat hij namens het bedrijf mag tekenen;
 *   4. pas dan plant de runner scans, binnen periode en tijdvenster.
 *
 * Alles hier staat achter de feature-vlag QBICLE_POORTSCAN (standaard uit).
 */

type UserActor = Actor & { userId: string };

/** Openbare bronnen over een IP-adres; in tests vervangen. */
export interface IpBron {
  rdap(ip: string): Promise<RdapGegevens | null>;
  ptr(ip: string): Promise<string[]>;
  /** A- en AAAA-records van een naam. */
  adressenVan(naam: string): Promise<string[]>;
  /** Inhoud van http://<ip>/.well-known/qbicle-scanopdracht.txt, of null. */
  webbestand(ip: string): Promise<string | null>;
}

export class NietBeschikbaar extends PlatformError {
  constructor() {
    super('geen_toegang', 'Poortscannen is nog niet beschikbaar. We zetten het aan zodra de juridische toets klaar is.');
  }
}

export function vereisPoortscan(): void {
  if (!poortscanAan()) throw new NietBeschikbaar();
}

// --- Echte bronnen ------------------------------------------------------------------------

function mailsUitRdap(entiteiten: unknown[]): string[] {
  const uit = new Set<string>();
  const loop = (e: unknown) => {
    if (!e || typeof e !== 'object') return;
    const o = e as { vcardArray?: unknown[]; entities?: unknown[] };
    const kaart = Array.isArray(o.vcardArray) ? (o.vcardArray[1] as unknown[]) : [];
    for (const veld of Array.isArray(kaart) ? kaart : []) {
      if (Array.isArray(veld) && veld[0] === 'email' && typeof veld[3] === 'string') uit.add(veld[3].toLowerCase());
    }
    for (const sub of o.entities ?? []) loop(sub);
  };
  for (const e of entiteiten) loop(e);
  return [...uit];
}

function orgUitRdap(entiteiten: unknown[]): string | null {
  for (const e of entiteiten) {
    const o = e as { roles?: string[]; vcardArray?: unknown[] };
    if (!o?.roles?.includes('registrant')) continue;
    const kaart = Array.isArray(o.vcardArray) ? (o.vcardArray[1] as unknown[]) : [];
    for (const veld of kaart) if (Array.isArray(veld) && veld[0] === 'fn' && typeof veld[3] === 'string') return veld[3];
  }
  return null;
}

/** RDAP via RIPE (die verwijst zelf door naar ARIN, APNIC, enz.), reverse DNS en een kale HTTP-GET. */
export function systeemIpBron(): IpBron {
  const r = new Resolver({ timeout: 5000, tries: 2 });
  return {
    async rdap(ip) {
      const res = await fetch(`https://rdap.db.ripe.net/ip/${encodeURIComponent(ip)}`, {
        headers: { accept: 'application/rdap+json' },
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      if (!res?.ok) return null;
      const j = (await res.json().catch(() => null)) as { name?: string; startAddress?: string; endAddress?: string; handle?: string; entities?: unknown[] } | null;
      if (!j) return null;
      const ent = j.entities ?? [];
      return { netnaam: j.name ?? null, organisatie: orgUitRdap(ent), bereik: j.handle ?? null, contactMails: mailsUitRdap(ent) };
    },
    async ptr(ip) {
      return r.reverse(ip).catch(() => []);
    },
    async adressenVan(naam) {
      const [a, aaaa] = await Promise.all([r.resolve4(naam).catch(() => []), r.resolve6(naam).catch(() => [])]);
      return [...a, ...aaaa];
    },
    webbestand(ip) {
      // Kale GET op het adres zelf: geen redirects volgen, hooguit 4 KB, 5 seconden.
      return new Promise((resolve) => {
        const req = request({ host: ip, port: 80, path: WEBBESTAND_PAD, method: 'GET', timeout: 5000, headers: { 'user-agent': 'Qbicle-eigendomscheck/1.0' } }, (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            return resolve(null);
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (d: string) => {
            body += d;
            if (body.length > 4096) req.destroy();
          });
          res.on('end', () => resolve(body.slice(0, 4096)));
          res.on('error', () => resolve(null));
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(null));
        req.end();
      });
    },
  };
}

function bron(p: Platform): IpBron {
  return p.ipbron ?? systeemIpBron();
}

// --- Gegevens ----------------------------------------------------------------------------

export interface ScanDoel {
  id: string;
  adres: string;
  soort: Soort;
  partij: string | null;
  regel: Regel;
  uitleg: string;
  bevestigd: boolean;
  bewijsMethode: BewijsMethode | null;
  bewijsAt: Date | null;
  bewijsGeldig: boolean;
  /** Methodes die voor dit adres tellen. */
  methodes: BewijsMethode[];
  /** Contactadressen uit RIPE waar een bevestigingslink heen kan. */
  ripeMails: string[];
  mailNaar: string | null;
  /** Wat de klant op de webserver zet bij methode webbestand. */
  webbestand: { url: string; inhoud: string };
  ptr: string[];
  /** Klaar om te scannen zodra de opdracht getekend is. */
  klaar: boolean;
}

export interface ScanRun {
  id: string;
  status: 'gepland' | 'bezig' | 'klaar' | 'gestopt' | 'overgeslagen' | 'mislukt';
  geplandOp: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  bronIp: string | null;
  pogingen: number;
  bevindingen: PoortBevinding[];
  melding: string | null;
}

export interface Scanopdracht {
  id: string;
  organizationId: string;
  naam: string;
  status: OpdrachtStatus;
  frequentie: Frequentie;
  profiel: Profiel;
  vanaf: Date;
  tot: Date;
  uurVan: number;
  uurTot: number;
  perSeconde: number;
  getekend: { naam: string; functie: string; email: string; at: Date; voorwaardenVersie: string } | null;
  ingetrokkenAt: Date | null;
  createdAt: Date;
  doelen: ScanDoel[];
}

export interface ScanopdrachtDetail extends Scanopdracht {
  impact: ImpactOverzicht;
  runs: ScanRun[];
  /** Mag deze gebruiker tekenen (eigenaar, direct lid)? */
  magTekenen: boolean;
  magBeheren: boolean;
  /** Waarom tekenen nog niet kan, of null. */
  nietKlaar: string | null;
  /** De tekst die getekend wordt. */
  tekst: string;
  bronIps: string[];
}

interface OpdrachtRow {
  id: string;
  organization_id: string;
  naam: string;
  status: OpdrachtStatus;
  frequentie: Frequentie;
  profiel: Profiel;
  vanaf: Date;
  tot: Date;
  uur_van: number;
  uur_tot: number;
  per_seconde: number;
  getekend_naam: string | null;
  getekend_functie: string | null;
  getekend_email: string | null;
  getekend_at: Date | null;
  voorwaarden_versie: string | null;
  ingetrokken_at: Date | null;
  created_at: Date;
}

interface DoelRow {
  id: string;
  opdracht_id: string;
  adres: string;
  soort: Soort;
  partij: string | null;
  regel: Regel;
  bron: { rdap?: RdapGegevens | null; ptr?: string[]; uitleg?: string };
  bevestigd: boolean;
  bewijs_code: string;
  bewijs_methode: BewijsMethode | null;
  bewijs_at: Date | null;
  mail_naar: string | null;
}

const OPDRACHT_COLS = `id, organization_id, naam, status, frequentie, profiel, vanaf, tot, uur_van, uur_tot, per_seconde,
  getekend_naam, getekend_functie, getekend_email, getekend_at, voorwaarden_versie, ingetrokken_at, created_at`;
const DOEL_COLS = `id, opdracht_id, host(adres) AS adres, soort, partij, regel, bron, bevestigd, bewijs_code, bewijs_methode, bewijs_at, mail_naar`;

export function doelKlaar(d: Pick<DoelRow, 'regel' | 'bevestigd' | 'bewijs_methode' | 'bewijs_at'>, nu = new Date()): boolean {
  if (d.regel === 'uitsluiten') return false;
  if (d.regel === 'bevestiging' && !d.bevestigd) return false;
  return Boolean(d.bewijs_methode && d.bewijs_at && !bewijsVerlopen(d.bewijs_methode, d.bewijs_at, nu));
}

function toDoel(r: DoelRow): ScanDoel {
  const nu = new Date();
  return {
    id: r.id,
    adres: r.adres,
    soort: r.soort,
    partij: r.partij,
    regel: r.regel,
    uitleg: r.bron.uitleg ?? '',
    bevestigd: r.bevestigd,
    bewijsMethode: r.bewijs_methode,
    bewijsAt: r.bewijs_at,
    bewijsGeldig: Boolean(r.bewijs_methode && r.bewijs_at && !bewijsVerlopen(r.bewijs_methode, r.bewijs_at, nu)),
    methodes: methodesVoor(r.soort),
    ripeMails: r.bron.rdap?.contactMails ?? [],
    mailNaar: r.mail_naar,
    webbestand: { url: `http://${r.adres.includes(':') ? `[${r.adres}]` : r.adres}${WEBBESTAND_PAD}`, inhoud: `${WEBBESTAND_PREFIX}${r.bewijs_code}` },
    ptr: r.bron.ptr ?? [],
    klaar: doelKlaar(r, nu),
  };
}

function toOpdracht(r: OpdrachtRow, doelen: DoelRow[]): Scanopdracht {
  return {
    id: r.id,
    organizationId: r.organization_id,
    naam: r.naam,
    status: r.status,
    frequentie: r.frequentie,
    profiel: r.profiel,
    vanaf: r.vanaf,
    tot: r.tot,
    uurVan: r.uur_van,
    uurTot: r.uur_tot,
    perSeconde: r.per_seconde,
    getekend: r.getekend_at
      ? { naam: r.getekend_naam ?? '', functie: r.getekend_functie ?? '', email: r.getekend_email ?? '', at: r.getekend_at, voorwaardenVersie: r.voorwaarden_versie ?? '' }
      : null,
    ingetrokkenAt: r.ingetrokken_at,
    createdAt: r.created_at,
    doelen: doelen.map(toDoel),
  };
}

/**
 * Domeinen die zwaar genoeg bevestigd zijn om als basis voor IP-bewijs te dienen.
 * Een willekeurig eigen mailadres op het domein is genoeg voor passieve scans, maar
 * niet voor een poortscan: dan kan elke medewerker met een mailbox het bedrijf laten
 * scannen (securityreview, docs/security/baseline.md). Daarom alleen DNS-TXT of een
 * bevestiging via een vaste beheermailbox (admin@, postmaster@, ...).
 */
export async function sterkBevestigdeDomeinen(q: Queryable, organizationId: string): Promise<string[]> {
  const rows = await many<{ name: string }>(
    q,
    `SELECT d.name FROM domain d
      WHERE d.organization_id = $1 AND d.verified_at IS NOT NULL
        AND (d.verification_method = 'dns-txt'
             OR EXISTS (SELECT 1 FROM domain_email_challenge c
                         WHERE c.domain_id = d.id AND c.used_at IS NOT NULL
                           AND lower(split_part(c.address::text, '@', 1)) = ANY($2::text[])))
      ORDER BY d.name COLLATE "C"`,
    [organizationId, [...ADMIN_MAILBOXES]],
  );
  return rows.map((r) => r.name);
}

async function geverifieerdeDomeinen(p: Platform, organizationId: string): Promise<string[]> {
  return sterkBevestigdeDomeinen(p.pool, organizationId);
}

async function laadOpdracht(p: Platform, organizationId: string, id: string): Promise<{ o: OpdrachtRow; doelen: DoelRow[] }> {
  if (!isUuid(id)) throw notFound('Deze scanopdracht');
  const o = await one<OpdrachtRow>(p.pool, `SELECT ${OPDRACHT_COLS} FROM scanopdracht WHERE id = $1 AND organization_id = $2`, [id, organizationId]);
  if (!o) throw notFound('Deze scanopdracht');
  const doelen = await many<DoelRow>(p.pool, `SELECT ${DOEL_COLS} FROM scandoel WHERE opdracht_id = $1 ORDER BY adres`, [id]);
  return { o, doelen };
}

// --- Aanmaken en indelen ----------------------------------------------------------------

export interface ScanopdrachtInvoer {
  naam: string;
  adressen: string;
  frequentie: Frequentie;
  profiel: Profiel;
  /** Datum (JJJJ-MM-DD). */
  vanaf: string;
  tot: string;
  uurVan: number;
  uurTot: number;
}

function datum(s: string, eindVanDag: boolean): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(NaN);
  return new Date(`${s}T${eindVanDag ? '23:59:59' : '00:00:00'}+01:00`);
}

/**
 * Bewijs dat we meteen kunnen vaststellen: een RIPE-contact op een bevestigd domein,
 * of een PTR-naam onder een bevestigd domein die terugwijst naar het adres.
 */
async function automatischBewijs(
  ib: IpBron,
  ip: string,
  soort: Soort,
  g: IpGegevens,
  domeinen: string[],
): Promise<{ methode: BewijsMethode; detail: Record<string, unknown> } | null> {
  const methodes = methodesVoor(soort);
  if (methodes.includes('ripe-domein')) {
    const mail = g.rdap?.contactMails.find((m) => mailOpDomein(m, domeinen));
    if (mail) return { methode: 'ripe-domein', detail: { contact: mail, domein: mailOpDomein(mail, domeinen) } };
  }
  if (methodes.includes('ptr')) {
    for (const naam of g.ptr) {
      const domein = ptrOnderDomein(naam, domeinen);
      if (!domein) continue;
      const terug = await ib.adressenVan(naam).catch(() => []);
      if (terug.map((a) => a.toLowerCase()).includes(ip.toLowerCase())) return { methode: 'ptr', detail: { ptr: naam, domein } };
    }
  }
  return null;
}

export async function maakScanopdracht(p: Platform, actor: UserActor, organizationId: string, invoer: ScanopdrachtInvoer): Promise<Scanopdracht> {
  vereisPoortscan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const naam = invoer.naam.trim();
  if (!naam || naam.length > 120) throw new PlatformError('ongeldige_invoer', 'Geef de scanopdracht een korte naam.');
  if (!(FREQUENTIES as readonly string[]).includes(invoer.frequentie)) throw new PlatformError('ongeldige_invoer', 'Kies hoe vaak we mogen scannen.');
  if (!(invoer.profiel in PROFIELEN)) throw new PlatformError('ongeldige_invoer', 'Kies welke poorten we bekijken.');
  let adressen: string[];
  try {
    adressen = parseAdressen(invoer.adressen);
  } catch (err) {
    if (err instanceof AdresFout) throw new PlatformError('ongeldige_invoer', err.message);
    throw err;
  }
  const vanaf = datum(invoer.vanaf, false);
  const tot = datum(invoer.tot, true);
  const fout = controleerPeriode({ vanaf, tot, uurVan: invoer.uurVan, uurTot: invoer.uurTot }, new Date());
  if (fout) throw new PlatformError('ongeldige_invoer', fout);

  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  const domeinen = await geverifieerdeDomeinen(p, organizationId);
  const ib = bron(p);
  const ingedeeld = await Promise.all(
    adressen.map(async (ip) => {
      const [rdap, ptr] = await Promise.all([ib.rdap(ip).catch(() => null), ib.ptr(ip).catch(() => [])]);
      const g: IpGegevens = { rdap, ptr, ip };
      const indeling = deelIn(g, [org?.name ?? '', ...domeinen.map((d) => d.split('.')[0] ?? '')]);
      const bewijs = indeling.regel === 'uitsluiten' ? null : await automatischBewijs(ib, ip, indeling.soort, g, domeinen);
      return { ip, g, indeling, bewijs };
    }),
  );

  const id = await withTransaction(p.pool, async (q) => {
    const r = await q.query<{ id: string }>(
      `INSERT INTO scanopdracht (organization_id, naam, frequentie, profiel, vanaf, tot, uur_van, uur_tot, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [organizationId, naam, invoer.frequentie, invoer.profiel, vanaf, tot, invoer.uurVan, invoer.uurTot, actor.userId],
    );
    const oid = r.rows[0]!.id;
    for (const d of ingedeeld) {
      await q.query(
        `INSERT INTO scandoel (opdracht_id, adres, soort, partij, regel, bron, bewijs_code, bewijs_methode, bewijs_at, bewijs_detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          oid,
          d.ip,
          d.indeling.soort,
          d.indeling.partij,
          d.indeling.regel,
          JSON.stringify({ rdap: d.g.rdap, ptr: d.g.ptr, uitleg: d.indeling.uitleg }),
          newVerificationCode(),
          d.bewijs?.methode ?? null,
          d.bewijs ? new Date() : null,
          d.bewijs ? JSON.stringify(d.bewijs.detail) : null,
        ],
      );
    }
    await audit(q, actor, {
      organizationId,
      action: 'poortscan.opdracht_aangemaakt',
      subject: oid,
      detail: { adressen: ingedeeld.map((d) => ({ adres: d.ip, soort: d.indeling.soort, regel: d.indeling.regel, bewijs: d.bewijs?.methode ?? null })) },
    });
    return oid;
  });
  const { o, doelen } = await laadOpdracht(p, organizationId, id);
  return toOpdracht(o, doelen);
}

export async function listScanopdrachten(p: Platform, userId: string, organizationId: string): Promise<Scanopdracht[]> {
  vereisPoortscan();
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const rows = await many<OpdrachtRow>(p.pool, `SELECT ${OPDRACHT_COLS} FROM scanopdracht WHERE organization_id = $1 ORDER BY created_at DESC`, [organizationId]);
  const doelen = rows.length
    ? await many<DoelRow>(p.pool, `SELECT ${DOEL_COLS} FROM scandoel WHERE opdracht_id = ANY($1::uuid[]) ORDER BY adres`, [rows.map((r) => r.id)])
    : [];
  return rows.map((r) => toOpdracht(r, doelen.filter((d) => d.opdracht_id === r.id)));
}

const NL_DATUM = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

/** De tekst die de ondertekenaar ziet en die we bij het tekenen letterlijk bewaren. */
export function scanopdrachtTekst(orgNaam: string, o: Scanopdracht, bron: string[]): string {
  const adressen = o.doelen.filter((d) => d.klaar).map((d) => d.adres);
  const uitgesloten = o.doelen.filter((d) => !d.klaar).map((d) => d.adres);
  const venster = o.uurVan === o.uurTot ? 'de hele dag' : `tussen ${o.uurVan}:00 en ${o.uurTot}:00 (Nederlandse tijd)`;
  return [
    `Scanopdracht "${o.naam}" (versie ${VOORWAARDEN_VERSIE})`,
    '',
    `${orgNaam} geeft Qbicle (handelsnaam van Nexpitch BV) opdracht en toestemming om de hieronder genoemde IP-adressen van buitenaf te controleren op open poorten en de diensten die daarop draaien.`,
    '',
    `Adressen: ${adressen.join(', ') || '(geen)'}`,
    uitgesloten.length ? `Niet in deze opdracht (uitgesloten of zonder bewijs): ${uitgesloten.join(', ')}` : '',
    `Periode: ${NL_DATUM.format(o.vanaf)} tot en met ${NL_DATUM.format(o.tot)}, ${o.frequentie}, ${venster}.`,
    `Omvang: ${PROFIELEN[o.profiel].length} poorten per adres (profiel ${o.profiel}), hooguit ${o.perSeconde} verbindingen per seconde.`,
    bron.length ? `Scanadressen van Qbicle: ${bron.join(', ')}.` : '',
    '',
    'Qbicle doet alleen het volgende: per poort één gewone verbinding openen en de eerste regel lezen die de dienst zelf stuurt. Qbicle doet geen inlogpogingen, raadt geen wachtwoorden, probeert geen kwetsbaarheden uit en belast de systemen niet bewust zwaar.',
    'De ondertekenaar verklaart: (1) bevoegd te zijn om namens de organisatie deze opdracht te geven; (2) dat de adressen van de organisatie zijn of door haar beheerd worden, en dat zij er toestemming voor mag geven; (3) het impactoverzicht te hebben gelezen, inclusief de kleine kans dat oude apparatuur hapert.',
    'De opdracht kan op elk moment in Qbicle worden ingetrokken; lopende scans stoppen dan direct.',
  ]
    .filter((r, i, a) => r !== '' || a[i - 1] !== '')
    .join('\n');
}

function nietKlaarReden(o: Scanopdracht): string | null {
  if (o.status !== 'concept') return null;
  if (!o.doelen.some((d) => d.klaar)) return 'Nog geen enkel adres heeft geldig bewijs. Rond eerst het bewijs per adres af.';
  return null;
}

export async function getScanopdracht(p: Platform, userId: string, organizationId: string, id: string): Promise<ScanopdrachtDetail> {
  vereisPoortscan();
  const access = await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const { o: row, doelen } = await laadOpdracht(p, organizationId, id);
  const o = toOpdracht(row, doelen);
  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  const runs = await many<{
    id: string;
    status: ScanRun['status'];
    gepland_op: Date;
    started_at: Date | null;
    finished_at: Date | null;
    bron_ip: string | null;
    pogingen: number;
    bevindingen: PoortBevinding[];
    melding: string | null;
  }>(p.pool, `SELECT id, status, gepland_op, started_at, finished_at, bron_ip, pogingen, bevindingen, melding FROM poortscan_run WHERE opdracht_id = $1 ORDER BY gepland_op DESC LIMIT 12`, [id]);
  const bronnen = bronIps();
  return {
    ...o,
    impact: impactOverzicht(Math.max(1, o.doelen.filter((d) => d.regel !== 'uitsluiten').length), o.profiel, o.perSeconde),
    runs: runs.map((r) => ({
      id: r.id,
      status: r.status,
      geplandOp: r.gepland_op,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      bronIp: r.bron_ip,
      pogingen: r.pogingen,
      bevindingen: r.bevindingen,
      melding: r.melding,
    })),
    magTekenen: access.role === 'eigenaar' && access.via === 'lid',
    magBeheren: access.role !== 'lezer',
    nietKlaar: nietKlaarReden(o),
    tekst: scanopdrachtTekst(org?.name ?? '', o, bronnen),
    bronIps: bronnen,
  };
}

// --- Bewijs per adres ---------------------------------------------------------------------

async function laadDoel(p: Platform, organizationId: string, opdrachtId: string, doelId: string): Promise<{ o: OpdrachtRow; d: DoelRow }> {
  const { o, doelen } = await laadOpdracht(p, organizationId, opdrachtId);
  const d = doelen.find((x) => x.id === doelId);
  if (!d) throw notFound('Dit adres');
  if (o.status !== 'concept') throw new PlatformError('conflict', 'Deze scanopdracht is al getekend. Maak een nieuwe opdracht om adressen te wijzigen.');
  return { o, d };
}

async function zetBewijs(p: Platform, actor: Actor, organizationId: string, d: DoelRow, methode: BewijsMethode, detail: Record<string, unknown>): Promise<void> {
  await p.pool.query(`UPDATE scandoel SET bewijs_methode = $2, bewijs_at = now(), bewijs_detail = $3 WHERE id = $1`, [d.id, methode, JSON.stringify(detail)]);
  await audit(p.pool, actor, { organizationId, action: 'poortscan.bewijs_geldig', subject: d.id, detail: { adres: d.adres, methode, ...detail } });
}

export type BewijsUitslag = { ok: true; methode: BewijsMethode } | { ok: false; melding: string } | { ok: 'mail'; naar: string };

/**
 * Controleer of start een bewijs. ptr en webbestand: nu controleren.
 * ripe-mail: bevestigingslink naar een RIPE-contact van dit bereik.
 */
export async function controleerBewijs(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  opdrachtId: string,
  doelId: string,
  invoer: { methode: BewijsMethode; mailNaar?: string | undefined },
): Promise<BewijsUitslag> {
  vereisPoortscan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const { d } = await laadDoel(p, organizationId, opdrachtId, doelId);
  if (!methodesVoor(d.soort).includes(invoer.methode)) {
    return { ok: false, melding: d.regel === 'uitsluiten' ? 'Dit adres is uitgesloten en kan niet gescand worden.' : 'Deze methode telt niet voor dit soort adres.' };
  }
  const ib = bron(p);
  const domeinen = await geverifieerdeDomeinen(p, organizationId);

  if (invoer.methode === 'webbestand') {
    const inhoud = await ib.webbestand(d.adres).catch(() => null);
    if (inhoud === null) return { ok: false, melding: `We konden ${WEBBESTAND_PAD} niet ophalen op http://${d.adres}. Staat het bestand er, en is poort 80 bereikbaar?` };
    if (!webbestandKlopt(inhoud, d.bewijs_code)) return { ok: false, melding: 'Het bestand staat er, maar de code klopt niet. Kopieer de regel precies.' };
    await zetBewijs(p, actor, organizationId, d, 'webbestand', { url: `http://${d.adres}${WEBBESTAND_PAD}` });
    return { ok: true, methode: 'webbestand' };
  }

  if (invoer.methode === 'ptr' || invoer.methode === 'ripe-domein') {
    const g: IpGegevens = { rdap: d.bron.rdap ?? null, ptr: await ib.ptr(d.adres).catch(() => []), ip: d.adres };
    if (invoer.methode === 'ripe-domein') g.rdap = (await ib.rdap(d.adres).catch(() => null)) ?? g.rdap;
    const b = await automatischBewijs(ib, d.adres, d.soort, g, domeinen);
    if (b && b.methode === invoer.methode) {
      await zetBewijs(p, actor, organizationId, d, b.methode, b.detail);
      return { ok: true, methode: b.methode };
    }
    return {
      ok: false,
      melding:
        invoer.methode === 'ptr'
          ? `De reverse-DNS-naam van ${d.adres} ligt niet onder een bevestigd domein, of wijst niet terug naar dit adres. Vraag je provider of hoster de PTR in te stellen op bijvoorbeeld server.${domeinen[0] ?? 'jouwdomein.nl'}. Let op: alleen domeinen die via DNS of een beheermailbox (admin@, postmaster@) bevestigd zijn tellen mee.`
          : 'Geen van de RIPE-contacten van dit bereik ligt op een domein dat je in Qbicle hebt bevestigd.',
    };
  }

  // ripe-mail
  const contacten = d.bron.rdap?.contactMails ?? [];
  const naar = (invoer.mailNaar ?? '').trim().toLowerCase();
  if (!contacten.includes(naar)) return { ok: false, melding: 'Kies een van de contactadressen die RIPE voor dit bereik noemt.' };
  const { token, hash } = newToken('scanmail');
  await p.pool.query(`UPDATE scandoel SET mail_token_hash = $2, mail_naar = $3, mail_verloopt = now() + interval '72 hours' WHERE id = $1`, [
    d.id,
    hash.toString('hex'),
    naar,
  ]);
  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  await p.mailer.send({
    to: naar,
    subject: `Bevestig: mag Qbicle ${d.adres} scannen voor ${org?.name ?? 'een klant'}?`,
    text:
      `${actor.email ?? 'Iemand'} van ${org?.name ?? 'een organisatie'} wil dat Qbicle het IP-adres ${d.adres} controleert op open poorten.\n` +
      `Dit adres valt in een bereik waarvoor jouw adres bij RIPE als contact staat. Daarom vragen we het jou.\n\n` +
      `Wat Qbicle doet: per poort één gewone verbinding, geen inlogpogingen, geen aanvallen.\n\n` +
      `Klopt het dat ${org?.name ?? 'deze organisatie'} dit adres beheert en het mag laten scannen? Bevestig via deze link (72 uur geldig):\n` +
      `${p.config.appOrigin}/scanadres-bevestigen#token=${token}\n\n` +
      `Ken je dit verzoek niet, of is het adres niet van hen? Doe dan niets: zonder bevestiging scannen we niet.`,
  });
  await audit(p.pool, actor, { organizationId, action: 'poortscan.bewijsmail_verstuurd', subject: d.id, detail: { adres: d.adres, naar } });
  return { ok: 'mail', naar };
}

/** De link uit de bevestigingsmail aan een RIPE-contact. Geen account nodig. */
export async function bevestigScanadres(p: Platform, token: string, actor: Actor): Promise<{ adres: string; organisatie: string }> {
  vereisPoortscan();
  if (!looksLikeToken('scanmail', token)) throw new PlatformError('verlopen', 'Deze link is niet (meer) geldig.');
  const r = await one<DoelRow & { organization_id: string; mail_verloopt: Date; org_naam: string }>(
    p.pool,
    `SELECT d.id, d.opdracht_id, host(d.adres) AS adres, d.soort, d.regel, d.mail_naar, d.mail_verloopt, o.organization_id, g.name AS org_naam
       FROM scandoel d JOIN scanopdracht o ON o.id = d.opdracht_id JOIN organization g ON g.id = o.organization_id
      WHERE d.mail_token_hash = $1 AND o.status = 'concept'`,
    [hashToken(token).toString('hex')],
  );
  if (!r || r.mail_verloopt < new Date()) throw new PlatformError('verlopen', 'Deze link is niet (meer) geldig.');
  await p.pool.query(
    `UPDATE scandoel SET bewijs_methode = 'ripe-mail', bewijs_at = now(), bewijs_detail = $2, mail_token_hash = NULL WHERE id = $1`,
    [r.id, JSON.stringify({ contact: r.mail_naar })],
  );
  await audit(p.pool, actor, { organizationId: r.organization_id, action: 'poortscan.bewijs_geldig', subject: r.id, detail: { adres: r.adres, methode: 'ripe-mail', contact: r.mail_naar } });
  return { adres: r.adres, organisatie: r.org_naam };
}

/** Bij cloud of hosting: de klant bevestigt dat het een eigen server met eigen, vast adres is. */
export async function bevestigEigenServer(p: Platform, actor: UserActor, organizationId: string, opdrachtId: string, doelId: string, bevestigd: boolean): Promise<void> {
  vereisPoortscan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const { d } = await laadDoel(p, organizationId, opdrachtId, doelId);
  if (d.regel !== 'bevestiging') throw new PlatformError('ongeldige_invoer', 'Voor dit adres is geen bevestiging nodig of mogelijk.');
  await p.pool.query(`UPDATE scandoel SET bevestigd = $2 WHERE id = $1`, [d.id, bevestigd]);
  await audit(p.pool, actor, { organizationId, action: 'poortscan.eigen_server_bevestigd', subject: d.id, detail: { adres: d.adres, partij: d.partij, bevestigd } });
}

// --- Tekenen en intrekken -----------------------------------------------------------------

export interface TekenInvoer {
  naam: string;
  functie: string;
  bevoegd: boolean;
  impactGelezen: boolean;
  akkoord: boolean;
}

export async function tekenScanopdracht(p: Platform, actor: UserActor, organizationId: string, id: string, invoer: TekenInvoer): Promise<ScanopdrachtDetail> {
  vereisPoortscan();
  const access = await resolveAccess(p.pool, actor.userId, organizationId);
  if (!access) throw notFound('Deze organisatie');
  if (access.role !== 'eigenaar' || access.via !== 'lid') {
    throw new PlatformError('geen_toegang', 'Alleen een eigenaar van de organisatie zelf kan een scanopdracht tekenen. Een IT-partner kan hem wel klaarzetten.');
  }
  if (!invoer.bevoegd || !invoer.impactGelezen || !invoer.akkoord) throw new PlatformError('ongeldige_invoer', 'Vink alle drie de verklaringen aan om te tekenen.');
  const naam = invoer.naam.trim();
  const functie = invoer.functie.trim();
  if (naam.length < 2 || naam.length > 200 || functie.length < 2 || functie.length > 200) throw new PlatformError('ongeldige_invoer', 'Vul je volledige naam en functie in.');

  const detail = await getScanopdracht(p, actor.userId, organizationId, id);
  if (detail.status !== 'concept') throw new PlatformError('conflict', 'Deze scanopdracht is al getekend of niet meer actief.');
  if (detail.nietKlaar) throw new PlatformError('ongeldige_invoer', detail.nietKlaar);
  if (detail.tot < new Date()) throw new PlatformError('ongeldige_invoer', 'De periode van deze opdracht is al voorbij.');

  await withTransaction(p.pool, async (q) => {
    const r = await q.query(
      `UPDATE scanopdracht SET status = 'actief', getekend_door = $3, getekend_naam = $4, getekend_functie = $5, getekend_email = $6,
              getekend_ip = $7, getekend_at = now(), voorwaarden_versie = $8, impact_versie = $9, getekende_tekst = $10
        WHERE id = $1 AND organization_id = $2 AND status = 'concept'`,
      [id, organizationId, actor.userId, naam, functie, actor.email ?? null, actor.ip ?? null, VOORWAARDEN_VERSIE, IMPACT_VERSIE, detail.tekst],
    );
    if (r.rowCount !== 1) throw new PlatformError('conflict', 'Deze scanopdracht is al getekend.');
    await q.query(`INSERT INTO poortscan_run (opdracht_id, gepland_op) VALUES ($1, greatest(now(), $2))`, [id, detail.vanaf]);
    await audit(q, actor, {
      organizationId,
      action: 'poortscan.opdracht_getekend',
      subject: id,
      detail: { naam, functie, adressen: detail.doelen.filter((d) => d.klaar).map((d) => d.adres), versie: VOORWAARDEN_VERSIE },
    });
  });

  // Kopie van de getekende opdracht naar alle eigenaren.
  const eigenaren = await many<{ email: string }>(
    p.pool,
    `SELECT u.email::text AS email FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.role = 'eigenaar'`,
    [organizationId],
  );
  for (const e of eigenaren) {
    await p.mailer.send({
      to: e.email,
      subject: `Scanopdracht getekend: ${detail.naam}`,
      text:
        `${naam} (${functie}) heeft namens jullie organisatie deze scanopdracht getekend.\n\n${detail.tekst}\n\n` +
        `Intrekken kan altijd: ${p.config.appOrigin}/o/${organizationId}/poortscan/${id}`,
    });
  }
  return getScanopdracht(p, actor.userId, organizationId, id);
}

export async function trekScanopdrachtIn(p: Platform, actor: UserActor, organizationId: string, id: string): Promise<void> {
  // Intrekken werkt ook als de vlag uit staat: stoppen moet altijd kunnen.
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  if (!isUuid(id)) throw notFound('Deze scanopdracht');
  await withTransaction(p.pool, async (q) => {
    const r = await q.query(
      `UPDATE scanopdracht SET status = 'ingetrokken', ingetrokken_at = now(), ingetrokken_door = $3
        WHERE id = $1 AND organization_id = $2 AND status IN ('concept', 'actief')`,
      [id, organizationId, actor.userId],
    );
    if (r.rowCount !== 1) throw notFound('Deze scanopdracht');
    await q.query(`UPDATE poortscan_run SET status = 'overgeslagen', melding = 'Opdracht ingetrokken' WHERE opdracht_id = $1 AND status = 'gepland'`, [id]);
    await audit(q, actor, { organizationId, action: 'poortscan.opdracht_ingetrokken', subject: id });
  });
}

/** Het logboek van één run (elke verbinding), voor de klant en voor vragen van een hoster. */
export async function poortscanLog(
  p: Platform,
  userId: string,
  organizationId: string,
  runId: string,
): Promise<{ at: Date; adres: string; poort: number; uitkomst: string; ms: number; banner: string | null; bronIp: string | null }[]> {
  vereisPoortscan();
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  if (!isUuid(runId)) throw notFound('Deze scan');
  return many(
    p.pool,
    `SELECT l.at, host(l.adres) AS adres, l.poort, l.uitkomst, l.ms, l.banner, l.bron_ip AS "bronIp"
       FROM poortscan_log l JOIN poortscan_run r ON r.id = l.run_id JOIN scanopdracht o ON o.id = r.opdracht_id
      WHERE l.run_id = $1 AND o.organization_id = $2 ORDER BY l.id LIMIT 5000`,
    [runId, organizationId],
  );
}

/** Voor de runner: mag dit doel nu? (Zelfde regels als de klant ziet.) */
export function doelMagNu(o: Pick<Scanopdracht, 'status' | 'frequentie' | 'vanaf' | 'tot' | 'uurVan' | 'uurTot' | 'profiel'>, d: Pick<ScanDoel, 'regel' | 'bevestigd' | 'bewijsMethode' | 'bewijsAt'>, nu: Date) {
  return magScannen(o, { regel: d.regel, bevestigd: d.bevestigd, bewijsMethode: d.bewijsMethode, bewijsOp: d.bewijsAt }, nu, poortscanAan());
}

