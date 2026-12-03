import type pg from 'pg';
import type { RdapInfo, ScanReport } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';
import { normalizeEmail, requestLoginLink } from './auth.ts';
import { cleanCountryAndVat, createAuditOrder } from './billing.ts';
import { findAuditPackage } from './catalog.ts';
import type { Platform } from './context.ts';
import { isUniqueViolation, many, one, withTransaction, type Queryable } from './db.ts';
import { bouwDealRapport, type DealDomeinInvoer, type DealRapport } from './dealrapport.ts';
import { auditKluisAan } from './dealbewijs.ts';
import { dealBewijsIntern } from './dealkluis.ts';
import { ddPakketVoor } from './dealchecklist.ts';
import { leesKoperPlan, leesVragenlijst, VRAGENLIJST_VERSIE, type KoperPlan, type VragenlijstInvoer } from './dealvragenlijst.ts';
import { notFound, PlatformError } from './errors.ts';
import { cleanName, createOrganization, isUuid } from './organizations.ts';
import type { Payment } from './billing.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { hashToken, newToken } from './tokens.ts';

/**
 * Qbicle Audit: een apart product voor M&A (Erik, 30-11-2026).
 *
 * - De klant is het koperbedrijf (of zijn adviseur): een organisatie van soort 'audit',
 *   alleen voor betalen, btw en facturen. Ze staat nergens in de gewone klantomgeving.
 * - Per overname een deal met een codenaam. De echte naam van de doelonderneming
 *   ziet alleen wie in de deal zit en de NDA heeft geaccepteerd.
 * - Rollen per deal: eigenaar (bestelt, nodigt uit, verwijdert) en meelezer (leest, downloadt).
 * - Na betaling scant de worker alleen de buitenkant (niveau 0 en 1). Een Qbicle-expert
 *   keurt het rapport goed vóór oplevering (vier-ogen).
 * - Na de bewaartermijn (standaard 90 dagen na oplevering) worden scan, rapport en
 *   deelnemers verwijderd. Facturen blijven (wettelijke bewaarplicht) en noemen alleen de codenaam.
 */

/** Versie van de geheimhoudingstekst waar deelnemers mee akkoord gaan. Concept tot de jurist akkoord is. */
export const AUDIT_NDA_VERSIE = 'audit-nda-2026.11-concept';
export const AUDIT_BEWAARDAGEN_STANDAARD = 90;
export const DEAL_ROLLEN = ['eigenaar', 'meelezer', 'verkoper'] as const;
export type DealRol = (typeof DEAL_ROLLEN)[number];
export type DealStatus = 'wacht_op_betaling' | 'scan_bezig' | 'in_review' | 'opgeleverd' | 'verwijderd';

type UserActor = Actor & { userId: string };

export interface Deal {
  id: string;
  organizationId: string;
  codenaam: string;
  doelNaam: string | null;
  domeinen: string[];
  pakket: string;
  pakketNaam: string;
  status: DealStatus;
  bewaarDagen: number;
  opgeleverdOp: Date | null;
  verwijderenNa: Date | null;
  aangemaaktOp: Date;
}

export interface DealToegang {
  rol: DealRol;
  ndaGeaccepteerd: boolean;
}

interface DealRow {
  id: string;
  organization_id: string;
  codename: string;
  target_name: string | null;
  target_domains: string[];
  package: string;
  status: DealStatus;
  retention_days: number;
  delivered_at: Date | null;
  delete_after: Date | null;
  created_at: Date;
}
const DEAL_COLS = 'd.id, d.organization_id, d.codename, d.target_name, d.target_domains, d.package, d.status, d.retention_days, d.delivered_at, d.delete_after, d.created_at';

function toDeal(p: Platform, r: DealRow, metDoel: boolean, rol?: DealRol): Deal {
  // De verkoper ziet niet hoe ver het onderzoek van de koper is (onderhandelingsinformatie).
  const verkoper = rol === 'verkoper';
  return {
    id: r.id,
    organizationId: r.organization_id,
    codenaam: r.codename,
    doelNaam: metDoel ? r.target_name : null,
    domeinen: metDoel ? r.target_domains : [],
    pakket: r.package,
    pakketNaam: findAuditPackage(p.catalog, r.package)?.naam ?? 'Qbicle Audit',
    status: verkoper ? 'in_review' : r.status,
    bewaarDagen: r.retention_days,
    opgeleverdOp: verkoper ? null : r.delivered_at,
    verwijderenNa: verkoper ? null : r.delete_after,
    aangemaaktOp: r.created_at,
  };
}

/** Adres van de Audit-ingang (eigen subdomein, bijv. https://audit.qbicle.nl), voor links in e-mails. */
export function auditOrigin(p: Platform): string {
  return p.config.auditOrigin || p.config.appOrigin;
}

function cleanCodename(input: string): string {
  const s = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 80) throw new PlatformError('ongeldige_invoer', 'Geef de deal een codenaam van 2 tot 80 tekens, bijvoorbeeld "Project Eik".');
  return s;
}

// Account ----------------------------------------------------------------------------

/**
 * Aanmelden voor Qbicle Audit, zonder account: we bewaren de keuze en sturen een
 * inloglink. Bij het eerste inloggen maakt completeSignup een organisatie van
 * soort 'audit' (geen abonnement, geen proef).
 */
