import type pg from 'pg';
import { DomainInputError, isSameOrSubdomain, normalizeDomain } from '@qbicle/scanner';
import { audit, SYSTEM_ACTOR, type Actor } from './audit.ts';
import { basisGrens, meervoudDomein } from './basis.ts';
import type { Platform } from './context.ts';
import { isUniqueViolation, many, one, withTransaction, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { geldendPakket, upgradeKnop } from './pakketfuncties.ts';
import { workerActive } from './scanstatus.ts';
import { hashToken, looksLikeToken, newToken, newVerificationCode } from './tokens.ts';

/**
 * Domeinverificatie: een organisatie moet aantonen dat een domein van haar is
 * voordat Qbicle het vanuit het account scant en details toont.
 *
 * Methode 1, DNS-TXT (aanbevolen):  _qbicle-verificatie.<domein>  TXT  "qbicle-verificatie=<code>"
 *   (op het domein zelf mag ook). De code is per organisatie en domein uniek.
 *   Qbicle controleert het record later opnieuw; is het weg, dan vervalt de verificatie.
 * Methode 2, e-mail: een eenmalige link naar een adres op het domein zelf. We
 *   stellen de vaste beheeradressen voor (admin@, administrator@, webmaster@,
 *   hostmaster@, postmaster@), zoals certificaatautoriteiten dat doen. Een eigen
 *   adres mag ook (Erik, 27-11), maar alleen precies op het domein (niet op een
 *   ander domein of subdomein) en nooit op een openbare maildienst als gmail.com,
 *   waar iedereen een adres kan aanmaken.
 *
 * Verificatie van voorbeeld.nl geldt ook voor subdomeinen (www.voorbeeld.nl).
 */

type UserActor = Actor & { userId: string };

export const TXT_LABEL = '_qbicle-verificatie';
export const TXT_PREFIX = 'qbicle-verificatie=';
export const ADMIN_MAILBOXES = ['admin', 'administrator', 'webmaster', 'hostmaster', 'postmaster'] as const;

/** Maildiensten waar iedereen een adres kan aanmaken: een eigen adres daar bewijst niets. */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.nl', 'hotmail.com', 'hotmail.nl', 'live.com', 'live.nl', 'msn.com',
  'yahoo.com', 'yahoo.nl', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'gmx.com', 'gmx.net', 'gmx.de', 'proton.me',
  'protonmail.com', 'pm.me', 'zoho.com', 'mail.com', 'ziggo.nl', 'kpnmail.nl', 'kpnplanet.nl', 'planet.nl', 'hetnet.nl',
  'xs4all.nl', 'home.nl', 'casema.nl', 'chello.nl', 'telfort.nl', 'tele2.nl', 'online.nl', 'quicknet.nl', 'zeelandnet.nl',
  'upcmail.nl', 'freedom.nl', 'caiway.nl', 'solcon.nl', 'versatel.nl', 'tiscali.nl', 'onsbrabantnet.nl', 'live.be',
  'telenet.be', 'skynet.be', 'proximus.be', 'web.de', 't-online.de', 'yandex.com', 'mail.ru', 'tutanota.com', 'tuta.io',
]);

/**
 * Mag dit adres een bevestigingslink voor dit domein krijgen? Een voorgesteld
 * beheeradres altijd; een eigen adres alleen precies op het domein en niet op
 * een openbare maildienst. Geeft het opgeschoonde adres terug of een melding.
 */
export function checkVerificationAddress(domain: string, address: string): { ok: true; address: string; own: boolean } | { ok: false; message: string } {
  const chosen = address.trim().toLowerCase();
  const at = chosen.lastIndexOf('@');
  const local = at > 0 ? chosen.slice(0, at) : '';
  const host = at > 0 ? chosen.slice(at + 1) : '';
  if (!local || !/^[a-z0-9._%+-]{1,64}$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { ok: false, message: `Vul een geldig e-mailadres in dat eindigt op @${domain}.` };
  }
  if (host !== domain) {
    return { ok: false, message: `Het adres moet eindigen op @${domain}. Zo weten we dat de ontvanger bij dit domein hoort.` };
  }
  const own = !(ADMIN_MAILBOXES as readonly string[]).includes(local);
  if (own && PUBLIC_MAIL_DOMAINS.has(domain)) {
    return { ok: false, message: `${domain} is een openbare maildienst. Daar kan iedereen een adres aanmaken, dus bevestig dit domein via DNS.` };
  }
  return { ok: true, address: chosen, own };
}

export interface Domain {
  id: string;
  organizationId: string;
  name: string;
  verified: boolean;
  verifiedAt: Date | null;
  verificationMethod: 'dns-txt' | 'email' | null;
  createdAt: Date;
  instructions: VerificationInstructions;
  /** Laatste DNS-controle (door de klant of automatisch); null = nog nooit gecontroleerd. */
  lastDnsCheck: { at: Date; result: DnsUitkomst } | null;
  /** Verstuurde bevestigingsmail die nog niet gebruikt is (alleen gevuld door listDomains). */
  pendingEmail?: { address: string; sentAt: Date; expiresAt: Date } | null;
}

