import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  beoordeelM365,
  beoordeelWorkspace,
  GoogleClient,
  GoogleFout,
  GraphClient,
  GraphFout,
  koppelGeheim,
  leesM365VoorOrganisatie,
  leesSleutel,
  leesWorkspaceVoorOrganisatie,
  M365_TEST_NU,
  TEST_NU as GOOGLE_TEST_NU,
  testRuwM365,
  testRuwWorkspace,
  WORKSPACE_SCOPES,
} from '@qbicle/koppelingen';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import {
  auditKluisAan,
  beoordeelBibliotheken,
  controleerDocument,
  interneWoorden,
  kluisControlesGoogle,
  kluisControlesM365,
  leesManifest,
  MAX_BIBLIOTHEKEN_PER_DEAL,
  MAX_DOCUMENTEN_PER_DEAL,
  MAX_MANIFEST_BYTES,
  veiligeBestandsnaam,
  zoekKwetsbaarheden,
  teToetsen,
  type BibliotheekOordeel,
  type KluisControle,
  type Kwetsbaarheid,
  type Pakket,
} from './dealbewijs.ts';
import { DD_PUNTEN } from './dealchecklist.ts';
import { dealToegangIntern } from './deals.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { isUuid } from './organizations.ts';

/**
 * Bewijs in de kluis: opslag, rechten en de koppelingen alleen-lezen.
 * Wie mag wat:
 *  - eigenaar en verkoper: bewijs toevoegen en verwijderen, koppeling starten en stoppen;
 *  - meelezer: alleen lezen en downloaden;
 *  - elke download komt in het logboek.
 */

type UserActor = Actor & { userId: string };

/** "mail (rol)" van wie iets aanleverde: de koper moet kunnen zien of het van de verkoper kwam. */
// De rol komt uit de rij zelf (vastgelegd bij het aanleveren), niet uit het huidige lidmaatschap:
// haalt de koper de verkoper later uit de deal, dan blijft zichtbaar wat van de verkoper kwam.
const DOOR_SQL = (kolom: string, tabel: string) => `(COALESCE((SELECT u.email::text FROM app_user u WHERE u.id = ${tabel}.${kolom}), 'verwijderd account') || ' (' || CASE ${tabel}.rol WHEN 'verkoper' THEN 'verkoper' WHEN 'eigenaar' THEN 'koperskant, eigenaar' ELSE 'koperskant' END || ')')`;

/** Mag de actor een koppeling vervangen of verwijderen? Alleen wie las, of iedereen als die geen deelnemer meer is. */
const KOPPELING_VAN_SQL = `SELECT k.door, k.status, EXISTS (SELECT 1 FROM deal_member m WHERE m.deal_id = k.deal_id AND m.user_id = k.door) AS lid
  FROM deal_koppeling k WHERE k.deal_id = $1 AND k.bron = $2`;
type KoppelingVan = { door: string | null; status: string; lid: boolean };
const andermansKoppeling = (k: KoppelingVan | null | undefined, userId: string) => Boolean(k && k.lid && k.door !== userId);

