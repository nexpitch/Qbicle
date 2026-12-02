import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, type Actor } from './audit.ts';
import { normalizeEmail } from './auth.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { hit, LIMITS } from './ratelimit.ts';
import { isAkkoord, PRIVACY_VERSIE } from './voorwaarden.ts';

/**
 * Offerte op maat voor groepen en holdings (Erik, 2-12-2026).
 *
 * Op de pakkettenpagina staat bij "Een groep of holding?" één knop naar een kort formulier en
 * een belknop naar de Client Service Director. Een aanvraag komt in de cockpit (Klanten >
 * Offerte-aanvragen), de beheerders krijgen een mail, en de aanvrager een bevestiging.
 *
 * Tegen spam, zonder iets lastigs voor de bezoeker (geen puzzel of CAPTCHA):
 * - een verborgen veld dat alleen robots invullen;
 * - een minimale invultijd (wie binnen 2 seconden verstuurt, is geen mens);
 * - limieten per IP-adres, per e-mailadres en in totaal.
 * Een robot krijgt hetzelfde antwoord als een mens, zodat hij niet leert wat werkt.
 *
 * De bevestigingsmail bevat niets van wat de aanvrager zelf intypte: zo kan niemand via dit
 * formulier zijn eigen tekst (reclame, phishing) naar een ander adres laten mailen.
 */

export interface ContactPersoon {
  naam: string;
  functie: string;
  functieEn: string;
  /** Zoals het op het scherm staat, bijv. 06 21 86 22 35. */
  telefoon: string;
  /** Voor de tel:-link: internationaal, zonder spaties, bijv. +31621862235. */
  tel: string;
}

export interface ContactConfig {
  clientServiceDirector: ContactPersoon;
  offerte: { reactieTekst: string; reactieTekstEn: string; bewaarMaanden: number };
}

const DEFAULT_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../../config/contact.json');

function fail(msg: string): never {
  throw new Error(`config/contact.json: ${msg}`);
}
function tekst(v: unknown, pad: string, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`${pad} moet tekst zijn (hooguit ${max} tekens)`);
  return v.trim();
}

export function parseContact(raw: unknown): ContactConfig {
  const r = (raw ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const c = r.clientServiceDirector ?? fail('clientServiceDirector ontbreekt');
  const o = r.offerte ?? fail('offerte ontbreekt');
  const tel = tekst(c.tel, 'clientServiceDirector.tel', 20);
  if (!/^\+[1-9]\d{6,14}$/.test(tel)) fail('clientServiceDirector.tel moet internationaal zijn, zonder spaties (bijv. +31612345678)');
  const bewaar = o.bewaarMaanden;
  if (typeof bewaar !== 'number' || !Number.isInteger(bewaar) || bewaar < 1 || bewaar > 60) fail('offerte.bewaarMaanden moet een heel getal van 1 tot 60 zijn');
  return {
    clientServiceDirector: {
      naam: tekst(c.naam, 'clientServiceDirector.naam', 80),
      functie: tekst(c.functie, 'clientServiceDirector.functie', 80),
      functieEn: tekst(c.functieEn, 'clientServiceDirector.functieEn', 80),
      telefoon: tekst(c.telefoon, 'clientServiceDirector.telefoon', 30),
      tel,
    },
    offerte: {
      reactieTekst: tekst(o.reactieTekst, 'offerte.reactieTekst'),
      reactieTekstEn: tekst(o.reactieTekstEn, 'offerte.reactieTekstEn'),
      bewaarMaanden: bewaar,
    },
  };
}

let cache: ContactConfig | undefined;
/** Leest config/contact.json (één keer per proces). */
export function loadContact(file?: string): ContactConfig {
  if (file) return parseContact(JSON.parse(readFileSync(file, 'utf8')));
  cache ??= parseContact(JSON.parse(readFileSync(process.env.QBICLE_CONTACT_BESTAND || DEFAULT_FILE, 'utf8')));
  return cache;
}

/** Wie een melding krijgt van een nieuwe aanvraag: QBICLE_OFFERTE_MELDING_AAN, kommagescheiden. */
export function offerteMeldingUitEnv(env: Record<string, string | undefined> = process.env): string[] {
  return (env.QBICLE_OFFERTE_MELDING_AAN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => normalizeEmail(s));
}

export type OfferteVoorkeur = 'voorstel' | 'gesprek';
export type OfferteStatus = 'nieuw' | 'contact' | 'voorstel' | 'klant' | 'geen_match';
export const OFFERTE_STATUSSEN: readonly OfferteStatus[] = ['nieuw', 'contact', 'voorstel', 'klant', 'geen_match'];
export const OFFERTE_STATUS_LABEL: Record<OfferteStatus, string> = {
  nieuw: 'Nieuw',
  contact: 'Contact gehad',
  voorstel: 'Voorstel verstuurd',
  klant: 'Klant geworden',
  geen_match: 'Geen match',
};

/** Wie binnen zoveel milliseconden na het openen verstuurt, is een robot. */
export const OFFERTE_MIN_INVULTIJD_MS = 2000;

export interface OfferteInvoer {
  naam?: unknown;
  bedrijf?: unknown;
  email?: unknown;
  telefoon?: unknown;
  domeinen?: unknown;
  werkmaatschappijen?: unknown;
  voorkeur?: unknown;
  toelichting?: unknown;
  akkoord?: unknown;
  /** Verborgen veld: alleen robots vullen het in. */
  website?: unknown;
  /** Tijdstip (ms) waarop het formulier werd geopend. */
  geopend?: unknown;
  bron?: unknown;
  taal?: unknown;
}

function regel(v: unknown, veld: string, max: number, verplicht: boolean): string | null {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s) {
    if (verplicht) throw new PlatformError('ongeldige_invoer', `Vul ${veld} in.`);
    return null;
  }
  if (s.length > max) throw new PlatformError('ongeldige_invoer', `${veld[0]!.toUpperCase()}${veld.slice(1)} is te lang (hooguit ${max} tekens).`);
  return s;
}