export interface VerificationInstructions {
  dns: { type: 'TXT'; name: string; value: string; alternativeName: string };
  emailAddresses: string[];
}

interface DomainRow {
  id: string;
  organization_id: string;
  name: string;
  verified_at: Date | null;
  verification_method: 'dns-txt' | 'email' | null;
  verification_token: string;
  created_at: Date;
  dns_check_at: Date | null;
  dns_check_result: DnsUitkomst | null;
}

const COLS = 'id, organization_id, name, verified_at, verification_method, verification_token, created_at, dns_check_at, dns_check_result';

export function instructionsFor(name: string, code: string): VerificationInstructions {
  return {
    dns: { type: 'TXT', name: `${TXT_LABEL}.${name}`, value: `${TXT_PREFIX}${code}`, alternativeName: name },
    emailAddresses: ADMIN_MAILBOXES.map((m) => `${m}@${name}`),
  };
}

function toDomain(r: DomainRow): Domain {
  return {
    id: r.id,
    organizationId: r.organization_id,
    name: r.name,
    verified: r.verified_at !== null,
    verifiedAt: r.verified_at,
    verificationMethod: r.verification_method,
    createdAt: r.created_at,
    instructions: instructionsFor(r.name, r.verification_token),
    lastDnsCheck: r.dns_check_at && r.dns_check_result ? { at: r.dns_check_at, result: r.dns_check_result } : null,
  };
}

function parseDomain(input: string): string {
  try {
    return normalizeDomain(input);
  } catch (err) {
    if (err instanceof DomainInputError) throw new PlatformError('ongeldige_invoer', err.message);
    throw err;
  }
}

/**
 * "www.voorbeeld.nl" wordt "voorbeeld.nl": klanten bedoelen bijna altijd het
 * hoofddomein, en daar horen de DNS-regel en de beheeradressen bij. De website
 * op www vinden we daarna vanzelf als subdomein.
 */
export function withoutWww(name: string): string {
  return name.startsWith('www.') && name.split('.').length > 2 ? name.slice(4) : name;
}

async function loadDomain(p: Platform, organizationId: string, domainId: string): Promise<DomainRow> {
  if (!isUuid(domainId)) throw notFound('Dit domein');
  const row = await one<DomainRow>(p.pool, `SELECT ${COLS} FROM domain WHERE id = $1 AND organization_id = $2`, [domainId, organizationId]);
  if (!row) throw notFound('Dit domein');
  return row;
}

const AL_BEVESTIGD_ELDERS =
  'Dit domein is al bevestigd door een andere organisatie in Qbicle. Is het van jullie? Neem contact op met support, dan zoeken we het samen uit.';

/**
 * Eén domeinnaam, één plek (Erik, 30-11-2026). Een domein mag niet in een tweede
 * organisatie van dezelfde gebruiker komen (dubbele aanmelding), en niet bij een
 * andere organisatie zodra iemand het bevestigd heeft: niemand claimt zomaar
 * andermans domein. Een nog niet bevestigd domein van een vreemde blokkeert niet,
 * zodat niemand een domein kan "bezetten" zonder het te bewijzen.
 */
/** Het domein staat al ergens anders: in een andere organisatie van jou, of bevestigd bij een ander bedrijf. */
export class DomeinEldersError extends PlatformError {
  constructor(
    readonly soort: 'eigen' | 'bevestigd',
    readonly domein: string,
    message: string,
    readonly eigen?: { organizationId: string; organizationName: string; domainId: string; magVerplaatsen: boolean },
  ) {
    super('conflict', message);
  }
}

/** Waar staat dit domein bij deze gebruiker (andere organisatie dan `organizationId`)? */
export async function vindDomeinBijGebruiker(
  q: Queryable,
  name: string,
  organizationId: string,
  userId: string,
): Promise<{ organizationId: string; organizationName: string; domainId: string; magVerplaatsen: boolean } | undefined> {
  const r = await one<{ org_id: string; org: string; domain_id: string; role: string }>(
    q,
    `SELECT o.id AS org_id, o.name AS org, d.id AS domain_id, m.role FROM domain d JOIN organization o ON o.id = d.organization_id
       JOIN membership m ON m.organization_id = o.id AND m.user_id = $3
      WHERE d.name = $1 AND d.organization_id <> $2
      ORDER BY o.created_at LIMIT 1`,
    [name, organizationId, userId],
  );
  return r ? { organizationId: r.org_id, organizationName: r.org, domainId: r.domain_id, magVerplaatsen: r.role === 'eigenaar' || r.role === 'beheerder' } : undefined;
}