export async function registerAuditSignup(
  p: Platform,
  input: { email: string; organizationName: string; package: string; country?: string | null; vatNumber?: string | null },
  actor: Actor,
): Promise<void> {
  const pkg = findAuditPackage(p.catalog, input.package);
  if (!pkg) throw new PlatformError('ongeldige_invoer', 'Dit Audit-pakket bestaat niet.');
  if (!pkg.bestelbaar) throw new PlatformError('conflict', 'Dit pakket bestel je via een gesprek. Neem contact met ons op.');
  const email = normalizeEmail(input.email);
  const orgName = cleanName(input.organizationName);
  const { land, btw } = cleanCountryAndVat(input.country, input.vatNumber);
  await requestLoginLink(p, email, actor, { audit: { origin: auditOrigin(p) } });
  await p.pool.query(
    `INSERT INTO signup (email, org_name, plan, billing_interval, expires_at, country, vat_number)
     VALUES ($1, $2, $3, 'maand', now() + make_interval(hours => $4), $5, $6)`,
    [email, orgName, pkg.id, p.config.signupHours, land, btw],
  );
  await audit(p.pool, actor, { organizationId: null, action: 'registratie.aangevraagd', subject: email, detail: { pakket: pkg.id, product: 'audit' } });
}

/** De koperbedrijven (organisaties van soort 'audit') waar deze gebruiker eigenaar van is. */
export async function listAuditAccounts(p: Platform, userId: string): Promise<{ id: string; name: string }[]> {
  return many(
    p.pool,
    `SELECT o.id, o.name FROM membership m JOIN organization o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role = 'eigenaar' AND o.kind = 'audit' ORDER BY o.created_at`,
    [userId],
  );
}

/** Voor wie al een Qbicle-account heeft: een koperbedrijf aanmaken binnen de Audit-ingang. */
export async function createAuditAccount(
  p: Platform,
  actor: UserActor,
  input: { name: string; country?: string | null; vatNumber?: string | null },
): Promise<{ id: string; name: string }> {
  const { land, btw } = cleanCountryAndVat(input.country, input.vatNumber);
  const org = await createOrganization(p, actor, { name: input.name, kind: 'audit' });
  await p.pool.query('UPDATE organization SET billing_country = $2, vat_number = $3 WHERE id = $1', [org.id, land, btw]);
  return { id: org.id, name: org.name };
}

// Deals ------------------------------------------------------------------------------

/**
 * Nieuwe deal: codenaam, doelonderneming en domeinen, NDA-akkoord van de besteller.
 * Maakt in één transactie de Audit-opdracht, de deal en de betaling aan.
 * Op de factuur staat alleen de codenaam, niet de naam van de doelonderneming.
 */
export async function createDeal(
  p: Platform,
  actor: UserActor,
  input: { organizationId: string; package: string; codenaam: string; doelNaam: string; domeinen: string[]; ndaAkkoord: boolean; bewaarDagen?: number },
): Promise<{ dealId: string; payment: Payment; checkoutUrl: string }> {
  if (input.ndaAkkoord !== true) throw new PlatformError('ongeldige_invoer', 'Ga eerst akkoord met de geheimhouding.');
  const org = await one<{ kind: string }>(p.pool, 'SELECT kind FROM organization WHERE id = $1', [input.organizationId]);
  if (!org || org.kind !== 'audit') throw notFound('Dit account');
  const codenaam = cleanCodename(input.codenaam);
  const doel = cleanName(input.doelNaam);
  const dagen = input.bewaarDagen ?? AUDIT_BEWAARDAGEN_STANDAARD;
  if (!Number.isInteger(dagen) || dagen < 30 || dagen > 366) throw new PlatformError('ongeldige_invoer', 'Kies een bewaartermijn van 30 dagen tot 12 maanden.');
  let dealId = '';
  const r = await createAuditOrder(p, actor, input.organizationId, { package: input.package, targetName: codenaam, domains: input.domeinen }, async (q, orderId, domains) => {
    const d = await one<{ id: string }>(
      q,
      `INSERT INTO deal (organization_id, audit_order_id, package, codename, target_name, target_domains, status, retention_days, nda_version, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'wacht_op_betaling', $7, $8, $9) RETURNING id`,
      [input.organizationId, orderId, input.package, codenaam, doel, domains, dagen, AUDIT_NDA_VERSIE, actor.userId],
    );
    dealId = d!.id;
    await q.query(
      `INSERT INTO deal_member (deal_id, user_id, role, nda_version, nda_accepted_at, added_by) VALUES ($1, $2, 'eigenaar', $3, now(), $2)`,
      [dealId, actor.userId, AUDIT_NDA_VERSIE],
    );
    await audit(q, actor, { organizationId: input.organizationId, action: 'deal.aangemaakt', subject: dealId, detail: { codenaam, domeinen: domains.length } });
  });
  return { dealId, payment: r.payment, checkoutUrl: r.checkoutUrl };
}

/** Toegang tot een deal, voor de andere Audit-modules (bewijs in de kluis). */
export async function dealToegangIntern(q: Queryable, userId: string, dealId: string): Promise<{ organizationId: string; domeinen: string[]; aangemaaktOp: Date; status: DealStatus; toegang: DealToegang }> {
  const { row, toegang } = await dealAccess(q, userId, dealId);
  return { organizationId: row.organization_id, domeinen: row.target_domains, aangemaaktOp: row.created_at, status: row.status, toegang };
}