async function magToevoegen(q: Queryable, actor: UserActor, dealId: string) {
  const d = await dealToegangIntern(q, actor.userId, dealId);
  if (!auditKluisAan(d.organizationId)) throw new PlatformError('conflict', 'Bewijs in de kluis staat nog niet aan voor dit account.');
  if (!d.toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  if (d.toegang.rol !== 'eigenaar' && d.toegang.rol !== 'verkoper') throw new PlatformError('geen_toegang', 'Alleen de verkoper of de eigenaar van de deal voegt bewijs toe.');
  // Pas na de betaling: anders is de kluis gratis bestandsopslag. Zo staat er in een onbetaalde deal ook nooit iets in de kluis.
  if (d.status === 'wacht_op_betaling' || d.status === 'verwijderd') throw new PlatformError('conflict', 'Na de betaling kun je bewijs toevoegen.');
  return d;
}

/** Goedkope rechtencontrole vóór een upload (deal, rol, NDA, vlag), zonder iets te lezen of op te slaan. */
export async function magBewijsToevoegen(p: Platform, userId: string, dealId: string): Promise<'verkoper' | 'koper'> {
  if (!isUuid(dealId)) throw notFound('Deze deal');
  const d = await magToevoegen(p.pool, { userId } as UserActor, dealId);
  return d.toegang.rol === 'verkoper' ? 'verkoper' : 'koper';
}

async function magLezen(q: Queryable, userId: string, dealId: string) {
  const d = await dealToegangIntern(q, userId, dealId);
  if (!auditKluisAan(d.organizationId)) throw new PlatformError('conflict', 'Bewijs in de kluis staat nog niet aan voor dit account.');
  if (!d.toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  return d;
}

// --- Documenten -------------------------------------------------------------

export interface DealDocument {
  id: string;
  onderwerp: string;
  onderwerpNaam: string;
  bestandsnaam: string;
  bytes: number;
  sha256: string;
  /** "mail (rol)". */
  door: string | null;
  doorId: string | null;
  /** Rol bij het aanleveren (verkoper, eigenaar, meelezer). */
  rol?: string | null;
  op: Date;
}

const onderwerpNaam = (id: string) => DD_PUNTEN.find((p) => p.id === id)?.onderwerp ?? 'Overig';

export async function uploadDealDocument(p: Platform, actor: UserActor, dealId: string, input: { onderwerp: string; bestand: unknown; bestandnaam: unknown }): Promise<{ id: string }> {
  const onderwerp = input.onderwerp === 'overig' || DD_PUNTEN.some((x) => x.id === input.onderwerp) ? input.onderwerp : null;
  if (!onderwerp) throw new PlatformError('ongeldige_invoer', 'Kies bij welk onderwerp het document hoort.');
  // Rechten en limiet eerst; pas daarna het (mogelijk zware) uitpakken en controleren.
  await magToevoegen(p.pool, actor, dealId);
  await perUur(p.pool, actor.userId, ['deal.document_toegevoegd'], 30, 'een document toegevoegd');
  const doc = controleerDocument(input.bestand, input.bestandnaam);
  return withTransaction(p.pool, async (q) => {
    const d = await magToevoegen(q, actor, dealId);
    await slotGebruiker(q, actor.userId);
    await perUur(q, actor.userId, ['deal.document_toegevoegd'], 30, 'een document toegevoegd');
    await q.query('SELECT 1 FROM deal WHERE id = $1 FOR UPDATE', [dealId]);
    const n = (await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM deal_document WHERE deal_id = $1', [dealId]))!.n;
    if (n >= MAX_DOCUMENTEN_PER_DEAL) throw new PlatformError('conflict', `Er staan al ${MAX_DOCUMENTEN_PER_DEAL} documenten in deze kluis. Verwijder er eerst een.`);
    const r = (await one<{ id: string }>(
      q,
      `INSERT INTO deal_document (deal_id, onderwerp, bestandsnaam, mime, bytes, sha256, bestand, geupload_door, rol) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [dealId, onderwerp, doc.naam, doc.mime, doc.bestand.length, doc.sha256, doc.bestand, actor.userId, d.toegang.rol],
    ))!;
    await audit(q, actor, { organizationId: d.organizationId, action: 'deal.document_toegevoegd', subject: dealId, detail: { onderwerp, sha256: doc.sha256, bytes: doc.bestand.length } });
    return r;
  });
}

async function documentenVan(q: Queryable, dealId: string): Promise<DealDocument[]> {
  const rows = await many<{ id: string; onderwerp: string; bestandsnaam: string; bytes: number; sha256: string; door: string | null; geupload_door: string | null; rol: string | null; created_at: Date }>(
    q,
    `SELECT d.id, d.onderwerp, d.bestandsnaam, d.bytes, d.sha256, ${DOOR_SQL('geupload_door', 'd')} AS door, d.geupload_door, d.rol, d.created_at
       FROM deal_document d WHERE d.deal_id = $1 ORDER BY d.created_at`,
    [dealId],
  );
  return rows.map((r) => ({ id: r.id, onderwerp: r.onderwerp, onderwerpNaam: onderwerpNaam(r.onderwerp), bestandsnaam: r.bestandsnaam, bytes: r.bytes, sha256: r.sha256, door: r.door, doorId: r.geupload_door, rol: r.rol, op: r.created_at }));
}

export async function downloadDealDocument(p: Platform, actor: UserActor, dealId: string, documentId: string): Promise<{ bestand: Buffer; mime: string; naam: string }> {
  if (!isUuid(documentId)) throw notFound('Dit document');
  const d = await magLezen(p.pool, actor.userId, dealId);
  const r = await one<{ bestand: Buffer; mime: string; bestandsnaam: string; sha256: string }>(
    p.pool,
    `SELECT d.bestand, d.mime, d.bestandsnaam, d.sha256 FROM deal_document d
      WHERE d.id = $1 AND d.deal_id = $2
        AND ($3::boolean = false OR d.rol = 'verkoper')`,
    [documentId, dealId, d.toegang.rol === 'verkoper'],
  );
  if (!r) throw notFound('Dit document');
  await audit(p.pool, actor, { organizationId: d.organizationId, action: 'deal.document_gedownload', subject: dealId, detail: { document: documentId, sha256: r.sha256 } });
  return { bestand: r.bestand, mime: r.mime, naam: r.bestandsnaam };
}

export async function deleteDealDocument(p: Platform, actor: UserActor, dealId: string, documentId: string): Promise<void> {
  if (!isUuid(documentId)) throw notFound('Dit document');
  await withTransaction(p.pool, async (q) => {
    const d = await magToevoegen(q, actor, dealId);
    const r = await one<{ geupload_door: string | null }>(q, 'SELECT geupload_door FROM deal_document WHERE id = $1 AND deal_id = $2', [documentId, dealId]);
    if (!r) throw notFound('Dit document');
    // Alleen wie het aanleverde: zo kan de ene kant geen bewijs van de andere kant weghalen.
    if (r.geupload_door !== actor.userId) throw new PlatformError('geen_toegang', 'Je kunt alleen documenten verwijderen die je zelf hebt toegevoegd.');
    await q.query('DELETE FROM deal_document WHERE id = $1', [documentId]);
    await audit(q, actor, { organizationId: d.organizationId, action: 'deal.document_verwijderd', subject: dealId, detail: { document: documentId } });
  });
}

// --- Koppelingen alleen-lezen -------------------------------------------------

export type KluisBron = 'microsoft365' | 'google';
export type KoppelModus = 'echt' | 'test' | 'uit';

/**
 * Echt alleen als dat apart is aangezet voor Audit (QBICLE_AUDIT_ECHTE_KOPPELINGEN=aan),
 * de koppeling in QBICLE_ECHTE_KOPPELINGEN staat en de sleutels er zijn. Anders een
 * nagebootste omgeving, maar nooit in productie.
 */
export function kluisKoppelModus(bron: KluisBron, env: Record<string, string | undefined> = process.env): KoppelModus {
  const lijst = (env.QBICLE_ECHTE_KOPPELINGEN ?? '').split(',').map((x) => x.trim());
  // In .env heet de Google-koppeling google-workspace; 'google' mag ook.
  const genoemd = bron === 'google' ? lijst.includes('google') || lijst.includes('google-workspace') : lijst.includes(bron);
  // Eigen app en eigen serviceaccount voor Audit: toestemmingen die gewone Qbicle-klanten gaven tellen zo nooit mee.
  const sleutels = bron === 'microsoft365' ? Boolean(env.QBICLE_AUDIT_M365_CLIENT_ID && env.QBICLE_AUDIT_M365_CLIENT_SECRET) : Boolean(env.QBICLE_AUDIT_GOOGLE_SLEUTEL);
  if (env.QBICLE_AUDIT_ECHTE_KOPPELINGEN === 'aan' && genoemd && sleutels) return 'echt';
  return env.NODE_ENV === 'production' ? 'uit' : 'test';
}

const STATE_LABEL = 'audit-kluis-m365';

/**
 * Eigendomsbewijs voor een echte koppeling: de domeinen van een deal worden alleen
 * ingetypt. Zonder bewijs kan iemand een deal maken voor andermans domein en dan de
 * Microsoft- of Google-omgeving van dat bedrijf laten uitlezen. Daarom lezen we pas
 * echt als de verkoper een TXT-record op het domein zet (alleen de beheerder van het
 * domein kan dat), en alleen voor de domeinen met dat record.
 */
// Neutrale naam: het record staat openbaar in DNS en mag niet verraden dat het om een overname gaat.
export const KLUIS_TXT_LABEL = '_qbicle-verificatie';

export function kluisDomeinRecord(dealId: string, domein: string, geheim: string = koppelGeheim()): { naam: string; waarde: string } {
  const code = createHmac('sha256', geheim).update(`audit-domein:${dealId}:${domein.toLowerCase()}`).digest('hex').slice(0, 32);
  return { naam: `${KLUIS_TXT_LABEL}.${domein}`, waarde: `qbicle=${code}` };
}

/** Domeinen van de deal waarop het TXT-record staat. Een DNS-fout telt nooit als bewezen. */
export async function bewezenDealDomeinen(p: Pick<Platform, 'dns'>, dealId: string, domeinen: string[], geheim?: string): Promise<string[]> {
  const uit: string[] = [];
  for (const d of domeinen) {
    const r = kluisDomeinRecord(dealId, d, geheim);
    const records = await p.dns.resolveTxt(r.naam, d).catch(() => [] as string[]);
    if (records.some((x) => x.trim().replace(/^"+|"+$/g, '').trim() === r.waarde)) uit.push(d);
  }
  return uit;
}

/** Hooguit `max` keer per uur per gebruiker (tegen uitproberen en onnodige externe aanvragen). */
/** Slot per gebruiker tot het einde van de transactie: gelijktijdige aanvragen tellen dan wel goed mee. */
async function slotGebruiker(q: Queryable, userId: string) {
  await q.query(`SELECT pg_advisory_xact_lock(hashtext('qbicle-kluis:' || $1))`, [userId]);
}

async function perUur(q: Queryable, userId: string, acties: string[], max: number, wat: string) {
  const r = await one<{ n: number }>(q, `SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1 AND action = ANY($2) AND at > now() - interval '1 hour'`, [userId, acties]);
  if ((r?.n ?? 0) >= max) throw new PlatformError('conflict', `Je hebt het afgelopen uur al ${max} keer ${wat}. Probeer het later opnieuw.`);
}

/**
 * Een plek voor een echte koppelpoging, vóór DNS en vóór elke aanvraag bij Microsoft of Google:
 * in één transactie met een slot per gebruiker, zodat aanvragen die tegelijk binnenkomen ook meetellen
 * (10 per uur).
 */
async function reserveerKoppeling(p: Platform, actor: UserActor, organizationId: string, dealId: string, bron: KluisBron) {
  await withTransaction(p.pool, async (q) => {
    await slotGebruiker(q, actor.userId);
    await perUur(q, actor.userId, ['deal.koppeling_aanvraag'], 10, 'een koppeling geprobeerd');
    await audit(q, actor, { organizationId, action: 'deal.koppeling_aanvraag', subject: dealId, detail: { bron } });
  });
}

/** Eén melding voor elke mislukte eigendoms- of rechtencontrole: verschillen zouden verraden of een bedrijf de Audit-app ooit toeliet. */
export const KOPPELING_MISLUKT = 'Lezen is niet gelukt. Controleer of een beheerder van het bedrijf voor deze deal toestemming gaf (gaf het bedrijf eerder al eens toestemming: trek die in en geef opnieuw toestemming) en of het TXT-record op het domein staat.';

/**
 * Microsoft: het tenant-ID van een domein staat in de openbare OpenID-configuratie. We lezen
 * alleen als de tenant uit de terugkeer daarbij hoort, en vragen pas daarna een token aan.
 */
export async function tenantVanDomein(domein: string, opts: { fetch?: typeof fetch } = {}): Promise<string | null> {
  try {
    const res = await (opts.fetch ?? fetch)(`https://login.microsoftonline.com/${encodeURIComponent(domein)}/v2.0/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const j = (await res.json()) as { issuer?: unknown };
    const m = typeof j.issuer === 'string' ? j.issuer.match(/\/([0-9a-f-]{36})\//i) : null;
    return m ? m[1]!.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function echteDomeinen(p: Platform, dealId: string, domeinen: string[]): Promise<string[]> {
  const bewezen = await bewezenDealDomeinen(p, dealId, domeinen);
  if (!bewezen.length) {
    throw new PlatformError('conflict', 'Zet eerst het TXT-record op een domein van het bedrijf (zie de stap hierboven). Daarmee laat de verkoper zien dat het domein van het bedrijf is.');
  }
  return bewezen;
}

/** Zo lang is een toestemmingslink geldig (doorsturen naar de IT-beheerder past daarbinnen). */
export const M365_STATE_MINUTEN = 60;

/** State voor de terugkeer van Microsoft: gebonden aan deal, gebruiker en tijdstip, met handtekening. */
export function kluisM365State(dealId: string, userId: string, geheim: string = koppelGeheim(), nu: Date = new Date()): string {
  const t = Math.floor(nu.getTime() / 1000).toString(36);
  const sig = createHmac('sha256', geheim).update(`${STATE_LABEL}:${dealId}:${userId}:${t}`).digest('base64url').slice(0, 32);
  return `${dealId}.${userId}.${t}.${sig}`;
}

export function kluisM365StateOk(state: string, userId: string, geheim: string = koppelGeheim(), nu: Date = new Date()): string | null {
  const [dealId, uid, t, rest] = state.split('.');
  if (!dealId || !uid || !t || !rest || !isUuid(dealId) || uid !== userId || !/^[0-9a-z]{1,10}$/.test(t)) return null;
  const sec = parseInt(t, 36);
  const leeftijd = nu.getTime() / 1000 - sec;
  if (!(leeftijd >= -60 && leeftijd <= M365_STATE_MINUTEN * 60)) return null;
  const a = Buffer.from(kluisM365State(dealId, userId, geheim, new Date(sec * 1000)));
  const b = Buffer.from(state);
  return a.length === b.length && timingSafeEqual(a, b) ? dealId : null;
}

export interface DealKoppeling {
  bron: KluisBron;
  status: 'toestemming' | 'gelezen' | 'mislukt';
  tenantNaam: string | null;
  melding: string | null;
  controles: KluisControle[];
  test: boolean;
  gelezenOp: Date | null;
  door?: string | null;
  doorId?: string | null;
  rol?: string | null;
}

async function bewaarKoppeling(
  q: Platform['pool'],
  actor: UserActor,
  organizationId: string,
  dealId: string,
  bron: KluisBron,
  k: { tenant: string; tenantNaam: string | null; status: DealKoppeling['status']; melding: string | null; controles: KluisControle[]; test: boolean },
  rol: string,
) {
  await withTransaction(q, async (t) => {
    const oud = await one<KoppelingVan>(t, `${KOPPELING_VAN_SQL} FOR UPDATE OF k`, [dealId, bron]);
    if (andermansKoppeling(oud, actor.userId)) throw new PlatformError('geen_toegang', 'Alleen wie de koppeling las, kan hem opnieuw lezen of de uitkomst verwijderen.');
    // Een mislukte poging overschrijft een gelezen uitkomst nooit: anders verdwijnt bewijs ongemerkt.
    if (oud?.status === 'gelezen' && k.status !== 'gelezen') {
      await audit(t, actor, { organizationId, action: 'deal.koppeling_mislukt', subject: dealId, detail: { bron, test: k.test, bewaard: 'vorige uitkomst' } });
      return;
    }
    await schrijfKoppeling(t, actor, organizationId, dealId, bron, k, Boolean(oud && (oud.status === 'gelezen' || oud.door !== actor.userId)), rol);
  });
}

async function schrijfKoppeling(
  q: Queryable,
  actor: UserActor,
  organizationId: string,
  dealId: string,
  bron: KluisBron,
  k: { tenant: string; tenantNaam: string | null; status: DealKoppeling['status']; melding: string | null; controles: KluisControle[]; test: boolean },
  vervangt: boolean,
  rol: string,
) {
  if (vervangt) await audit(q, actor, { organizationId, action: 'deal.koppeling_vervangen', subject: dealId, detail: { bron } });
  await q.query(
    `INSERT INTO deal_koppeling (deal_id, bron, tenant, tenant_naam, status, melding, controles, test, door, gelezen_at, rol)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $5 = 'gelezen' THEN now() END, $10)
     ON CONFLICT (deal_id, bron) DO UPDATE SET tenant = EXCLUDED.tenant, tenant_naam = EXCLUDED.tenant_naam, status = EXCLUDED.status, melding = EXCLUDED.melding,
       controles = EXCLUDED.controles, test = EXCLUDED.test, door = EXCLUDED.door, gelezen_at = EXCLUDED.gelezen_at, rol = EXCLUDED.rol`,
    [dealId, bron, k.tenant, k.tenantNaam, k.status, k.melding, JSON.stringify(k.controles), k.test, actor.userId, rol],
  );
  await audit(q, actor, {
    organizationId,
    action: k.status === 'gelezen' ? 'deal.koppeling_gelezen' : 'deal.koppeling_mislukt',
    subject: dealId,
    detail: { bron, test: k.test, controles: k.controles.map((c) => `${c.code}:${c.stand}`) },
  });
}

/** Een echte koppeling start alleen de verkoper: de koperskant kan geen tenant van een ander laten uitlezen. */
function alleenVerkoper(rol: string) {
  if (rol !== 'verkoper') throw new PlatformError('geen_toegang', 'Alleen de verkoper kan een echte koppeling starten.');
}

/**
 * Microsoft: de app-toestemming (appRoleAssignment) in de tenant moet van na het aanmaken van de deal zijn.
 * Niet te lezen of ouder: niet lezen (zelfde algemene melding).
 */
/** Extra recht alleen voor de app 'Qbicle Audit': de eigen app-toestemming lezen (alleen-lezen). */
export const AUDIT_M365_EXTRA_RECHTEN = ['Application.Read.All'] as const;

export async function toestemmingNaAanmaken(graph: Pick<GraphClient, 'alles'>, clientId: string, nietVoor: Date): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new GraphFout('geen_recht', KOPPELING_MISLUKT);
  const toewijzingen = await graph.alles<{ createdDateTime?: string | null }>(`/servicePrincipals(appId='${clientId}')/appRoleAssignments?$select=createdDateTime`, 200);
  const tijden = toewijzingen.map((t) => Date.parse(t.createdDateTime ?? '')).filter((t) => Number.isFinite(t));
  if (!tijden.length || Math.min(...tijden) < nietVoor.getTime()) throw new GraphFout('geen_recht', KOPPELING_MISLUKT);
}

interface AdminEvent {
  id?: { time?: string };
  actor?: { email?: string };
  events?: { name?: string; parameters?: { name: string; value?: string }[] }[];
}

/**
 * Google: in het beheerderslogboek van de Workspace moet een beheerder op een bewezen domein de
 * domeinbrede delegatie voor het serviceaccount van Audit hebben gegeven ná `nietVoor`
 * (AUTHORIZE_API_CLIENT_ACCESS, leesbaar met admin.reports.audit.readonly). Dat kan alleen een
 * Workspace-beheerder, en het bindt de toestemming aan deze deal. Niets gevonden: niet lezen.
 */
export async function delegatieNaAanmaken(client: Pick<GoogleClient, 'alles'>, clientId: string | null, nietVoor: Date, domeinen: string[]): Promise<void> {
  if (!clientId || !/^\d{5,30}$/.test(clientId)) throw new GoogleFout('geen_recht', KOPPELING_MISLUKT);
  const url = `https://admin.googleapis.com/admin/reports/v1/activity/users/all/applications/admin?eventName=AUTHORIZE_API_CLIENT_ACCESS&maxResults=1000&startTime=${encodeURIComponent(nietVoor.toISOString())}`;
  const items = await client.alles<AdminEvent>(url, 'items', 2_000);
  const vanBeheerder = (email: string | undefined) => {
    const dom = (email ?? '').toLowerCase().split('@')[1] ?? '';
    return domeinen.some((x) => dom === x || dom.endsWith(`.${x}`));
  };
  const ok = items.some(
    (it) =>
      Date.parse(it.id?.time ?? '') >= nietVoor.getTime() &&
      vanBeheerder(it.actor?.email) &&
      (it.events ?? []).some((ev) => ev.name === 'AUTHORIZE_API_CLIENT_ACCESS' && (ev.parameters ?? []).some((x) => x.name === 'API_CLIENT_NAME' && x.value === clientId)),
  );
  if (!ok) throw new GoogleFout('geen_recht', KOPPELING_MISLUKT);
}

/**
 * Vanaf wanneer een toestemming moet zijn gegeven: na het aanmaken van de deal én na de laatste
 * echte lezing van dezelfde tenant of hetzelfde domein in een andere deal (ook als die deal al weg is).
 * Zo telt een toestemming die voor een andere deal is gegeven en nooit is ingetrokken niet mee.
 */
/** Tenant, domein en deal alleen als HMAC in kluis_lezing: de database verraadt niet wie onderzocht werd. */
const LEZING_LABEL = 'audit-kluis-lezing';
const lezingHash = (soort: string, waarde: string, geheim: string) => createHmac('sha256', geheim).update(`${LEZING_LABEL}:${soort}:${waarde.toLowerCase()}`).digest('hex');

export async function toestemmingNietVoor(q: Queryable, bron: KluisBron, sleutels: string[], dealId: string, aangemaaktOp: Date, geheim: string = koppelGeheim()): Promise<Date> {
  const r = await one<{ t: Date | null }>(q, `SELECT max(gelezen_at) AS t FROM kluis_lezing WHERE bron = $1 AND sleutel = ANY($2::text[]) AND deal <> $3`, [
    bron,
    sleutels.map((x) => lezingHash(bron, x, geheim)),
    lezingHash('deal', dealId, geheim),
  ]);
  return r?.t && r.t.getTime() > aangemaaktOp.getTime() ? r.t : aangemaaktOp;
}

export async function onthoudLezing(q: Queryable, bron: KluisBron, sleutels: string[], dealId: string, geheim: string = koppelGeheim()): Promise<void> {
  await q.query(
    `INSERT INTO kluis_lezing (bron, sleutel, deal) SELECT $1, s, $3 FROM unnest($2::text[]) AS s
     ON CONFLICT (bron, sleutel, deal) DO UPDATE SET gelezen_at = now()`,
    [bron, [...new Set(sleutels.map((x) => lezingHash(bron, x, geheim)))], lezingHash('deal', dealId, geheim)],
  );
}

/** Vooraf: een koppeling van een ander lezen we niet opnieuw (zelfde regel als bij bewaren). */
async function eigenKoppeling(q: Queryable, actor: UserActor, dealId: string, bron: KluisBron) {
  const oud = await one<KoppelingVan>(q, KOPPELING_VAN_SQL, [dealId, bron]);
  if (andermansKoppeling(oud, actor.userId)) throw new PlatformError('geen_toegang', 'Alleen wie de koppeling las, kan hem opnieuw lezen of de uitkomst verwijderen.');
}

/** Mislukte eigendomscontrole ook in het logboek, zodat de limiet per uur meetelt. */
async function gelogd<T>(p: Platform, actor: UserActor, organizationId: string, dealId: string, bron: KluisBron, f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof PlatformError) await audit(p.pool, actor, { organizationId, action: 'deal.koppeling_mislukt', subject: dealId, detail: { bron, reden: 'geen eigendomsbewijs' } });
    throw e;
  }
}

/**
 * Microsoft 365 na de toestemming van een beheerder van de verkoper. We lezen
 * alleen als de tenant aantoonbaar bij de domeinen van de deal hoort.
 */
export async function verbindDealM365(p: Platform, actor: UserActor, dealId: string, tenant: string, opts: { modus?: KoppelModus; client?: GraphClient; fetch?: typeof fetch } = {}): Promise<DealKoppeling> {
  if (!/^[0-9a-f-]{36}$/i.test(tenant)) throw new PlatformError('ongeldige_invoer', 'Microsoft gaf geen geldige tenant terug.');
  const d = await magToevoegen(p.pool, actor, dealId);
  const modus = opts.modus ?? kluisKoppelModus('microsoft365');
  if (modus === 'uit') throw new PlatformError('conflict', 'De koppeling met Microsoft 365 is in Audit nog niet beschikbaar.');
  let k: Parameters<typeof bewaarKoppeling>[5];
  if (modus === 'test') {
    k = { tenant, tenantNaam: 'Voorbeeld BV (nagebootst)', status: 'gelezen', melding: 'Testomgeving: nagebootste gegevens, geen echte tenant.', controles: kluisControlesM365(beoordeelM365(testRuwM365('normaal'), M365_TEST_NU)), test: true };
  } else {
    try {
      alleenVerkoper(d.toegang.rol);
      await reserveerKoppeling(p, actor, d.organizationId, dealId, 'microsoft365');
      await eigenKoppeling(p.pool, actor, dealId, 'microsoft365');
      const domeinen = await gelogd(p, actor, d.organizationId, dealId, 'microsoft365', () => echteDomeinen(p, dealId, d.domeinen));
      const tenants = await Promise.all(domeinen.map((x) => tenantVanDomein(x, { fetch: opts.fetch })));
      if (!tenants.includes(tenant.toLowerCase())) throw new GraphFout('geen_recht', KOPPELING_MISLUKT);
      const clientId = process.env.QBICLE_AUDIT_M365_CLIENT_ID!;
      const graph = opts.client ?? new GraphClient({ tenantId: tenant, clientId, clientSecret: process.env.QBICLE_AUDIT_M365_CLIENT_SECRET! });
      // De toestemming moet voor déze deal gegeven zijn: niet een oude toestemming die nooit is ingetrokken,
      // ook niet een die voor een andere deal op dezelfde tenant werd gegeven.
      await toestemmingNaAanmaken(graph, clientId, await toestemmingNietVoor(p.pool, 'microsoft365', [tenant], dealId, d.aangemaaktOp));
      const r = await leesM365VoorOrganisatie(graph, domeinen);
      const overbodig = r.uitkomst.teVeelRechten.filter((x) => !(AUDIT_M365_EXTRA_RECHTEN as readonly string[]).includes(x));
      const teVeel = overbodig.length ? ` Let op: de app heeft meer rechten dan nodig (${overbodig.join(', ')}); die gebruiken we niet.` : '';
      k = { tenant, tenantNaam: r.tenantNaam || null, status: 'gelezen', melding: `Tenant hoort bij ${r.gedeeldeDomeinen.join(', ')}.${teVeel}`.slice(0, 500), controles: kluisControlesM365(r.uitkomst), test: false };
    } catch (e) {
      if (!(e instanceof GraphFout)) throw e;
      // Geen technische melding bewaren of tonen: die verraadt of de tenant de app ooit toeliet.
      k = { tenant, tenantNaam: null, status: 'mislukt', melding: KOPPELING_MISLUKT, controles: [], test: false };
    }
  }
  await bewaarKoppeling(p.pool, actor, d.organizationId, dealId, 'microsoft365', k, d.toegang.rol);
  if (k.status === 'gelezen' && !k.test) await onthoudLezing(p.pool, 'microsoft365', [tenant], dealId);
  return koppelingUit({ bron: 'microsoft365', ...k, gelezen_at: k.status === 'gelezen' ? new Date() : null });
}

/** Het Client-ID van het serviceaccount dat de beheerder van de verkoper moet toelaten (niet geheim). */
export function kluisGoogleClientId(env: Record<string, string | undefined> = process.env): string | null {
  const raw = (env.QBICLE_AUDIT_GOOGLE_SLEUTEL ?? '').trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw.startsWith('{') ? raw : readFileSync(raw, 'utf8')) as { client_id?: unknown };
    return typeof j.client_id === 'string' && /^\d{5,30}$/.test(j.client_id) ? j.client_id : null;
  } catch {
    return null;
  }
}

function googleSleutel() {
  const raw = process.env.QBICLE_AUDIT_GOOGLE_SLEUTEL ?? '';
  return leesSleutel(raw.trim().startsWith('{') ? raw : readFileSync(raw, 'utf8'));
}

/**
 * Google Workspace via domeinbrede delegatie: een beheerder van de verkoper geeft
 * het serviceaccount van Qbicle alleen-lezen rechten en vult zijn adres in.
 */
export async function verbindDealGoogle(p: Platform, actor: UserActor, dealId: string, beheerder: string, opts: { modus?: KoppelModus; client?: GoogleClient; clientId?: string | null } = {}): Promise<DealKoppeling> {
  const adres = beheerder.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adres) || adres.length > 254) throw new PlatformError('ongeldige_invoer', 'Vul het mailadres van een Google-beheerder in.');
  // Alleen het domein van de beheerder bewaren, nooit het mailadres (dataminimalisatie).
  const beheerderDomein = adres.split('@')[1]!;
  const d = await magToevoegen(p.pool, actor, dealId);
  const modus = opts.modus ?? kluisKoppelModus('google');
  if (modus === 'uit') throw new PlatformError('conflict', 'De koppeling met Google Workspace is in Audit nog niet beschikbaar.');
  let k: Parameters<typeof bewaarKoppeling>[5];
  let gelezenDomeinen: string[] = [];
  if (modus === 'test') {
    k = { tenant: beheerderDomein, tenantNaam: 'voorbeeld.nl (nagebootst)', status: 'gelezen', melding: 'Testomgeving: nagebootste gegevens, geen echte Workspace.', controles: kluisControlesGoogle(beoordeelWorkspace(testRuwWorkspace(), GOOGLE_TEST_NU)), test: true };
  } else {
    try {
      alleenVerkoper(d.toegang.rol);
      await reserveerKoppeling(p, actor, d.organizationId, dealId, 'google');
      await eigenKoppeling(p.pool, actor, dealId, 'google');
      const domeinen = await gelogd(p, actor, d.organizationId, dealId, 'google', async () => {
        const bewezen = await echteDomeinen(p, dealId, d.domeinen);
        // Alleen een beheerder van een bewezen domein; anders vragen we Google niets.
        if (!bewezen.some((x) => beheerderDomein === x || beheerderDomein.endsWith(`.${x}`))) {
          throw new PlatformError('ongeldige_invoer', `Gebruik het adres van een beheerder op ${bewezen.join(' of ')} (het domein met het TXT-record).`);
        }
        return bewezen;
      });
      const client = opts.client ?? new GoogleClient({ sleutel: googleSleutel(), scopes: WORKSPACE_SCOPES, namens: adres });
      // De delegatie moet voor déze deal gegeven zijn, door een Workspace-beheerder (beheerderslogboek).
      await delegatieNaAanmaken(client, opts.clientId !== undefined ? opts.clientId : kluisGoogleClientId(), await toestemmingNietVoor(p.pool, 'google', domeinen, dealId, d.aangemaaktOp), domeinen);
      gelezenDomeinen = domeinen;
      const r = await leesWorkspaceVoorOrganisatie(client, domeinen);
      k = { tenant: beheerderDomein, tenantNaam: r.hoofddomein, status: 'gelezen', melding: `Workspace hoort bij ${r.hoofddomein}.`, controles: kluisControlesGoogle(beoordeelWorkspace(r)), test: false };
    } catch (e) {
      if (!(e instanceof GoogleFout)) throw e;
      k = { tenant: beheerderDomein, tenantNaam: null, status: 'mislukt', melding: KOPPELING_MISLUKT, controles: [], test: false };
    }
  }
  await bewaarKoppeling(p.pool, actor, d.organizationId, dealId, 'google', k, d.toegang.rol);
  if (k.status === 'gelezen' && !k.test) await onthoudLezing(p.pool, 'google', gelezenDomeinen, dealId);
  return koppelingUit({ bron: 'google', ...k, gelezen_at: k.status === 'gelezen' ? new Date() : null });
}

export async function stopDealKoppeling(p: Platform, actor: UserActor, dealId: string, bron: KluisBron): Promise<void> {
  await withTransaction(p.pool, async (q) => {
    const d = await magToevoegen(q, actor, dealId);
    const r = await one<KoppelingVan>(q, KOPPELING_VAN_SQL, [dealId, bron]);
    if (!r) throw notFound('Deze koppeling');
    if (andermansKoppeling(r, actor.userId)) throw new PlatformError('geen_toegang', 'Alleen wie de koppeling las, kan de uitkomst verwijderen.');
    await q.query('DELETE FROM deal_koppeling WHERE deal_id = $1 AND bron = $2', [dealId, bron]);
    await audit(q, actor, { organizationId: d.organizationId, action: 'deal.koppeling_gestopt', subject: dealId, detail: { bron } });
  });
}

function koppelingUit(r: { bron: KluisBron; status: DealKoppeling['status']; tenantNaam?: string | null; tenant_naam?: string | null; melding: string | null; controles: unknown; test: boolean; gelezen_at: Date | null; door_tekst?: string | null; door?: string | null; rol?: string | null }): DealKoppeling {
  return {
    door: r.door_tekst ?? null,
    doorId: r.door ?? null,
    rol: r.rol ?? null,
    bron: r.bron,
    status: r.status,
    tenantNaam: r.tenantNaam ?? r.tenant_naam ?? null,
    melding: r.melding,
    controles: Array.isArray(r.controles) ? (r.controles as KluisControle[]) : [],
    test: r.test,
    gelezenOp: r.gelezen_at,
  };
}

async function koppelingenVan(q: Queryable, dealId: string): Promise<DealKoppeling[]> {
  const rows = await many<{ bron: KluisBron; status: DealKoppeling['status']; tenant_naam: string | null; melding: string | null; controles: unknown; test: boolean; gelezen_at: Date | null; door: string | null; rol: string | null; door_tekst: string | null }>(
    q,
    `SELECT k.bron, k.status, k.tenant_naam, k.melding, k.controles, k.test, k.gelezen_at, k.door, k.rol, ${DOOR_SQL('door', 'k')} AS door_tekst FROM deal_koppeling k WHERE k.deal_id = $1 ORDER BY k.bron`,
    [dealId],
  );
  return rows.map(koppelingUit);
}

// --- Bibliotheken --------------------------------------------------------------

export interface DealBibliotheek {
  id: string;
  applicatie: string;
  bestandsnaam: string;
  soort: string;
  oordeel: BibliotheekOordeel;
  op: Date;
  door?: string | null;
  doorId?: string | null;
  rol?: string | null;
}

export async function uploadDealBibliotheek(
  p: Platform,
  actor: UserActor,
  dealId: string,
  input: { applicatie: string; bestand: unknown; bestandnaam: unknown; osv?: boolean },
  opts: { fetch?: typeof fetch } = {},
): Promise<DealBibliotheek> {
  const applicatie = (input.applicatie ?? '').trim().slice(0, 80);
  if (!applicatie) throw new PlatformError('ongeldige_invoer', 'Kies bij welke applicatie de lijst hoort.');
  if (typeof input.bestand !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(input.bestand)) throw new PlatformError('ongeldige_invoer', 'Kies een bestand.');
  const buf = Buffer.from(input.bestand, 'base64');
  if (buf.length === 0 || buf.length > MAX_MANIFEST_BYTES) throw new PlatformError('ongeldige_invoer', 'Het bestand is leeg of groter dan 3 MB.');
  if (buf.includes(0)) throw new PlatformError('ongeldige_invoer', 'Upload een tekstbestand (SBOM of lockbestand).');
  const naam = veiligeBestandsnaam(typeof input.bestandnaam === 'string' ? input.bestandnaam : null, 'bibliotheken.json');
  // Rechten eerst controleren, dan pas het bestand lezen en OSV vragen.
  const toegang = await magToevoegen(p.pool, actor, dealId);
  const doel = await one<{ target_name: string | null }>(p.pool, 'SELECT target_name FROM deal WHERE id = $1', [dealId]);
  const m = leesManifest(naam, buf.toString('utf8'));
  // Eerst de limieten, dan pas een externe aanvraag.
  const aantal = await one<{ n: number }>(p.pool, 'SELECT count(*)::int AS n FROM deal_bibliotheek WHERE deal_id = $1', [dealId]);
  if ((aantal?.n ?? 0) >= MAX_BIBLIOTHEKEN_PER_DEAL) throw new PlatformError('conflict', `Er staan al ${MAX_BIBLIOTHEKEN_PER_DEAL} lijsten in deze kluis. Verwijder er eerst een.`);
  // Een plek reserveren (met slot): gelijktijdige uploads kunnen samen niet boven de limiet uitkomen,
  // ook niet voor de aanvraag bij OSV.
  await withTransaction(p.pool, async (q) => {
    await slotGebruiker(q, actor.userId);
    await perUur(q, actor.userId, ['deal.bibliotheken_aanvraag'], 20, 'een lijst getoetst');
    await audit(q, actor, { organizationId: toegang.organizationId, action: 'deal.bibliotheken_aanvraag', subject: dealId, detail: { osv: Boolean(input.osv) } });
  });
  // OSV alleen als de uploader dat zelf aanzet: pakketnamen gaan dan naar een externe partij.
  const intern = interneWoorden(toegang.domeinen, doel?.target_name ?? null);
  const kwetsbaar = process.env.QBICLE_OSV === 'uit' || !input.osv ? null : await zoekKwetsbaarheden(m.pakketten, { fetch: opts.fetch, intern });
  const getoetst = kwetsbaar === null ? 0 : teToetsen(m.pakketten, intern).length;
  return withTransaction(p.pool, async (q) => {
    const d = await magToevoegen(q, actor, dealId);
    await q.query('SELECT 1 FROM deal WHERE id = $1 FOR UPDATE', [dealId]);
    const n = (await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM deal_bibliotheek WHERE deal_id = $1', [dealId]))!.n;
    if (n >= MAX_BIBLIOTHEKEN_PER_DEAL) throw new PlatformError('conflict', `Er staan al ${MAX_BIBLIOTHEKEN_PER_DEAL} lijsten in deze kluis. Verwijder er eerst een.`);
    const r = (await one<{ id: string; created_at: Date }>(
      q,
      `INSERT INTO deal_bibliotheek (deal_id, applicatie, bestandsnaam, soort, pakketten, kwetsbaar, door, rol, getoetst) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, created_at`,
      [dealId, applicatie, naam, m.soort, JSON.stringify(m.pakketten), kwetsbaar === null ? null : JSON.stringify(kwetsbaar), actor.userId, d.toegang.rol, getoetst],
    ))!;
    await audit(q, actor, { organizationId: d.organizationId, action: 'deal.bibliotheken_toegevoegd', subject: dealId, detail: { id: r.id, pakketten: m.pakketten.length, kwetsbaar: kwetsbaar?.length ?? null } });
    return { id: r.id, applicatie, bestandsnaam: naam, soort: m.soort, oordeel: beoordeelBibliotheken(m.pakketten, kwetsbaar, getoetst), op: r.created_at };
  });
}

export async function deleteDealBibliotheek(p: Platform, actor: UserActor, dealId: string, id: string): Promise<void> {
  if (!isUuid(id)) throw notFound('Deze lijst');
  await withTransaction(p.pool, async (q) => {
    const d = await magToevoegen(q, actor, dealId);
    const r = await one<{ door: string | null }>(q, 'SELECT door FROM deal_bibliotheek WHERE id = $1 AND deal_id = $2', [id, dealId]);
    if (!r) throw notFound('Deze lijst');
    if (r.door !== actor.userId) throw new PlatformError('geen_toegang', 'Je kunt alleen lijsten verwijderen die je zelf hebt toegevoegd.');
    await q.query('DELETE FROM deal_bibliotheek WHERE id = $1', [id]);
    await audit(q, actor, { organizationId: d.organizationId, action: 'deal.bibliotheken_verwijderd', subject: dealId, detail: { id } });
  });
}

async function bibliothekenVan(q: Queryable, dealId: string): Promise<DealBibliotheek[]> {
  const rows = await many<{ id: string; applicatie: string; bestandsnaam: string; soort: string; pakketten: Pakket[]; kwetsbaar: Kwetsbaarheid[] | null; getoetst: number | null; created_at: Date; door: string | null; rol: string | null; door_tekst: string | null }>(
    q,
    `SELECT b.id, b.applicatie, b.bestandsnaam, b.soort, b.pakketten, b.kwetsbaar, b.getoetst, b.created_at, b.door, b.rol, ${DOOR_SQL('door', 'b')} AS door_tekst FROM deal_bibliotheek b WHERE b.deal_id = $1 ORDER BY b.created_at`,
    [dealId],
  );
  return rows.map((r) => ({ id: r.id, applicatie: r.applicatie, bestandsnaam: r.bestandsnaam, soort: r.soort, oordeel: beoordeelBibliotheken(r.pakketten, r.kwetsbaar, r.getoetst), op: r.created_at, door: r.door_tekst, doorId: r.door, rol: r.rol }));
}

// --- Alles bij elkaar (voor de vragenlijst en het rapport) -------------------

export interface DealBewijs {
  documenten: DealDocument[];
  koppelingen: DealKoppeling[];
  bibliotheken: DealBibliotheek[];
  /** Hoe vaak er bewijs uit de kluis is gehaald (documenten, lijsten, koppelingen); details in het logboek. */
  verwijderd: number;
}

export async function getDealBewijs(p: Platform, userId: string, dealId: string): Promise<DealBewijs> {
  const d = await magLezen(p.pool, userId, dealId);
  const b = await dealBewijsIntern(p.pool, dealId);
  if (d.toegang.rol !== 'verkoper') return b;
  // De verkoper ziet niet wie er aan de koperskant meekijkt, en ook geen documenten die de koperskant zelf in de kluis zette.
  // Op de vastgelegde rol, niet op de tekst van het label.
  const vanVerkoper = (x: { rol?: string | null }) => x.rol === 'verkoper';
  const masker = <T extends { door?: string | null; doorId?: string | null; rol?: string | null }>(x: T): T => (vanVerkoper(x) ? x : { ...x, door: 'koperskant', doorId: null });
  return {
    documenten: b.documenten.filter(vanVerkoper),
    koppelingen: b.koppelingen.map(masker),
    bibliotheken: b.bibliotheken.filter(vanVerkoper),
    verwijderd: b.verwijderd,
  };
}

/** Zonder rechtencontrole: alleen voor functies die de toegang al hebben gecontroleerd. */
export async function dealBewijsIntern(q: Queryable, dealId: string): Promise<DealBewijs> {
  const [documenten, koppelingen, bibliotheken, weg] = await Promise.all([
    documentenVan(q, dealId),
    koppelingenVan(q, dealId),
    bibliothekenVan(q, dealId),
    one<{ n: number }>(q, `SELECT count(*)::int AS n FROM audit_log WHERE subject = $1 AND action IN ('deal.document_verwijderd', 'deal.bibliotheken_verwijderd', 'deal.koppeling_gestopt', 'deal.koppeling_vervangen')`, [dealId]),
  ]);
  return { documenten, koppelingen, bibliotheken, verwijderd: weg?.n ?? 0 };
}