async function assertDomeinVrij(q: Queryable, name: string, organizationId: string, userId: string | null): Promise<void> {
  const eigen = userId ? await vindDomeinBijGebruiker(q, name, organizationId, userId) : undefined;
  if (eigen) {
    throw new DomeinEldersError(
      'eigen',
      name,
      `${name} staat al in je organisatie "${eigen.organizationName}". Een domein kan maar in één organisatie staan.${eigen.magVerplaatsen ? ' Je kunt het naar deze organisatie verplaatsen.' : ''}`,
      eigen,
    );
  }
  const elders = await one(q, 'SELECT 1 FROM domain WHERE name = $1 AND organization_id <> $2 AND verified_at IS NOT NULL LIMIT 1', [name, organizationId]);
  if (elders) throw new DomeinEldersError('bevestigd', name, AL_BEVESTIGD_ELDERS);
}

/**
 * Het verplaatsen zelf, binnen een lopende transactie (ook gebruikt door samenvoegen in
 * orgbeheer.ts). Geeft de ids van de assets die meegingen.
 */
export async function verplaatsDomeinIn(q: Queryable, domainId: string, van: string, naar: string): Promise<string[]> {
  const verplaatst = await many<{ id: string }>(
    q,
    `UPDATE asset a SET organization_id = $2
      WHERE a.domain_id = $1 AND a.organization_id = $3
        AND NOT EXISTS (SELECT 1 FROM asset x WHERE x.organization_id = $2 AND x.type = a.type AND x.value = a.value)
      RETURNING a.id`,
    [domainId, naar, van],
  );
  const ids = verplaatst.map((r) => r.id);
  if (ids.length) {
    await q.query(
      `DELETE FROM asset_identifier i WHERE i.asset_id = ANY($1::uuid[])
         AND EXISTS (SELECT 1 FROM asset_identifier x WHERE x.organization_id = $2 AND x.type = i.type AND x.value = i.value AND x.scope = i.scope)`,
      [ids, naar],
    );
    await q.query('UPDATE asset_identifier SET organization_id = $2 WHERE asset_id = ANY($1::uuid[])', [ids, naar]);
  }
  // Wat niet mee kon (bestond hier al): in de oude organisatie archiveren, los van het domein.
  await q.query(`UPDATE asset SET status = 'verdwenen', domain_id = NULL WHERE domain_id = $1 AND organization_id = $2`, [domainId, van]);
  await q.query('UPDATE domain SET organization_id = $2 WHERE id = $1', [domainId, naar]);
  return ids;
}

/**
 * Verplaatst een domein van een andere organisatie van dezelfde gebruiker naar deze
 * (Erik, 30-11-2026). Je moet het domein in beide organisaties mogen beheren. De
 * bevestiging, scans, assets en bevindingen gaan mee; een asset die in deze
 * organisatie al bestaat, blijft in de oude achter als verdwenen. Beide logboeken
 * krijgen een regel.
 */
export async function moveDomain(p: Platform, actor: UserActor, toOrganizationId: string, domainId: string): Promise<{ domein: string; van: string }> {
  await authorize(p.pool, actor.userId, toOrganizationId, 'domeinen:beheren');
  if (!isUuid(domainId)) throw notFound('Dit domein');
  const bron = await one<{ organization_id: string; name: string; org: string }>(
    p.pool,
    'SELECT d.organization_id, d.name, o.name AS org FROM domain d JOIN organization o ON o.id = d.organization_id WHERE d.id = $1',
    [domainId],
  );
  if (!bron) throw notFound('Dit domein');
  await authorize(p.pool, actor.userId, bron.organization_id, 'domeinen:beheren');
  if (bron.organization_id === toOrganizationId) return { domein: bron.name, van: bron.org };
  try {
    await withTransaction(p.pool, async (q) => {
      await q.query('SELECT 1 FROM domain WHERE id = $1 FOR UPDATE', [domainId]);
      const ids = await verplaatsDomeinIn(q, domainId, bron.organization_id, toOrganizationId);
      await audit(q, actor, { organizationId: bron.organization_id, action: 'domein.verplaatst', subject: domainId, detail: { domein: bron.name, naar: toOrganizationId } });
      await audit(q, actor, { organizationId: toOrganizationId, action: 'domein.verplaatst', subject: domainId, detail: { domein: bron.name, van: bron.organization_id, assets: ids.length } });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new PlatformError('conflict', `${bron.name} staat al in deze organisatie.`);
    throw err;
  }
  return { domein: bron.name, van: bron.org };
}

export async function addDomain(p: Platform, actor: UserActor, organizationId: string, input: { name: string }): Promise<Domain> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const name = withoutWww(parseDomain(input.name));
  await assertDomeinVrij(p.pool, name, organizationId, actor.userId);
  // Gratis basisaccount: een vaste grens (config/abonnementen.json, "basis"). Betaalde pakketten
  // blokkeren niet (extra domein = add-on), dus alleen hier.
  const basis = await basisGrens(p, p.pool, organizationId);
  if (basis) {
    const n = await one<{ n: number }>(p.pool, 'SELECT count(*)::int AS n FROM domain WHERE organization_id = $1', [organizationId]);
    if ((n?.n ?? 0) >= basis.limieten.domeinen) {
      throw new PlatformError('conflict', `In ${basis.naam} zit ${meervoudDomein(basis.limieten.domeinen)}. Kies een pakket om meer domeinen te bewaken.`);
    }
  }
  // Qbicle Start (Erik 1-12-2026): vaste grens, geen extra domeinen bij te kopen. Eén zin, één knop.
  const g = await geldendPakket(p, p.pool, organizationId);
  if (g.soort === 'pakket' && !g.plan.extraDomeinen) {
    const n = await one<{ n: number }>(p.pool, 'SELECT count(*)::int AS n FROM domain WHERE organization_id = $1', [organizationId]);
    if ((n?.n ?? 0) >= g.plan.limieten.domeinen) {
      const naar = [...p.catalog.plans]
        .filter((x) => x.maandprijsCenten.jaar > g.plan.maandprijsCenten.jaar && (x.extraDomeinen || x.limieten.domeinen > g.plan.limieten.domeinen))
        .sort((a, b) => a.maandprijsCenten.jaar - b.maandprijsCenten.jaar)[0];
      throw new PlatformError(
        'niet_in_pakket',
        `In ${g.plan.naam} zit ${meervoudDomein(g.plan.limieten.domeinen)}${naar ? `; in ${naar.naam} bewaak je er ${naar.limieten.domeinen} en kun je er meer bijnemen` : ''}.`,
        naar ? upgradeKnop(organizationId, naar) : undefined,
      );
    }
  }
  await hit(p.pool, LIMITS.domeinPerOrg, organizationId);
  try {
    const row = await one<DomainRow>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verification_token, added_by) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
      [organizationId, name, newVerificationCode(), actor.userId],
    );
    await audit(p.pool, actor, { organizationId, action: 'domein.toegevoegd', subject: row!.id, detail: { domein: name } });
    return toDomain(row!);
  } catch (err) {
    if (isUniqueViolation(err)) throw new PlatformError('conflict', 'Dit domein staat al in je organisatie.');
    throw err;
  }
}

