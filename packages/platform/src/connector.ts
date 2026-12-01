import { randomBytes } from 'node:crypto';
import { OPDRACHT_GRENZEN, schoonConnectorOverzicht, tekenScanopdracht, type ConnectorOverzicht, isKleinPriveSubnet } from '@qbicle/devices';
import { audit, SYSTEM_ACTOR, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';
import { hashToken } from './tokens.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { normaliseerCode, nieuweKoppelcode } from './wordpress.ts';

/**
 * Qbicle Connector (Docker-versie, bèta). Eén Connector per netwerk, alleen meekijken.
 *
 * 1. Een beheerder voegt in Qbicle een netwerk toe en krijgt een koppelcode (24 uur, werkt één keer).
 * 2. De Connector stuurt die code één keer naar /api/v1/connector/koppelen, met het subnet en een
 *    vingerafdruk van de gateway, en krijgt een eigen sleutel ("qbc_…") terug.
 * 3. Daarna stuurt de Connector elk uur het overzicht naar /api/v1/connector/overzicht. In het antwoord
 *    staat een ondertekende scanopdracht als een beheerder die gaf.
 *
 * Achter de vlag QBICLE_CONNECTOR=aan: zonder vlag bestaan de pagina's en ontvangstpunten niet. Of de
 * Connector in 1.0 of 1.1 komt, beslist Erik.
 */

type UserActor = Actor & { userId: string };
const UUR = 3_600_000;
const DAG = 24 * UUR;
export const CONNECTOR_CODE_GELDIG_UUR = 24;
/** De Connector stuurt elk uur; vaker dan eens per 10 minuten nemen we niet aan. */
const MIN_TUSSENTIJD_MS = 10 * 60_000;
export const SCANOPDRACHT_DAGEN = 90;
const MAX_NETWERKEN = 25;

export function connectorAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.QBICLE_CONNECTOR === 'aan';
}

/** Kan Qbicle scanopdrachten ondertekenen? Zonder sleutel staat actief zoeken uit. */
export function kanScanopdrachtTekenen(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.QBICLE_CONNECTOR_TEKENSLEUTEL);
}

const codeHash = (genormaliseerd: string) => hashToken(`qbicle-connector-code:${genormaliseerd}`);

export function looksLikeConnectorSleutel(s: unknown): s is string {
  return typeof s === 'string' && /^qbc_[A-Za-z0-9_-]{43}$/.test(s);
}

export type NetwerkStatus = 'wacht' | 'verlopen' | 'gekoppeld';

export interface NetwerkConnector {
  id: string;
  naam: string;
  status: NetwerkStatus;
  codeVerlooptOp: Date | null;
  gekoppeldOp: Date | null;
  laatstGezien: Date | null;
  connectorVersie: string | null;
  subnet: string | null;
  overzicht: ConnectorOverzicht | null;
  overzichtOp: Date | null;
  /** Actieve scanopdracht: tot wanneer, en wanneer gegeven. */
  scanopdracht: { tot: Date; op: Date | null } | null;
}

export interface NetwerkenOverzicht {
  netwerken: NetwerkConnector[];
  magBeheren: boolean;
  /** Mag deze gebruiker een scanopdracht geven (beheerder of eigenaar)? */
  magScanopdracht: boolean;
  /** Kan Qbicle opdrachten ondertekenen (sleutel ingesteld)? */
  scanopdrachtBeschikbaar: boolean;
}

interface Row {
  id: string;
  naam: string;
  code_hash: Buffer | null;
  code_verloopt_op: Date | null;
  sleutel_hash: Buffer | null;
  gekoppeld_op: Date | null;
  laatst_gezien: Date | null;
  connector_versie: string | null;
  subnet: string | null;
  overzicht: ConnectorOverzicht | null;
  overzicht_op: Date | null;
  scanopdracht_tot: Date | null;
  scanopdracht_op: Date | null;
}

const COLS =
  'id, naam, code_hash, code_verloopt_op, sleutel_hash, gekoppeld_op, laatst_gezien, connector_versie, subnet, overzicht, overzicht_op, scanopdracht_tot, scanopdracht_op';

function naarNetwerk(r: Row, now: Date): NetwerkConnector {
  const codeGeldig = Boolean(r.code_hash && r.code_verloopt_op && r.code_verloopt_op.getTime() > now.getTime());
  return {
    id: r.id,
    naam: r.naam,
    status: r.sleutel_hash ? 'gekoppeld' : codeGeldig ? 'wacht' : 'verlopen',
    codeVerlooptOp: codeGeldig ? r.code_verloopt_op : null,
    gekoppeldOp: r.gekoppeld_op,
    laatstGezien: r.laatst_gezien,
    connectorVersie: r.connector_versie,
    subnet: r.subnet,
    overzicht: r.sleutel_hash ? r.overzicht : null,
    overzichtOp: r.sleutel_hash ? r.overzicht_op : null,
    scanopdracht: r.scanopdracht_tot && r.scanopdracht_tot.getTime() > now.getTime() ? { tot: r.scanopdracht_tot, op: r.scanopdracht_op } : null,
  };
}

