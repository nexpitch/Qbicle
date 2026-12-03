import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  aansluitingAan,
  BEVESTIGING_GELDIG_DAGEN,
  BEWAREN_NA_EINDE_DAGEN,
  bereikbaarheidAan,
  controleerBereikbaarheid,
  herkenAansluiting,
  magBereikbaarheid,
  modemKeuze,
  normaalIp,
  tcpProber,
  type AsnGegevens,
  type Bereikbaarheid,
  type Herkenning,
  type Prober,
} from '@qbicle/aansluiting';
import type { RdapGegevens } from '@qbicle/poortscan';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { one, withTransaction, type Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { systeemIpBron } from './poortscan.ts';

/**
 * Internetaansluiting herkennen (docs/aansluiting.md). Achter vlag QBICLE_AANSLUITING.
 *
 * De beheerder klikt op kantoor op "Dit is ons kantooradres". We nemen het adres van de
 * verbinding (nooit een adres dat iemand intypt), zoeken passief op wie de provider is
 * (RDAP, reverse DNS, IP-naar-ASN) en bewaren dat 7 dagen als bewijs "aansluiting":
 * alleen om op te zoeken wat er van buiten al bekend is, nooit om te scannen.
 */

type UserActor = Actor & { userId: string };

/** Openbare bronnen over een adres; in tests vervangen. */
export interface AansluitingBron {
  rdap(ip: string): Promise<RdapGegevens | null>;
  ptr(ip: string): Promise<string[]>;
  asn(ip: string): Promise<AsnGegevens | null>;
}

/** Team Cymru IP-naar-ASN via DNS: gratis, geen sleutel, mag gecachet worden. */
export function cymruNaam(ip: string): string | null {
  if (isIP(ip) === 4) return `${ip.split('.').reverse().join('.')}.origin.asn.cymru.com`;
  if (isIP(ip) === 6) {
    // Volledig uitschrijven, dan per nibble omgekeerd.
    const [kop, staart] = ip.split('::') as [string, string?];
    const a = kop ? kop.split(':') : [];
    const b = staart !== undefined && staart !== '' ? staart.split(':') : [];
    const vul = staart !== undefined ? Array(8 - a.length - b.length).fill('0') : [];
    const hex = [...a, ...vul, ...b].map((g) => g.padStart(4, '0')).join('');
    if (hex.length !== 32) return null;
    return `${hex.split('').reverse().join('.')}.origin6.asn.cymru.com`;
  }
  return null;
}

export function systeemAansluitingBron(): AansluitingBron {
  const ib = systeemIpBron();
  const r = new Resolver({ timeout: 4000, tries: 2 });
  const txt = async (naam: string) => (await r.resolveTxt(naam).catch(() => [] as string[][])).map((d) => d.join(''));
  return {
    rdap: (ip) => ib.rdap(ip),
    ptr: (ip) => ib.ptr(ip),
    async asn(ip) {
      const naam = cymruNaam(ip);
      if (!naam) return null;
      // "1136 | 77.160.0.0/13 | NL | ripencc | 2006-07-07"
      const nummer = Number((await txt(naam))[0]?.split('|')[0]?.trim().split(' ')[0]);
      if (!Number.isInteger(nummer) || nummer <= 0) return null;
      // "1136 | NL | ripencc | 2001-01-01 | KPN KPN National, NL"
      const info = (await txt(`AS${nummer}.asn.cymru.com`))[0]?.split('|')[4]?.trim() ?? null;
      return { nummer, naam: info || null };
    },
  };
}

function bron(p: Platform): AansluitingBron {
  return p.aansluitingBron ?? systeemAansluitingBron();
}

export class AansluitingUit extends PlatformError {
  constructor() {
    super('geen_toegang', 'Internetaansluiting herkennen staat nog niet aan.');
  }
}

export function vereisAansluiting(): void {
  if (!aansluitingAan()) throw new AansluitingUit();
}

export interface Kantooraansluiting {
  id: string;
  adres: string;
  herkenning: Herkenning;
  vastAlleenWij: boolean;
  modemKeuze: string | null;
  bevestigdAt: Date;
  geldigTot: Date;
  geldig: boolean;
  bereikbaar: Bereikbaarheid | null;
  bereikbaarAt: Date | null;
}

interface Rij {
  id: string;
  adres: string;
  herkenning: Herkenning;
  vast_alleen_wij: boolean;
  modem_keuze: string | null;
  bevestigd_at: Date;
  geldig_tot: Date;
  bereikbaar: Bereikbaarheid | null;
  bereikbaar_at: Date | null;
}

const KOLOMMEN = 'id, host(adres) AS adres, herkenning, vast_alleen_wij, modem_keuze, bevestigd_at, geldig_tot, bereikbaar, bereikbaar_at';

function vanRij(r: Rij, nu: Date): Kantooraansluiting {
  return {
    id: r.id,
    adres: r.adres,
    herkenning: r.herkenning,
    vastAlleenWij: r.vast_alleen_wij,
    modemKeuze: r.modem_keuze,
    bevestigdAt: r.bevestigd_at,
    geldigTot: r.geldig_tot,
    geldig: r.geldig_tot > nu,
    bereikbaar: r.bereikbaar,
    bereikbaarAt: r.bereikbaar_at,
  };
}

/** Alleen een beheerder die zelf lid is: een IT-partner zou zijn eigen kantooradres vastleggen. */
export async function vereisDirecteBeheerder(q: Queryable, userId: string, organizationId: string): Promise<void> {
  const access = await authorize(q, userId, organizationId, 'domeinen:beheren');
  if (access.via !== 'lid') {
    throw new PlatformError('geen_toegang', 'Alleen een beheerder van het bedrijf zelf kan het kantooradres bevestigen, niet een IT-partner vanaf een eigen kantoor.');
  }
}

export async function getKantooraansluiting(p: Platform, userId: string, organizationId: string, nu = new Date()): Promise<Kantooraansluiting | null> {
  vereisAansluiting();
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const r = await one<Rij>(
    p.pool,
    `SELECT ${KOLOMMEN} FROM kantooraansluiting WHERE organization_id = $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL`,
    [organizationId],
  );
  return r ? vanRij(r, nu) : null;
}

/** Herkent een adres (provider, mobiel/VPN/cloud, vast of wisselend) uit openbare registers. Stuurt niets naar het adres. */
export async function herkenVerbinding(p: Platform, ip: string): Promise<Herkenning> {
  const b = bron(p);
  let m = HERKEN_CACHE.get(b);
  if (!m) HERKEN_CACHE.set(b, (m = new Map()));
  const hit = m.get(ip);
  if (hit && hit.tot > Date.now()) return hit.h;
  const [rdap, ptr, asn] = await Promise.all([b.rdap(ip).catch(() => null), b.ptr(ip).catch(() => []), b.asn(ip).catch(() => null)]);
  const h = herkenAansluiting({ ip, rdap, ptr, asn });
  // Alleen bewaren als RDAP antwoordde; 1 uur, zodat herladen van de pagina RIPE niet steeds opnieuw bevraagt.
  if (rdap) {
    if (m.size >= 2000) m.delete(m.keys().next().value as string);
    m.set(ip, { tot: Date.now() + 3_600_000, h });
  }
  return h;
}
const HERKEN_CACHE = new WeakMap<AansluitingBron, Map<string, { tot: number; h: Herkenning }>>();

/** "Dit is ons kantooradres": adres van de verbinding vastleggen en herkennen. */
export async function bevestigKantooradres(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  invoer: { vastAlleenWij: boolean },
  nu = new Date(),
): Promise<Kantooraansluiting> {
  vereisAansluiting();
  await vereisDirecteBeheerder(p.pool, actor.userId, organizationId);
  const ip = actor.ip ? normaalIp(actor.ip) : '';
  if (isIP(ip) === 0) throw new PlatformError('ongeldige_invoer', 'We konden het adres van je verbinding niet bepalen.');
  const herkenning = await herkenVerbinding(p, ip);
  if (herkenning.soortAdres === 'niet-openbaar') {
    throw new PlatformError('ongeldige_invoer', 'Je verbinding komt niet via internet binnen (intern adres). Open Qbicle via het gewone internetadres.');
  }
  const vorige = await one<{ modem_keuze: string | null; adres: string }>(
    p.pool,
    `SELECT modem_keuze, host(adres) AS adres FROM kantooraansluiting WHERE organization_id = $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL`,
    [organizationId],
  );
  const geldigTot = new Date(nu.getTime() + BEVESTIGING_GELDIG_DAGEN * 86_400_000);
  const client = await p.pool.connect();
  let r: Rij;
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE kantooraansluiting SET vervangen_at = $2 WHERE organization_id = $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL`, [organizationId, nu]);
    const res = await client.query<Rij>(
      `INSERT INTO kantooraansluiting (organization_id, adres, herkenning, vast_alleen_wij, modem_keuze, bevestigd_door, bevestigd_at, geldig_tot)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${KOLOMMEN}`,
      // Modemkeuze blijft staan als het adres hetzelfde bleef (zelfde kantoor).
      [organizationId, ip, JSON.stringify(herkenning), invoer.vastAlleenWij, vorige?.adres === ip ? vorige.modem_keuze : null, actor.userId, nu, geldigTot],
    );
    r = res.rows[0]!;
    // Van buiten gezien (bewijs 'aansluiting'): een ander adres verliest zijn bewijs meteen; hetzelfde adres met
    // "vast, alleen van ons" krijgt een verse datum. Zo volgen we nooit een oud kantooradres.
    await client.query(`UPDATE shodan_adres SET bewijs_methode = NULL, bewijs_at = NULL WHERE organization_id = $1 AND bewijs_methode = 'aansluiting' AND adres <> $2::inet`, [organizationId, ip]);
    if (invoer.vastAlleenWij) {
      await client.query(`UPDATE shodan_adres SET bewijs_at = $3 WHERE organization_id = $1 AND bewijs_methode = 'aansluiting' AND adres = $2::inet`, [organizationId, ip, nu]);
    } else {
      await client.query(`UPDATE shodan_adres SET bewijs_methode = NULL, bewijs_at = NULL WHERE organization_id = $1 AND bewijs_methode = 'aansluiting'`, [organizationId]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await audit(p.pool, actor, {
    organizationId,
    action: 'aansluiting.bevestigd',
    subject: r.id,
    detail: { provider: herkenning.provider.id, soort: herkenning.soortAdres, adres_gewisseld: Boolean(vorige && vorige.adres !== ip) },
  });
  return vanRij(r, nu);
}

export async function kiesModem(p: Platform, actor: UserActor, organizationId: string, keuze: string): Promise<void> {
  vereisAansluiting();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  if (!modemKeuze(keuze)) throw new PlatformError('ongeldige_invoer', 'Kies een modem uit de lijst.');
  const r = await p.pool.query(
    `UPDATE kantooraansluiting SET modem_keuze = $2 WHERE organization_id = $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL`,
    [organizationId, keuze],
  );
  if (!r.rowCount) throw new PlatformError('ongeldige_invoer', 'Bevestig eerst het kantooradres.');
  await audit(p.pool, actor, { organizationId, action: 'aansluiting.modem_gekozen', detail: { keuze } });
}

/** Klant trekt het kantooradres in: we gebruiken het niet meer en ruimen het na 30 dagen op. */
export async function trekKantooradresIn(p: Platform, actor: UserActor, organizationId: string, nu = new Date()): Promise<void> {
  vereisAansluiting();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  await withTransaction(p.pool, async (q) => {
    await q.query(`UPDATE kantooraansluiting SET ingetrokken_at = $2 WHERE organization_id = $1 AND vervangen_at IS NULL AND ingetrokken_at IS NULL`, [organizationId, nu]);
    // Ingetrokken = ook geen bewijs meer voor Van buiten gezien.
    await q.query(`UPDATE shodan_adres SET bewijs_methode = NULL, bewijs_at = NULL WHERE organization_id = $1 AND bewijs_methode = 'aansluiting'`, [organizationId]);
  });
  await audit(p.pool, actor, { organizationId, action: 'aansluiting.ingetrokken' });
}

/** Bereikbaarheidscheck: alleen met vlag, geldige bevestiging en een eigen kantooraansluiting. */
export async function controleerKantoorBereikbaarheid(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  nu = new Date(),
  prober: Prober = p.aansluitingProber ?? tcpProber,
): Promise<Bereikbaarheid> {
  vereisAansluiting();
  await vereisDirecteBeheerder(p.pool, actor.userId, organizationId);
  const k = await getKantooraansluiting(p, actor.userId, organizationId, nu);
  const mag = magBereikbaarheid(
    { vlagAan: bereikbaarheidAan(), bevestigdAt: k && k.geldig ? k.bevestigdAt : null, herkenning: k?.herkenning ?? null, laatsteCheck: k?.bereikbaarAt ?? null },
    nu,
  );
  if (!mag.mag) throw new PlatformError('ongeldige_invoer', mag.reden);
  // Leg eerst vast dat we gaan kijken (ook als het proces halverwege stopt).
  await p.pool.query(`UPDATE kantooraansluiting SET bereikbaar_at = $2 WHERE id = $1`, [k!.id, nu]);
  const uitslag = await controleerBereikbaarheid(k!.adres, nu, prober);
  await p.pool.query(`UPDATE kantooraansluiting SET bereikbaar = $2 WHERE id = $1`, [k!.id, JSON.stringify(uitslag)]);
  await audit(p.pool, actor, { organizationId, action: 'aansluiting.bereikbaarheid', subject: k!.id, detail: { poorten: uitslag.poorten, uitkomst: uitslag.uitkomst } });
  return uitslag;
}

/** Opruimen (dagelijks door de worker): vervangen, ingetrokken of verlopen langer dan 30 dagen geleden. */
export async function ruimKantooraansluitingenOp(q: Queryable, nu = new Date()): Promise<number> {
  const grens = new Date(nu.getTime() - BEWAREN_NA_EINDE_DAGEN * 86_400_000);
  const r = await q.query(
    `DELETE FROM kantooraansluiting
      WHERE COALESCE(vervangen_at, ingetrokken_at, geldig_tot) < $1`,
    [grens],
  );
  return r.rowCount ?? 0;
}