export async function listDomains(p: Platform, userId: string, organizationId: string): Promise<Domain[]> {
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const rows = await many<DomainRow>(p.pool, `SELECT ${COLS} FROM domain WHERE organization_id = $1 ORDER BY name`, [organizationId]);
  // Laatste openstaande bevestigingsmail per domein: zo ziet de klant dat er een link onderweg is.
  const mails = await many<{ domain_id: string; address: string; created_at: Date; expires_at: Date }>(
    p.pool,
    `SELECT DISTINCT ON (c.domain_id) c.domain_id, c.address, c.created_at, c.expires_at
       FROM domain_email_challenge c JOIN domain d ON d.id = c.domain_id
      WHERE d.organization_id = $1 AND c.used_at IS NULL AND c.expires_at > now()
      ORDER BY c.domain_id, c.created_at DESC`,
    [organizationId],
  );
  const perDomain = new Map(mails.map((m) => [m.domain_id, { address: m.address, sentAt: m.created_at, expiresAt: m.expires_at }]));
  return rows.map((r) => ({ ...toDomain(r), pendingEmail: perDomain.get(r.id) ?? null }));
}

export async function getDomain(p: Platform, userId: string, organizationId: string, domainId: string): Promise<Domain> {
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  return toDomain(await loadDomain(p, organizationId, domainId));
}

/** Wat er gebeurt als je dit domein verwijdert of hernoemt: voor de waarschuwing vooraf. */
export interface DomainImpact {
  domain: Domain;
  /** Actieve assets die bij dit domein horen (worden gearchiveerd). */
  assets: number;
  /** Open bevindingen op die assets (tellen daarna niet meer mee). */
  openFindings: number;
  /** Scans van dit domein (worden bij verwijderen gewist). */
  scans: number;
  lastScanAt: Date | null;
}

export async function domainImpact(p: Platform, userId: string, organizationId: string, domainId: string): Promise<DomainImpact> {
  await authorize(p.pool, userId, organizationId, 'domeinen:lezen');
  const row = await loadDomain(p, organizationId, domainId);
  const r = (await one<{ assets: number; open: number; scans: number; last: Date | null }>(
    p.pool,
    `SELECT (SELECT count(*)::int FROM asset WHERE domain_id = $1 AND status = 'actief') AS assets,
            (SELECT count(*)::int FROM finding f JOIN asset a ON a.id = f.asset_id
              WHERE a.domain_id = $1 AND a.status = 'actief' AND f.resolved_at IS NULL AND f.accepted_at IS NULL) AS open,
            (SELECT count(*)::int FROM scan WHERE domain_id = $1) AS scans,
            (SELECT max(finished_at) FROM scan WHERE domain_id = $1 AND status = 'klaar') AS last`,
    [row.id],
  ))!;
  return { domain: toDomain(row), assets: r.assets, openFindings: r.open, scans: r.scans, lastScanAt: r.last };
}

/** Assets van dit domein archiveren: ze blijven in de geschiedenis, maar tellen niet meer mee. */
async function archiveAssets(q: pg.PoolClient, domainId: string): Promise<number> {
  const r = await q.query(`UPDATE asset SET status = 'verdwenen' WHERE domain_id = $1 AND status = 'actief'`, [domainId]);
  return r.rowCount ?? 0;
}