function uitAan(): void {
  if (!connectorAan()) throw notFound('Deze pagina');
}

function schoneNaam(v: unknown): string {
  const n = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) : '';
  if (!n) throw new PlatformError('ongeldige_invoer', 'Geef het netwerk een naam, bijvoorbeeld "Kantoor Utrecht".');
  return n;
}

async function rij(p: Platform, organizationId: string, id: string): Promise<Row> {
  if (!isUuid(id)) throw notFound('Dit netwerk');
  const r = await one<Row>(p.pool, `SELECT ${COLS} FROM netwerk_connector WHERE id = $1 AND organization_id = $2`, [id, organizationId]);
  if (!r) throw notFound('Dit netwerk');
  return r;
}

export async function listNetwerken(p: Platform, userId: string, organizationId: string, now = new Date()): Promise<NetwerkenOverzicht> {
  uitAan();
  const access = await authorize(p.pool, userId, organizationId, 'org:lezen');
  const rows = await many<Row>(p.pool, `SELECT ${COLS} FROM netwerk_connector WHERE organization_id = $1 ORDER BY created_at`, [organizationId]);
  return {
    netwerken: rows.map((r) => naarNetwerk(r, now)),
    magBeheren: can(access, 'domeinen:beheren'),
    magScanopdracht: can(access, 'org:wijzigen'),
    scanopdrachtBeschikbaar: kanScanopdrachtTekenen(),
  };
}

export async function getNetwerk(p: Platform, userId: string, organizationId: string, id: string, now = new Date()): Promise<NetwerkConnector> {
  uitAan();
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  return naarNetwerk(await rij(p, organizationId, id), now);
}

