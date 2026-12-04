import { ACTIONS } from '@qbicle/score';
import { LOG_PERIODES, type LogPeriode } from './logboek.ts';
import { sorteerLog, zoekLog, type LogSortering } from './logtabel.ts';
import { audit, listAudit, type Actor } from './audit.ts';
import type { Session } from './auth.ts';
import type { Platform } from './context.ts';
import { getChecklist, type ChecklistItem } from './acties.ts';
import { many, one, withTransaction } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { listGeblokkeerd, listInvitations, listMembers, type GeblokkeerdLid, type Invitation } from './members.ts';
import { authorize, isUuid } from './organizations.ts';
import { eisSterkeSessie, MAX_KLANTEN_OP_SCHERM, portaalToegang } from './partnerportaal.ts';
import { partnerportaalAan } from './partnerportaal-vlag.ts';
import { revokePartnerAccess } from './partners.ts';
import { rank, type PartnerAccessLevel, type Role } from './roles.ts';

/**
 * Partneromgeving deel A (Erik 1-12-2026, advies "Partneromgeving: rollen, account en terugkoppeling").
 *
 * - Drie rollen bij de partner: Eigenaar (alles, ook geld en collega's), IT-beheerder (klanten,
 *   acties, pakket met toestemming van de klant; geen geld) en Meekijker (alleen kijken). Technisch
 *   zijn dat de bestaande rollen eigenaar, beheerder en lezer.
 * - Account: bedrijfsgegevens, gebruikers en rollen, overeenkomst en logboek. Alleen de eigenaar.
 * - Te doen: alle open acties van alle klanten, om op te pakken en af te vinken. Afvinken is een
 *   melding; alleen de volgende scan zet een actie op Bevestigd.
 * - De klant bevestigt zijn IT-partner en ziet op zijn overzicht wie zijn IT-partner is.
 */

type UserActor = Actor & { userId: string };
type Sessie = Pick<Session, 'id' | 'user'>;

/** Versie van de partnervoorwaarden die de partner accepteert. Concept tot de jurist akkoord geeft. */
export const PARTNERVOORWAARDEN_VERSIE = 'concept-1';

export const PARTNER_ROL_NAAM: Record<Role, string> = { eigenaar: 'Eigenaar', beheerder: 'IT-beheerder', lezer: 'Meekijker' };

export interface PartnerProfiel {
  kvk: string | null;
  btwNummer: string | null;
  adres: string | null;
  postcode: string | null;
  plaats: string | null;
  website: string | null;
  contactNaam: string | null;
  contactEmail: string | null;
  contactTelefoon: string | null;
  iban: string | null;
  ibanNaam: string | null;
  factuurEmail: string | null;
  voorwaarden: { versie: string; op: Date; door: string | null } | null;
  bijgewerkt: { op: Date; door: string | null } | null;
}

const LEEG: PartnerProfiel = {
  kvk: null,
  btwNummer: null,
  adres: null,
  postcode: null,
  plaats: null,
  website: null,
  contactNaam: null,
  contactEmail: null,
  contactTelefoon: null,
  iban: null,
  ibanNaam: null,
  factuurEmail: null,
  voorwaarden: null,
  bijgewerkt: null,
};

type ProfielRow = {
  kvk: string | null;
  btw_nummer: string | null;
  adres: string | null;
  postcode: string | null;
  plaats: string | null;
  website: string | null;
  contact_naam: string | null;
  contact_email: string | null;
  contact_telefoon: string | null;
  iban: string | null;
  iban_naam: string | null;
  factuur_email: string | null;
  voorwaarden_versie: string | null;
  voorwaarden_at: Date | null;
  voorwaarden_email: string | null;
  updated_at: Date;
  updated_email: string | null;
};