/**
 * Domein verwijderen (alleen eigenaar en beheerder). Als bewuste tweede stap
 * moet de naam van het domein worden ingetypt. Scans van het domein worden
 * gewist, assets gearchiveerd (ze verdwijnen uit het overzicht), en het
 * domein wordt niet meer gescand. Het logboek houdt bij wie het deed.
 */
export async function removeDomain(p: Platform, actor: UserActor, organizationId: string, domainId: string, input: { bevestiging: string }): Promise<{ gearchiveerd: number }> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const row = await loadDomain(p, organizationId, domainId);
  // Hoofdletters, spaties en een punt aan het eind maken niet uit (zelfde regel als in de browser).
  const typed = String(input.bevestiging ?? '').replace(/\s+/g, '').toLowerCase().replace(/\.$/, '');
  if (typed !== row.name) {
    throw new PlatformError('ongeldige_invoer', `Dit klopt nog niet. Typ de volledige naam: ${row.name}`);
  }
  return withTransaction(p.pool, async (q) => {
    const gearchiveerd = await archiveAssets(q, row.id);
    const scans = await q.query('DELETE FROM scan WHERE domain_id = $1', [row.id]);
    await q.query('DELETE FROM domain WHERE id = $1', [row.id]);
    await audit(q, actor, {
      organizationId,
      action: 'domein.verwijderd',
      subject: row.id,
      detail: { domein: row.name, bevestigd: Boolean(row.verified_at), assets_gearchiveerd: gearchiveerd, scans_gewist: scans.rowCount ?? 0 },
    });
    return { gearchiveerd };
  });
}

/**
 * Naam van een domein aanpassen (bijv. een tikfout). Het is daarna een ander
 * domein: de bevestiging vervalt, er komt een nieuwe code, openstaande
 * bevestigingsmails werken niet meer en de assets van de oude naam worden
 * gearchiveerd. De scangeschiedenis blijft bewaard.
 */
