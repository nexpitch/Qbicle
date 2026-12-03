import { createHash, randomBytes } from 'node:crypto';
import { audit, type Actor } from './audit.ts';
import { CONTACT_LABELS, type ContactKind } from './contacts.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { geldendPakket } from './pakketfuncties.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { can } from './roles.ts';
import { BEREIKBAAR_MINUTEN } from './bewaking-ritme.ts';
import { BUSINESS_MINUTEN, websiteMail, websiteMeldingAan } from './websitemelding-regels.ts';

/**
 * Instellingen voor "Mail als je website plat ligt of traag is" (vlag QBICLE_WEBSITE_MELDING).
 * Regels en teksten: websitemelding-regels.ts. Het meten zelf: packages/worker/src/bereikbaarheid.ts.
 *
 * - Twee schakelaars per organisatie: plat en traag (standaard aan).
 * - Ontvangers: vinkjes bij gebruikers en contactpersonen. Nog niets gekozen = eigenaren en beheerders.
 * - Een contactpersoon (vaak buiten het bedrijf: webbouwer, hosting) krijgt eerst één mail om te
 *   bevestigen. Zonder klik sturen we niets. Onder elke melding staat een afmeldlink. Wie zich afmeldde,
 *   krijgt geen nieuwe bevestigingsmail, tenzij het e-mailadres van het contact verandert.
 * - Per website uit te zetten (bijv. een testsite).
 */

/** Zo lang werkt de bevestigingslink voor een contactpersoon. */
export const CONTACT_BEVESTIG_DAGEN = 7;
/** Hooguit zoveel ontvangers per mail. */
export const MAX_ONTVANGERS = 10;

const tokenHash = (token: string) => createHash('sha256').update('qbicle-websitemelding:' + token, 'utf8').digest();
const nieuweCode = () => randomBytes(24).toString('base64url');
const CODE = /^[A-Za-z0-9_-]{20,64}$/;

export type OntvangerStatus = 'ok' | 'wacht_op_bevestiging' | 'afgemeld' | 'geen_mail' | 'meldingen_uit' | 'nog_niet_gevraagd';

export interface OntvangerKeuze {
  /** "u:<user-id>" of "c:<contact-id>". */
  sleutel: string;
  naam: string;
  /** "Eigenaar", "Beheerder", "Lezer", of de soort contactpersoon. */
  wat: string;
  extern: boolean;
  gekozen: boolean;
  status: OntvangerStatus;
  /** Alleen bij contactpersonen: het adres (de klant gaf het zelf op). */
  email: string | null;
}

export interface WebsiteKeuze {
  assetId: string;
  host: string;
  bewaakt: boolean;
}

export interface WebsiteStoringRij {
  id: string;
  host: string;
  soort: 'plat' | 'traag';
  begon: Date;
  hersteld: Date | null;
  haperingen: number;
}

export interface WebsiteMeldingInfo {
  plat: boolean;
  traag: boolean;
  ontvangersGekozen: boolean;
  ontvangers: OntvangerKeuze[];
  websites: WebsiteKeuze[];
  storingen: WebsiteStoringRij[];
  /** Elke zoveel minuten meten we (Business 1, anders 5). */
  minuten: number;
  magWijzigen: boolean;
}

const ROL_NAAM: Record<string, string> = { eigenaar: 'Eigenaar', beheerder: 'Beheerder', lezer: 'Lezer' };
const hostVan = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Elke zoveel minuten meten voor deze organisatie: Business elke minuut, de rest elke 5 minuten. */
export async function meetMinutenVoor(p: Pick<Platform, 'catalog'>, q: Queryable, organizationId: string): Promise<number> {
  const g = await geldendPakket(p, q, organizationId);
  return g.soort === 'pakket' && g.plan.id === 'business' ? BUSINESS_MINUTEN : BEREIKBAAR_MINUTEN;
}

function eisVlag(organizationId: string): void {
  if (!websiteMeldingAan(organizationId)) throw new PlatformError('conflict', 'Mail bij een websitestoring komt binnenkort beschikbaar.');
}