async function dealAccess(q: Queryable, userId: string, dealId: string): Promise<{ row: DealRow; toegang: DealToegang }> {
  if (!isUuid(dealId)) throw notFound('Deze deal');
  const r = await one<DealRow & { role: DealRol; nda_accepted_at: Date | null; nda_version: string | null; deal_nda: string }>(
    q,
    `SELECT ${DEAL_COLS}, m.role, m.nda_accepted_at, m.nda_version, d.nda_version AS deal_nda
       FROM deal d JOIN deal_member m ON m.deal_id = d.id
      WHERE d.id = $1 AND m.user_id = $2 AND d.deleted_at IS NULL`,
    [dealId, userId],
  );
  if (!r) throw notFound('Deze deal');
  return { row: r, toegang: { rol: r.role, ndaGeaccepteerd: Boolean(r.nda_accepted_at) && r.nda_version === r.deal_nda } };
}

/** Eén deal. Zonder NDA-akkoord alleen de codenaam: geen doelonderneming, geen domeinen. */
export async function getDeal(p: Platform, userId: string, dealId: string): Promise<{ deal: Deal; toegang: DealToegang }> {
  const { row, toegang } = await dealAccess(p.pool, userId, dealId);
  return { deal: toDeal(p, row, toegang.ndaGeaccepteerd, toegang.rol), toegang };
}

/** Alle deals waar de gebruiker in zit (ook als meelezer), nieuwste eerst. */
export async function listDeals(p: Platform, userId: string): Promise<(Deal & DealToegang)[]> {
  const rows = await many<DealRow & { role: DealRol; nda_accepted_at: Date | null; nda_version: string | null; deal_nda: string }>(
    p.pool,
    `SELECT ${DEAL_COLS}, m.role, m.nda_accepted_at, m.nda_version, d.nda_version AS deal_nda
       FROM deal d JOIN deal_member m ON m.deal_id = d.id
      WHERE m.user_id = $1 AND d.deleted_at IS NULL
      ORDER BY d.created_at DESC`,
    [userId],
  );
  return rows.map((r) => {
    const nda = Boolean(r.nda_accepted_at) && r.nda_version === r.deal_nda;
    return { ...toDeal(p, r, nda, r.role), rol: r.role, ndaGeaccepteerd: nda };
  });
}

export async function acceptDealNda(p: Platform, actor: UserActor, dealId: string): Promise<void> {
  const { row } = await dealAccess(p.pool, actor.userId, dealId);
  await p.pool.query(
    `UPDATE deal_member SET nda_accepted_at = now(), nda_version = $3 WHERE deal_id = $1 AND user_id = $2`,
    [dealId, actor.userId, AUDIT_NDA_VERSIE],
  );
  await audit(p.pool, actor, { organizationId: row.organization_id, action: 'deal.nda_geaccepteerd', subject: dealId, detail: { versie: AUDIT_NDA_VERSIE } });
}