async function laadProfiel(p: Platform, partnerOrgId: string): Promise<PartnerProfiel> {
  const r = await one<ProfielRow>(
    p.pool,
    `SELECT pp.*, vu.email::text AS voorwaarden_email, uu.email::text AS updated_email
       FROM partner_profiel pp
       LEFT JOIN app_user vu ON vu.id = pp.voorwaarden_door
       LEFT JOIN app_user uu ON uu.id = pp.updated_by
      WHERE pp.organization_id = $1`,
    [partnerOrgId],
  );
  if (!r) return { ...LEEG };
  return {
    kvk: r.kvk,
    btwNummer: r.btw_nummer,
    adres: r.adres,
    postcode: r.postcode,
    plaats: r.plaats,
    website: r.website,
    contactNaam: r.contact_naam,
    contactEmail: r.contact_email,
    contactTelefoon: r.contact_telefoon,
    iban: r.iban,
    ibanNaam: r.iban_naam,
    factuurEmail: r.factuur_email,
    voorwaarden: r.voorwaarden_versie && r.voorwaarden_at ? { versie: r.voorwaarden_versie, op: r.voorwaarden_at, door: r.voorwaarden_email } : null,
    bijgewerkt: { op: r.updated_at, door: r.updated_email },
  };
}

/** Portaaltoegang met sterke sessie, en alleen voor de eigenaar van de partner. */
async function eigenaarToegang(p: Platform, session: Sessie, partnerOrgId: string) {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  if (t.rol !== 'eigenaar') throw new PlatformError('geen_toegang', 'Alleen de eigenaar van de partner beheert het account.');
  return t;
}

// Account ---------------------------------------------------------------------------

export interface PartnerGebruiker {
  userId: string;
  email: string;
  naam: string | null;
  rol: Role;
  sinds: Date;
  mfa: boolean;
}

export interface PartnerAccount {
  partner: { id: string; naam: string };
  profiel: PartnerProfiel;
  gebruikers: PartnerGebruiker[];
  uitnodigingen: Invitation[];
  geblokkeerd: GeblokkeerdLid[];
  voorwaardenVersie: string;
  logboek: { at: Date; actie: string; door: string | null; subject: string | null; detail: Record<string, unknown> | null }[];
  klantNamen: Record<string, string>;
}

export async function getPartnerAccount(p: Platform, session: Sessie, partnerOrgId: string): Promise<PartnerAccount> {
  const t = await eigenaarToegang(p, session, partnerOrgId);
  const [profiel, leden, uitnodigingen, geblokkeerd, mfa, log, klanten] = await Promise.all([
    laadProfiel(p, partnerOrgId),
    listMembers(p, session.user.id, partnerOrgId),
    listInvitations(p, session.user.id, partnerOrgId),
    listGeblokkeerd(p, session.user.id, partnerOrgId),
    many<{ user_id: string }>(
      p.pool,
      'SELECT m.user_id FROM membership m JOIN user_mfa f ON f.user_id = m.user_id AND f.confirmed_at IS NOT NULL WHERE m.organization_id = $1',
      [partnerOrgId],
    ),
    // De laatste 200 (het maximum van listAudit); de pagina bladert er per 25 doorheen.
    listAudit(p.pool, partnerOrgId, { limit: 200 }),
    many<{ id: string; name: string }>(
      p.pool,
      'SELECT o.id, o.name FROM partner_access pa JOIN organization o ON o.id = pa.client_org_id WHERE pa.partner_org_id = $1',
      [partnerOrgId],
    ),
  ]);
  const metMfa = new Set(mfa.map((m) => m.user_id));
  return {
    partner: t.partner,
    profiel,
    gebruikers: leden.map((m) => ({ userId: m.userId, email: m.email, naam: m.displayName, rol: m.role, sinds: m.since, mfa: metMfa.has(m.userId) })),
    uitnodigingen,
    geblokkeerd,
    voorwaardenVersie: PARTNERVOORWAARDEN_VERSIE,
    logboek: log.map((a) => ({ at: a.at, actie: a.action, door: a.actor_email, subject: a.subject, detail: (a.detail as Record<string, unknown> | null) ?? null })),
    klantNamen: Object.fromEntries(klanten.map((k) => [k.id, k.name])),
  };
}