function aantal(v: unknown, veld: string, max: number): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isInteger(n) || n < 1 || n > max) throw new PlatformError('ongeldige_invoer', `Vul bij ${veld} een getal van 1 tot ${max.toLocaleString('nl-NL')} in.`);
  return n;
}

function telefoonnummer(v: unknown): string | null {
  const s = regel(v, 'je telefoonnummer', 30, false);
  if (s && !/^\+?[\d\s()./-]{6,30}$/.test(s)) throw new PlatformError('ongeldige_invoer', 'Vul een telefoonnummer in met alleen cijfers, spaties en eventueel een +.');
  return s;
}

/**
 * Bewaart een offerte-aanvraag, mailt de beheerders en stuurt de aanvrager een bevestiging.
 * Geeft altijd hetzelfde terug, ook als een robot is tegengehouden.
 */
export async function vraagOfferteAan(
  p: Platform,
  input: OfferteInvoer,
  actor: Actor,
  opts: { now?: Date; meldingAan?: string[]; contact?: ContactConfig } = {},
): Promise<{ ok: true }> {
  const now = opts.now ?? new Date();
  // Verborgen veld ingevuld of veel te snel: wel "gelukt" zeggen, niets doen.
  const geopend = typeof input.geopend === 'number' ? input.geopend : Number(input.geopend);
  const robot =
    (typeof input.website === 'string' && input.website.trim() !== '') ||
    !Number.isFinite(geopend) ||
    now.getTime() - geopend < OFFERTE_MIN_INVULTIJD_MS;
  if (robot) return { ok: true };

  if (!isAkkoord(input.akkoord)) throw new PlatformError('ongeldige_invoer', 'Vink aan dat je het privacybeleid hebt gelezen.');
  const naam = regel(input.naam, 'je naam', 120, true)!;
  const bedrijf = regel(input.bedrijf, 'de naam van je bedrijf of groep', 160, true)!;
  const email = normalizeEmail(typeof input.email === 'string' ? input.email : '');
  const telefoon = telefoonnummer(input.telefoon);
  const domeinen = aantal(input.domeinen, 'aantal domeinen', 100_000);
  const werkmaatschappijen = aantal(input.werkmaatschappijen, 'aantal werkmaatschappijen of vestigingen', 10_000);
  const voorkeur: OfferteVoorkeur = input.voorkeur === 'gesprek' ? 'gesprek' : 'voorstel';
  const toelichting = typeof input.toelichting === 'string' && input.toelichting.trim() ? input.toelichting.trim() : null;
  if (toelichting && toelichting.length > 2000) throw new PlatformError('ongeldige_invoer', 'Je toelichting is te lang (hooguit 2.000 tekens).');
  const bron = typeof input.bron === 'string' && /^[a-z0-9-]{1,40}$/.test(input.bron) ? input.bron : 'pakketten';
  const taal = input.taal === 'en' ? 'en' : 'nl';

  await hit(p.pool, LIMITS.offerteTotaal, 'alle');
  if (actor.ip) await hit(p.pool, LIMITS.offertePerIp, actor.ip);
  await hit(p.pool, LIMITS.offertePerEmail, email);

  const rij = await one<{ id: string }>(
    p.pool,
    `INSERT INTO offerte_aanvraag (naam, bedrijf, email, telefoon, domeinen, werkmaatschappijen, voorkeur, toelichting, bron, taal, privacy_versie)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id::text`,
    [naam, bedrijf, email, telefoon, domeinen, werkmaatschappijen, voorkeur, toelichting, bron, taal, PRIVACY_VERSIE],
  );
  // Geen persoonsgegevens in het audit-log: alleen dat er een aanvraag is.
  await audit(p.pool, actor, { organizationId: null, action: 'offerte.aangevraagd', subject: rij!.id, detail: { bron, voorkeur } });

  const contact = opts.contact ?? loadContact();
  const ontvangers = opts.meldingAan ?? (p.offerteMeldingAan?.length ? p.offerteMeldingAan : await actieveBeheerders(p.pool));
  const cockpit = process.env.QBICLE_COCKPIT_ORIGIN || '';
  const melding = [
    `Nieuwe offerte-aanvraag van ${bedrijf}.`,
    '',
    `Naam: ${naam}`,
    `Bedrijf: ${bedrijf}`,
    `E-mail: ${email}`,
    `Telefoon: ${telefoon ?? 'niet opgegeven'}`,
    `Domeinen: ${domeinen ?? 'niet opgegeven'}`,
    `Werkmaatschappijen of vestigingen: ${werkmaatschappijen ?? 'niet opgegeven'}`,
    `Wil: ${voorkeur === 'gesprek' ? 'eerst een kort gesprek' : 'een voorstel'}`,
    '',
    'Toelichting:',
    toelichting ?? '(geen)',
    '',
    cockpit ? `Bekijk en werk bij in de cockpit: ${cockpit}/offertes/${rij!.id}` : 'Bekijk en werk bij in de cockpit, bij Offerte-aanvragen.',
  ].join('\n');
  for (const to of ontvangers) {
    await p.mailer
      .send({ to, subject: `Offerte-aanvraag: ${bedrijf.slice(0, 80)}`, text: melding, label: 'Cockpit', reden: 'Je ontvangt deze melding omdat je beheerder bent in de Qbicle-cockpit.', tag: 'qbicle-offerte' })
      .catch((e: unknown) => console.error('Offerte-melding niet verstuurd:', e instanceof Error ? e.message : e));
  }

  const csd = contact.clientServiceDirector;
  const bevestiging =
    taal === 'en'
      ? [
          'Thank you for your request for a tailored proposal for Qbicle.',
          contact.offerte.reactieTekstEn,
          '',
          `Would you rather talk now? Call our ${csd.functieEn}, ${csd.naam}: ${csd.tel}.`,
          '',
          'Did you not send this request? Then you can ignore this email. We will delete the request.',
          '',
          'Kind regards,',
          'Qbicle',
        ]
      : [
          'Bedankt voor je aanvraag voor een voorstel op maat van Qbicle.',
          contact.offerte.reactieTekst,
          '',
          `Wil je liever meteen overleggen? Bel onze ${csd.functie}, ${csd.naam}: ${csd.telefoon}.`,
          '',
          'Heb je deze aanvraag niet gedaan? Dan kun je deze mail negeren. We verwijderen de aanvraag dan.',
          '',
          'Met vriendelijke groet,',
          'Qbicle',
        ];
  await p.mailer
    .send({
      to: email,
      subject: taal === 'en' ? 'We received your request' : 'We hebben je aanvraag ontvangen',
      text: bevestiging.join('\n'),
      naam,
      taal,
      label: taal === 'en' ? 'Tailored proposal' : 'Offerte op maat',
      reden: taal === 'en' ? 'You are receiving this email because this address was used to request a proposal on qbicle.nl.' : 'Je ontvangt deze e-mail omdat dit adres is gebruikt voor een offerte-aanvraag op qbicle.nl.',
      tag: 'qbicle-offerte',
    })
    .catch((e: unknown) => console.error('Offerte-bevestiging niet verstuurd:', e instanceof Error ? e.message : e));
  return { ok: true };
}