export async function renameDomain(p: Platform, actor: UserActor, organizationId: string, domainId: string, input: { name: string }): Promise<Domain> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const row = await loadDomain(p, organizationId, domainId);
  const name = withoutWww(parseDomain(input.name));
  if (name === row.name) return toDomain(row);
  await assertDomeinVrij(p.pool, name, organizationId, actor.userId);
  try {
    return await withTransaction(p.pool, async (q) => {
      const gearchiveerd = await archiveAssets(q, row.id);
      await q.query('DELETE FROM domain_email_challenge WHERE domain_id = $1 AND used_at IS NULL', [row.id]);
      const updated = await one<DomainRow>(
        q,
        `UPDATE domain SET name = $2, verified_at = NULL, verification_method = NULL, verified_by = NULL, verification_checked_at = NULL, verification_token = $3, dns_check_at = NULL, dns_check_result = NULL
          WHERE id = $1 RETURNING ${COLS}`,
        [row.id, name, newVerificationCode()],
      );
      await audit(q, actor, {
        organizationId,
        action: 'domein.gewijzigd',
        subject: row.id,
        detail: { van: row.name, naar: name, was_bevestigd: Boolean(row.verified_at), assets_gearchiveerd: gearchiveerd },
      });
      return toDomain(updated!);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new PlatformError('conflict', 'Dit domein staat al in je organisatie.');
    throw err;
  }
}

/** Uitkomst van één DNS-controle van de verificatieregel. */
export type DnsUitkomst = 'gevonden' | 'niet_gevonden' | 'andere_code' | 'fout';

/** Hoe vaak de worker een nog niet bevestigd domein vanzelf controleert (eerste 14 dagen; daarna dagelijks). */
export const AUTO_DNS_CHECK_MINUTES = 10;
const AUTO_DNS_CHECK_DAYS = 14;

/**
 * Zoekt de verificatieregel. Kijkt op _qbicle-verificatie.<domein>, op het domein zelf, en
 * op de "dubbele" naam _qbicle-verificatie.<domein>.<domein>: die ontstaat als je de
 * volledige naam invult bij een provider die het domein er zelf achter zet. Ook die naam
 * staat in de zone van het domein, dus bewijst hij evengoed dat je het domein beheert.
 * Aanhalingstekens rond de waarde (sommige beheerpanelen tonen of bewaren die) tellen niet mee.
 */
export async function checkTxtRecord(p: Pick<Platform, 'dns'>, name: string, code: string): Promise<{ uitkomst: DnsUitkomst; host?: string }> {
  const expected = `${TXT_PREFIX}${code}`;
  const primary = `${TXT_LABEL}.${name}`;
  let andereCode = false;
  let primaryFailed = false;
  for (const host of [primary, name, `${primary}.${name}`]) {
    let records: string[];
    try {
      records = await p.dns.resolveTxt(host, name);
    } catch {
      if (host === primary) primaryFailed = true;
      continue; // DNS-fout telt nooit als geslaagd
    }
    for (const r of records) {
      const clean = r.trim().replace(/^"+|"+$/g, '').trim();
      if (clean === expected) return { uitkomst: 'gevonden', host };
      if (clean.startsWith(TXT_PREFIX)) andereCode = true;
    }
  }
  if (andereCode) return { uitkomst: 'andere_code' };
  return { uitkomst: primaryFailed ? 'fout' : 'niet_gevonden' };
}

/** Staat het juiste TXT-record er? */
export async function txtRecordPresent(p: Pick<Platform, 'dns'>, name: string, code: string): Promise<boolean> {
  return (await checkTxtRecord(p, name, code)).uitkomst === 'gevonden';
}

/**
 * Wat de klant direct na een controle ziet: altijd een uitkomst met tijdstip, nooit stilte.
 * stand ok = gelukt, nog_niet = gecontroleerd maar (nog) niet gevonden, fout = controle lukte niet.
 */
export interface Controle {
  stand: 'ok' | 'nog_niet' | 'fout';
  titel: string;
  tekst: string;
  gecontroleerdOp: string;
}

/** Tekst bij een DNS-uitkomst; ook gebruikt op de domeinenpagina voor de laatste (automatische) controle. */
export function dnsControleTekst(uitkomst: DnsUitkomst, opts: { autoActief: boolean; host?: string; domein: string }): Omit<Controle, 'gecontroleerdOp'> {
  const verder = opts.autoActief
    ? `We blijven automatisch controleren, elke ${AUTO_DNS_CHECK_MINUTES} minuten. Je krijgt het hier te zien zodra hij er is.`
    : 'Probeer het over een tijdje opnieuw.';
  switch (uitkomst) {
    case 'gevonden':
      return {
        stand: 'ok',
        titel: 'Gevonden. Het domein is bevestigd.',
        tekst:
          opts.host && opts.host !== `${TXT_LABEL}.${opts.domein}` && opts.host !== opts.domein
            ? `De regel staat op ${opts.host}: je provider zette de domeinnaam er zelf achter. Dat is goed zo, laat hem staan.`
            : 'Laat de TXT-regel staan: we controleren af en toe of hij er nog is.',
      };
    case 'andere_code':
      return {
        stand: 'nog_niet',
        titel: 'Wel een Qbicle-regel gevonden, maar met een andere code.',
        tekst: 'Kopieer de waarde hierboven opnieuw en vervang de oude regel. ' + verder,
      };
    case 'fout':
      return {
        stand: 'fout',
        titel: `We konden de DNS van ${opts.domein} nu niet opvragen.`,
        tekst: 'Dat ligt meestal aan een tijdelijke storing bij de domeinbeheerder. ' + verder,
      };
    default:
      return {
        stand: 'nog_niet',
        titel: 'Nog niet gevonden.',
        tekst: 'Een nieuwe DNS-regel is soms pas na een uur zichtbaar. ' + verder,
      };
  }
}

async function recordDnsCheck(p: Pick<Platform, 'pool'>, domainId: string, uitkomst: DnsUitkomst): Promise<Date> {
  const r = await one<{ at: Date }>(
    p.pool,
    'UPDATE domain SET dns_check_at = now(), dns_check_result = $2 WHERE id = $1 RETURNING dns_check_at AS at',
    [domainId, uitkomst],
  );
  return r?.at ?? new Date();
}

export async function verifyDomainByDns(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  domainId: string,
): Promise<{ verified: boolean; domain: Domain; message: string; controle: Controle }> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const row = await loadDomain(p, organizationId, domainId);
  await hit(p.pool, LIMITS.dnsCheckPerDomein, row.id);

  const check = await checkTxtRecord(p, row.name, row.verification_token);
  const at = await recordDnsCheck(p, row.id, check.uitkomst);
  const autoActief = !row.verified_at && (await workerActive(p));
  const tekst = dnsControleTekst(check.uitkomst, { autoActief, domein: row.name, ...(check.host ? { host: check.host } : {}) });
  const controle: Controle = { ...tekst, gecontroleerdOp: at.toISOString() };
  if (check.uitkomst !== 'gevonden') {
    await audit(p.pool, actor, { organizationId, action: 'domein.verificatie_mislukt', subject: row.id, detail: { methode: 'dns-txt', uitkomst: check.uitkomst } });
    const fresh = await loadDomain(p, organizationId, domainId);
    return { verified: fresh.verified_at !== null, domain: toDomain(fresh), message: `${tekst.titel} ${tekst.tekst}`, controle };
  }
  if (!row.verified_at) await assertDomeinVrij(p.pool, row.name, organizationId, null);
  const updated = await one<DomainRow>(
    p.pool,
    // TXT-record gevonden: altijd 'dns-txt', ook als het domein eerder via mail bevestigd was. Dat is het
    // sterkere bewijs (nodig voor de datalekcheck en poortscans) en wordt daarna dagelijks gecontroleerd.
    `UPDATE domain SET verified_at = COALESCE(verified_at, now()), verification_method = 'dns-txt',
            verified_by = COALESCE(verified_by, $2), verification_checked_at = now()
      WHERE id = $1 RETURNING ${COLS}`,
    [row.id, actor.userId],
  );
  if (!row.verified_at) {
    await audit(p.pool, actor, { organizationId, action: 'domein.geverifieerd', subject: row.id, detail: { methode: 'dns-txt', domein: row.name } });
  }
  return { verified: true, domain: toDomain(updated!), message: 'Het domein is geverifieerd.', controle };
}