export async function getWebsiteMelding(p: Platform, userId: string, organizationId: string): Promise<WebsiteMeldingInfo> {
  const access = await authorize(p.pool, userId, organizationId, 'org:lezen');
  eisVlag(organizationId);
  const inst = await one<{ plat_aan: boolean; traag_aan: boolean; ontvangers_gekozen: boolean }>(
    p.pool,
    'SELECT plat_aan, traag_aan, ontvangers_gekozen FROM website_melding WHERE organization_id = $1',
    [organizationId],
  );
  const gekozen = inst?.ontvangers_gekozen ?? false;
  const leden = await many<{ id: string; naam: string; role: string; meldingen_mail: boolean; gekozen: boolean }>(
    p.pool,
    `SELECT u.id, coalesce(NULLIF(trim(u.display_name), ''), u.email::text) AS naam, m.role, u.meldingen_mail,
            EXISTS (SELECT 1 FROM website_melding_ontvanger o WHERE o.organization_id = m.organization_id AND o.user_id = u.id) AS gekozen
       FROM membership m JOIN app_user u ON u.id = m.user_id
      WHERE m.organization_id = $1
      ORDER BY array_position(ARRAY['eigenaar','beheerder','lezer'], m.role::text), naam`,
    [organizationId],
  );
  const contacten = await many<{
    id: string; kind: ContactKind; name: string; email: string | null; bevestigd: boolean; afgemeld: boolean; gevraagd: boolean; gekozen: boolean;
  }>(
    p.pool,
    `SELECT c.id, c.kind, c.name, c.email::text, c.meldingen_bevestigd_at IS NOT NULL AS bevestigd, c.meldingen_afgemeld_at IS NOT NULL AS afgemeld,
            (c.meldingen_token_hash IS NOT NULL AND c.meldingen_token_verloopt > now()) AS gevraagd,
            EXISTS (SELECT 1 FROM website_melding_ontvanger o WHERE o.organization_id = c.organization_id AND o.contact_id = c.id) AS gekozen
       FROM org_contact c WHERE c.organization_id = $1
      ORDER BY array_position(ARRAY['algemeen','financieel','technisch','security'], c.kind)`,
    [organizationId],
  );
  const ontvangers: OntvangerKeuze[] = [
    ...leden.map((l) => ({
      sleutel: `u:${l.id}`,
      naam: l.naam,
      wat: ROL_NAAM[l.role] ?? l.role,
      extern: false,
      gekozen: gekozen ? l.gekozen : l.role === 'eigenaar' || l.role === 'beheerder',
      status: (l.meldingen_mail ? 'ok' : 'meldingen_uit') as OntvangerStatus,
      email: null,
    })),
    ...contacten.map((c) => ({
      sleutel: `c:${c.id}`,
      naam: c.name,
      wat: CONTACT_LABELS[c.kind]?.titel ?? 'Contactpersoon',
      extern: true,
      gekozen: c.gekozen,
      status: (!c.email ? 'geen_mail' : c.afgemeld ? 'afgemeld' : c.bevestigd ? 'ok' : c.gevraagd ? 'wacht_op_bevestiging' : 'nog_niet_gevraagd') as OntvangerStatus,
      email: c.email,
    })),
  ];
  const websites = await many<{ id: string; value: string; uit: boolean }>(
    p.pool,
    `SELECT a.id, a.value, EXISTS (SELECT 1 FROM website_melding_uit x WHERE x.asset_id = a.id) AS uit
       FROM asset a JOIN domain d ON d.id = a.domain_id
      WHERE a.organization_id = $1 AND a.type = 'website' AND a.visibility <> 'alleen-ct' AND d.verified_at IS NOT NULL
      ORDER BY a.value LIMIT 200`,
    [organizationId],
  );
  const storingen = await many<{ id: string; value: string; soort: 'plat' | 'traag'; begon_at: Date; hersteld_at: Date | null; haperingen: number }>(
    p.pool,
    `SELECT s.id, a.value, s.soort, s.begon_at, s.hersteld_at, s.haperingen
       FROM website_storing s JOIN asset a ON a.id = s.asset_id
      WHERE s.organization_id = $1 AND s.begon_at > now() - interval '30 days'
      ORDER BY s.begon_at DESC LIMIT 50`,
    [organizationId],
  );
  return {
    plat: inst?.plat_aan ?? true,
    traag: inst?.traag_aan ?? true,
    ontvangersGekozen: gekozen,
    ontvangers,
    websites: websites.map((w) => ({ assetId: w.id, host: hostVan(w.value), bewaakt: !w.uit })),
    storingen: storingen.map((s) => ({ id: s.id, host: hostVan(s.value), soort: s.soort, begon: s.begon_at, hersteld: s.hersteld_at, haperingen: s.haperingen })),
    minuten: await meetMinutenVoor(p, p.pool, organizationId),
    magWijzigen: can(access, 'org:wijzigen'),
  };
}