async function actieveBeheerders(q: Queryable): Promise<string[]> {
  const rows = await many<{ email: string }>(
    q,
    `SELECT u.email::text AS email FROM staff_member s JOIN app_user u ON u.id = s.user_id
      WHERE s.revoked_at IS NULL AND s.role = 'beheerder' ORDER BY u.email`,
  );
  return rows.map((r) => r.email);
}

export interface OfferteAanvraag {
  id: string;
  naam: string;
  bedrijf: string;
  email: string;
  telefoon: string | null;
  domeinen: number | null;
  werkmaatschappijen: number | null;
  voorkeur: OfferteVoorkeur;
  toelichting: string | null;
  bron: string;
  taal: 'nl' | 'en';
  status: OfferteStatus;
  notitie: string | null;
  behandeldDoor: string | null;
  aangemaaktOp: Date;
  bijgewerktOp: Date;
}

const KOLOMMEN = `a.id::text, a.naam, a.bedrijf, a.email::text AS email, a.telefoon, a.domeinen, a.werkmaatschappijen, a.voorkeur,
  a.toelichting, a.bron, a.taal, a.status, a.notitie, u.email::text AS "behandeldDoor", a.aangemaakt_op AS "aangemaaktOp", a.bijgewerkt_op AS "bijgewerktOp"`;

