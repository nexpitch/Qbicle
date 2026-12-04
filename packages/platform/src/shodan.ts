import {
  AdresFout,
  deelIn,
  gedeeldeDienst,
  isOpenbaar,
  mailOpDomein,
  parseAdressen,
  ptrOnderDomein,
  WEBBESTAND_PAD,
  WEBBESTAND_PREFIX,
  webbestandKlopt,
  type IpGegevens,
  type RdapGegevens,
  type Soort,
} from '@qbicle/poortscan';
import {
  creditLimiet,
  creditStand,
  creditVrij,
  DNS_GELDIG_DAGEN,
  drempels,
  ipLimiet,
  limietStand,
  magOphalen,
  maxPerOrganisatie,
  onderDomein,
  pastErbij,
  samenvatting,
  SHODAN_UITLEG,
  shodanAan,
  shodanDnsAan,
  shodanMethodes,
  shodanRegel,
  type LimietStand,
  type Samenvatting,
  type ShodanMethode,
  type ShodanRegel,
  type HostHistorie,
  type ShodanBron,
  type ShodanVerzoekSoort,
  type Verschil,
  type Waarneming,
  vanBuitenEenvoudigAan,
} from '@qbicle/shodan';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { systeemIpBron, sterkBevestigdeDomeinen, type IpBron } from './poortscan.ts';
import { herkenVerbinding, kantoorKanNiet, schrijfKantooraansluiting, vereisDirecteBeheerder } from './aansluiting.ts';
export { kantoorKanNiet } from './aansluiting.ts';
import { aansluitingAan, BEVESTIGING_GELDIG_DAGEN, normaalIp } from '@qbicle/aansluiting';
import { newVerificationCode } from './tokens.ts';
import { poortSignaal } from './bewaking-ritme.ts';

/**
 * Shodan-koppeling (docs/shodan.md). De klant voegt vaste IP-adressen toe, bevestigt dat
 * ze van hem zijn en levert één bewijs. Daarna haalt de worker dagelijks (Business) of
 * wekelijks (MKB) op wat Shodan over die adressen weet, en bewaart dat hier.
 *
 * Geen zoekfunctie: alleen de eigen, bewezen adressen van de organisatie. De API-sleutel
 * van Shodan komt hier niet voor; alleen de worker praat met Shodan.
 *
 * Alles staat achter de feature-vlag QBICLE_SHODAN (standaard uit).
 */

type UserActor = Actor & { userId: string };

export class ShodanNietBeschikbaar extends PlatformError {
  constructor() {
    super('geen_toegang', 'Deze functie is nog niet beschikbaar.');
  }
}

export function vereisShodan(): void {
  if (!shodanAan()) throw new ShodanNietBeschikbaar();
}

/** Zo lang blijft een bewijs geldig; dns en ptr controleert de worker bij elke verversing opnieuw. */
export const SHODAN_BEWIJS_GELDIG_DAGEN = 30;

interface AdresRow {
  id: string;
  organization_id: string;
  adres: string;
  soort: Soort;
  partij: string | null;
  regel: ShodanRegel;
  bron: { rdap?: RdapGegevens | null; ptr?: string[] };
  klant_bevestigd_at: Date | null;
  eigen_adres_bevestigd: boolean;
  bewijs_code: string;
  bewijs_methode: ShodanMethode | null;
  bewijs_at: Date | null;
  bewijs_detail: Record<string, unknown> | null;
  frequentie: 'dagelijks' | 'wekelijks';
  volgende_op: Date;
  laatst_opgehaald_at: Date | null;
  laatste_fout: string | null;
  created_at: Date;
  historie: HostHistorie | null;
  historie_opgehaald_at: Date | null;
}

const ADRES_COLS = `id, organization_id, host(adres) AS adres, soort, partij, regel, bron, klant_bevestigd_at, eigen_adres_bevestigd,
  bewijs_code, bewijs_methode, bewijs_at, bewijs_detail, frequentie, volgende_op, laatst_opgehaald_at, laatste_fout, created_at,
  historie, historie_opgehaald_at`;

export interface ShodanHistorie {
  opgehaaldAt: Date;
  laatstBevestigdAt: Date;
  zin: string | null;
  verschil: Verschil | null;
}

export interface ShodanAdres {
  id: string;
  adres: string;
  soort: Soort;
  partij: string | null;
  regel: ShodanRegel;
  uitleg: string;
  eigenAdresBevestigd: boolean;
  bewijsMethode: ShodanMethode | null;
  bewijsAt: Date | null;
  methodes: ShodanMethode[];
  webbestand: { url: string; inhoud: string };
  frequentie: 'dagelijks' | 'wekelijks';
  /** Wordt nu opgehaald (alle voorwaarden kloppen). */
  actief: boolean;
  /** Er is (nog) geen geldig bewijs. */
  bewijsNodig: boolean;
  /** Waarom niet, in gewone taal. */
  wachtOp: string | null;
  laatstOpgehaaldAt: Date | null;
  laatsteFout: string | null;
  waarneming: Waarneming | null;
  /** Wanneer Shodan dit laatst bevestigde (ook als er niets veranderde). */
  waarnemingBevestigdAt: Date | null;
  historie: ShodanHistorie[];
  /** Historie volgens Shodan (eenmalig opgehaald): per poort sinds wanneer hij van buiten te zien is. */
  sindsWanneer: HostHistorie | null;
}

export interface ShodanOverzicht {
  adressen: ShodanAdres[];
  samenvatting: Samenvatting;
  heeftSterkDomein: boolean;
  domeinVoorbeeld: string;
  magBeheren: boolean;
  /** Hoeveel adressen deze organisatie nog mag toevoegen. Het totaal over alle klanten tonen we niet. */
  ruimte: number;
  /** Totale limiet bereikt: tijdelijk geen nieuwe adressen. */
  tijdelijkVol: boolean;
}

/**
 * Erik 3-12-2026: bij een onbekende partij is "een naam onder je domein wijst hierheen" alleen niet genoeg.
 * Onze lijst met gedeelde diensten is nooit compleet, dus vragen we dan ook "vast adres, alleen van ons".
 */
export function dnsVraagtBevestiging(soort: Soort, methode: ShodanMethode | null | undefined): boolean {
  return soort === 'onbekend' && methode === 'dns';
}

/**
 * Is dit adres (inmiddels) een gedeelde dienst? Vaste bereiken eerst, daarna de bewaarde RDAP/PTR met de huidige
 * herkenningsregels. Zo vallen ook rijen van vóór een nieuwe regel (bijvoorbeeld Wix) er meteen uit.
 */
function gedeeldNu(adres: string, bron: { rdap?: RdapGegevens | null; ptr?: string[] } | null | undefined): string | null {
  const vast = gedeeldeDienst(adres);
  if (vast) return vast;
  const i = deelIn({ rdap: bron?.rdap ?? null, ptr: Array.isArray(bron?.ptr) ? bron.ptr : [], ip: adres });
  return i.soort === 'cdn' ? (i.partij ?? 'een gedeelde dienst') : null;
}

/** RDAP-antwoorden voor de voorstellen op de pagina, 24 uur per bron bewaard: sneller, en RIPE niet onnodig belasten. */
const RDAP_CACHE = new WeakMap<IpBron, Map<string, { tot: number; r: RdapGegevens | null }>>();
async function rdapGecached(ib: IpBron, ip: string): Promise<RdapGegevens | null> {
  let m = RDAP_CACHE.get(ib);
  if (!m) RDAP_CACHE.set(ib, (m = new Map()));
  const hit = m.get(ip);
  if (hit && hit.tot > Date.now()) return hit.r;
  const r = await ib.rdap(ip).catch(() => null);
  // Een mislukte opzoeking ook kort bewaren (5 minuten), zodat herladen RIPE niet steeds opnieuw bevraagt.
  if (m.size >= 2000) m.delete(m.keys().next().value as string);
  m.set(ip, { tot: Date.now() + (r ? 86_400_000 : 300_000), r });
  return r;
}

/** Alleen adressen voorstellen die van de klant zelf kunnen zijn; cloud en hosting kunnen gedeeld zijn (zelf invullen kan). */
function magVoorstellen(soort: Soort): boolean {
  return soort === 'eigen' || soort === 'provider' || soort === 'onbekend';
}

function wachtOp(r: AdresRow, heeftSterkDomein: boolean): string | null {
  if (r.regel === 'uitsluiten') return 'Niet meegenomen: dit adres is van een gedeelde dienst, zoals een CDN of websitebouwer.';
  if (!heeftSterkDomein) return 'Bevestig eerst je domein via DNS of een beheermailbox (admin@, postmaster@).';
  if (!r.klant_bevestigd_at) return 'Bevestig dat dit adres van jullie is.';
  if (r.regel === 'bevestiging' && !r.eigen_adres_bevestigd) return 'Bevestig dat dit een vast adres is dat alleen jullie gebruiken.';
  if (!r.bewijs_methode || !r.bewijs_at) return 'Laat zien dat dit adres bij je domein hoort.';
  if (Date.now() - r.bewijs_at.getTime() > SHODAN_BEWIJS_GELDIG_DAGEN * 86_400_000) return 'Het bewijs is verlopen. Controleer het opnieuw.';
  return null;
}