export interface WebsiteMeldingInvoer {
  /** Welke soorten aan staan: 'plat', 'traag'. */
  aan: string[];
  /** Gekozen ontvangers: 'u:<id>' of 'c:<id>'. */
  ontvangers: string[];
  /** Websites (asset-id's) waarvoor de mail aan staat. Weggelaten = alle websites. */
  bewaakt?: string[];
}

export async function setWebsiteMelding(
  p: Platform,
  actor: Actor & { userId: string; email?: string | null },
  organizationId: string,
  input: WebsiteMeldingInvoer,
): Promise<WebsiteMeldingInfo & { bericht: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  eisVlag(organizationId);
  const aan = new Set(input.aan);
  const users: string[] = [];
  const contacts: string[] = [];
  for (const s of new Set(input.ontvangers)) {
    const [soort, id] = [s.slice(0, 2), s.slice(2)];
    if (!isUuid(id)) throw new PlatformError('ongeldige_invoer', 'Deze ontvanger kennen we niet. Herlaad de pagina en probeer het opnieuw.');
    if (soort === 'u:') users.push(id);
    else if (soort === 'c:') contacts.push(id);
    else throw new PlatformError('ongeldige_invoer', 'Deze ontvanger kennen we niet. Herlaad de pagina en probeer het opnieuw.');
  }
  if (users.length + contacts.length > MAX_ONTVANGERS) throw new PlatformError('ongeldige_invoer', `Kies hooguit ${MAX_ONTVANGERS} ontvangers.`);
  if ((aan.has('plat') || aan.has('traag')) && users.length + contacts.length === 0) {
    throw new PlatformError('ongeldige_invoer', 'Kies minstens één ontvanger, of zet beide schakelaars uit.');
  }
  // Alleen leden en contactpersonen van deze organisatie.
  const okUsers = await many<{ id: string }>(p.pool, 'SELECT user_id AS id FROM membership WHERE organization_id = $1 AND user_id = ANY($2::uuid[])', [organizationId, users]);
  const okContacts = await many<{ id: string }>(p.pool, 'SELECT id FROM org_contact WHERE organization_id = $1 AND id = ANY($2::uuid[]) AND email IS NOT NULL', [organizationId, contacts]);
  if (okUsers.length !== users.length || okContacts.length !== contacts.length) {
    throw new PlatformError('ongeldige_invoer', 'Deze ontvanger kennen we niet. Herlaad de pagina en probeer het opnieuw.');
  }
  let bewaakt: Set<string> | null = null;
  if (input.bewaakt) {
    for (const id of input.bewaakt) if (!isUuid(id)) throw new PlatformError('ongeldige_invoer', 'Deze website kennen we niet. Herlaad de pagina en probeer het opnieuw.');
    bewaakt = new Set(input.bewaakt);
  }

  const client = await p.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO website_melding (organization_id, plat_aan, traag_aan, ontvangers_gekozen, updated_at, updated_by)
       VALUES ($1, $2, $3, true, now(), $4)
       ON CONFLICT (organization_id) DO UPDATE SET plat_aan = EXCLUDED.plat_aan, traag_aan = EXCLUDED.traag_aan,
         ontvangers_gekozen = true, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [organizationId, aan.has('plat'), aan.has('traag'), actor.userId],
    );
    await client.query('DELETE FROM website_melding_ontvanger WHERE organization_id = $1', [organizationId]);
    for (const id of users) await client.query('INSERT INTO website_melding_ontvanger (organization_id, user_id) VALUES ($1, $2)', [organizationId, id]);
    for (const id of contacts) await client.query('INSERT INTO website_melding_ontvanger (organization_id, contact_id) VALUES ($1, $2)', [organizationId, id]);
    if (bewaakt) {
      const alle = await many<{ id: string }>(client, `SELECT id FROM asset WHERE organization_id = $1 AND type = 'website'`, [organizationId]);
      await client.query('DELETE FROM website_melding_uit WHERE organization_id = $1', [organizationId]);
      for (const a of alle) if (!bewaakt.has(a.id)) await client.query('INSERT INTO website_melding_uit (asset_id, organization_id) VALUES ($1, $2)', [a.id, organizationId]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  // Nieuwe contactpersonen: één bevestigingsmail. Niet bij wie al bevestigde, zich afmeldde of een geldige link heeft.
  const vragen = await many<{ id: string; email: string; name: string }>(
    p.pool,
    `SELECT id, email::text, name FROM org_contact
      WHERE organization_id = $1 AND id = ANY($2::uuid[]) AND email IS NOT NULL
        AND meldingen_bevestigd_at IS NULL AND meldingen_afgemeld_at IS NULL
        AND (meldingen_token_hash IS NULL OR meldingen_token_verloopt <= now())`,
    [organizationId, contacts],
  );
  const org = await one<{ name: string }>(p.pool, 'SELECT name FROM organization WHERE id = $1', [organizationId]);
  const door = await one<{ naam: string }>(p.pool, `SELECT coalesce(NULLIF(trim(display_name), ''), email::text) AS naam FROM app_user WHERE id = $1`, [actor.userId]);
  let gevraagd = 0;
  for (const c of vragen) {
    // Hooguit 10 uitnodigingen per organisatie per dag: Qbicle mag geen spamkanaal worden.
    try {
      await hit(p.pool, LIMITS.websiteUitnodigingPerOrg, organizationId);
    } catch {
      break;
    }
    const code = nieuweCode();
    await p.pool.query(
      `UPDATE org_contact SET meldingen_token_hash = $2, meldingen_token_verloopt = now() + make_interval(days => $3) WHERE id = $1`,
      [c.id, tokenHash(code), CONTACT_BEVESTIG_DAGEN],
    );
    try {
      await p.mailer.send({
        to: c.email,
        naam: c.name,
        subject: `Wil je meldingen ontvangen over de website van ${org?.name ?? 'een klant van Qbicle'}?`,
        label: 'Bevestigen',
        reden: `Je krijgt deze mail omdat ${door?.naam ?? 'iemand'} van ${org?.name ?? 'een organisatie'} je als contactpersoon heeft opgegeven.`,
        text:
          `${door?.naam ?? 'Iemand'} van ${org?.name ?? 'een organisatie'} wil je een mail laten sturen als hun website plat ligt of erg traag is.\n\n` +
          `Klik op de link als je dat wilt. Doe je niets, dan sturen we je niets.\n\n` +
          `Ja, stuur mij meldingen: ${p.config.appOrigin}/meldingen/website/bevestigen/${code}\n\n` +
          `De link werkt ${CONTACT_BEVESTIG_DAGEN} dagen. Onder elke melding staat een link om je af te melden.`,
        tag: 'qbicle-websitemelding',
      });
      gevraagd++;
    } catch {
      // LoggingMailer legt de fout vast in de cockpit; de klant ziet "Nog niet gevraagd" en kan opnieuw opslaan.
      await p.pool.query('UPDATE org_contact SET meldingen_token_hash = NULL, meldingen_token_verloopt = NULL WHERE id = $1', [c.id]);
    }
  }
  await audit(p.pool, actor, {
    organizationId,
    action: 'websitemelding.gewijzigd',
    detail: { plat: aan.has('plat'), traag: aan.has('traag'), gebruikers: users.length, contacten: contacts.length, uit: bewaakt ? undefined : null, gevraagd },
  });
  const info = await getWebsiteMelding(p, actor.userId, organizationId);
  const bericht = gevraagd
    ? `Opgeslagen. ${gevraagd === 1 ? 'De contactpersoon krijgt' : `${gevraagd} contactpersonen krijgen`} eerst een mail om te bevestigen.`
    : 'Opgeslagen.';
  return { ...info, bericht };
}

export interface WebsiteOntvanger {
  email: string;
  naam: string | null;
  /** Alleen bij contactpersonen: afmeldcode voor de link onder de mail. */
  afmeldcode?: string;
}

/**
 * Wie krijgt de mail nu? Gekozen gebruikers (die zelf hun meldingenmail aan hebben) en bevestigde,
 * niet-afgemelde contactpersonen. Nog niets gekozen = eigenaren en beheerders.
 */
export async function websiteOntvangers(q: Queryable, organizationId: string): Promise<WebsiteOntvanger[]> {
  const inst = await one<{ ontvangers_gekozen: boolean }>(q, 'SELECT ontvangers_gekozen FROM website_melding WHERE organization_id = $1', [organizationId]);
  if (!inst?.ontvangers_gekozen) {
    return many<WebsiteOntvanger>(
      q,
      `SELECT u.email::text AS email, NULLIF(trim(u.display_name), '') AS naam FROM membership m JOIN app_user u ON u.id = m.user_id
        WHERE m.organization_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND u.meldingen_mail ORDER BY u.email LIMIT $2`,
      [organizationId, MAX_ONTVANGERS],
    );
  }
  const rows = await many<{ email: string; naam: string | null; afmeldcode: string | null }>(
    q,
    `SELECT u.email::text AS email, NULLIF(trim(u.display_name), '') AS naam, NULL::text AS afmeldcode
       FROM website_melding_ontvanger o JOIN membership m ON m.user_id = o.user_id AND m.organization_id = o.organization_id
       JOIN app_user u ON u.id = o.user_id
      WHERE o.organization_id = $1 AND u.meldingen_mail
     UNION
     SELECT c.email::text, c.name, c.meldingen_afmeld_code
       FROM website_melding_ontvanger o JOIN org_contact c ON c.id = o.contact_id
      WHERE o.organization_id = $1 AND c.email IS NOT NULL AND c.meldingen_bevestigd_at IS NOT NULL AND c.meldingen_afgemeld_at IS NULL
        AND c.meldingen_afmeld_code IS NOT NULL
     ORDER BY 1 LIMIT $2`,
    [organizationId, MAX_ONTVANGERS],
  );
  // Zelfde adres als gebruiker én contact: één keer, als gebruiker (zonder afmeldlink).
  const gezien = new Map<string, WebsiteOntvanger>();
  for (const r of rows) {
    const k = r.email.toLowerCase();
    const bestaand = gezien.get(k);
    if (!bestaand || (bestaand.afmeldcode && !r.afmeldcode)) gezien.set(k, { email: r.email, naam: r.naam, ...(r.afmeldcode ? { afmeldcode: r.afmeldcode } : {}) });
  }
  return [...gezien.values()];
}

/** Testmail naar de huidige ontvangers, zodat de klant ziet hoe het eruitziet en of het aankomt. */
export async function testWebsiteMelding(p: Platform, actor: Actor & { userId: string }, organizationId: string): Promise<{ verstuurd: number; bericht: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  eisVlag(organizationId);
  await hit(p.pool, LIMITS.websiteTestmailPerOrg, organizationId);
  const ontvangers = await websiteOntvangers(p.pool, organizationId);
  if (!ontvangers.length) throw new PlatformError('conflict', 'Er is nog niemand die de mail kan krijgen. Kies een ontvanger en sla op.');
  const site = await one<{ value: string }>(
    p.pool,
    `SELECT a.value FROM asset a JOIN domain d ON d.id = a.domain_id WHERE a.organization_id = $1 AND a.type = 'website' AND d.verified_at IS NOT NULL ORDER BY a.value LIMIT 1`,
    [organizationId],
  );
  const org = await one<{ name: string }>(p.pool, 'SELECT name FROM organization WHERE id = $1', [organizationId]);
  const now = new Date();
  let verstuurd = 0;
  for (const o of ontvangers) {
    const mail = websiteMail(
      { soort: 'plat', host: site ? hostVan(site.value) : 'jullie website', organisatie: org?.name ?? '', begon: now, fout: null },
      {
        bekijk: `${p.config.appOrigin}/o/${organizationId}/bewaking`,
        instellingen: `${p.config.appOrigin}/o/${organizationId}/koppelingen/meldingen#website`,
        afmelden: o.afmeldcode ? `${p.config.appOrigin}/meldingen/website/afmelden/${o.afmeldcode}` : undefined,
      },
      now,
    );
    try {
      await p.mailer.send({
        to: o.email,
        naam: o.naam,
        subject: `Testmail: ${mail.subject}`,
        text: `Dit is een testmail. Er is niets aan de hand.\n\n${mail.text}`,
        opmaak: { ...mail.opmaak, ernstLabel: 'Testmail', blokken: [{ soort: 'alinea', tekst: 'Dit is een testmail. Er is niets aan de hand. Zo ziet de mail eruit als je website echt plat ligt.' }, ...mail.opmaak.blokken] },
        tag: 'qbicle-websitemelding',
      });
      verstuurd++;
    } catch {
      // LoggingMailer legt het vast.
    }
  }
  await audit(p.pool, actor, { organizationId, action: 'websitemelding.getest', detail: { verstuurd } });
  return { verstuurd, bericht: verstuurd ? `Testmail verstuurd naar ${verstuurd} ${verstuurd === 1 ? 'ontvanger' : 'ontvangers'}.` : 'De testmail kon niet worden verstuurd. Probeer het later opnieuw.' };
}

/** De contactpersoon klikt op de bevestigingslink. Openbaar, zonder inlog. */
export async function bevestigWebsiteContact(p: Platform, code: string): Promise<{ organisatie: string } | null> {
  if (!CODE.test(code)) return null;
  const r = await one<{ id: string; organization_id: string; name: string }>(
    p.pool,
    `UPDATE org_contact c SET meldingen_bevestigd_at = now(), meldingen_token_hash = NULL, meldingen_token_verloopt = NULL,
            meldingen_afmeld_code = coalesce(c.meldingen_afmeld_code, $2)
       FROM organization o
      WHERE c.meldingen_token_hash = $1 AND c.meldingen_token_verloopt > now() AND c.meldingen_afgemeld_at IS NULL AND o.id = c.organization_id
      RETURNING c.id, c.organization_id, o.name`,
    [tokenHash(code), nieuweCode()],
  );
  if (!r) return null;
  await audit(p.pool, { userId: null }, { organizationId: r.organization_id, action: 'websitemelding.contact_bevestigd', subject: r.id });
  return { organisatie: r.name };
}

/** Afmelden via de link onder elke melding. Openbaar. Het contact blijft bestaan, maar krijgt niets meer. */
export async function afmeldenWebsiteContact(p: Platform, code: string): Promise<{ organisatie: string } | null> {
  if (!CODE.test(code)) return null;
  const r = await one<{ id: string; organization_id: string; name: string }>(
    p.pool,
    `UPDATE org_contact c SET meldingen_afgemeld_at = now(), meldingen_token_hash = NULL, meldingen_token_verloopt = NULL
       FROM organization o
      WHERE c.meldingen_afmeld_code = $1 AND o.id = c.organization_id
      RETURNING c.id, c.organization_id, o.name`,
    [code],
  );
  if (!r) return null;
  await audit(p.pool, { userId: null }, { organizationId: r.organization_id, action: 'websitemelding.contact_afgemeld', subject: r.id });
  return { organisatie: r.name };
}