/** Nieuw netwerk met een koppelcode. De code tonen we één keer; we bewaren alleen de hash. */
export async function maakNetwerk(p: Platform, actor: UserActor, organizationId: string, input: { naam: unknown }, now = new Date()): Promise<{ id: string; code: string; verlooptOp: Date }> {
  uitAan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const naam = schoneNaam(input.naam);
  await hit(p.pool, LIMITS.connectorCodePerOrg, organizationId);
  const code = nieuweKoppelcode();
  const verlooptOp = new Date(now.getTime() + CONNECTOR_CODE_GELDIG_UUR * UUR);
  return withTransaction(p.pool, async (q) => {
    const n = await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM netwerk_connector WHERE organization_id = $1', [organizationId]);
    if ((n?.n ?? 0) >= MAX_NETWERKEN) throw new PlatformError('ongeldige_invoer', `Je kunt hooguit ${MAX_NETWERKEN} netwerken toevoegen. Neem contact op als je er meer nodig hebt.`);
    const r = await one<{ id: string }>(
      q,
      `INSERT INTO netwerk_connector (organization_id, naam, code_hash, code_verloopt_op, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [organizationId, naam, codeHash(normaliseerCode(code)!), verlooptOp, actor.userId],
    );
    await audit(q, actor, { organizationId, action: 'connector.netwerk_toegevoegd', subject: r!.id, detail: { naam } });
    return { id: r!.id, code, verlooptOp };
  });
}

/** Nieuwe koppelcode (code kwijt of verlopen, of de Connector verhuist naar ander apparaat). */
export async function nieuweNetwerkCode(p: Platform, actor: UserActor, organizationId: string, id: string, now = new Date()): Promise<{ code: string; verlooptOp: Date }> {
  uitAan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const r = await rij(p, organizationId, id);
  await hit(p.pool, LIMITS.connectorCodePerOrg, organizationId);
  const code = nieuweKoppelcode();
  const verlooptOp = new Date(now.getTime() + CONNECTOR_CODE_GELDIG_UUR * UUR);
  await withTransaction(p.pool, async (q) => {
    await q.query('UPDATE netwerk_connector SET code_hash = $2, code_verloopt_op = $3 WHERE id = $1', [r.id, codeHash(normaliseerCode(code)!), verlooptOp]);
    await audit(q, actor, { organizationId, action: 'connector.koppelcode_gemaakt', subject: r.id, detail: { naam: r.naam } });
  });
  return { code, verlooptOp };
}

/** Netwerk verwijderen: sleutel direct ongeldig, overzicht weg. De Connector merkt het bij zijn volgende ronde. */
export async function verwijderNetwerk(p: Platform, actor: UserActor, organizationId: string, id: string): Promise<void> {
  uitAan();
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const r = await rij(p, organizationId, id);
  await withTransaction(p.pool, async (q) => {
    await q.query('DELETE FROM netwerk_connector WHERE id = $1', [r.id]);
    await audit(q, actor, { organizationId, action: 'connector.verwijderd', subject: r.id, detail: { naam: r.naam } });
  });
}

/**
 * Scanopdracht geven: toestemming om in dit netwerk actief te zoeken. Alleen beheerders en eigenaren,
 * alleen voor een gekoppelde Connector met een bekend eigen netwerk, en alleen met een uitdrukkelijk akkoord.
 */
export async function geefScanopdracht(p: Platform, actor: UserActor, organizationId: string, id: string, input: { akkoord: unknown }, now = new Date()): Promise<{ tot: Date }> {
  uitAan();
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (input.akkoord !== true) throw new PlatformError('ongeldige_invoer', 'Vink aan dat dit jullie eigen netwerk is en dat je bevoegd bent deze opdracht te geven.');
  if (!kanScanopdrachtTekenen()) throw new PlatformError('ongeldige_invoer', 'Actief zoeken is nog niet beschikbaar.');
  const r = await rij(p, organizationId, id);
  if (!r.sleutel_hash || !r.subnet || !isKleinPriveSubnet(r.subnet)) throw new PlatformError('ongeldige_invoer', 'Koppel eerst de Connector in dit netwerk.');
  const tot = new Date(now.getTime() + SCANOPDRACHT_DAGEN * DAG);
  await withTransaction(p.pool, async (q) => {
    await q.query('UPDATE netwerk_connector SET scanopdracht_tot = $2, scanopdracht_door = $3, scanopdracht_op = $4 WHERE id = $1', [r.id, tot, actor.userId, now]);
    await audit(q, actor, {
      organizationId,
      action: 'connector.scanopdracht_gegeven',
      subject: r.id,
      detail: { naam: r.naam, subnet: r.subnet, tot: tot.toISOString(), grenzen: OPDRACHT_GRENZEN },
    });
  });
  return { tot };
}

export async function trekNetwerkScanopdrachtIn(p: Platform, actor: UserActor, organizationId: string, id: string): Promise<void> {
  uitAan();
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  const r = await rij(p, organizationId, id);
  await withTransaction(p.pool, async (q) => {
    await q.query('UPDATE netwerk_connector SET scanopdracht_tot = NULL, scanopdracht_door = NULL, scanopdracht_op = NULL WHERE id = $1', [r.id]);
    await audit(q, actor, { organizationId, action: 'connector.scanopdracht_ingetrokken', subject: r.id, detail: { naam: r.naam } });
  });
}

const SUBNET = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;

/** Stap 2: de Connector ruilt de koppelcode voor een eigen sleutel. Geen inlog; de code is het bewijs. */
export async function koppelConnector(
  p: Platform,
  input: { code: unknown; subnet: unknown; gateway: unknown; connectorVersie?: unknown },
  ip: string | null,
  now = new Date(),
): Promise<{ sleutel: string; connectorId: string; organisatie: string; netwerk: string }> {
  uitAan();
  await hit(p.pool, LIMITS.connectorKoppelenPerIp, ip ?? 'onbekend');
  const c = normaliseerCode(input.code);
  const fout = new PlatformError('niet_gevonden', 'Deze koppelcode klopt niet of is verlopen. Maak in Qbicle een nieuwe code (Apparaten).');
  if (!c) throw fout;
  const subnet = typeof input.subnet === 'string' && SUBNET.test(input.subnet) && isKleinPriveSubnet(input.subnet) ? input.subnet : null;
  if (!subnet) throw new PlatformError('ongeldige_invoer', 'De Connector staat niet in een eigen (privé) netwerk van hooguit 254 adressen.');
  const gateway = typeof input.gateway === 'string' && /^[0-9a-f]{16,64}$/.test(input.gateway) ? input.gateway : null;
  if (!gateway) throw new PlatformError('ongeldige_invoer', 'De Connector gaf geen geldige gateway door.');
  return withTransaction(p.pool, async (q) => {
    const r = await one<{ id: string; naam: string; organization_id: string; code_verloopt_op: Date | null; org_naam: string }>(
      q,
      `SELECT k.id, k.naam, k.organization_id, k.code_verloopt_op, o.name AS org_naam
         FROM netwerk_connector k JOIN organization o ON o.id = k.organization_id
        WHERE k.code_hash = $1 FOR UPDATE OF k`,
      [codeHash(c)],
    );
    if (!r || !r.code_verloopt_op || r.code_verloopt_op.getTime() <= now.getTime()) throw fout;
    const sleutel = 'qbc_' + randomBytes(32).toString('base64url');
    const versie = typeof input.connectorVersie === 'string' ? input.connectorVersie.replace(/[^0-9A-Za-z.+_-]/g, '').slice(0, 40) : null;
    // Opnieuw koppelen (ander apparaat of ander netwerk): oude sleutel, overzicht en scanopdracht vervallen.
    await q.query(
      `UPDATE netwerk_connector SET sleutel_hash = $2, code_hash = NULL, code_verloopt_op = NULL, gekoppeld_op = $3, connector_versie = $4,
         subnet = $5, gateway_vingerafdruk = $6, overzicht = NULL, overzicht_op = NULL, laatst_gezien = NULL,
         scanopdracht_tot = NULL, scanopdracht_door = NULL, scanopdracht_op = NULL, ingetrokken_op = NULL
       WHERE id = $1`,
      [r.id, hashToken(sleutel), now, versie, subnet, gateway],
    );
    await audit(q, SYSTEM_ACTOR, { organizationId: r.organization_id, action: 'connector.gekoppeld', subject: r.id, detail: { naam: r.naam, subnet, connectorVersie: versie } });
    return { sleutel, connectorId: r.id, organisatie: r.org_naam, netwerk: r.naam };
  });
}

/** Stap 3: het overzicht van de Connector, elk uur. */
export async function ontvangConnectorOverzicht(
  p: Platform,
  sleutel: unknown,
  body: unknown,
  now = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: true; volgende: Date; scanopdracht?: string }> {
  uitAan();
  const nietGekoppeld = new PlatformError('niet_ingelogd', 'Deze Connector is niet (meer) gekoppeld. Koppel hem opnieuw met een code uit Qbicle.');
  if (!looksLikeConnectorSleutel(sleutel)) throw nietGekoppeld;
  return withTransaction(p.pool, async (q) => {
    const r = await one<{ id: string; organization_id: string; laatst_gezien: Date | null; subnet: string | null; gateway_vingerafdruk: string | null; scanopdracht_tot: Date | null }>(
      q,
      `SELECT id, organization_id, laatst_gezien, subnet, gateway_vingerafdruk, scanopdracht_tot FROM netwerk_connector
        WHERE sleutel_hash = $1 FOR UPDATE`,
      [hashToken(sleutel)],
    );
    if (!r) throw nietGekoppeld;
    if (r.laatst_gezien && now.getTime() - r.laatst_gezien.getTime() < MIN_TUSSENTIJD_MS) {
      throw new PlatformError('te_veel_verzoeken', 'Het overzicht is net al ontvangen. De Connector stuurt één keer per uur.');
    }
    const o = schoonConnectorOverzicht(body);
    if (!o) throw new PlatformError('ongeldige_invoer', 'Het overzicht mist het netwerk of de apparatenlijst.');
    await q.query('UPDATE netwerk_connector SET overzicht = $2, overzicht_op = $3, laatst_gezien = $3, connector_versie = $4 WHERE id = $1', [
      r.id,
      JSON.stringify(o),
      now,
      o.connectorVersie,
    ]);
    const uit: { ok: true; volgende: Date; scanopdracht?: string } = { ok: true, volgende: new Date(now.getTime() + UUR) };
    const tekensleutel = env.QBICLE_CONNECTOR_TEKENSLEUTEL;
    if (r.scanopdracht_tot && r.scanopdracht_tot.getTime() > now.getTime() && tekensleutel && r.subnet && r.gateway_vingerafdruk) {
      // Korte looptijd per opdracht; elke ronde komt een verse. Intrekken in Qbicle werkt zo binnen een dag.
      const tot = new Date(Math.min(r.scanopdracht_tot.getTime(), now.getTime() + DAG));
      uit.scanopdracht = tekenScanopdracht(
        {
          versie: 1,
          soort: 'apparaten-zoeken',
          connectorId: r.id,
          subnet: r.subnet,
          gateway: r.gateway_vingerafdruk,
          geldigVan: new Date(now.getTime() - 5 * 60_000).toISOString(),
          geldigTot: tot.toISOString(),
          grenzen: OPDRACHT_GRENZEN,
        },
        tekensleutel,
      );
    }
    return uit;
  });
}

/** Aantal apparaten per netwerk, voor het overzicht (alleen gekoppelde netwerken met een overzicht). */
export async function apparatenTelling(p: Platform, organizationId: string): Promise<{ netwerken: number; apparaten: number; risico: number } | null> {
  if (!connectorAan()) return null;
  const rows = await many<{ overzicht: ConnectorOverzicht | null }>(p.pool, 'SELECT overzicht FROM netwerk_connector WHERE organization_id = $1 AND sleutel_hash IS NOT NULL', [organizationId]);
  if (!rows.length) return null;
  const app = rows.flatMap((r) => r.overzicht?.apparaten ?? []);
  return { netwerken: rows.length, apparaten: app.length, risico: app.filter((a) => a.risico === 'hoog' || a.risico === 'midden').length };
}