/** Telt bewijs 'aansluiting' (kantoorklik) voor deze organisatie? Alleen als beide vlaggen aan staan. */
function kantoorklikAan(organizationId: string): boolean {
  return vanBuitenEenvoudigAan(organizationId) && aansluitingAan();
}

function isActief(r: AdresRow, heeftSterkDomein: boolean, nu = new Date()): boolean {
  // Ook vóór de volgende verversing: gedeeld is nooit actief, en onbekend + alleen dns vraagt "vast adres, alleen van ons".
  if (gedeeldNu(r.adres, r.bron as { rdap?: RdapGegevens | null; ptr?: string[] })) return false;
  if (dnsVraagtBevestiging(r.soort, r.bewijs_methode) && !r.eigen_adres_bevestigd) return false;
  // Bewijs 'aansluiting' geldt zo lang als de kantoorbevestiging (7 dagen), niet 30 dagen.
  if (r.bewijs_methode && !shodanMethodes(r.soort).includes(r.bewijs_methode)) return false;
  // Noodstop: zet iemand de eenvoudige flow of de aansluiting uit, dan telt bewijs 'aansluiting' meteen niet meer.
  if (r.bewijs_methode === 'aansluiting' && !kantoorklikAan(r.organization_id)) return false;
  if (r.bewijs_methode === 'aansluiting' && (!r.bewijs_at || nu.getTime() - r.bewijs_at.getTime() > BEVESTIGING_GELDIG_DAGEN * 86_400_000)) return false;
  return magOphalen(
    {
      regel: r.regel,
      klantBevestigd: Boolean(r.klant_bevestigd_at),
      eigenAdresBevestigd: r.eigen_adres_bevestigd,
      bewijsMethode: r.bewijs_methode,
      bewijsAt: r.bewijs_at,
      heeftSterkDomein,
    },
    nu,
    SHODAN_BEWIJS_GELDIG_DAGEN,
  );
}

function bron(p: Platform): IpBron {
  return p.ipbron ?? systeemIpBron();
}

/** Aantal verschillende adressen dat we over alle klanten samen bij Shodan volgen. */
export async function shodanAdressenInGebruik(q: Queryable): Promise<number> {
  const r = await one<{ n: string }>(q, `SELECT count(DISTINCT adres)::text AS n FROM shodan_adres WHERE regel <> 'uitsluiten'`);
  return Number(r?.n ?? 0);
}

async function frequentieVoor(q: Queryable, organizationId: string): Promise<'dagelijks' | 'wekelijks'> {
  const r = await one<{ plan: string }>(
    q,
    `SELECT plan FROM subscription WHERE organization_id = $1 AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd') LIMIT 1`,
    [organizationId],
  );
  return r?.plan === 'business' ? 'dagelijks' : 'wekelijks';
}

/**
 * Namen onder de bevestigde domeinen waarvan we nagaan of ze naar een adres wijzen:
 * het domein zelf, www, en de hosts, mailservers en websites die we al kennen.
 */