/**
 * Automatische controle door de worker: nog niet bevestigde domeinen de eerste 14 dagen
 * elke 10 minuten, daarna één keer per dag. Zo hoeft de klant niet steeds op de knop te
 * drukken, en ziet hij op de domeinenpagina wanneer we het laatst gekeken hebben.
 */
export async function checkPendingDomains(p: Pick<Platform, 'pool' | 'dns'>): Promise<{ checked: number; verified: number }> {
  const rows = await many<DomainRow>(
    p.pool,
    `SELECT ${COLS} FROM domain
      WHERE verified_at IS NULL
        AND (dns_check_at IS NULL
             OR (created_at > now() - make_interval(days => $1) AND dns_check_at < now() - make_interval(mins => $2))
             OR dns_check_at < now() - interval '1 day')
      ORDER BY dns_check_at NULLS FIRST
      LIMIT 200`,
    [AUTO_DNS_CHECK_DAYS, AUTO_DNS_CHECK_MINUTES],
  );
  let verified = 0;
  for (const r of rows) {
    const check = await checkTxtRecord(p, r.name, r.verification_token);
    await recordDnsCheck(p, r.id, check.uitkomst);
    if (check.uitkomst !== 'gevonden') continue;
    // Al bevestigd door een andere organisatie: niet automatisch overnemen (de klant ziet de melding bij de knop).
    const res = await p.pool.query(
      `UPDATE domain SET verified_at = now(), verification_method = 'dns-txt', verification_checked_at = now()
        WHERE id = $1 AND verified_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM domain o WHERE o.name = domain.name AND o.id <> domain.id AND o.verified_at IS NOT NULL)`,
      [r.id],
    ).catch((err) => {
      if (isUniqueViolation(err)) return { rowCount: 0 };
      throw err;
    });
    if (res.rowCount) {
      verified++;
      await audit(p.pool, SYSTEM_ACTOR, {
        organizationId: r.organization_id,
        action: 'domein.geverifieerd',
        subject: r.id,
        detail: { methode: 'dns-txt', domein: r.name, automatisch: true },
      });
    }
  }
  return { checked: rows.length, verified };
}

export async function startEmailVerification(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  domainId: string,
  address: string,
): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const row = await loadDomain(p, organizationId, domainId);
  const check = checkVerificationAddress(row.name, address);
  if (!check.ok) throw new PlatformError('ongeldige_invoer', check.message);
  const chosen = check.address;
  await hit(p.pool, LIMITS.verificatiemailPerDomein, row.id);
  const { token, hash } = newToken('domeinmail');
  await p.pool.query(
    `INSERT INTO domain_email_challenge (domain_id, address, token_hash, created_by, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))`,
    [row.id, chosen, hash, actor.userId, p.config.domainMailHours],
  );
  await audit(p.pool, actor, { organizationId, action: 'domein.verificatiemail_verstuurd', subject: row.id, detail: { adres: chosen, eigen_adres: check.own } });
  await p.mailer.send({
    to: chosen,
    subject: `Bevestig dat ${row.name} bij jullie hoort`,
    text:
      `${actor.email ?? 'Iemand'} wil ${row.name} toevoegen aan Qbicle, zodat de beveiliging van dit domein bewaakt kan worden.\n\n` +
      `Klopt dat? Bevestig het via deze link (${p.config.domainMailHours} uur geldig):\n` +
      `${p.config.appOrigin}/domein-bevestigen#token=${token}\n\n` +
      `Ken je dit verzoek niet? Doe dan niets. Zonder bevestiging gebeurt er niets met het domein.`,
  });
}

/**
 * De link uit de verificatiemail. Hiervoor is geen account nodig: wie de
 * mailbox van het beheeradres leest, bevestigt namens het domein.
 */