export interface PartnerProfielInput {
  kvk?: string | null;
  btwNummer?: string | null;
  adres?: string | null;
  postcode?: string | null;
  plaats?: string | null;
  website?: string | null;
  contactNaam?: string | null;
  contactEmail?: string | null;
  contactTelefoon?: string | null;
  iban?: string | null;
  ibanNaam?: string | null;
  factuurEmail?: string | null;
}

const tekst = (s: string | null | undefined, max: number): string | null => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** IBAN controleren met de mod-97-proef (ISO 13616). Geeft de nette vorm terug, zonder spaties. */
export function normaliseerIban(invoer: string): string | null {
  const iban = invoer.replace(/[\s.-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(iban)) return null;
  const omgezet = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const cijfer of omgezet) rest = (rest * 10 + Number(cijfer)) % 97;
  return rest === 1 ? iban : null;
}

const maskeerIban = (iban: string) => `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`;

/**
 * Bedrijfsgegevens opslaan. Een gewijzigd IBAN gaat per mail naar alle eigenaren van de partner
 * (tegen een overgenomen account dat de uitbetaling omleidt) en komt in het logboek.
 */
export async function slaPartnerProfielOp(p: Platform, actor: UserActor, session: Sessie, partnerOrgId: string, input: PartnerProfielInput): Promise<PartnerProfiel> {
  const t = await eigenaarToegang(p, session, partnerOrgId);
  const kvk = tekst(input.kvk, 20)?.replace(/\s/g, '') ?? null;
  if (kvk && !/^[0-9]{8}$/.test(kvk)) throw new PlatformError('ongeldige_invoer', 'Een KvK-nummer heeft 8 cijfers.');
  const iban = input.iban ? normaliseerIban(input.iban) : null;
  if (input.iban?.trim() && !iban) throw new PlatformError('ongeldige_invoer', 'Dit IBAN klopt niet. Controleer de cijfers.');
  for (const [veld, naam] of [
    [input.contactEmail, 'het e-mailadres van de contactpersoon'],
    [input.factuurEmail, 'het e-mailadres voor facturen'],
  ] as const) {
    const v = tekst(veld, 254);
    if (v && !EMAIL.test(v)) throw new PlatformError('ongeldige_invoer', `Controleer ${naam}.`);
  }
  const telefoon = tekst(input.contactTelefoon, 30);
  if (telefoon && !/^[+0-9 ()-]{6,30}$/.test(telefoon)) throw new PlatformError('ongeldige_invoer', 'Gebruik alleen cijfers, spaties en + in het telefoonnummer.');
  const website = tekst(input.website, 200);
  if (website && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(website)) throw new PlatformError('ongeldige_invoer', 'Vul een websiteadres in, zoals vandijk-it.nl.');

  const vals = {
    kvk,
    btw_nummer: tekst(input.btwNummer, 20)?.replace(/\s/g, '').toUpperCase() ?? null,
    adres: tekst(input.adres, 200),
    postcode: tekst(input.postcode, 10)?.toUpperCase() ?? null,
    plaats: tekst(input.plaats, 100),
    website,
    contact_naam: tekst(input.contactNaam, 120),
    contact_email: tekst(input.contactEmail, 254)?.toLowerCase() ?? null,
    contact_telefoon: telefoon,
    iban,
    iban_naam: tekst(input.ibanNaam, 120),
    factuur_email: tekst(input.factuurEmail, 254)?.toLowerCase() ?? null,
  };
  const ibanGewijzigd = await withTransaction(p.pool, async (q) => {
    const oud = await one<{ iban: string | null }>(q, 'SELECT iban FROM partner_profiel WHERE organization_id = $1 FOR UPDATE', [partnerOrgId]);
    const cols = Object.keys(vals);
    await q.query(
      `INSERT INTO partner_profiel (organization_id, ${cols.join(', ')}, updated_at, updated_by)
       VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}, now(), $${cols.length + 2})
       ON CONFLICT (organization_id) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [partnerOrgId, ...Object.values(vals), actor.userId],
    );
    const gewijzigd = (oud?.iban ?? null) !== iban;
    await audit(q, actor, { organizationId: partnerOrgId, action: 'partner.gegevens_gewijzigd', subject: partnerOrgId, detail: { ibanGewijzigd: gewijzigd } });
    if (gewijzigd) {
      await audit(q, actor, {
        organizationId: partnerOrgId,
        action: 'partner.iban_gewijzigd',
        subject: partnerOrgId,
        detail: { van: oud?.iban ? maskeerIban(oud.iban) : null, naar: iban ? maskeerIban(iban) : null },
      });
    }
    return gewijzigd;
  });
  if (ibanGewijzigd) {
    const eigenaren = await many<{ email: string }>(
      p.pool,
      "SELECT u.email::text AS email FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.organization_id = $1 AND m.role = 'eigenaar'",
      [partnerOrgId],
    );
    for (const e of eigenaren) {
      await p.mailer.send({
        to: e.email,
        subject: `Rekeningnummer voor je commissie gewijzigd (${t.partner.naam})`,
        text:
          `${actor.email ?? 'Een eigenaar'} heeft het rekeningnummer voor de uitbetaling van je Qbicle-commissie gewijzigd` +
          `${iban ? ` naar ${maskeerIban(iban)}` : ''}.\n\n` +
          `Was jij dit niet, of klopt het niet? Neem dan direct contact op met Qbicle via Help. We betalen pas uit na controle.\n\n` +
          `${p.config.appOrigin}/p/${partnerOrgId}/account`,
      });
    }
  }
  return laadProfiel(p, partnerOrgId);
}

/** De eigenaar accepteert de partnervoorwaarden (versie wordt vastgelegd). */
export async function accepteerPartnervoorwaarden(p: Platform, actor: UserActor, session: Sessie, partnerOrgId: string): Promise<PartnerProfiel> {
  await eigenaarToegang(p, session, partnerOrgId);
  await withTransaction(p.pool, async (q) => {
    await q.query(
      `INSERT INTO partner_profiel (organization_id, voorwaarden_versie, voorwaarden_at, voorwaarden_door, updated_by)
       VALUES ($1, $2, now(), $3, $3)
       ON CONFLICT (organization_id) DO UPDATE SET voorwaarden_versie = EXCLUDED.voorwaarden_versie, voorwaarden_at = now(),
         voorwaarden_door = EXCLUDED.voorwaarden_door`,
      [partnerOrgId, PARTNERVOORWAARDEN_VERSIE, actor.userId],
    );
    await audit(q, actor, { organizationId: partnerOrgId, action: 'partner.voorwaarden_geaccepteerd', subject: partnerOrgId, detail: { versie: PARTNERVOORWAARDEN_VERSIE } });
  });
  return laadProfiel(p, partnerOrgId);
}

// Te doen --------------------------------------------------------------------------

export interface TeDoenActie {
  klant: { id: string; naam: string };
  /** Mag deze medewerker bij deze klant oppakken en afvinken? */
  magWerken: boolean;
  actie: Pick<
    ChecklistItem,
    'key' | 'title' | 'why' | 'level' | 'status' | 'statusLabel' | 'nogNietOpgelost' | 'findingCount' | 'assets' | 'updatedAt' | 'updatedBy' | 'updatedVia' | 'doneAt' | 'doneBy' | 'doneVia'
  >;
}

export interface TeDoen {
  partner: { id: string; naam: string };
  rol: Role;
  /** Open en opgepakt (en afgevinkt maar de scan zag het nog): hier ligt het werk. */
  open: TeDoenActie[];
  /** Afgevinkt, wacht op de volgende scan. */
  wachtOpScan: TeDoenActie[];
  /** Klanten waarvan de stand niet zichtbaar is (alleen meekijken of geen toegang meer). */
  zonderStand: number;
}

const ERNST: Record<string, number> = { crit: 0, warn: 1, info: 2, unk: 3, ok: 4 };

/**
 * Alle acties van alle klanten op één lijst, zwaarste eerst. Elke klant wordt opgehaald met de
 * rechten van de ingelogde medewerker zelf (getChecklist doet zijn eigen authorize).
 */
export async function getTeDoen(p: Platform, session: Sessie, partnerOrgId: string): Promise<TeDoen> {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  const links = await many<{ client_org_id: string; name: string; access: PartnerAccessLevel }>(
    p.pool,
    `SELECT pa.client_org_id, co.name, pa.access FROM partner_access pa JOIN organization co ON co.id = pa.client_org_id
      WHERE pa.partner_org_id = $1 AND pa.revoked_at IS NULL AND co.kind = 'klant' ORDER BY co.name LIMIT $2`,
    [partnerOrgId, MAX_KLANTEN_OP_SCHERM],
  );
  const open: TeDoenActie[] = [];
  const wachtOpScan: TeDoenActie[] = [];
  let zonderStand = 0;
  for (const l of links) {
    // Geen live DNS per klant in de lijst van de partner (zie getDashboard).
    const c = await getChecklist(p, session.user.id, l.client_org_id, undefined, { metDmarcKaart: false }).catch(() => null);
    if (!c) {
      zonderStand++;
      continue;
    }
    for (const i of c.items) {
      const regel: TeDoenActie = {
        klant: { id: l.client_org_id, naam: l.name },
        magWerken: c.magBijwerken,
        actie: {
          key: i.key,
          title: i.title,
          why: i.why,
          level: i.level,
          status: i.status,
          statusLabel: i.statusLabel,
          nogNietOpgelost: i.nogNietOpgelost,
          findingCount: i.findingCount,
          assets: i.assets,
          updatedAt: i.updatedAt,
          updatedBy: i.updatedBy,
          updatedVia: i.updatedVia,
          doneAt: i.doneAt,
          doneBy: i.doneBy,
          doneVia: i.doneVia,
        },
      };
      if (i.status === 'open' || i.status === 'bezig' || i.nogNietOpgelost) open.push(regel);
      else if (i.status === 'gedaan') wachtOpScan.push(regel);
    }
  }
  const sorteer = (a: TeDoenActie, b: TeDoenActie) =>
    Number(b.actie.nogNietOpgelost) - Number(a.actie.nogNietOpgelost) ||
    (ERNST[a.actie.level] ?? 9) - (ERNST[b.actie.level] ?? 9) ||
    a.klant.naam.localeCompare(b.klant.naam, 'nl');
  return { partner: t.partner, rol: t.rol, open: open.sort(sorteer), wachtOpScan: wachtOpScan.sort(sorteer), zonderStand };
}

// Klant: je IT-partner -------------------------------------------------------------

export interface JeItPartner {
  partnerOrgId: string;
  naam: string;
  toegang: PartnerAccessLevel;
  abonnement: boolean;
  sinds: Date;
  /** null = de klant heeft nog niet bevestigd dat dit zijn IT-partner is. */
  bevestigdOp: Date | null;
  contact: { naam: string | null; email: string | null; telefoon: string | null; website: string | null };
}

export interface JeItPartners {
  partners: JeItPartner[];
  /** Mag deze gebruiker bevestigen of stoppen (eigenaar van de klant, direct lid)? */
  magBevestigen: boolean;
}

/**
 * De IT-partners van een klant, voor de kaart "Je IT-partner" op het overzicht. Alleen partners
 * met het partnerportaal aan (zonder vlag blijft alles zoals het was).
 */
export async function getJeItPartners(p: Platform, userId: string, klantOrgId: string): Promise<JeItPartners> {
  const access = await authorize(p.pool, userId, klantOrgId, 'org:lezen');
  const rows = await many<{
    partner_org_id: string;
    name: string;
    access: PartnerAccessLevel;
    abonnement_beheren: boolean;
    created_at: Date;
    bevestigd_at: Date | null;
    contact_naam: string | null;
    contact_email: string | null;
    contact_telefoon: string | null;
    website: string | null;
  }>(
    p.pool,
    `SELECT pa.partner_org_id, po.name, pa.access, pa.abonnement_beheren, pa.created_at, pa.bevestigd_at,
            pp.contact_naam, pp.contact_email, pp.contact_telefoon, pp.website
       FROM partner_access pa
       JOIN organization po ON po.id = pa.partner_org_id
       LEFT JOIN partner_profiel pp ON pp.organization_id = pa.partner_org_id
      WHERE pa.client_org_id = $1 AND pa.revoked_at IS NULL
      ORDER BY po.name`,
    [klantOrgId],
  );
  return {
    partners: rows
      .filter((r) => partnerportaalAan(r.partner_org_id))
      .map((r) => ({
        partnerOrgId: r.partner_org_id,
        naam: r.name,
        toegang: r.access,
        abonnement: r.abonnement_beheren,
        sinds: r.created_at,
        bevestigdOp: r.bevestigd_at,
        contact: { naam: r.contact_naam, email: r.contact_email, telefoon: r.contact_telefoon, website: r.website },
      })),
    magBevestigen: access.via === 'lid' && rank(access.role) >= rank('eigenaar'),
  };
}

/**
 * De eigenaar van de klant bevestigt zijn IT-partner ("Ja, dit is onze IT-partner"), of stopt de
 * toegang ("Nee, stop de toegang"). Alleen direct lid en eigenaar: nooit via een partner.
 */
export async function bevestigItPartner(p: Platform, actor: UserActor, klantOrgId: string, partnerOrgId: string, ja: boolean): Promise<void> {
  const access = await authorize(p.pool, actor.userId, klantOrgId, 'partners:beheren');
  if (access.via !== 'lid') throw new PlatformError('geen_toegang', 'Alleen de eigenaar van de klant bevestigt de IT-partner.');
  if (!isUuid(partnerOrgId)) throw notFound('Deze koppeling');
  if (!ja) {
    await revokePartnerAccess(p, actor, klantOrgId, partnerOrgId);
    return;
  }
  await withTransaction(p.pool, async (q) => {
    const r = await q.query(
      `UPDATE partner_access SET bevestigd_at = now(), bevestigd_door = $3
        WHERE client_org_id = $1 AND partner_org_id = $2 AND revoked_at IS NULL AND bevestigd_at IS NULL`,
      [klantOrgId, partnerOrgId, actor.userId],
    );
    if (!r.rowCount) {
      const bestaat = await one(q, 'SELECT 1 FROM partner_access WHERE client_org_id = $1 AND partner_org_id = $2 AND revoked_at IS NULL', [klantOrgId, partnerOrgId]);
      if (!bestaat) throw notFound('Deze koppeling');
      return; // al bevestigd
    }
    const detail = { partner: partnerOrgId, klant: klantOrgId };
    await audit(q, actor, { organizationId: klantOrgId, action: 'partner.bevestigd', subject: partnerOrgId, detail });
    await audit(q, actor, { organizationId: partnerOrgId, action: 'partner.bevestigd', subject: klantOrgId, detail });
  });
}

// ---------------------------------------------------------------------------
// Logboek voor de partner (Erik 1-12-2026, compliance): wie van het partnerteam deed wanneer wat bij
// welke klant. Bron is action_task_log met via_partner_org = deze partner; dat logboek is alleen-
// toevoegen (migratie 0094). Iedere rol mag het zien: er staat geen geld in.

// Zelfde periodes en labels als het logboek van de klant (logboek.ts), standaard 12 maanden.
export const PARTNERLOG_PERIODES = LOG_PERIODES;
export type PartnerLogPeriode = LogPeriode;
export const PARTNERLOG_MAX = 2000;

export interface PartnerLogFilter {
  zoek?: string;
  klant?: string;
  wie?: string;
  soort?: PartnerLogSoort | 'alle';
  periode?: PartnerLogPeriode;
  /** Nieuwste eerst (standaard), oudste eerst, of op klant of wie (daarbinnen nieuwste eerst). */
  sortering?: LogSortering;
  /** Oud: alleen nog voor bestaande links (?volgorde=oud); gebruik sortering. */
  volgorde?: 'nieuw' | 'oud';
}

/** Soort gebeurtenis, om op te filteren. */
export const PARTNERLOG_SOORTEN = ['opgepakt', 'afgevinkt', 'teruggezet', 'uitgesteld', 'bevestigd', 'toegewezen', 'notitie'] as const;
export type PartnerLogSoort = (typeof PARTNERLOG_SOORTEN)[number];
export const PARTNERLOG_SOORT_LABELS: Record<PartnerLogSoort, string> = {
  opgepakt: 'Opgepakt',
  afgevinkt: 'Afgevinkt',
  teruggezet: 'Teruggezet',
  uitgesteld: 'Uitgesteld',
  bevestigd: 'Bevestigd',
  toegewezen: 'Toegewezen',
  notitie: 'Notities',
};
export function isPartnerLogSoort(x: unknown): x is PartnerLogSoort {
  return (PARTNERLOG_SOORTEN as readonly unknown[]).includes(x);
}
function logSoort(kind: string, from: string | null, to: string | null): PartnerLogSoort {
  if (kind === 'notitie') return 'notitie';
  if (kind === 'toewijzing') return 'toegewezen';
  if (to === 'gedaan') return 'afgevinkt';
  if (to === 'genegeerd') return 'uitgesteld';
  if (to === 'bevestigd') return 'bevestigd';
  if (to === 'open' || from === 'gedaan') return 'teruggezet';
  return 'opgepakt';
}
export interface PartnerLogRegel {
  at: Date;
  klant: { id: string; naam: string };
  actie: string;
  wat: string;
  soort: PartnerLogSoort;
  toelichting: string | null;
  wie: string | null;
}
export interface PartnerLogboek {
  partner: { id: string; naam: string };
  rol: Role;
  regels: PartnerLogRegel[];
  /** Aantal regels in de gekozen periode vóór zoeken en filteren op klant/medewerker. */
  totaal: number;
  afgekapt: boolean;
  klanten: { id: string; naam: string }[];
  medewerkers: string[];
}

const LOG_WAT: Record<string, string> = { open: 'Teruggezet naar open', bezig: 'Opgepakt', gedaan: 'Afgevinkt', genegeerd: 'Uitgesteld', bevestigd: 'Bevestigd' };
function logWat(kind: string, from: string | null, to: string | null): string {
  if (kind === 'notitie') return 'Notitie toegevoegd';
  if (kind === 'toewijzing') return 'Toegewezen';
  if (to === 'bezig' && from === 'gedaan') return 'Toch niet gedaan, weer opgepakt';
  if (to === 'open' && from === 'gedaan') return 'Toch niet gedaan, terug naar open';
  return (to && LOG_WAT[to]) ?? 'Bijgewerkt';
}

export function isPartnerLogPeriode(x: unknown): x is PartnerLogPeriode {
  return (PARTNERLOG_PERIODES as readonly number[]).includes(Number(x));
}

export async function getPartnerLogboek(p: Platform, session: Sessie, partnerOrgId: string, f: PartnerLogFilter = {}, now = new Date()): Promise<PartnerLogboek> {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  const periode = f.periode ?? 365;
  const sinds = new Date(now.getTime() - periode * 24 * 3600 * 1000);
  const rows = await many<{ at: Date; org_id: string; org_naam: string; action_key: string; kind: string; from_status: string | null; to_status: string | null; text: string | null; email: string | null }>(
    p.pool,
    `SELECT l.at, l.organization_id AS org_id, o.name AS org_naam, l.action_key, l.kind, l.from_status, l.to_status, l.text, u.email
       FROM action_task_log l JOIN organization o ON o.id = l.organization_id LEFT JOIN app_user u ON u.id = l.actor_user_id
      WHERE l.via_partner_org = $1 AND l.at >= $2
      ORDER BY l.at DESC, l.seq DESC LIMIT $3`,
    [partnerOrgId, sinds, PARTNERLOG_MAX + 1],
  );
  const afgekapt = rows.length > PARTNERLOG_MAX;
  const alle: PartnerLogRegel[] = rows.slice(0, PARTNERLOG_MAX).map((r) => ({
    at: r.at,
    klant: { id: r.org_id, naam: r.org_naam },
    actie: ACTIONS[r.action_key]?.title ?? 'Bevinding laten beoordelen',
    wat: logWat(r.kind, r.from_status, r.to_status),
    soort: logSoort(r.kind, r.from_status, r.to_status),
    toelichting: r.text,
    wie: r.email,
  }));
  const klanten = [...new Map(alle.map((r) => [r.klant.id, r.klant])).values()].sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  const medewerkers = [...new Set(alle.map((r) => r.wie).filter((x): x is string => Boolean(x)))].sort();
  const gekozen = alle.filter((r) => {
    if (f.klant && f.klant !== 'alle' && r.klant.id !== f.klant) return false;
    if (f.wie && f.wie !== 'alle' && r.wie !== f.wie) return false;
    if (f.soort && f.soort !== 'alle' && r.soort !== f.soort) return false;
    return true;
  });
  const gevonden = zoekLog(gekozen, f.zoek, (r) => [r.actie, r.wat, r.toelichting, r.klant.naam, r.wie]);
  const regels = sorteerLog(gevonden, partnerLogSortering(f), { klant: (r) => r.klant.naam, wie: (r) => r.wie });
  return { partner: t.partner, rol: t.rol, regels, totaal: alle.length, afgekapt, klanten, medewerkers };
}

/** Csv voor export (puntkomma's, zoals Excel in Nederland verwacht). Formules worden onschadelijk gemaakt. */
export function partnerLogboekCsv(l: PartnerLogboek): string {
  const cel = (s: string) => {
    const v = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const kop = ['Wanneer', 'Klant', 'Actie', 'Wat', 'Toelichting', 'Wie'];
  const regels = l.regels.map((r) => [r.at.toISOString(), r.klant.naam, r.actie, r.wat, r.toelichting ?? '', r.wie ?? ''].map(cel).join(';'));
  return '﻿' + [kop.join(';'), ...regels].join('\r\n') + '\r\n';
}

/** De gekozen sortering; oude links met ?volgorde=oud blijven werken. */
export function partnerLogSortering(f: PartnerLogFilter): LogSortering {
  return f.sortering ?? (f.volgorde === 'oud' ? 'oud' : 'nieuw');
}

/** Staat er een filter aan (anders dan de standaard)? Zelfde regel als logFilterActief. Sorteren telt niet als filter. */
export function partnerLogFilterActief(f: PartnerLogFilter): boolean {
  return Boolean(
    (f.zoek ?? '').trim() || (f.klant && f.klant !== 'alle') || (f.wie && f.wie !== 'alle') || (f.soort && f.soort !== 'alle') || (f.periode ?? 365) !== 365,
  );
}

/** Querystring voor links en de export; alleen wat afwijkt van de standaard (zoals logFilterQuery). */
export function partnerLogFilterQuery(f: PartnerLogFilter, extra: Record<string, string | number | null> = {}): string {
  const u = new URLSearchParams();
  if ((f.zoek ?? '').trim()) u.set('zoek', f.zoek!.trim());
  if (f.klant && f.klant !== 'alle') u.set('klant', f.klant);
  if (f.wie && f.wie !== 'alle') u.set('wie', f.wie);
  if (f.soort && f.soort !== 'alle') u.set('soort', f.soort);
  if ((f.periode ?? 365) !== 365) u.set('periode', String(f.periode));
  const s = partnerLogSortering(f);
  if (s !== 'nieuw') u.set('sortering', s);
  for (const [k, v] of Object.entries(extra)) {
    if (v === null) u.delete(k);
    else u.set(k, String(v));
  }
  const q = u.toString();
  return q ? `?${q}` : '';
}