async function bekendeNamen(q: Queryable, organizationId: string, domeinen: string[]): Promise<string[]> {
  const assets = await many<{ value: string }>(
    q,
    `SELECT DISTINCT value FROM asset WHERE organization_id = $1 AND type IN ('domein', 'subdomein', 'host', 'mailserver', 'website') LIMIT 200`,
    [organizationId],
  );
  const namen = new Set<string>();
  for (const d of domeinen) {
    namen.add(d);
    namen.add(`www.${d}`);
    namen.add(`mail.${d}`);
    namen.add(`vpn.${d}`);
    namen.add(`remote.${d}`);
  }
  for (const a of assets) {
    const n = a.value.toLowerCase().replace(/^https?:\/\//, '').split(/[/:]/)[0] ?? '';
    if (n && onderDomein(n, domeinen)) namen.add(n);
  }
  return [...namen].slice(0, 60);
}

/** Naam -> adressen, eenmalig per actie opgezocht. */
async function dnsKaart(ib: IpBron, namen: string[]): Promise<Map<string, string[]>> {
  const kaart = new Map<string, string[]>();
  await Promise.all(namen.map(async (n) => kaart.set(n, (await ib.adressenVan(n).catch(() => [])).map((a) => a.toLowerCase()))));
  return kaart;
}

/** Automatisch vast te stellen bewijs: dns, ptr of ripe-domein. */
async function automatischBewijs(
  ib: IpBron,
  ip: string,
  soort: Soort,
  g: IpGegevens,
  domeinen: string[],
  kaart: Map<string, string[]>,
): Promise<{ methode: ShodanMethode; detail: Record<string, unknown> } | null> {
  const methodes = shodanMethodes(soort);
  const l = ip.toLowerCase();
  if (methodes.includes('ptr')) {
    for (const naam of g.ptr) {
      const domein = ptrOnderDomein(naam, domeinen);
      if (!domein) continue;
      const terug = await ib.adressenVan(naam).catch(() => []);
      if (terug.map((a) => a.toLowerCase()).includes(l)) return { methode: 'ptr', detail: { ptr: naam, domein } };
    }
  }
  if (methodes.includes('ripe-domein')) {
    const mail = g.rdap?.contactMails.find((m) => mailOpDomein(m, domeinen));
    if (mail) return { methode: 'ripe-domein', detail: { contact: mail, domein: mailOpDomein(mail, domeinen) } };
  }
  // "Je domein wijst hierheen" bewijst niets als we niet weten van wie het adres is: dat kan een
  // gedeelde dienst zijn die we niet herkennen omdat RDAP niet antwoordde.
  if (methodes.includes('dns') && !(soort === 'onbekend' && !g.rdap)) {
    for (const [naam, adressen] of kaart) {
      if (adressen.includes(l)) return { methode: 'dns', detail: { naam, domein: onderDomein(naam, domeinen) } };
    }
  }
  return null;
}

// --- Overzicht --------------------------------------------------------------------------

export async function shodanOverzicht(p: Platform, userId: string, organizationId: string): Promise<ShodanOverzicht> {
  vereisShodan();
  const access = await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const [rows, domeinen, inGebruik] = await Promise.all([
    many<AdresRow>(p.pool, `SELECT ${ADRES_COLS} FROM shodan_adres WHERE organization_id = $1 ORDER BY (regel = 'uitsluiten'), adres`, [organizationId]),
    sterkBevestigdeDomeinen(p.pool, organizationId),
    shodanAdressenInGebruik(p.pool),
  ]);
  const heeftSterkDomein = domeinen.length > 0;
  const ids = rows.map((r) => r.id);
  const waarnemingen = ids.length
    ? await many<{ adres_id: string; gegevens: Waarneming; verschil: Verschil | null; verschil_zin: string | null; opgehaald_at: Date; laatst_bevestigd_at: Date }>(
        p.pool,
        `SELECT adres_id, gegevens, verschil, verschil_zin, opgehaald_at, laatst_bevestigd_at FROM (
           SELECT *, row_number() OVER (PARTITION BY adres_id ORDER BY id DESC) AS nr FROM shodan_waarneming WHERE adres_id = ANY($1::uuid[])
         ) w WHERE nr <= 12 ORDER BY adres_id, nr`,
        [ids],
      )
    : [];
  const adressen: ShodanAdres[] = rows.map((r) => {
    const eigen = waarnemingen.filter((w) => w.adres_id === r.id);
    const laatste = eigen[0];
    return {
      id: r.id,
      adres: r.adres,
      soort: r.soort,
      partij: r.partij,
      regel: r.regel,
      uitleg: SHODAN_UITLEG[r.soort](r.partij),
      eigenAdresBevestigd: r.eigen_adres_bevestigd,
      bewijsMethode: r.bewijs_methode,
      bewijsAt: r.bewijs_at,
      methodes: shodanMethodes(r.soort),
      webbestand: { url: `http://${r.adres.includes(':') ? `[${r.adres}]` : r.adres}${WEBBESTAND_PAD}`, inhoud: `${WEBBESTAND_PREFIX}${r.bewijs_code}` },
      frequentie: r.frequentie,
      actief: isActief(r, heeftSterkDomein),
      bewijsNodig: r.regel !== 'uitsluiten' && (!r.bewijs_methode || !r.bewijs_at || Date.now() - r.bewijs_at.getTime() > SHODAN_BEWIJS_GELDIG_DAGEN * 86_400_000),
      wachtOp: wachtOp(r, heeftSterkDomein),
      laatstOpgehaaldAt: r.laatst_opgehaald_at,
      laatsteFout: r.laatste_fout,
      waarneming: laatste?.gegevens ?? null,
      waarnemingBevestigdAt: laatste?.laatst_bevestigd_at ?? null,
      historie: eigen.map((w) => ({ opgehaaldAt: w.opgehaald_at, laatstBevestigdAt: w.laatst_bevestigd_at, zin: w.verschil_zin, verschil: w.verschil })),
      sindsWanneer: r.historie,
    };
  });
  const telt = adressen.filter((a) => a.regel !== 'uitsluiten');
  return {
    adressen,
    samenvatting: samenvatting(telt.map((a) => ({ actief: a.actief, waarneming: a.waarneming }))),
    heeftSterkDomein,
    domeinVoorbeeld: domeinen[0] ?? 'jouwdomein.nl',
    magBeheren: access.role !== 'lezer',
    ruimte: Math.max(0, maxPerOrganisatie() - telt.length),
    tijdelijkVol: !pastErbij(inGebruik, 1, ipLimiet()),
  };
}

/** Adressen waar de domeinen van de klant nu naar wijzen en die nog niet in de lijst staan: om met één klik toe te voegen. */
export async function shodanSuggesties(p: Platform, userId: string, organizationId: string): Promise<string[]> {
  vereisShodan();
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const domeinen = await sterkBevestigdeDomeinen(p.pool, organizationId);
  if (!domeinen.length) return [];
  const al = new Set((await many<{ adres: string }>(p.pool, `SELECT host(adres) AS adres FROM shodan_adres WHERE organization_id = $1`, [organizationId])).map((r) => r.adres));
  const ib = bron(p);
  const kaart = await dnsKaart(ib, domeinen.flatMap((d) => [d, `www.${d}`]).slice(0, 20));
  const uit = new Set<string>();
  for (const adressen of kaart.values()) for (const a of adressen) if (isOpenbaar(a) && !al.has(a)) uit.add(a);
  // Alleen adressen voorstellen die echt van de klant kunnen zijn. Een website achter Cloudflare,
  // Wix e.d. wijst naar een gedeeld adres: dat stellen we nooit voor. Weten we niet van wie
  // een adres is (RDAP antwoordt niet), dan stellen we het ook niet voor.
  // Hooguit 6 opzoekingen per paginaweergave (domein + www hebben er meestal 1 tot 4), RDAP en PTR tegelijk,
  // zodat de pagina snel blijft en we RIPE niet onnodig belasten.
  const kandidaten = [...uit].filter((ip) => !gedeeldeDienst(ip)).slice(0, 6);
  const ingedeeld = await Promise.all(
    kandidaten.map(async (ip) => {
      const [rdap, ptr] = await Promise.all([rdapGecached(ib, ip), ib.ptr(ip).catch(() => [])]);
      if (!rdap) return null;
      return magVoorstellen(deelIn({ rdap, ptr, ip }).soort) ? ip : null;
    }),
  );
  return ingedeeld.filter((ip): ip is string => ip !== null);
}

// --- Toevoegen, bevestigen, bewijzen, verwijderen ----------------------------------------

export interface ShodanToevoegen {
  adressen: string;
  /** "Deze adressen zijn van ons of beheren wij." Verplicht. */
  bevestigd: boolean;
}

export async function voegShodanAdressenToe(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  invoer: ShodanToevoegen,
): Promise<{ toegevoegd: number; actief: number; uitgesloten: number }> {
  vereisShodan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  if (invoer.bevestigd !== true) throw new PlatformError('ongeldige_invoer', 'Bevestig dat deze adressen van jullie zijn of door jullie beheerd worden.');
  const domeinen = await sterkBevestigdeDomeinen(p.pool, organizationId);
  if (!domeinen.length) {
    throw new PlatformError('ongeldige_invoer', 'Bevestig eerst een domein via DNS of een beheermailbox (admin@, postmaster@). Dan weten we dat deze adressen bij jullie horen.');
  }
  let adressen: string[];
  try {
    adressen = parseAdressen(invoer.adressen);
  } catch (err) {
    if (err instanceof AdresFout) throw new PlatformError('ongeldige_invoer', err.message.replace(/scanopdracht/g, 'keer').replace(/ scannen we niet van buitenaf/g, ' kunnen we niet opvragen'));
    throw err;
  }
  const bestaand = new Set(
    (await many<{ adres: string }>(p.pool, `SELECT host(adres) AS adres FROM shodan_adres WHERE organization_id = $1`, [organizationId])).map((r) => r.adres),
  );
  adressen = adressen.filter((a) => !bestaand.has(a));
  if (!adressen.length) throw new PlatformError('ongeldige_invoer', 'Deze adressen staan al in je lijst.');

  const ib = bron(p);
  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  const kaart = await dnsKaart(ib, await bekendeNamen(p.pool, organizationId, domeinen));
  const ingedeeld = await Promise.all(
    adressen.map(async (ip) => {
      const [rdap, ptr] = await Promise.all([ib.rdap(ip).catch(() => null), ib.ptr(ip).catch(() => [])]);
      const g: IpGegevens = { rdap, ptr, ip };
      const indeling = deelIn(g, [org?.name ?? '', ...domeinen.map((d) => d.split('.')[0] ?? '')]);
      const regel = shodanRegel(indeling.soort);
      const bewijs = regel === 'uitsluiten' ? null : await automatischBewijs(ib, ip, indeling.soort, g, domeinen, kaart);
      const definitief: ShodanRegel = dnsVraagtBevestiging(indeling.soort, bewijs?.methode) ? 'bevestiging' : regel;
      return { ip, g, soort: indeling.soort, partij: indeling.partij, regel: definitief, bewijs };
    }),
  );
  const nieuwTelt = ingedeeld.filter((d) => d.regel !== 'uitsluiten');
  const frequentie = await frequentieVoor(p.pool, organizationId);

  return withTransaction(p.pool, async (q) => {
    // Grenzen in de transactie, met een slot zodat twee klanten tegelijk de limiet niet samen overschrijden.
    await q.query(`SELECT pg_advisory_xact_lock(hashtext('qbicle.shodan.limiet'))`);
    const perOrg = await one<{ n: string }>(q, `SELECT count(*)::text AS n FROM shodan_adres WHERE organization_id = $1 AND regel <> 'uitsluiten'`, [organizationId]);
    const max = maxPerOrganisatie();
    if (Number(perOrg?.n ?? 0) + nieuwTelt.length > max) {
      throw new PlatformError('conflict', `Je kunt hooguit ${max} adressen laten volgen. Verwijder eerst adressen die je niet meer gebruikt.`);
    }
    const inGebruik = await shodanAdressenInGebruik(q);
    const alGevolgd = nieuwTelt.length
      ? Number(
          (await one<{ n: string }>(q, `SELECT count(DISTINCT adres)::text AS n FROM shodan_adres WHERE regel <> 'uitsluiten' AND host(adres) = ANY($1::text[])`, [nieuwTelt.map((d) => d.ip)]))?.n ?? 0,
        )
      : 0;
    if (!pastErbij(inGebruik, nieuwTelt.length - alGevolgd, ipLimiet())) {
      throw new PlatformError('conflict', 'We kunnen op dit moment geen nieuwe adressen aannemen. We breiden de capaciteit uit; probeer het over een paar dagen opnieuw.');
    }
    for (const d of ingedeeld) {
      await q.query(
        `INSERT INTO shodan_adres (organization_id, adres, soort, partij, regel, bron, klant_bevestigd_door, klant_bevestigd_at,
                                   bewijs_code, bewijs_methode, bewijs_at, bewijs_detail, frequentie, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, $9, $10, $11, $12, $7)`,
        [
          organizationId,
          d.ip,
          d.soort,
          d.partij,
          d.regel,
          JSON.stringify({ rdap: d.g.rdap, ptr: d.g.ptr }),
          actor.userId,
          newVerificationCode(),
          d.bewijs?.methode ?? null,
          d.bewijs ? new Date() : null,
          d.bewijs ? JSON.stringify(d.bewijs.detail) : null,
          frequentie,
        ],
      );
    }
    await audit(q, actor, {
      organizationId,
      action: 'shodan.adressen_toegevoegd',
      detail: { adressen: ingedeeld.map((d) => ({ adres: d.ip, soort: d.soort, regel: d.regel, bewijs: d.bewijs?.methode ?? null })), bevestigd: true },
    });
    return {
      toegevoegd: ingedeeld.length,
      actief: ingedeeld.filter((d) => d.regel === 'bewijs' && d.bewijs).length,
      uitgesloten: ingedeeld.length - nieuwTelt.length,
    };
  });
}

async function laadAdres(p: Platform, organizationId: string, id: string): Promise<AdresRow> {
  if (!isUuid(id)) throw notFound('Dit adres');
  const r = await one<AdresRow>(p.pool, `SELECT ${ADRES_COLS} FROM shodan_adres WHERE id = $1 AND organization_id = $2`, [id, organizationId]);
  if (!r) throw notFound('Dit adres');
  return r;
}

/** Cloud, hosting of eigen aansluiting: "dit is een vast adres dat alleen wij gebruiken". */
export async function bevestigShodanEigenAdres(p: Platform, actor: UserActor, organizationId: string, id: string, bevestigd: boolean): Promise<void> {
  vereisShodan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const r = await laadAdres(p, organizationId, id);
  if (r.regel !== 'bevestiging') throw new PlatformError('ongeldige_invoer', 'Voor dit adres is geen extra bevestiging nodig.');
  await p.pool.query(`UPDATE shodan_adres SET eigen_adres_bevestigd = $2, volgende_op = now() WHERE id = $1`, [id, bevestigd]);
  await audit(p.pool, actor, { organizationId, action: 'shodan.eigen_adres_bevestigd', subject: id, detail: { adres: r.adres, bevestigd } });
}

export type ShodanBewijsUitslag = { ok: true; methode: ShodanMethode } | { ok: false; melding: string };

export async function controleerShodanBewijs(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  id: string,
  methode: ShodanMethode,
): Promise<ShodanBewijsUitslag> {
  vereisShodan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const r = await laadAdres(p, organizationId, id);
  if (!shodanMethodes(r.soort).includes(methode)) {
    return { ok: false, melding: r.regel === 'uitsluiten' ? 'Dit adres nemen we niet mee.' : 'Deze manier telt niet voor dit soort adres.' };
  }
  if (methode === 'aansluiting') {
    return { ok: false, melding: 'Open Qbicle op kantoor en klik daar op "Kantooradres toevoegen". Daarmee bevestig je dit adres.' };
  }
  const ib = bron(p);
  // Voor elke methode: een adres dat (inmiddels) een gedeelde dienst blijkt, nemen we nooit mee. Een adres dat bij het
  // toevoegen niet herkend werd (RDAP gaf geen antwoord), delen we daarom hier opnieuw in met verse gegevens.
  const versRdap = methode === 'ptr' ? null : await ib.rdap(r.adres).catch(() => null);
  const versIndeling = deelIn({ rdap: versRdap, ptr: [], ip: r.adres });
  if (versIndeling.soort === 'cdn') {
    // Meteen vastleggen: uitgesloten, bewijs weg, zodat ander bewijs het adres niet actief houdt.
    await p.pool.query(
      `UPDATE shodan_adres SET soort = 'cdn', partij = $2, regel = 'uitsluiten', bewijs_methode = NULL, bewijs_at = NULL WHERE id = $1`,
      [id, versIndeling.partij],
    );
    await audit(p.pool, actor, { organizationId, action: 'shodan.gedeeld_uitgesloten', subject: id, detail: { adres: r.adres, partij: versIndeling.partij } });
    return { ok: false, melding: 'Dit adres is van een gedeelde dienst, zoals een CDN of websitebouwer. Dit adres nemen we niet mee.' };
  }
  const domeinen = await sterkBevestigdeDomeinen(p.pool, organizationId);
  if (!domeinen.length) return { ok: false, melding: 'Bevestig eerst een domein via DNS of een beheermailbox.' };
  let gevonden: { methode: ShodanMethode; detail: Record<string, unknown> } | null = null;
  if (methode === 'webbestand') {
    const inhoud = await ib.webbestand(r.adres).catch(() => null);
    if (inhoud === null) return { ok: false, melding: `We konden ${WEBBESTAND_PAD} niet ophalen op http://${r.adres}. Staat het bestand er, en is poort 80 bereikbaar?` };
    if (!webbestandKlopt(inhoud, r.bewijs_code)) return { ok: false, melding: 'Het bestand staat er, maar de code klopt niet. Kopieer de regel precies.' };
    gevonden = { methode, detail: { url: `http://${r.adres}${WEBBESTAND_PAD}` } };
  } else {
    const g: IpGegevens = { rdap: versRdap, ptr: methode === 'ptr' ? await ib.ptr(r.adres).catch(() => []) : [], ip: r.adres };
    if (deelIn(g).soort === 'cdn') return { ok: false, melding: 'Dit adres is van een gedeelde dienst, zoals een CDN of websitebouwer. Dit adres nemen we niet mee.' };
    const kaart = methode === 'dns' ? await dnsKaart(ib, await bekendeNamen(p.pool, organizationId, domeinen)) : new Map<string, string[]>();
    const b = await automatischBewijs(ib, r.adres, r.soort, g, domeinen, kaart);
    if (b?.methode === methode) gevonden = b;
  }
  if (!gevonden) {
    const melding: Record<ShodanMethode, string> = {
      dns: `Geen naam onder ${domeinen.join(', ')} wijst naar ${r.adres}. Maak bijvoorbeeld kantoor.${domeinen[0]} aan met een A-record naar dit adres, en probeer het daarna opnieuw.`,
      ptr: `De reverse-DNS-naam van ${r.adres} ligt niet onder een bevestigd domein, of wijst niet terug naar dit adres.`,
      'ripe-domein': 'Geen van de RIPE-contacten van dit bereik ligt op een domein dat je hebt bevestigd.',
      webbestand: '',
      aansluiting: '',
    };
    return { ok: false, melding: melding[methode] };
  }
  const nieuweRegel: ShodanRegel = dnsVraagtBevestiging(r.soort, gevonden.methode) ? 'bevestiging' : r.regel;
  await p.pool.query(`UPDATE shodan_adres SET bewijs_methode = $2, bewijs_at = now(), bewijs_detail = $3, regel = $4, volgende_op = now() WHERE id = $1`, [
    id,
    gevonden.methode,
    JSON.stringify(gevonden.detail),
    nieuweRegel,
  ]);
  await audit(p.pool, actor, { organizationId, action: 'shodan.bewijs_geldig', subject: id, detail: { adres: r.adres, methode: gevonden.methode, ...gevonden.detail } });
  return { ok: true, methode: gevonden.methode };
}

/** Verwijdert het adres en alle bewaarde waarnemingen ervan. */
export async function verwijderShodanAdres(p: Platform, actor: UserActor, organizationId: string, id: string): Promise<void> {
  vereisShodan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const r = await laadAdres(p, organizationId, id);
  await p.pool.query(`DELETE FROM shodan_adres WHERE id = $1`, [id]);
  await audit(p.pool, actor, { organizationId, action: 'shodan.adres_verwijderd', subject: id, detail: { adres: r.adres } });
}

// --- Teller en limiet (intern, voor worker en cockpit) ------------------------------------

export async function telShodanVerzoek(q: Queryable, soort: ShodanVerzoekSoort, ok: boolean): Promise<void> {
  await q.query(
    `INSERT INTO shodan_verzoek_dag (dag, soort, ok, fout) VALUES ((now() AT TIME ZONE 'Europe/Amsterdam')::date, $1, $2, $3)
     ON CONFLICT (dag, soort) DO UPDATE SET ok = shodan_verzoek_dag.ok + EXCLUDED.ok, fout = shodan_verzoek_dag.fout + EXCLUDED.fout`,
    [soort, ok ? 1 : 0, ok ? 0 : 1],
  );
}

export interface ShodanGebruik {
  limiet: LimietStand;
  /** Adressen die nu echt opgehaald worden (alle voorwaarden kloppen). */
  actief: number;
  organisaties: number;
  verzoekenVandaag: number;
  verzoekenMaand: number;
  foutenMaand: number;
  api: { gegevens: Record<string, unknown>; opgehaaldAt: Date } | null;
  laatsteRonde: Date | null;
  meldingen: { dag: string; soort: 'ip' | 'credits'; niveau: string; inGebruik: number; limiet: number }[];
  /** Querycredits deze maand (subdomeinen en historie). */
  credits: LimietStand;
  dnsMaand: number;
  historieMaand: number;
  domeinenMetDns: number;
}

export async function shodanGebruik(q: Queryable): Promise<ShodanGebruik> {
  const [inGebruik, telling, verzoeken, api, laatste, meldingen, credits, extra] = await Promise.all([
    shodanAdressenInGebruik(q),
    one<{ actief: string; orgs: string }>(
      q,
      `SELECT count(*) FILTER (WHERE bewijs_at IS NOT NULL AND klant_bevestigd_at IS NOT NULL AND (regel = 'bewijs' OR eigen_adres_bevestigd))::text AS actief,
              count(DISTINCT organization_id)::text AS orgs
         FROM shodan_adres WHERE regel <> 'uitsluiten'`,
    ),
    one<{ vandaag: string; maand: string; fouten: string }>(
      q,
      `SELECT coalesce(sum(ok + fout) FILTER (WHERE dag = (now() AT TIME ZONE 'Europe/Amsterdam')::date), 0)::text AS vandaag,
              coalesce(sum(ok + fout) FILTER (WHERE dag >= date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam')::date), 0)::text AS maand,
              coalesce(sum(fout) FILTER (WHERE dag >= date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam')::date), 0)::text AS fouten
         FROM shodan_verzoek_dag`,
    ),
    one<{ gegevens: Record<string, unknown>; opgehaald_at: Date }>(q, `SELECT gegevens, opgehaald_at FROM shodan_api_stand WHERE id = 1`),
    one<{ t: Date | null }>(q, `SELECT max(laatst_opgehaald_at) AS t FROM shodan_adres`),
    many<{ dag: string; soort: 'ip' | 'credits'; niveau: string; in_gebruik: number; limiet: number }>(
      q,
      `SELECT dag::text, soort, niveau, in_gebruik, limiet FROM shodan_limiet_melding ORDER BY created_at DESC LIMIT 10`,
    ),
    shodanCredits(q),
    one<{ dns: string; historie: string; domeinen: string }>(
      q,
      `SELECT coalesce((SELECT sum(ok + fout) FROM shodan_verzoek_dag WHERE soort = 'dns' AND dag >= date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam')::date), 0)::text AS dns,
              coalesce((SELECT sum(ok + fout) FROM shodan_verzoek_dag WHERE soort = 'historie' AND dag >= date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam')::date), 0)::text AS historie,
              (SELECT count(*) FROM shodan_dns_domein)::text AS domeinen`,
    ),
  ]);
  return {
    limiet: limietStand(inGebruik, ipLimiet(), drempels()),
    actief: Number(telling?.actief ?? 0),
    organisaties: Number(telling?.orgs ?? 0),
    verzoekenVandaag: Number(verzoeken?.vandaag ?? 0),
    verzoekenMaand: Number(verzoeken?.maand ?? 0),
    foutenMaand: Number(verzoeken?.fouten ?? 0),
    api: api ? { gegevens: api.gegevens, opgehaaldAt: api.opgehaald_at } : null,
    laatsteRonde: laatste?.t ?? null,
    meldingen: meldingen.map((m) => ({ dag: m.dag, soort: m.soort, niveau: m.niveau, inGebruik: m.in_gebruik, limiet: m.limiet })),
    credits,
    dnsMaand: Number(extra?.dns ?? 0),
    historieMaand: Number(extra?.historie ?? 0),
    domeinenMetDns: Number(extra?.domeinen ?? 0),
  };
}

/**
 * Waarschuwt bij het naderen van de limiet (geel/rood/vol): hooguit één melding per niveau per week,
 * per mail naar QBICLE_SHODAN_MELDING_AAN (als ingesteld) en altijd zichtbaar in de cockpit.
 * Geeft het niveau terug als er nu gemeld is.
 */
export async function meldShodanLimiet(p: Pick<Platform, 'pool' | 'mailer'>, env: NodeJS.ProcessEnv = process.env): Promise<LimietStand['niveau'] | null> {
  const stand = limietStand(await shodanAdressenInGebruik(p.pool), ipLimiet(env), drempels(env));
  if (stand.niveau === 'ok') return null;
  // Eén mail per niveau per week: genoeg om op tijd op te schalen, zonder elke dag dezelfde mail.
  const r = await p.pool.query(
    `INSERT INTO shodan_limiet_melding (dag, niveau, in_gebruik, limiet)
     SELECT (now() AT TIME ZONE 'Europe/Amsterdam')::date, $1, $2, $3
      WHERE NOT EXISTS (SELECT 1 FROM shodan_limiet_melding WHERE soort = 'ip' AND niveau = $1 AND created_at > now() - interval '7 days')
     ON CONFLICT DO NOTHING`,
    [stand.niveau, stand.inGebruik, stand.limiet],
  );
  if (!r.rowCount) return null;
  const naar = (env.QBICLE_SHODAN_MELDING_AAN ?? '').trim();
  if (naar) {
    await p.mailer.send({
      to: naar,
      subject: `${stand.niveau === 'geel' ? 'Let op' : 'Actie nodig'}: Shodan-limiet ${stand.procent}% in gebruik`,
      text: `${stand.zin}\n\nIn gebruik: ${stand.inGebruik} van ${stand.limiet} IP-adressen over alle klanten samen.\nZie de cockpit, onderdeel Shodan.`,
    });
  }
  return stand.niveau;
}

/**
 * Querycredits deze maand. Twee bronnen, we nemen de hoogste: onze eigen telling van verzoeken die
 * credits kosten (alleen subdomeinen; historie kost niets, meting Erik 1-12-2026), en wat Shodan
 * zelf meldt via /api-info als die stand van deze maand is.
 */
export async function shodanCredits(q: Queryable, env: NodeJS.ProcessEnv = process.env): Promise<LimietStand> {
  const [eigen, api] = await Promise.all([
    one<{ n: string }>(
      q,
      `SELECT coalesce(sum(ok + fout), 0)::text AS n FROM shodan_verzoek_dag
        WHERE soort = 'dns' AND dag >= date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam')::date`,
    ),
    one<{ gegevens: Record<string, unknown>; deze_maand: boolean }>(
      q,
      `SELECT gegevens, date_trunc('month', opgehaald_at AT TIME ZONE 'Europe/Amsterdam') = date_trunc('month', now() AT TIME ZONE 'Europe/Amsterdam') AS deze_maand
         FROM shodan_api_stand WHERE id = 1`,
    ),
  ]);
  const getal = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const apiLimiet = getal(api?.gegevens.limietQueryCredits);
  const apiOver = getal(api?.gegevens.queryCredits);
  const limiet = env.QBICLE_SHODAN_CREDITS ? creditLimiet(env) : (apiLimiet ?? creditLimiet(env));
  const volgensApi = api?.deze_maand && apiLimiet !== null && apiOver !== null ? Math.max(0, apiLimiet - apiOver) : 0;
  return creditStand(Math.max(Number(eigen?.n ?? 0), volgensApi), limiet, drempels(env));
}

/** Waarschuwing bij het naderen van de querycredits: hooguit één per niveau per week, mail en cockpit. */
export async function meldShodanCredits(p: Pick<Platform, 'pool' | 'mailer'>, env: NodeJS.ProcessEnv = process.env): Promise<LimietStand['niveau'] | null> {
  const stand = await shodanCredits(p.pool, env);
  if (stand.niveau === 'ok') return null;
  const r = await p.pool.query(
    `INSERT INTO shodan_limiet_melding (dag, soort, niveau, in_gebruik, limiet)
     SELECT (now() AT TIME ZONE 'Europe/Amsterdam')::date, 'credits', $1, $2, $3
      WHERE NOT EXISTS (SELECT 1 FROM shodan_limiet_melding WHERE soort = 'credits' AND niveau = $1 AND created_at > now() - interval '7 days')
     ON CONFLICT DO NOTHING`,
    [stand.niveau, stand.inGebruik, stand.limiet],
  );
  if (!r.rowCount) return null;
  const naar = (env.QBICLE_SHODAN_MELDING_AAN ?? '').trim();
  if (naar) {
    await p.mailer.send({
      to: naar,
      subject: `${stand.niveau === 'geel' ? 'Let op' : 'Actie nodig'}: Shodan-querycredits ${stand.procent}% gebruikt`,
      text: `${stand.zin}\n\nGebruikt: ${stand.inGebruik} van ${stand.limiet} querycredits deze maand (subdomeinen).\nZie de cockpit, onderdeel Shodan.`,
    });
  }
  return stand.niveau;
}

/**
 * Subdomeinen van een bevestigd domein uit Shodan DNS, als tweede bron naast crt.sh.
 * Hooguit één querycredit per domein per week (we bewaren de lijst), alleen onder de rode
 * creditdrempel, en alleen voor domeinen die bij een klant bevestigd zijn. Gaat er iets mis,
 * dan de laatst bewaarde lijst (of niets): de scan gaat altijd door.
 */
export async function shodanSubdomeinen(
  q: Queryable,
  bron: Pick<ShodanBron, 'dnsDomein'>,
  domein: string,
  opts: { nu?: Date; env?: NodeJS.ProcessEnv; log?: (m: string) => void } = {},
): Promise<{ namen: string[] } | null> {
  const env = opts.env ?? process.env;
  if (!shodanDnsAan(env) || !bron.dnsDomein) return null;
  const d = domein.trim().toLowerCase().replace(/\.$/, '');
  const bevestigd = await one<{ ok: boolean }>(q, `SELECT EXISTS (SELECT 1 FROM domain WHERE lower(name) = $1 AND verified_at IS NOT NULL) AS ok`, [d]);
  if (!bevestigd?.ok) return null;
  const nu = opts.nu ?? new Date();
  const bewaard = await one<{ namen: string[]; opgehaald_at: Date }>(q, `SELECT namen, opgehaald_at FROM shodan_dns_domein WHERE domein = $1`, [d]);
  if (bewaard && nu.getTime() - bewaard.opgehaald_at.getTime() < DNS_GELDIG_DAGEN * 86_400_000) return { namen: bewaard.namen };
  if (!creditVrij(await shodanCredits(q, env))) return bewaard ? { namen: bewaard.namen } : null;
  try {
    const r = await bron.dnsDomein(d);
    await q.query(
      `INSERT INTO shodan_dns_domein (domein, namen, meer, opgehaald_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (domein) DO UPDATE SET namen = EXCLUDED.namen, meer = EXCLUDED.meer, opgehaald_at = EXCLUDED.opgehaald_at`,
      [d, r.namen, r.meer, nu],
    );
    return { namen: r.namen };
  } catch (err) {
    opts.log?.(`Shodan DNS voor ${d} mislukt: ${err instanceof Error ? err.message : String(err)}`);
    return bewaard ? { namen: bewaard.namen } : null;
  }
}

/** Historie van een gevolgd adres bewaren (samenvatting per poort). */
export async function bewaarShodanHistorie(q: Queryable, adresId: string, h: HostHistorie | null, nu: Date): Promise<void> {
  await q.query(`UPDATE shodan_adres SET historie = $2, historie_opgehaald_at = $3 WHERE id = $1`, [adresId, h ? JSON.stringify(h) : null, nu]);
}

// --- Voor de worker ----------------------------------------------------------------------

export interface TeVerversen {
  id: string;
  organizationId: string;
  adres: string;
  soort: Soort;
  regel: ShodanRegel;
  frequentie: 'dagelijks' | 'wekelijks';
  bewijsMethode: ShodanMethode | null;
  bewijsDetail: Record<string, unknown> | null;
  /** Historie al eens opgehaald? Dan niet nog eens (we houden hem daarna zelf bij). */
  historieOpgehaaldAt: Date | null;
}

/** Adressen waarvan de verversing aan de beurt is en waarvoor alle voorwaarden kloppen (behalve de herhaalde dns/ptr-controle). */
export async function shodanTeVerversen(q: Queryable, nu: Date, max: number): Promise<TeVerversen[]> {
  const rows = await many<AdresRow>(
    q,
    `SELECT ${ADRES_COLS} FROM shodan_adres a
      WHERE a.regel <> 'uitsluiten' AND a.volgende_op <= $1
        AND a.klant_bevestigd_at IS NOT NULL AND a.bewijs_at IS NOT NULL
        AND (a.regel = 'bewijs' OR a.eigen_adres_bevestigd)
      ORDER BY a.volgende_op LIMIT $2`,
    [nu, max],
  );
  const domeinenPerOrg = new Map<string, boolean>();
  const uit: TeVerversen[] = [];
  for (const r of rows) {
    if (!domeinenPerOrg.has(r.organization_id)) domeinenPerOrg.set(r.organization_id, (await sterkBevestigdeDomeinen(q, r.organization_id)).length > 0);
    if (!isActief(r, domeinenPerOrg.get(r.organization_id)!, nu)) continue;
    uit.push({
      id: r.id,
      organizationId: r.organization_id,
      adres: r.adres,
      soort: r.soort,
      regel: r.regel,
      frequentie: r.frequentie,
      bewijsMethode: r.bewijs_methode,
      bewijsDetail: r.bewijs_detail,
      historieOpgehaaldAt: r.historie_opgehaald_at,
    });
  }
  return uit;
}

/**
 * Herhaalde controle van dns- en ptr-bewijs vóór elke verversing. Klopt het niet meer,
 * dan vervalt het bewijs en halen we niets op. ripe-domein en webbestand verlopen na 30 dagen.
 */
export async function herControleerShodanBewijs(q: Queryable, ib: IpBron, a: TeVerversen): Promise<boolean> {
  // Eerst: is dit (inmiddels) een bekend gedeeld adres? Dan nooit meer opvragen, welk bewijs er ook ligt.
  // Dit vangt ook adressen die eerder als 'onbekend' zijn bewaard omdat RDAP niet antwoordde.
  const bewaard = await one<{ bron: { rdap?: RdapGegevens | null; ptr?: string[] } | null }>(q, `SELECT bron FROM shodan_adres WHERE id = $1`, [a.id]);
  const gedeeld = gedeeldNu(a.adres, bewaard?.bron);
  if (gedeeld) {
    await q.query(
      `UPDATE shodan_adres SET soort = 'cdn', partij = $2, regel = 'uitsluiten', bewijs_methode = NULL, bewijs_at = NULL,
              laatste_fout = 'Dit adres is van een gedeelde dienst. Dit adres nemen we niet mee.' WHERE id = $1`,
      [a.id, gedeeld],
    );
    await audit(q, { userId: null }, { organizationId: a.organizationId, action: 'shodan.gedeeld_uitgesloten', subject: a.id, detail: { adres: a.adres, partij: gedeeld } });
    return false;
  }
  // Rijen van vóór de regel "onbekend + dns vraagt een extra bevestiging": eenmalig omzetten.
  if (a.regel === 'bewijs' && dnsVraagtBevestiging(a.soort, a.bewijsMethode)) {
    const r = await one<{ eigen_adres_bevestigd: boolean }>(q, `UPDATE shodan_adres SET regel = 'bevestiging' WHERE id = $1 RETURNING eigen_adres_bevestigd`, [a.id]);
    await audit(q, { userId: null }, { organizationId: a.organizationId, action: 'shodan.bevestiging_nodig', subject: a.id, detail: { adres: a.adres, reden: 'onbekend+dns' } });
    if (!r?.eigen_adres_bevestigd) return false;
  }
  if (a.bewijsMethode === 'aansluiting') return kantoorBewijsGeldig(q, a);
  if (a.bewijsMethode !== 'dns' && a.bewijsMethode !== 'ptr') return true;
  const domeinen = await sterkBevestigdeDomeinen(q, a.organizationId);
  const l = a.adres.toLowerCase();
  let ok = false;
  let detail: Record<string, unknown> | null = null;
  if (a.bewijsMethode === 'dns') {
    const naam = typeof a.bewijsDetail?.naam === 'string' ? a.bewijsDetail.naam : null;
    if (naam && onderDomein(naam, domeinen)) {
      ok = (await ib.adressenVan(naam).catch(() => [])).map((x) => x.toLowerCase()).includes(l);
      detail = { naam, domein: onderDomein(naam, domeinen) };
    }
  } else {
    for (const naam of await ib.ptr(a.adres).catch(() => [])) {
      const domein = ptrOnderDomein(naam, domeinen);
      if (domein && (await ib.adressenVan(naam).catch(() => [])).map((x) => x.toLowerCase()).includes(l)) {
        ok = true;
        detail = { ptr: naam, domein };
        break;
      }
    }
  }
  if (ok) {
    await q.query(`UPDATE shodan_adres SET bewijs_at = now(), bewijs_detail = $2 WHERE id = $1`, [a.id, JSON.stringify(detail)]);
  } else {
    await q.query(`UPDATE shodan_adres SET bewijs_methode = NULL, bewijs_at = NULL, laatste_fout = $2 WHERE id = $1`, [
      a.id,
      a.bewijsMethode === 'dns' ? 'De naam onder je domein wijst niet meer naar dit adres. Controleer het bewijs opnieuw.' : 'De reverse DNS klopt niet meer. Controleer het bewijs opnieuw.',
    ]);
    await audit(q, { userId: null }, { organizationId: a.organizationId, action: 'shodan.bewijs_vervallen', subject: a.id, detail: { adres: a.adres, methode: a.bewijsMethode } });
  }
  return ok;
}

/**
 * Slaat een waarneming op. Gelijk aan de vorige: alleen laatst_bevestigd_at bijwerken.
 * Anders: nieuwe regel met het verschil. Geeft het verschil terug (null = niets veranderd).
 */
export async function bewaarShodanWaarneming(
  q: Queryable,
  a: Pick<TeVerversen, 'id' | 'organizationId' | 'frequentie'>,
  w: Waarneming,
  nu: Date,
  hulp: { vingerafdruk: (w: Waarneming) => string; verschil: (o: Waarneming | null, n: Waarneming) => Verschil; verschilZin: (v: Verschil) => string | null },
): Promise<{ veranderd: boolean; zin: string | null; melden: { id: string; ernst: 'crit' | 'warn'; titel: string }[] }> {
  const vorige = await one<{ id: string; vingerafdruk: string; gegevens: Waarneming }>(
    q,
    `SELECT id, vingerafdruk, gegevens FROM shodan_waarneming WHERE adres_id = $1 ORDER BY id DESC LIMIT 1`,
    [a.id],
  );
  const vinger = hulp.vingerafdruk(w);
  const volgende = new Date(nu.getTime() + (a.frequentie === 'dagelijks' ? 1 : 7) * 86_400_000);
  let uit: { veranderd: boolean; zin: string | null; melden: { id: string; ernst: 'crit' | 'warn'; titel: string }[] };
  if (vorige && vorige.vingerafdruk === vinger) {
    await q.query(`UPDATE shodan_waarneming SET laatst_bevestigd_at = $2, gegevens = $3 WHERE id = $1`, [vorige.id, nu, JSON.stringify(w)]);
    uit = { veranderd: false, zin: null, melden: [] };
  } else {
    const v = hulp.verschil(vorige?.gegevens ?? null, w);
    const zin = vorige ? hulp.verschilZin(v) : null;
    await q.query(
      `INSERT INTO shodan_waarneming (adres_id, organization_id, bron, vingerafdruk, gegevens, verschil, verschil_zin, opgehaald_at, laatst_bevestigd_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
      [a.id, a.organizationId, w.bron, vinger, JSON.stringify(w), vorige ? JSON.stringify(v) : null, zin, nu],
    );
    uit = { veranderd: true, zin, melden: [] };
    // Bewaking: elke nieuw geziene poort wordt een signaal. Niet bij de eerste waarneming (dan weten we
    // nog niet wat normaal is) en niet als Shodan geen gegevens had (dat is geen "alles dicht").
    if (vorige && !vorige.gegevens.geenGegevens && !w.geenGegevens) {
      const adres = await one<{ adres: string }>(q, `SELECT host(adres) AS adres FROM shodan_adres WHERE id = $1`, [a.id]);
      for (const d of v.nieuw) {
        const sig = poortSignaal(adres?.adres ?? '', { poort: d.poort, transport: d.transport, product: d.product });
        const r = await one<{ id: string; nieuw: boolean }>(
          q,
          `INSERT INTO bewaking_signaal AS x (organization_id, adres_id, feit, ernst, titel, uitleg, wat_nu, voor, na, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'false', 'true', $8)
           ON CONFLICT (adres_id, feit) WHERE status IN ('nieuw', 'niet_herkend') AND adres_id IS NOT NULL DO UPDATE SET uitleg = EXCLUDED.uitleg
           RETURNING id, (xmax = 0) AS nieuw`,
          [a.organizationId, a.id, sig.feit, sig.ernst, sig.titel, sig.uitleg, sig.watNu, nu],
        );
        if (r?.nieuw) uit.melden.push({ id: r.id, ernst: sig.ernst, titel: sig.titel });
      }
    }
  }
  await q.query(`UPDATE shodan_adres SET laatst_opgehaald_at = $2, volgende_op = $3, laatste_fout = NULL WHERE id = $1`, [a.id, nu, volgende]);
  return uit;
}

export async function shodanFoutBijAdres(q: Queryable, id: string, melding: string, opnieuwOp: Date): Promise<void> {
  await q.query(`UPDATE shodan_adres SET laatste_fout = $2, volgende_op = $3 WHERE id = $1`, [id, melding.slice(0, 300), opnieuwOp]);
}

export async function bewaarShodanApiStand(q: Queryable, gegevens: Record<string, unknown>): Promise<void> {
  await q.query(
    `INSERT INTO shodan_api_stand (id, gegevens, opgehaald_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET gegevens = EXCLUDED.gegevens, opgehaald_at = now()`,
    [JSON.stringify(gegevens)],
  );
}

/** Voor de pdf: organisatienaam en datum, naast het overzicht. */
export async function shodanRapport(p: Platform, userId: string, organizationId: string): Promise<ShodanOverzicht & { organisatie: string; opgesteldOp: Date }> {
  const o = await shodanOverzicht(p, userId, organizationId);
  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  return { ...o, organisatie: org?.name ?? '', opgesteldOp: new Date() };
}


// --- Shodan Monitor (vlag QBICLE_SHODAN_MONITOR) -------------------------------------

/**
 * Per organisatie de adressen die Shodan Monitor mag volgen: precies dezelfde voorwaarden als
 * voor het verversen (klant bevestigd, geldig bewijs, regels per soort adres). Niets anders.
 */
export async function shodanMonitorAdressen(q: Queryable, nu = new Date()): Promise<Map<string, string[]>> {
  const rows = await many<AdresRow>(
    q,
    `SELECT ${ADRES_COLS} FROM shodan_adres a
      WHERE a.regel <> 'uitsluiten' AND a.klant_bevestigd_at IS NOT NULL AND a.bewijs_at IS NOT NULL
        AND (a.regel = 'bewijs' OR a.eigen_adres_bevestigd)
      ORDER BY a.organization_id, a.adres`,
  );
  const sterk = new Map<string, boolean>();
  const uit = new Map<string, string[]>();
  for (const r of rows) {
    if (!sterk.has(r.organization_id)) sterk.set(r.organization_id, (await sterkBevestigdeDomeinen(q, r.organization_id)).length > 0);
    if (!isActief(r, sterk.get(r.organization_id)!, nu)) continue;
    const l = uit.get(r.organization_id) ?? [];
    if (!l.includes(r.adres)) l.push(r.adres);
    uit.set(r.organization_id, l);
  }
  return uit;
}

/**
 * Shodan Monitor meldt "er is iets nieuws op dit adres". We vertrouwen de inhoud van die melding
 * niet: we zetten het adres alleen vooraan in de rij, zodat de Shodan-worker het binnen een paar
 * minuten zelf ophaalt en vergelijkt. Hooguit eens per 15 minuten per adres.
 */
export async function porShodanAdres(q: Queryable, alertId: string, ip: string, nu = new Date()): Promise<number> {
  if (!/^[A-Za-z0-9]{1,64}$/.test(alertId) || ip.length > 64) return 0;
  const r = await q.query(
    `UPDATE shodan_adres a SET volgende_op = $3
       FROM shodan_monitor m
      WHERE m.alert_id = $1 AND a.organization_id = m.organization_id AND host(a.adres) = $2
        AND a.regel <> 'uitsluiten'
        AND (a.laatst_opgehaald_at IS NULL OR a.laatst_opgehaald_at < $3::timestamptz - interval '15 minutes')`,
    [alertId, ip, nu],
  );
  return r.rowCount ?? 0;
}

// --- Eenvoudige flow (QBICLE_VANBUITEN_EENVOUDIG) ------------------------------------------

/** Bewijs 'aansluiting' geldt zolang de kantoorbevestiging (7 dagen, vast adres, alleen van ons) voor dit adres geldt. */
async function kantoorBewijsGeldig(q: Queryable, a: TeVerversen): Promise<boolean> {
  const k = !kantoorklikAan(a.organizationId) ? null : await one<{ id: string }>(
    q,
    `SELECT id FROM kantooraansluiting
      WHERE organization_id = $1 AND adres = $2::inet AND vervangen_at IS NULL AND ingetrokken_at IS NULL AND geldig_tot > now() AND vast_alleen_wij`,
    [a.organizationId, a.adres],
  );
  if (k) return true;
  await q.query(`UPDATE shodan_adres SET bewijs_methode = NULL, bewijs_at = NULL, laatste_fout = $2 WHERE id = $1`, [
    a.id,
    'De bevestiging van je kantooradres is verlopen. Open Qbicle een keer op kantoor en klik op "Kantooradres toevoegen".',
  ]);
  await audit(q, { userId: null }, { organizationId: a.organizationId, action: 'shodan.bewijs_vervallen', subject: a.id, detail: { adres: a.adres, methode: 'aansluiting' } });
  return false;
}

export interface WebsiteUitleg {
  domein: string;
  /** De gedeelde dienst waar de website draait (Cloudflare, Wix, ...), of null als het een eigen adres lijkt. */
  partij: string | null;
  /** De adressen waar de website naar wijst, voor onder "Technisch". */
  adressen: string[];
  /** Konden we van elk adres vaststellen van wie het is? Zo niet, dan zeggen we niets over "eigen adres". */
  zeker: boolean;
}

export interface ShodanVoorstel {
  websites: WebsiteUitleg[];
  /** Adressen die van de klant kunnen zijn (geen gedeelde dienst, RDAP antwoordde). Niet vooraf ingevuld. */
  suggesties: string[];
}

/**
 * "Je website draait bij Cloudflare": per bevestigd domein waar de website naar wijst, in gewone taal.
 * Hooguit 3 domeinen en 6 adressen per weergave, zodat de pagina snel blijft.
 */
export async function shodanVoorstel(p: Platform, userId: string, organizationId: string): Promise<ShodanVoorstel> {
  vereisShodan();
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const domeinen = (await sterkBevestigdeDomeinen(p.pool, organizationId)).slice(0, 3);
  if (!domeinen.length) return { websites: [], suggesties: [] };
  const ib = bron(p);
  const al = new Set((await many<{ adres: string }>(p.pool, `SELECT host(adres) AS adres FROM shodan_adres WHERE organization_id = $1`, [organizationId])).map((r) => r.adres));
  const perDomein = await Promise.all(
    domeinen.map(async (d) => {
      const namen = [d, `www.${d}`];
      const lijsten = await Promise.all(namen.map((n) => ib.adressenVan(n).catch(() => [] as string[])));
      return { domein: d, adressen: [...new Set(lijsten.flat().map((a) => a.toLowerCase()))].filter(isOpenbaar) };
    }),
  );
  const uniek = [...new Set(perDomein.flatMap((d) => d.adressen))].slice(0, 6);
  const indeling = new Map<string, { partij: string | null; gedeeld: boolean; bekend: boolean; zeker: boolean }>();
  await Promise.all(
    uniek.map(async (ip) => {
      const vast = gedeeldeDienst(ip);
      if (vast) return void indeling.set(ip, { partij: vast, gedeeld: true, bekend: true, zeker: true });
      const [rdap, ptr] = await Promise.all([rdapGecached(ib, ip), ib.ptr(ip).catch(() => [])]);
      const i = deelIn({ rdap, ptr, ip });
      indeling.set(ip, { partij: i.partij, gedeeld: i.soort === 'cdn', bekend: Boolean(rdap) && magVoorstellen(i.soort), zeker: Boolean(rdap) });
    }),
  );
  const websites: WebsiteUitleg[] = perDomein
    .filter((d) => d.adressen.length)
    .map((d) => {
      const gedeeld = d.adressen.map((a) => indeling.get(a)).find((x) => x?.gedeeld);
      const zeker = d.adressen.every((a) => indeling.get(a)?.zeker);
      return { domein: d.domein, partij: gedeeld?.partij ?? null, adressen: d.adressen, zeker };
    });
  const suggesties = uniek.filter((ip) => {
    const i = indeling.get(ip);
    return i && !i.gedeeld && i.bekend && !al.has(ip);
  });
  return { websites, suggesties };
}

export type KantoorUitslag = { ok: true; adres: string; actief: boolean } | { ok: false; melding: string };

/** Rem op de kantoorklik: hooguit 10 pogingen per organisatie per uur (per proces), zodat RIPE ons niet afknijpt. */
const KANTOORKLIK_POGINGEN = new Map<string, number[]>();
function kantoorklikRem(organizationId: string, nu = Date.now()): boolean {
  const recent = (KANTOORKLIK_POGINGEN.get(organizationId) ?? []).filter((t) => nu - t < 3_600_000);
  if (recent.length >= 10) return false;
  recent.push(nu);
  if (!KANTOORKLIK_POGINGEN.has(organizationId) && KANTOORKLIK_POGINGEN.size >= 5000) KANTOORKLIK_POGINGEN.delete(KANTOORKLIK_POGINGEN.keys().next().value as string);
  KANTOORKLIK_POGINGEN.set(organizationId, recent);
  return true;
}

const KANTOOR_NIET_AUTOMATISCH = 'We kunnen dit adres niet automatisch als jullie kantooradres vastleggen. Vul het zelf in met een bewijs, of neem contact met ons op.';

/**
 * "Kantooradres toevoegen" met één klik. Het adres komt van de verbinding zelf (actor.ip), nooit uit de invoer.
 * Alleen een beheerder van het bedrijf zelf (geen IT-partner, die zit op zijn eigen kantoor), alleen een gewone
 * internetaansluiting (geen mobiel internet, VPN, cloud of gedeelde dienst), en alleen met "vast adres, alleen van ons".
 */
export async function voegKantoorToeAanShodan(p: Platform, actor: UserActor, organizationId: string, invoer: { vastAlleenWij: boolean }): Promise<KantoorUitslag> {
  vereisShodan();
  if (!kantoorklikAan(organizationId)) throw new PlatformError('ongeldige_invoer', 'Kantooradres met één klik is nog niet beschikbaar. Vul het adres zelf in.');
  // Rechten eerst, vóór elke opzoeking: alleen een beheerder van het bedrijf zelf.
  await vereisDirecteBeheerder(p.pool, actor.userId, organizationId);
  if (invoer.vastAlleenWij !== true) throw new PlatformError('ongeldige_invoer', 'Bevestig dat dit de internetaansluiting van jullie kantoor is, met een vast adres dat jullie beheren.');
  if (!kantoorklikRem(organizationId)) throw new PlatformError('conflict', 'Je hebt dit het afgelopen uur al vaak geprobeerd. Probeer het later opnieuw.');
  const domeinen = await sterkBevestigdeDomeinen(p.pool, organizationId);
  if (!domeinen.length) {
    throw new PlatformError('ongeldige_invoer', 'Bevestig eerst een domein via DNS of een beheermailbox (admin@, postmaster@). Dan weten we dat dit adres bij jullie hoort.');
  }
  const ip = actor.ip ? normaalIp(actor.ip) : '';
  if (!isOpenbaar(ip)) return { ok: false, melding: 'We konden het internetadres van je verbinding niet bepalen.' };
  if (gedeeldeDienst(ip)) return { ok: false, melding: 'Je verbinding loopt via een gedeelde dienst (bijvoorbeeld een VPN of beveiligingsdienst). Dat is niet je kantooradres.' };
  const herkend = await herkenVerbinding(p, ip);
  const nietKantoor = kantoorKanNiet(herkend);
  if (nietKantoor) return { ok: false, melding: nietKantoor };
  // Indeling en limieten vóór we iets vastleggen, zodat een mislukte klik de bestaande kantoorbevestiging niet vervangt.
  const ib = bron(p);
  const org = await one<{ name: string }>(p.pool, `SELECT name FROM organization WHERE id = $1`, [organizationId]);
  const [rdap, ptr] = await Promise.all([rdapGecached(ib, ip), ib.ptr(ip).catch(() => [])]);
  const indeling = deelIn({ rdap, ptr, ip }, [org?.name ?? '', ...domeinen.map((d) => d.split('.')[0] ?? '')]);
  const regel = shodanRegel(indeling.soort);
  if (regel === 'uitsluiten') return { ok: false, melding: 'Dit adres is van een gedeelde dienst. Dit adres nemen we niet mee.' };
  // De registers kunnen verschillen (netwerknummer zegt "aansluiting", RIPE zegt "hosting"): dan nooit via de kantoorklik.
  if (!shodanMethodes(indeling.soort).includes('aansluiting')) {
    return { ok: false, melding: KANTOOR_NIET_AUTOMATISCH };
  }
  const frequentie = await frequentieVoor(p.pool, organizationId);
  const nu = new Date();
  // Alles in één transactie met een slot per organisatie: controles, kantoorbevestiging en Shodan-rij. Een mislukte klik
  // laat dus niets achter, en twee klikken tegelijk kunnen de grens van 30 dagen niet omzeilen.
  const uitslag = await withTransaction(p.pool, async (q): Promise<KantoorUitslag> => {
    await q.query(`SELECT pg_advisory_xact_lock(hashtext('qbicle.kantoor.' || $1))`, [organizationId]);
    // Slot per adres: twee bedrijven kunnen niet tegelijk hetzelfde adres claimen.
    await q.query(`SELECT pg_advisory_xact_lock(hashtext('qbicle.kantooradres.' || $1))`, [ip]);
    // Hooguit één ander kantooradres per 30 dagen: zo kan niemand via wisselende verbindingen (gastnetwerk, proxy)
    // adressen van anderen laten volgen. Een echte verhuizing: zelf invullen met bewijs, of contact met ons.
    // Deze controle staat vóór "ander bedrijf", zodat de melding niets verraadt over andere klanten.
    const anderKantoor = await one<{ n: string }>(
      q,
      `SELECT count(*)::text AS n FROM kantooraansluiting WHERE organization_id = $1 AND adres <> $2::inet AND bevestigd_at > now() - interval '30 days'`,
      [organizationId, ip],
    );
    if (Number(anderKantoor?.n ?? 0) > 0) {
      return { ok: false, melding: 'Jullie hebben de afgelopen 30 dagen al een ander kantooradres bevestigd. Is het kantoor verhuisd? Vul het nieuwe adres dan zelf in, of neem contact met ons op.' };
    }
    // Staat dit adres al bij een ander bedrijf (kantoor of gevolgd adres)? Dan is het een gedeeld of vreemd netwerk.
    const elders = await one<{ n: string }>(
      q,
      `SELECT (SELECT count(*) FROM kantooraansluiting WHERE adres = $2::inet AND organization_id <> $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL)
            + (SELECT count(*) FROM shodan_adres WHERE adres = $2::inet AND organization_id <> $1 AND regel <> 'uitsluiten') AS n`,
      [organizationId, ip],
    );
    if (Number(elders?.n ?? 0) > 0) {
      // Zelfde melding als bij andere weigeringen, en de reden als interne ops-regel (niet in het klantlogboek):
      // de klikker mag niet kunnen afleiden dat een ander bedrijf dit adres volgt.
      await audit(q, actor, { organizationId, action: 'ops.shodan_kantoor_geweigerd', detail: { reden: 'adres_bij_andere_organisatie' } });
      return { ok: false, melding: KANTOOR_NIET_AUTOMATISCH };
    }
    const bestaand = await one<{ id: string; regel: ShodanRegel }>(q, `SELECT id, regel FROM shodan_adres WHERE organization_id = $1 AND adres = $2::inet`, [organizationId, ip]);
    if (!bestaand || bestaand.regel === 'uitsluiten') {
      // Het globale limietslot alleen als er echt een adres bij komt.
      await q.query(`SELECT pg_advisory_xact_lock(hashtext('qbicle.shodan.limiet'))`);
      const perOrg = await one<{ n: string }>(q, `SELECT count(*)::text AS n FROM shodan_adres WHERE organization_id = $1 AND regel <> 'uitsluiten'`, [organizationId]);
      const max = maxPerOrganisatie();
      if (Number(perOrg?.n ?? 0) + 1 > max) throw new PlatformError('conflict', `Je kunt hooguit ${max} adressen laten volgen. Verwijder eerst adressen die je niet meer gebruikt.`);
      if (!pastErbij(await shodanAdressenInGebruik(q), 1, ipLimiet())) {
        throw new PlatformError('conflict', 'We kunnen op dit moment geen nieuwe adressen aannemen. We breiden de capaciteit uit; probeer het over een paar dagen opnieuw.');
      }
    }
    const k = await schrijfKantooraansluiting(q, organizationId, ip, herkend, true, actor.userId, nu, true);
    const detail = { kantooraansluiting: k.id, provider: herkend.provider.naam };
    if (bestaand) {
      await q.query(
        `UPDATE shodan_adres SET soort = $2, partij = $3, regel = $4, klant_bevestigd_door = $5, klant_bevestigd_at = now(), eigen_adres_bevestigd = true,
                bewijs_methode = 'aansluiting', bewijs_at = now(), bewijs_detail = $6, laatste_fout = NULL, volgende_op = now() WHERE id = $1`,
        [bestaand.id, indeling.soort, indeling.partij, regel, actor.userId, JSON.stringify(detail)],
      );
    } else {
      await q.query(
        `INSERT INTO shodan_adres (organization_id, adres, soort, partij, regel, bron, klant_bevestigd_door, klant_bevestigd_at, eigen_adres_bevestigd,
                                   bewijs_code, bewijs_methode, bewijs_at, bewijs_detail, frequentie, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now(), true, $8, 'aansluiting', now(), $9, $10, $7)`,
        [organizationId, ip, indeling.soort, indeling.partij, regel, JSON.stringify({ rdap, ptr }), actor.userId, newVerificationCode(), JSON.stringify(detail), frequentie],
      );
    }
    await audit(q, actor, { organizationId, action: 'aansluiting.bevestigd', subject: k.id, detail: { provider: herkend.provider.id, soort: herkend.soortAdres, adres_gewisseld: k.adresGewisseld } });
    await audit(q, actor, { organizationId, action: 'shodan.kantoor_toegevoegd', detail: { adres: ip, soort: indeling.soort, provider: herkend.provider.id } });
    return { ok: true, adres: ip, actief: true };
  });
  return uitslag;
}