export async function confirmEmailVerification(p: Platform, token: string, actor: Actor): Promise<{ domain: string }> {
  const invalid = new PlatformError('verlopen', 'Deze bevestigingslink is verlopen of al gebruikt.');
  if (!looksLikeToken('domeinmail', token)) throw invalid;
  return withTransaction(p.pool, async (q) => {
    const ch = await one<{ domain_id: string; address: string; created_by: string | null }>(
      q,
      `UPDATE domain_email_challenge SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING domain_id, address::text, created_by`,
      [hashToken(token)],
    );
    if (!ch) throw invalid;
    const doel = await one<{ name: string; organization_id: string; verified_at: Date | null }>(q, 'SELECT name, organization_id, verified_at FROM domain WHERE id = $1', [ch.domain_id]);
    if (doel && !doel.verified_at) await assertDomeinVrij(q, doel.name, doel.organization_id, null);
    const d = await one<{ name: string; organization_id: string; verified_at: Date | null }>(
      q,
      `UPDATE domain SET verified_at = COALESCE(verified_at, now()), verification_method = COALESCE(verification_method, 'email'),
              verified_by = COALESCE(verified_by, $2),
              -- Een mail ververst nooit DNS-bewijs: bij dns-txt telt alleen de TXT-controle (datalekcheck, Search Console).
              verification_checked_at = CASE WHEN verification_method = 'dns-txt' THEN verification_checked_at ELSE now() END
        WHERE id = $1 RETURNING name, organization_id, verified_at`,
      [ch.domain_id, ch.created_by],
    );
    if (!d) throw invalid;
    await audit(q, actor, {
      organizationId: d.organization_id,
      action: 'domein.geverifieerd',
      subject: ch.domain_id,
      detail: { methode: 'email', adres: ch.address, domein: d.name },
    });
    return { domain: d.name };
  });
}

/**
 * Hercontrole door de worker (bijv. dagelijks). Een DNS-verificatie waarvan het
 * record al `dnsReverifyDays` niet meer gevonden is, vervalt. E-mailverificatie
 * vervalt na een jaar (moet dan opnieuw).
 */
export async function reverifyDomains(p: Pick<Platform, 'pool' | 'dns' | 'config'>): Promise<{ checked: number; lapsed: number }> {
  const rows = await many<DomainRow & { verification_checked_at: Date | null }>(
    p.pool,
    `SELECT ${COLS}, verification_checked_at FROM domain
      WHERE verified_at IS NOT NULL AND verification_method = 'dns-txt'
        AND (verification_checked_at IS NULL OR verification_checked_at < now() - interval '1 day')
      LIMIT 500`,
  );
  let lapsed = 0;
  for (const r of rows) {
    if (await txtRecordPresent(p, r.name, r.verification_token)) {
      await p.pool.query('UPDATE domain SET verification_checked_at = now() WHERE id = $1', [r.id]);
      continue;
    }
    const res = await p.pool.query(
      `UPDATE domain SET verified_at = NULL, verification_method = NULL, verified_by = NULL
        WHERE id = $1 AND COALESCE(verification_checked_at, verified_at) < now() - make_interval(days => $2)`,
      [r.id, p.config.dnsReverifyDays],
    );
    if (res.rowCount) {
      lapsed++;
      await audit(p.pool, SYSTEM_ACTOR, { organizationId: r.organization_id, action: 'domein.verificatie_vervallen', subject: r.id, detail: { domein: r.name } });
    }
  }
  // Via mail bevestigd, maar staat het TXT-record er inmiddels ook? Dan opwaarderen naar 'dns-txt' (eens per dag kijken).
  const viaMail = await many<DomainRow>(
    p.pool,
    `SELECT ${COLS} FROM domain
      WHERE verified_at IS NOT NULL AND verification_method = 'email'
        AND (dns_check_at IS NULL OR dns_check_at < now() - interval '1 day')
      ORDER BY dns_check_at NULLS FIRST LIMIT 200`,
  );
  for (const r of viaMail) {
    const check = await checkTxtRecord(p, r.name, r.verification_token);
    await recordDnsCheck(p, r.id, check.uitkomst);
    if (check.uitkomst !== 'gevonden') continue;
    const res = await p.pool.query(
      `UPDATE domain SET verification_method = 'dns-txt', verification_checked_at = now() WHERE id = $1 AND verification_method = 'email'`,
      [r.id],
    );
    if (res.rowCount) {
      await audit(p.pool, SYSTEM_ACTOR, { organizationId: r.organization_id, action: 'domein.geverifieerd', subject: r.id, detail: { methode: 'dns-txt', domein: r.name, automatisch: true, opgewaardeerd: true } });
    }
  }
  const mail = await many<{ id: string; organization_id: string; name: string }>(
    p.pool,
    `UPDATE domain SET verified_at = NULL, verification_method = NULL, verified_by = NULL
      WHERE verification_method = 'email' AND verified_at < now() - interval '365 days'
      RETURNING id, organization_id, name`,
  );
  for (const m of mail) {
    lapsed++;
    await audit(p.pool, SYSTEM_ACTOR, { organizationId: m.organization_id, action: 'domein.verificatie_vervallen', subject: m.id, detail: { domein: m.name } });
  }
  return { checked: rows.length + mail.length, lapsed };
}

/** Is `host` (bijv. www.voorbeeld.nl) gedekt door een geverifieerd domein van deze organisatie? */
export async function isHostVerifiedFor(p: Platform, organizationId: string, host: string): Promise<boolean> {
  const rows = await many<{ name: string }>(
    p.pool,
    'SELECT name FROM domain WHERE organization_id = $1 AND verified_at IS NOT NULL',
    [organizationId],
  );
  return rows.some((r) => isSameOrSubdomain(host, r.name));
}