async function requireOwner(q: Queryable, userId: string, dealId: string): Promise<DealRow> {
  const { row, toegang } = await dealAccess(q, userId, dealId);
  if (toegang.rol !== 'eigenaar') throw new PlatformError('geen_toegang', 'Alleen de eigenaar van de deal kan dit.');
  if (!toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  return row;
}

// Deelnemers -------------------------------------------------------------------------

export interface DealDeelnemer {
  userId: string | null;
  email: string;
  rol: DealRol;
  nda: boolean;
  uitgenodigd: boolean;
  inviteId?: string;
}

export async function listDealMembers(p: Platform, userId: string, dealId: string): Promise<DealDeelnemer[]> {
  const { toegang } = await dealAccess(p.pool, userId, dealId);
  if (!toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  // De verkoper ziet niet wie er aan de koperskant meekijkt.
  if (toegang.rol === 'verkoper') throw new PlatformError('geen_toegang', 'De deelnemers zijn alleen zichtbaar voor de koperskant.');
  const leden = await many<{ user_id: string; email: string; role: DealRol; nda: boolean }>(
    p.pool,
    `SELECT m.user_id, u.email::text, m.role, (m.nda_accepted_at IS NOT NULL AND m.nda_version = d.nda_version) AS nda
       FROM deal_member m JOIN app_user u ON u.id = m.user_id JOIN deal d ON d.id = m.deal_id
      WHERE m.deal_id = $1 ORDER BY m.added_at`,
    [dealId],
  );
  const open = await many<{ id: string; email: string; role: DealRol }>(
    p.pool,
    `SELECT id, email::text, role FROM deal_invite WHERE deal_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at`,
    [dealId],
  );
  return [
    ...leden.map((l) => ({ userId: l.user_id, email: l.email, rol: l.role, nda: l.nda, uitgenodigd: false })),
    ...open.map((i) => ({ userId: null, email: i.email, rol: i.role, nda: false, uitgenodigd: true, inviteId: i.id })),
  ];
}

/** Iemand uitnodigen voor deze deal (adviseur, jurist, collega). De genodigde gaat eerst akkoord met de NDA. */
export async function inviteToDeal(p: Platform, actor: UserActor, dealId: string, input: { email: string; rol: DealRol }): Promise<void> {
  if (!(DEAL_ROLLEN as readonly string[]).includes(input.rol)) throw new PlatformError('ongeldige_invoer', 'Kies eigenaar, meelezer of verkoper.');
  const email = normalizeEmail(input.email);
  const { token, hash } = newToken('uitnodiging');
  const codenaam = await withTransaction(p.pool, async (q) => {
    const row = await requireOwner(q, actor.userId, dealId);
    if (input.rol === 'verkoper' && !auditKluisAan(row.organization_id)) throw new PlatformError('conflict', 'De vragenlijst voor de verkoper staat nog niet aan voor dit account.');
    await hit(q, LIMITS.uitnodigingPerOrg, `deal:${dealId}`);
    const al = await one(q, 'SELECT 1 FROM deal_member m JOIN app_user u ON u.id = m.user_id WHERE m.deal_id = $1 AND u.email = $2', [dealId, email]);
    if (al) throw new PlatformError('conflict', 'Deze persoon zit al in de deal.');
    await q.query(`UPDATE deal_invite SET revoked_at = now() WHERE deal_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL`, [dealId, email]);
    try {
      await q.query(
        `INSERT INTO deal_invite (deal_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))`,
        [dealId, email, input.rol, hash, actor.userId, p.config.invitationDays],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new PlatformError('conflict', 'Er loopt al een uitnodiging voor dit adres.');
      throw err;
    }
    await audit(q, actor, { organizationId: row.organization_id, action: 'deal.uitgenodigd', subject: dealId, detail: { email, rol: input.rol } });
    return row.codename;
  });
  // Alleen de codenaam in de mail: de naam van de doelonderneming komt pas na het NDA-akkoord in beeld.
  await p.mailer.send({
    to: email,
    subject: `Uitnodiging voor deal ${codenaam} in Qbicle Audit`,
    text:
      `${actor.email ?? 'Iemand'} nodigt je uit voor de deal "${codenaam}" in Qbicle Audit, als ${input.rol}.\n\n` +
      `Open de uitnodiging via deze link (${p.config.invitationDays} dagen geldig). Je gaat eerst akkoord met de geheimhouding:\n` +
      `${auditOrigin(p)}/audit/uitnodiging#token=${token}\n\n` +
      `Ken je de afzender niet? Dan kun je deze mail negeren.`,
  });
}

export async function acceptDealInvite(p: Platform, actor: UserActor & { email: string }, token: string): Promise<{ dealId: string }> {
  const ongeldig = new PlatformError('verlopen', 'Deze uitnodiging is verlopen, ingetrokken of al gebruikt.');
  if (typeof token !== 'string' || !token.startsWith('qbu_')) throw ongeldig;
  return withTransaction(p.pool, async (q) => {
    const inv = await one<{ id: string; deal_id: string; email: string; role: DealRol; organization_id: string }>(
      q,
      `SELECT i.id, i.deal_id, i.email::text, i.role, d.organization_id FROM deal_invite i JOIN deal d ON d.id = i.deal_id
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now() AND d.deleted_at IS NULL
        FOR UPDATE OF i`,
      [hashToken(token)],
    );
    if (!inv) throw ongeldig;
    if (inv.email.toLowerCase() !== actor.email.toLowerCase()) {
      throw new PlatformError('geen_toegang', 'Deze uitnodiging is voor een ander e-mailadres. Log in met het adres waarop je de uitnodiging kreeg.');
    }
    await q.query('UPDATE deal_invite SET accepted_at = now() WHERE id = $1', [inv.id]);
    await q.query(
      `INSERT INTO deal_member (deal_id, user_id, role, added_by) VALUES ($1, $2, $3, $2)
       ON CONFLICT (deal_id, user_id) DO UPDATE SET role = CASE WHEN deal_member.role = 'eigenaar' THEN 'eigenaar' ELSE EXCLUDED.role END`,
      [inv.deal_id, actor.userId, inv.role],
    );
    await audit(q, actor, { organizationId: inv.organization_id, action: 'deal.uitnodiging_geaccepteerd', subject: inv.deal_id, detail: { rol: inv.role } });
    return { dealId: inv.deal_id };
  });
}

/** Iemand uit de deal halen, of een openstaande uitnodiging intrekken. De laatste eigenaar blijft. */
export async function removeFromDeal(p: Platform, actor: UserActor, dealId: string, target: { userId?: string; inviteId?: string }): Promise<void> {
  await withTransaction(p.pool, async (q) => {
    const row = await requireOwner(q, actor.userId, dealId);
    if (target.inviteId) {
      if (!isUuid(target.inviteId)) throw notFound('Deze uitnodiging');
      await q.query('UPDATE deal_invite SET revoked_at = now() WHERE id = $1 AND deal_id = $2 AND accepted_at IS NULL', [target.inviteId, dealId]);
    } else if (target.userId) {
      if (!isUuid(target.userId)) throw notFound('Deze deelnemer');
      const eigenaren = await one<{ n: number }>(q, `SELECT count(*)::int AS n FROM deal_member WHERE deal_id = $1 AND role = 'eigenaar'`, [dealId]);
      const doel = await one<{ role: DealRol }>(q, 'SELECT role FROM deal_member WHERE deal_id = $1 AND user_id = $2', [dealId, target.userId]);
      if (!doel) throw notFound('Deze deelnemer');
      if (doel.role === 'eigenaar' && eigenaren!.n <= 1) throw new PlatformError('conflict', 'Een deal heeft altijd minstens één eigenaar.');
      await q.query('DELETE FROM deal_member WHERE deal_id = $1 AND user_id = $2', [dealId, target.userId]);
    }
    await audit(q, actor, { organizationId: row.organization_id, action: 'deal.deelnemer_verwijderd', subject: dealId });
  });
}

// Voortgang en rapport ----------------------------------------------------------------

export interface DealVoortgang {
  totaal: number;
  klaar: number;
  mislukt: number;
}

async function dealScans(q: Queryable, dealId: string): Promise<DealDomeinInvoer[]> {
  return (
    await many<{ domain: string; status: DealDomeinInvoer['status']; report: ScanReport | null; rdap: RdapInfo | null; error: string | null }>(
      q,
      'SELECT domain, status, report, rdap, error FROM deal_scan WHERE deal_id = $1 ORDER BY domain',
      [dealId],
    )
  ).map((r) => ({ domain: r.domain, status: r.status, report: r.report, rdap: r.rdap, error: r.error }));
}

export async function getDealVoortgang(p: Platform, userId: string, dealId: string): Promise<DealVoortgang> {
  const { toegang } = await dealAccess(p.pool, userId, dealId);
  if (toegang.rol === 'verkoper') throw new PlatformError('geen_toegang', 'De voortgang van de scan is alleen zichtbaar voor de koperskant.');
  const r = await one<DealVoortgang>(
    p.pool,
    `SELECT count(*)::int AS totaal, count(*) FILTER (WHERE status = 'klaar')::int AS klaar, count(*) FILTER (WHERE status = 'mislukt')::int AS mislukt
       FROM deal_scan WHERE deal_id = $1`,
    [dealId],
  );
  return r!;
}

/** Het rapport, alleen voor deelnemers met NDA-akkoord en pas na goedkeuring door een Qbicle-expert. */
export async function getDealRapport(p: Platform, userId: string, dealId: string): Promise<DealRapport> {
  const { row, toegang } = await dealAccess(p.pool, userId, dealId);
  if (!toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  if (toegang.rol === 'verkoper') throw new PlatformError('geen_toegang', 'Als verkoper vul je de vragenlijst in; het rapport is voor de koperskant.');
  if (row.status !== 'opgeleverd') throw new PlatformError('conflict', 'Het rapport is nog niet opgeleverd.');
  return bouwDealRapport(await dealScans(p.pool, dealId), {
    now: row.delivered_at ?? new Date(),
    opgeleverdOp: row.delivered_at,
    doelNaam: row.target_name,
    pakket: ddPakketVoor(row.package),
    ...(auditKluisAan(row.organization_id) ? { vragenlijst: await ingediendeVragenlijst(p.pool, dealId), bewijs: await dealBewijsIntern(p.pool, dealId) } : {}),
  });
}

/** Verwijdert scan, rapport, deelnemers en de naam van de doelonderneming. Facturen blijven (codenaam). */
async function purgeDeal(q: Queryable, dealId: string): Promise<void> {
  await q.query('DELETE FROM deal_vragenlijst WHERE deal_id = $1', [dealId]);
  await q.query('DELETE FROM deal_document WHERE deal_id = $1', [dealId]);
  await q.query('DELETE FROM deal_koppeling WHERE deal_id = $1', [dealId]);
  await q.query('DELETE FROM deal_bibliotheek WHERE deal_id = $1', [dealId]);
  // Vrije tekst uit oudere logregels (namen van applicaties) wissen: alles van de deal verdwijnt.
  await q.query(`UPDATE audit_log SET detail = detail - 'applicatie' WHERE subject = $1 AND detail ? 'applicatie'`, [dealId]);
  await q.query('DELETE FROM deal_scan WHERE deal_id = $1', [dealId]);
  await q.query('DELETE FROM deal_invite WHERE deal_id = $1', [dealId]);
  await q.query('DELETE FROM deal_member WHERE deal_id = $1', [dealId]);
  await q.query(
    `UPDATE audit_order SET target_domains = '{}' WHERE id = (SELECT audit_order_id FROM deal WHERE id = $1)`,
    [dealId],
  );
  await q.query(
    `UPDATE deal SET status = 'verwijderd', deleted_at = now(), target_name = NULL, target_domains = '{}', review_note = NULL WHERE id = $1`,
    [dealId],
  );
}

/** De eigenaar verwijdert de deal nu, met alles erin. Kan niet ongedaan worden. */
export async function deleteDeal(p: Platform, actor: UserActor, dealId: string): Promise<void> {
  await withTransaction(p.pool, async (q) => {
    const row = await requireOwner(q, actor.userId, dealId);
    await purgeDeal(q, dealId);
    await audit(q, actor, { organizationId: row.organization_id, action: 'deal.verwijderd', subject: dealId, detail: { door: 'eigenaar' } });
  });
}

/** Een deal die nooit is betaald, wissen we zoveel dagen na het aanmaken. */
export const ONBETAALD_BEWAREN_DAGEN = 30;

/** Bewaartermijn: deals na hun termijn opruimen (de worker roept dit regelmatig aan). */
export async function purgeExpiredDeals(pool: pg.Pool): Promise<number> {
  const due = await many<{ id: string; organization_id: string }>(
    pool,
    // Ook nooit betaalde deals (met wat er in de kluis staat) na een vaste termijn, anders blijven ze voor altijd staan.
    `SELECT id, organization_id FROM deal WHERE deleted_at IS NULL
        AND ((delete_after IS NOT NULL AND delete_after < now()) OR (status = 'wacht_op_betaling' AND created_at < now() - make_interval(days => $1)))
      LIMIT 100`,
    [ONBETAALD_BEWAREN_DAGEN],
  );
  for (const d of due) {
    await withTransaction(pool, async (q) => {
      await purgeDeal(q, d.id);
      await audit(q, { userId: null }, { organizationId: d.organization_id, action: 'deal.verwijderd', subject: d.id, detail: { door: 'bewaartermijn' } });
    });
  }
  return due.length;
}

// Voor de cockpit (Qbicle-medewerkers) -----------------------------------------------

export interface DealVoorReview {
  id: string;
  codenaam: string;
  doelNaam: string | null;
  bedrijf: string;
  pakket: string;
  status: DealStatus;
  domeinen: number;
  klaar: number;
  mislukt: number;
  aangemaaktOp: Date;
}

export async function listDealsForStaff(pool: Queryable, filter: 'review' | 'lopend' | 'alle' = 'review'): Promise<DealVoorReview[]> {
  const where =
    filter === 'review' ? `d.status = 'in_review'` : filter === 'lopend' ? `d.status IN ('wacht_op_betaling', 'scan_bezig', 'in_review')` : `d.deleted_at IS NULL`;
  return (
    await many<{ id: string; codename: string; target_name: string | null; name: string; package: string; status: DealStatus; n: number; klaar: number; mislukt: number; created_at: Date }>(
      pool,
      `SELECT d.id, d.codename, d.target_name, o.name, d.package, d.status, d.created_at,
              (SELECT count(*)::int FROM deal_scan s WHERE s.deal_id = d.id) AS n,
              (SELECT count(*)::int FROM deal_scan s WHERE s.deal_id = d.id AND s.status = 'klaar') AS klaar,
              (SELECT count(*)::int FROM deal_scan s WHERE s.deal_id = d.id AND s.status = 'mislukt') AS mislukt
         FROM deal d JOIN organization o ON o.id = d.organization_id
        WHERE ${where} ORDER BY d.created_at LIMIT 200`,
    )
  ).map((r) => ({
    id: r.id,
    codenaam: r.codename,
    doelNaam: r.target_name,
    bedrijf: r.name,
    pakket: r.package,
    status: r.status,
    domeinen: r.n,
    klaar: r.klaar,
    mislukt: r.mislukt,
    aangemaaktOp: r.created_at,
  }));
}

/** Concept-rapport voor de reviewer. Qbicle-medewerkers vallen onder de geheimhouding van Qbicle zelf. */
export async function getDealRapportForStaff(p: Platform, dealId: string): Promise<{ deal: Deal; rapport: DealRapport; bedrijf: string }> {
  if (!isUuid(dealId)) throw notFound('Deze deal');
  const row = await one<DealRow & { name: string }>(
    p.pool,
    `SELECT ${DEAL_COLS}, o.name FROM deal d JOIN organization o ON o.id = d.organization_id WHERE d.id = $1 AND d.deleted_at IS NULL`,
    [dealId],
  );
  if (!row) throw notFound('Deze deal');
  return { deal: toDeal(p, row, true), rapport: bouwDealRapport(await dealScans(p.pool, dealId), { opgeleverdOp: row.delivered_at, doelNaam: row.target_name, pakket: ddPakketVoor(row.package), ...(auditKluisAan(row.organization_id) ? { vragenlijst: await ingediendeVragenlijst(p.pool, dealId), bewijs: await dealBewijsIntern(p.pool, dealId) } : {}) }), bedrijf: row.name };
}

/**
 * Vier-ogen: een Qbicle-expert keurt het rapport goed. Daarna zien de deelnemers het,
 * krijgen ze een mail (zonder de naam van de doelonderneming) en loopt de bewaartermijn.
 */
export async function approveDeal(p: Platform, staff: Actor & { userId: string }, dealId: string, note: string | null): Promise<void> {
  if (!isUuid(dealId)) throw notFound('Deze deal');
  const done = await withTransaction(p.pool, async (q) => {
    const d = await one<{ codename: string; organization_id: string; audit_order_id: string | null }>(
      q,
      `UPDATE deal SET status = 'opgeleverd', reviewed_by = $2, reviewed_at = now(), review_note = $3, delivered_at = now(),
              delete_after = now() + make_interval(days => retention_days)
        WHERE id = $1 AND status = 'in_review' RETURNING codename, organization_id, audit_order_id`,
      [dealId, staff.userId, note?.slice(0, 2000) || null],
    );
    if (!d) throw new PlatformError('conflict', 'Deze deal wacht niet (meer) op review.');
    if (d.audit_order_id) await q.query(`UPDATE audit_order SET status = 'opgeleverd' WHERE id = $1`, [d.audit_order_id]);
    await audit(q, { ...staff, kind: 'medewerker' }, { organizationId: d.organization_id, action: 'deal.opgeleverd', subject: dealId });
    const to = await many<{ email: string }>(q, `SELECT u.email::text FROM deal_member m JOIN app_user u ON u.id = m.user_id WHERE m.deal_id = $1 AND m.role <> 'verkoper'`, [dealId]);
    return { codenaam: d.codename, to: to.map((x) => x.email) };
  });
  for (const email of done.to) {
    try {
      await p.mailer.send({
        to: email,
        subject: `Rapport ${done.codenaam} staat klaar in Qbicle Audit`,
        text: `Het rapport van deal "${done.codenaam}" is nagekeken en staat klaar:\n${auditOrigin(p)}/audit/d/${dealId}\n`,
      });
    } catch {
      // Mailfouten worden elders gelogd; de oplevering zelf is gelukt.
    }
  }
}

/**
 * Betaling en factuur van een deal, voor de eigenaar: om opnieuw te betalen of de factuur te downloaden.
 * De factuur zelf hoort bij het koperbedrijf; wie daar geen lid van is (een genodigde), ziet hem niet.
 */
export async function getDealBetaling(
  p: Platform,
  userId: string,
  dealId: string,
): Promise<{ paymentId: string; status: string; checkoutUrl: string | null; invoiceId: string | null } | null> {
  const { row, toegang } = await dealAccess(p.pool, userId, dealId);
  if (toegang.rol !== 'eigenaar') return null;
  const lid = await one(p.pool, `SELECT 1 FROM membership WHERE organization_id = $1 AND user_id = $2`, [row.organization_id, userId]);
  if (!lid) return null;
  const r = await one<{ id: string; status: string; checkout_url: string | null; invoice_id: string | null }>(
    p.pool,
    `SELECT pay.id, pay.status, pay.checkout_url, i.id AS invoice_id
       FROM deal d JOIN payment pay ON pay.audit_order_id = d.audit_order_id
       LEFT JOIN invoice i ON i.payment_id = pay.id
      WHERE d.id = $1 ORDER BY pay.created_at DESC LIMIT 1`,
    [dealId],
  );
  return r ? { paymentId: r.id, status: r.status, checkoutUrl: r.checkout_url, invoiceId: r.invoice_id } : null;
}

/** Bij een betaling van een Audit-opdracht: de deal (voor de betaalpagina van de Audit-ingang). */
export async function dealVoorBetaling(p: Platform, userId: string, paymentId: string): Promise<string | null> {
  if (!isUuid(paymentId)) return null;
  const r = await one<{ id: string }>(
    p.pool,
    `SELECT d.id FROM payment pay JOIN deal d ON d.audit_order_id = pay.audit_order_id
       JOIN deal_member m ON m.deal_id = d.id AND m.user_id = $2
      WHERE pay.id = $1 AND d.deleted_at IS NULL`,
    [paymentId, userId],
  );
  return r?.id ?? null;
}

// Vragenlijst voor de verkoper ------------------------------------------------------

interface VragenlijstRow {
  antwoorden: Record<string, unknown>;
  koper_plan: Record<string, unknown>;
  ingediend_at: Date | null;
  bijgewerkt_at: Date;
}

async function vragenlijstRow(q: Queryable, dealId: string): Promise<VragenlijstRow | null> {
  return (await one<VragenlijstRow>(q, 'SELECT antwoorden, koper_plan, ingediend_at, bijgewerkt_at FROM deal_vragenlijst WHERE deal_id = $1', [dealId])) ?? null;
}

/** Opgeslagen antwoorden opnieuw door de invoercontrole: wat niet (meer) klopt, valt weg. */
const invoerUit = (r: VragenlijstRow | null): VragenlijstInvoer => leesVragenlijst((r?.antwoorden ?? {}) as Record<string, unknown>);

async function ingediendeVragenlijst(
  q: Queryable,
  dealId: string,
): Promise<{ invoer: VragenlijstInvoer; plan: KoperPlan; ingediendOp: Date; ingediendDoor: string | null; gewijzigdOp: Date | null; gewijzigdDoor: string | null } | null> {
  const r = await vragenlijstRow(q, dealId);
  if (!r?.ingediend_at) return null;
  // Wie diende in (mail en rol), en is er daarna nog iets opgeslagen? Dat ziet de koper in het rapport.
  const door = await one<{ t: string | null }>(
    q,
    `SELECT COALESCE(u.email::text, 'verwijderd account') || ' (' || CASE v.ingediend_rol WHEN 'verkoper' THEN 'verkoper' WHEN 'eigenaar' THEN 'koperskant, eigenaar' ELSE 'koperskant' END || ')' AS t
       FROM deal_vragenlijst v LEFT JOIN app_user u ON u.id = v.ingediend_door WHERE v.deal_id = $1`,
    [dealId],
  );
  const later = await one<{ at: Date; t: string | null }>(
    q,
    `SELECT a.at, COALESCE(u.email::text, 'verwijderd account') || ' (' || CASE a.detail->>'rol' WHEN 'verkoper' THEN 'verkoper' WHEN 'eigenaar' THEN 'koperskant, eigenaar' ELSE 'koperskant' END || ')' AS t
       FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_user_id
      WHERE a.subject = $1 AND a.action = 'deal.vragenlijst_opgeslagen' AND a.at > $2 ORDER BY a.at DESC LIMIT 1`,
    [dealId, r.ingediend_at],
  );
  return { invoer: invoerUit(r), plan: leesKoperPlan(r.koper_plan), ingediendOp: r.ingediend_at, ingediendDoor: door?.t ?? null, gewijzigdOp: later?.at ?? null, gewijzigdDoor: later?.t ?? null };
}

export interface DealVragenlijst {
  invoer: VragenlijstInvoer;
  /** Ruwe formulierwaarden, om het formulier opnieuw te vullen. */
  velden: Record<string, string>;
  /** Plan van de koper; null voor de verkoper (die ziet het niet). */
  koperPlan: KoperPlan | null;
  koperVelden: Record<string, string>;
  ingediendOp: Date | null;
  bijgewerktOp: Date | null;
  magInvullen: boolean;
  magKoperPlan: boolean;
}

const tekstVelden = (o: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v as string]));

export async function getDealVragenlijst(p: Platform, userId: string, dealId: string): Promise<DealVragenlijst> {
  const { row: deal, toegang } = await dealAccess(p.pool, userId, dealId);
  if (!auditKluisAan(deal.organization_id)) throw new PlatformError('conflict', 'De vragenlijst staat nog niet aan voor dit account.');
  if (!toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
  const r = await vragenlijstRow(p.pool, dealId);
  const verkoper = toegang.rol === 'verkoper';
  return {
    invoer: invoerUit(r),
    velden: tekstVelden(r?.antwoorden ?? {}),
    koperPlan: verkoper ? null : leesKoperPlan(r?.koper_plan ?? {}),
    koperVelden: verkoper ? {} : tekstVelden(r?.koper_plan ?? {}),
    ingediendOp: r?.ingediend_at ?? null,
    bijgewerktOp: r?.bijgewerkt_at ?? null,
    magInvullen: toegang.rol === 'eigenaar' || verkoper,
    magKoperPlan: toegang.rol === 'eigenaar',
  };
}

/**
 * Antwoorden van de verkoper opslaan, en desgewenst indienen. Alleen geldige
 * waarden worden bewaard (zelfde controle als bij het lezen).
 */
export async function saveDealVragenlijst(p: Platform, actor: UserActor, dealId: string, body: Record<string, unknown>, opts: { indienen: boolean }): Promise<void> {
  await withTransaction(p.pool, async (q) => {
    const { row, toegang } = await dealAccess(q, actor.userId, dealId);
    if (!auditKluisAan(row.organization_id)) throw new PlatformError('conflict', 'De vragenlijst staat nog niet aan voor dit account.');
    if (!toegang.ndaGeaccepteerd) throw new PlatformError('geen_toegang', 'Ga eerst akkoord met de geheimhouding.');
    if (toegang.rol !== 'eigenaar' && toegang.rol !== 'verkoper') throw new PlatformError('geen_toegang', 'Alleen de verkoper of de eigenaar van de deal vult de vragenlijst in.');
    // Eerst de deal vergrendelen: indienen door de verkoper en opslaan door de koperskant lopen nooit door elkaar.
    await q.query('SELECT 1 FROM deal WHERE id = $1 FOR UPDATE', [dealId]);
    // Heeft de verkoper ingediend, dan wijzigt de koperskant die antwoorden niet meer (ze staan op naam van de verkoper).
    if (toegang.rol !== 'verkoper') {
      const al = await one(q, `SELECT 1 FROM deal_vragenlijst WHERE deal_id = $1 AND ingediend_at IS NOT NULL AND ingediend_rol = 'verkoper' FOR UPDATE`, [dealId]);
      if (al) throw new PlatformError('geen_toegang', 'De verkoper heeft de vragenlijst ingediend. Alleen de verkoper kan de antwoorden nog wijzigen.');
    }
    const schoon = schoonFormulier(body);
    await q.query(
      `INSERT INTO deal_vragenlijst (deal_id, versie, antwoorden, bijgewerkt_door, ingediend_at, ingediend_door, ingediend_rol)
       VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN $4::uuid END, CASE WHEN $5 THEN $6 END)
       ON CONFLICT (deal_id) DO UPDATE SET versie = EXCLUDED.versie, antwoorden = EXCLUDED.antwoorden, bijgewerkt_door = EXCLUDED.bijgewerkt_door, bijgewerkt_at = now(),
         ingediend_at = CASE WHEN $5 THEN now() ELSE deal_vragenlijst.ingediend_at END,
         ingediend_door = CASE WHEN $5 THEN $4::uuid ELSE deal_vragenlijst.ingediend_door END,
         ingediend_rol = CASE WHEN $5 THEN $6 ELSE deal_vragenlijst.ingediend_rol END`,
      [dealId, VRAGENLIJST_VERSIE, schoon, actor.userId, opts.indienen, toegang.rol],
    );
    await audit(q, actor, { organizationId: row.organization_id, action: opts.indienen ? 'deal.vragenlijst_ingediend' : 'deal.vragenlijst_opgeslagen', subject: dealId, detail: { rol: toegang.rol } });
  });
}

export async function saveDealKoperPlan(p: Platform, actor: UserActor, dealId: string, body: Record<string, unknown>): Promise<void> {
  await withTransaction(p.pool, async (q) => {
    const row = await requireOwner(q, actor.userId, dealId);
    if (!auditKluisAan(row.organization_id)) throw new PlatformError('conflict', 'De vragenlijst staat nog niet aan voor dit account.');
    const plan = leesKoperPlan(body);
    const opslag = Object.fromEntries(
      Object.entries({ ambitie: plan.ambitie, koper_kantoor: plan.kantoor, koper_kernsystemen: plan.kernsystemen }).filter(([, v]) => v !== null),
    );
    await q.query(
      `INSERT INTO deal_vragenlijst (deal_id, versie, koper_plan, bijgewerkt_door) VALUES ($1, $2, $3, $4)
       ON CONFLICT (deal_id) DO UPDATE SET koper_plan = EXCLUDED.koper_plan, bijgewerkt_door = EXCLUDED.bijgewerkt_door, bijgewerkt_at = now()`,
      [dealId, VRAGENLIJST_VERSIE, opslag, actor.userId],
    );
    await audit(q, actor, { organizationId: row.organization_id, action: 'deal.koperplan_opgeslagen', subject: dealId, detail: {} });
  });
}

/** Alleen bekende velden met geldige waarden, als tekst (zoals het formulier ze stuurt). */
function schoonFormulier(body: Record<string, unknown>): Record<string, string> {
  const invoer = leesVragenlijst(body);
  const uit: Record<string, string> = { ...invoer.antwoorden };
  const v = invoer.verkoper;
  if (v.medewerkers !== null) uit.medewerkers = String(v.medewerkers);
  if (v.kantoor) uit.kantoor = v.kantoor;
  if (v.eigenServers !== null) uit.eigen_servers = v.eigenServers ? 'ja' : 'nee';
  invoer.apps.forEach((a, i) => {
    const n = i + 1;
    const zet = (k: string, w: string | number | boolean | null) => {
      if (w !== null) uit[`app_${n}_${k}`] = typeof w === 'boolean' ? (w ? 'ja' : 'nee') : String(w);
    };
    zet('naam', a.naam);
    zet('soort', a.soort);
    zet('kritisch', a.kritisch);
    zet('eigendom', a.eigendom);
    zet('gemaaktdoor', a.gemaaktDoor);
    zet('kenners', a.kenners);
    zet('documentatie', a.documentatie);
    zet('update', a.laatsteUpdate);
    zet('export', a.dataExport);
    zet('overdraagbaar', a.overdraagbaar);
    zet('opzeg', a.opzegMaanden);
  });
  return uit;
}