export type OfferteFilter = 'open' | 'alle';

/** Voor de cockpit: open = nieuw, contact of voorstel; nieuwste eerst. */
export async function listOffertes(q: Queryable, filter: OfferteFilter = 'open'): Promise<OfferteAanvraag[]> {
  return many<OfferteAanvraag>(
    q,
    `SELECT ${KOLOMMEN} FROM offerte_aanvraag a LEFT JOIN app_user u ON u.id = a.behandeld_door
      WHERE $1 = 'alle' OR a.status IN ('nieuw', 'contact', 'voorstel')
      ORDER BY (a.status = 'nieuw') DESC, a.aangemaakt_op DESC LIMIT 500`,
    [filter],
  );
}

export async function telNieuweOffertes(q: Queryable): Promise<number> {
  const r = await one<{ n: number }>(q, `SELECT count(*)::int AS n FROM offerte_aanvraag WHERE status = 'nieuw'`);
  return r?.n ?? 0;
}

export async function getOfferte(q: Queryable, id: string): Promise<OfferteAanvraag> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('Deze aanvraag');
  const r = await one<OfferteAanvraag>(q, `SELECT ${KOLOMMEN} FROM offerte_aanvraag a LEFT JOIN app_user u ON u.id = a.behandeld_door WHERE a.id = $1`, [id]);
  if (!r) throw notFound('Deze aanvraag');
  return r;
}

/** Status en interne notitie bijwerken (cockpit). */
export async function werkOfferteBij(p: Platform, actor: Actor, id: string, w: { status: OfferteStatus; notitie: string | null }): Promise<void> {
  if (!OFFERTE_STATUSSEN.includes(w.status)) throw new PlatformError('ongeldige_invoer', 'Onbekende status.');
  await getOfferte(p.pool, id);
  await p.pool.query(`UPDATE offerte_aanvraag SET status = $2, notitie = $3, behandeld_door = $4, bijgewerkt_op = now() WHERE id = $1`, [
    id,
    w.status,
    w.notitie?.trim() ? w.notitie.trim().slice(0, 4000) : null,
    actor.userId,
  ]);
  await audit(p.pool, actor, { organizationId: null, action: 'offerte.bijgewerkt', subject: id, detail: { status: w.status } });
}

/** Direct verwijderen, bijvoorbeeld op verzoek van de aanvrager of bij spam. */
export async function verwijderOfferte(p: Platform, actor: Actor, id: string): Promise<void> {
  await getOfferte(p.pool, id);
  await p.pool.query('DELETE FROM offerte_aanvraag WHERE id = $1', [id]);
  await audit(p.pool, actor, { organizationId: null, action: 'offerte.verwijderd', subject: id, detail: {} });
}

/**
 * Bewaartermijn (worker): aanvragen die geen klant werden, gaan weg na 'bewaarMaanden' zonder wijziging.
 * Werd het een klant, dan staan de gegevens voortaan in diens account; de aanvraag mag dan ook weg.
 */
export async function pruneOffertes(p: Pick<Platform, 'pool'>, bewaarMaanden = loadContact().offerte.bewaarMaanden): Promise<number> {
  const r = await p.pool.query(`DELETE FROM offerte_aanvraag WHERE bijgewerkt_op < now() - make_interval(months => $1)`, [bewaarMaanden]);
  return r.rowCount ?? 0;
}
