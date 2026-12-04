import { audit, type Actor } from './audit.ts';
import { findPlan } from './catalog.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { verplaatsDomeinIn } from './domains.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid, listOrganizationsForUser, type OrgListItem } from './organizations.ts';

/**
 * Organisatiekeuze en opruimen (Erik, 30-11-2026: "ik zie nexpitch nu 3 keer").
 *
 * - De keuzelijst laat per organisatie zien wat haar onderscheidt (domeinen,
 *   pakket, laatste scan, aangemaakt op) en zet de laatst geopende bovenaan.
 * - Alleen een LEGE organisatie (geen domeinen, assets, scans of systemen) mag
 *   de eigenaar zelf verwijderen, en alleen na een aangevinkte bevestiging
 *   (Erik 30-11: "deze UI is niet goed en complex"). Alles met gegevens,
 *   facturen, betalingen, een machtiging, een lopend betaald abonnement, andere
 *   leden of een IT-partner blijft staan: dat loopt via support.
 */

type UserActor = Actor & { userId: string };

/** Naam zoals we hem vergelijken: hoofdletters en spaties maken niet uit. */
export function naamSleutel(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLocaleLowerCase('nl');
}

export interface OrgKeuze extends OrgListItem {
  domeinen: string[];
  aantalDomeinen: number;
  /** Naam van het pakket, of null als er geen abonnement loopt. */
  pakket: string | null;
  abonnement: 'proef' | 'actief' | 'achterstallig' | 'opgezegd' | null;
  proefTot: Date | null;
  laatsteScan: Date | null;
  laatstGebruikt: Date | null;
  /** Er is nog een organisatie met dezelfde naam in deze lijst. */
  zelfdeNaam: boolean;
  /** Geen domeinen, assets, scans of systemen: niets om kwijt te raken. */
  leeg: boolean;
}

const MAX_DOMEINEN = 3;

export async function listOrganizationChoices(p: Platform, userId: string): Promise<OrgKeuze[]> {
  const orgs = await listOrganizationsForUser(p, userId);
  if (orgs.length === 0) return [];
  const ids = orgs.map((o) => o.id);
  const [domains, subs, scans, used, inhoud] = await Promise.all([
    many<{ organization_id: string; name: string }>(
      p.pool,
      'SELECT organization_id, name FROM domain WHERE organization_id = ANY($1::uuid[]) ORDER BY organization_id, created_at, name',
      [ids],
    ),
    many<{ organization_id: string; plan: string; status: OrgKeuze['abonnement']; trial_ends_at: Date | null }>(
      p.pool,
      `SELECT organization_id, plan, status, trial_ends_at FROM subscription
        WHERE organization_id = ANY($1::uuid[]) AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd')`,
      [ids],
    ),
    many<{ organization_id: string; at: Date }>(
      p.pool,
      `SELECT d.organization_id, max(coalesce(s.finished_at, s.created_at)) AS at
         FROM scan s JOIN domain d ON d.id = s.domain_id
        WHERE d.organization_id = ANY($1::uuid[])
        GROUP BY d.organization_id`,
      [ids],
    ),
    many<{ organization_id: string; at: Date }>(
      p.pool,
      'SELECT organization_id, at FROM org_laatst_gebruikt WHERE user_id = $1 AND organization_id = ANY($2::uuid[])',
      [userId, ids],
    ),
    many<{ organization_id: string }>(
      p.pool,
      `SELECT organization_id FROM asset WHERE organization_id = ANY($1::uuid[])
       UNION SELECT organization_id FROM systeem WHERE organization_id = ANY($1::uuid[])`,
      [ids],
    ),
  ]);
  const heeftInhoud = new Set(inhoud.map((i) => i.organization_id));
  const domainsBy = new Map<string, string[]>();
  for (const d of domains) domainsBy.set(d.organization_id, [...(domainsBy.get(d.organization_id) ?? []), d.name]);
  const subBy = new Map(subs.map((s) => [s.organization_id, s]));
  const scanBy = new Map(scans.map((s) => [s.organization_id, s.at]));
  const usedBy = new Map(used.map((u) => [u.organization_id, u.at]));
  const naamTelling = new Map<string, number>();
  for (const o of orgs) naamTelling.set(naamSleutel(o.name), (naamTelling.get(naamSleutel(o.name)) ?? 0) + 1);

  const t = (d: Date | null | undefined) => (d ? d.getTime() : 0);
  return orgs
    .map((o): OrgKeuze => {
      const all = domainsBy.get(o.id) ?? [];
      const sub = subBy.get(o.id);
      return {
        ...o,
        domeinen: all.slice(0, MAX_DOMEINEN),
        aantalDomeinen: all.length,
        pakket: sub ? (findPlan(p.catalog, sub.plan)?.naam ?? sub.plan) : null,
        abonnement: sub?.status ?? null,
        proefTot: sub?.status === 'proef' ? sub.trial_ends_at : null,
        laatsteScan: scanBy.get(o.id) ?? null,
        laatstGebruikt: usedBy.get(o.id) ?? null,
        zelfdeNaam: (naamTelling.get(naamSleutel(o.name)) ?? 0) > 1,
        leeg: all.length === 0 && !scanBy.has(o.id) && !heeftInhoud.has(o.id),
      };
    })
    .sort(
      (a, b) =>
        t(b.laatstGebruikt) - t(a.laatstGebruikt) ||
        t(b.laatsteScan) - t(a.laatsteScan) ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        a.name.localeCompare(b.name, 'nl'),
    );
}

/** Onthoud dat deze gebruiker de organisatie nu gebruikt (hooguit één schrijfactie per minuut). */
export async function markOrganizationUsed(p: Platform, userId: string, organizationId: string): Promise<void> {
  if (!isUuid(organizationId)) return;
  await p.pool.query(
    `INSERT INTO org_laatst_gebruikt (user_id, organization_id) VALUES ($1, $2)
     ON CONFLICT (user_id, organization_id) DO UPDATE SET at = now()
      WHERE org_laatst_gebruikt.at < now() - interval '1 minute'`,
    [userId, organizationId],
  );
}

// Verwijderen ------------------------------------------------------------------------

export interface OrgVerwijderInfo {
  id: string;
  name: string;
  createdAt: Date;
  /** Wanneer deze gebruiker de organisatie het laatst opende. */
  laatstGebruikt: Date | null;
  /** Geen domeinen, assets, scans of systemen. Alleen dan kan de eigenaar haar zelf verwijderen. */
  leeg: boolean;
  /** Leeg = mag verwijderd worden. Anders de redenen waarom niet, in gewone taal. */
  blokkades: string[];
  gevolgen: { domeinen: string[]; assets: number; scans: number; systemen: number; proef: boolean };
}

export async function organizationDeleteInfo(p: Platform, userId: string, organizationId: string): Promise<OrgVerwijderInfo> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const org = await one<{ id: string; name: string; kind: string; created_at: Date }>(
    p.pool,
    'SELECT id, name, kind, created_at FROM organization WHERE id = $1',
    [organizationId],
  );
  if (!org) throw notFound('Deze organisatie');
  const role = await one<{ role: string }>(p.pool, 'SELECT role FROM membership WHERE organization_id = $1 AND user_id = $2', [organizationId, userId]);
  const c = await one<{
    domeinen: string[] | null;
    assets: number;
    scans: number;
    systemen: number;
    leden: number;
    partners: number;
    betalingen: number;
    facturen: number;
    machtigingen: number;
    audits: number;
    voorstellen: number;
    betaald: number;
    proef: number;
  }>(
    p.pool,
    `SELECT
       (SELECT array_agg(name ORDER BY name) FROM domain WHERE organization_id = $1) AS domeinen,
       (SELECT count(*)::int FROM asset WHERE organization_id = $1) AS assets,
       (SELECT count(*)::int FROM scan s JOIN domain d ON d.id = s.domain_id WHERE d.organization_id = $1) AS scans,
       (SELECT count(*)::int FROM systeem WHERE organization_id = $1) AS systemen,
       (SELECT count(*)::int FROM membership WHERE organization_id = $1 AND user_id <> $2) AS leden,
       (SELECT count(*)::int FROM partner_access WHERE (client_org_id = $1 OR partner_org_id = $1) AND revoked_at IS NULL) AS partners,
       (SELECT count(*)::int FROM payment WHERE organization_id = $1) AS betalingen,
       (SELECT count(*)::int FROM invoice WHERE organization_id = $1) AS facturen,
       (SELECT count(*)::int FROM payment_mandate WHERE organization_id = $1) AS machtigingen,
       (SELECT count(*)::int FROM audit_order WHERE organization_id = $1) AS audits,
       (SELECT count(*)::int FROM agent_proposal WHERE organization_id = $1) AS voorstellen,
       (SELECT count(*)::int FROM subscription WHERE organization_id = $1 AND status IN ('actief', 'achterstallig', 'opgezegd')) AS betaald,
       (SELECT count(*)::int FROM subscription WHERE organization_id = $1 AND status = 'proef') AS proef`,
    [organizationId, userId],
  );
  const leeg = !c!.domeinen?.length && !c!.assets && !c!.scans && !c!.systemen;
  const blokkades: string[] = [];
  if (!leeg) {
    blokkades.push(
      'Deze organisatie is in gebruik: er staan domeinen of scangegevens in. Een organisatie met gegevens verwijder je niet zelf. Moet ze toch weg, neem dan contact op met support.',
    );
  }
  if (role?.role !== 'eigenaar') blokkades.push('Alleen de eigenaar van deze organisatie kan haar verwijderen.');
  if (org.kind !== 'klant') blokkades.push('Een partnerorganisatie verwijder je via support.');
  if (c!.betaald) blokkades.push('Er loopt een betaald abonnement. Zeg dat eerst op, of vraag support om de organisatie samen te voegen.');
  if (c!.betalingen || c!.facturen || c!.machtigingen) blokkades.push('Er zijn betalingen, facturen of een machtiging. Die moeten we bewaren; neem contact op met support.');
  if (c!.audits) blokkades.push('Er is een Qbicle Audit besteld voor deze organisatie.');
  if (c!.leden) blokkades.push(`Er ${c!.leden === 1 ? 'is nog 1 andere gebruiker' : `zijn nog ${c!.leden} andere gebruikers`}. Haal ${c!.leden === 1 ? 'die' : 'hen'} eerst weg bij Account.`);
  if (c!.partners) blokkades.push('Er is een IT-partner gekoppeld. Trek die toegang eerst in bij Account.');
  if (c!.voorstellen) blokkades.push('Er staan supportgegevens bij deze organisatie die we moeten bewaren; neem contact op met support.');

  const gebruikt = await one<{ at: Date }>(p.pool, 'SELECT at FROM org_laatst_gebruikt WHERE user_id = $1 AND organization_id = $2', [userId, organizationId]);
  return {
    id: org.id,
    name: org.name,
    createdAt: org.created_at,
    laatstGebruikt: gebruikt?.at ?? null,
    leeg,
    blokkades,
    gevolgen: { domeinen: c!.domeinen ?? [], assets: c!.assets, scans: c!.scans, systemen: c!.systemen, proef: c!.proef > 0 },
  };
}

/**
 * Verwijdert een LEGE organisatie die nooit betaald heeft en waar niemand anders
 * bij kan. De eigenaar moet expliciet bevestigen (vinkje aan, of de naam
 * intypen); zonder bevestiging gebeurt er niets. Het logboek blijft bestaan (geen
 * verwijzing naar de organisatie), met wie het deed en wat er verdween.
 */
export async function deleteOrganization(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  bevestiging: { bevestigd?: boolean; naam?: string },
): Promise<{ name: string }> {
  const info = await organizationDeleteInfo(p, actor.userId, organizationId);
  if (info.blokkades.length) throw new PlatformError('conflict', info.blokkades[0]!);
  const ok = bevestiging.bevestigd === true || (bevestiging.naam !== undefined && naamSleutel(bevestiging.naam) === naamSleutel(info.name));
  if (!ok) throw new PlatformError('ongeldige_invoer', 'Vink aan dat je deze lege organisatie wilt verwijderen. Er is niets verwijderd.');
  await withTransaction(p.pool, async (q) => {
    // Opnieuw controleren binnen de transactie, met de organisatie op slot.
    await q.query('SELECT 1 FROM organization WHERE id = $1 FOR UPDATE', [organizationId]);
    const nogSteeds = await one<{ n: number }>(
      q,
      `SELECT ((SELECT count(*) FROM payment WHERE organization_id = $1) + (SELECT count(*) FROM invoice WHERE organization_id = $1)
             + (SELECT count(*) FROM payment_mandate WHERE organization_id = $1)
             + (SELECT count(*) FROM subscription WHERE organization_id = $1 AND status IN ('actief', 'achterstallig', 'opgezegd'))
             + (SELECT count(*) FROM membership WHERE organization_id = $1 AND user_id <> $2)
             + (SELECT count(*) FROM domain WHERE organization_id = $1) + (SELECT count(*) FROM asset WHERE organization_id = $1)
             + (SELECT count(*) FROM systeem WHERE organization_id = $1))::int AS n`,
      [organizationId, actor.userId],
    );
    if (nogSteeds!.n > 0) throw new PlatformError('conflict', 'Er is net iets veranderd aan deze organisatie. Ververs de pagina.');
    await audit(q, actor, {
      organizationId,
      action: 'org.verwijderd',
      subject: organizationId,
      detail: { naam: info.name, aangemaakt: info.createdAt.toISOString(), leeg: true },
    });
    await q.query('DELETE FROM organization WHERE id = $1', [organizationId]);
  });
  return { name: info.name };
}

// Samenvoegen ------------------------------------------------------------------------

/**
 * Samenvoegen van twee organisaties met dezelfde naam (Erik, 3-12-2026: "is dit geen fout
 * van in het begin?"). Een oude aanmeldfout (tot 30-11) maakte soms een tweede organisatie
 * met dezelfde naam, waar daarna ook domeinen en scans in kwamen. Verwijderen mag dan niet
 * (er staan gegevens in), dus voegen we samen:
 *
 * - Alles van de organisatie die verdwijnt (`van`) gaat naar de organisatie die blijft
 *   (`naar`): domeinen met hun bevestiging, scans, assets en bevindingen, systemen, acties
 *   met hun logboek, contactpersonen, koppelingen en instellingen.
 * - Bestaat iets al in de organisatie die blijft (zelfde asset, zelfde instelling), dan
 *   wint die van de organisatie die blijft. Er verdwijnt dus alleen wat dubbel was.
 * - Daarna wordt de lege kopie verwijderd. Het logboek van de organisatie die blijft (en de
 *   cockpit) krijgt een regel met wat er gebeurde; het oude logboek van de kopie blijft in de
 *   cockpit te zien.
 *
 * Alleen de eigenaar van beide, alleen bij dezelfde naam, alleen klantorganisaties, en
 * alleen als de kopie nooit betaald heeft en niemand anders erbij kan (dezelfde regels als
 * bij verwijderen, behalve "leeg"). Alles in één transactie: lukt één stap niet, dan
 * verandert er niets. Zonder aangevinkte bevestiging gebeurt er niets.
 *
 * Vlag (standaard uit):
 *   QBICLE_ORG_SAMENVOEGEN=aan              voor iedereen
 *   QBICLE_ORG_SAMENVOEGEN=<user-id>,...    alleen voor deze gebruikers (bèta)
 */
export function samenvoegenAan(userId?: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.QBICLE_ORG_SAMENVOEGEN ?? '').trim();
  if (!v || v === 'uit') return false;
  if (v === 'aan') return true;
  if (!userId) return false;
  return v.split(',').map((x) => x.trim()).includes(userId);
}

export interface SamenvoegKant {
  id: string;
  name: string;
  createdAt: Date;
  domeinen: string[];
  scans: number;
  laatstGebruikt: Date | null;
}

export interface SamenvoegInfo {
  /** De organisatie die verdwijnt. */
  van: SamenvoegKant;
  /** De organisatie die blijft. */
  naar: SamenvoegKant;
  /** Leeg = samenvoegen kan. Anders de redenen waarom niet, in gewone taal. */
  blokkades: string[];
  /** De kopie heeft een proefperiode die stopt (het pakket van `naar` blijft gelden). */
  proefStopt: boolean;
  /** Wie na het samenvoegen ook bij de gegevens van de kopie kan (via de organisatie die blijft). */
  naarToegang: { gebruikers: number; itPartners: string[]; vingerafdruk: string };
}

/**
 * Elke tabel met een verwijzing naar `organization` staat op precies één van deze twee lijsten
 * (een test bewaakt dat). Een nieuwe tabel gaat dus nooit vanzelf mee: wie hem toevoegt, kiest.
 */

/**
 * Verwijzingen naar `organization` met een andere kolomnaam dan organization_id. Ook die staan
 * hier bewust (een test faalt bij een nieuwe), met wat er bij samenvoegen mee gebeurt.
 */
export const SAMENVOEGEN_ANDERE_KOLOMMEN = new Map<string, string>([
  ['action_task.done_via', 'partner via wie het gebeurde; SET NULL, raakt de kopie niet'],
  ['action_task.updated_via', 'idem'],
  ['action_task_log.via_partner_org', 'idem'],
  ['partner_access.client_org_id', 'lopende toegang blokkeert; ingetrokken verdwijnt met de kopie (ids in logboek)'],
  ['partner_access.partner_org_id', 'alleen bij partnerorganisaties; die voegen we niet samen'],
  ['partner_commissie.client_org_id', 'RESTRICT: verwijderen van de kopie faalt, alles terug'],
  ['partner_commissie.partner_org_id', 'alleen bij partnerorganisaties'],
  ['partner_uitbetaling.partner_org_id', 'alleen bij partnerorganisaties'],
]);

/** Gaat mee naar de organisatie die blijft (met ontdubbeling op de unieke sleutels). */
export const SAMENVOEGEN_MEE = new Set([
  'action_task',
  'ai_call', // kostengeschiedenis; telt niet voor limieten
  'answer',
  'assistent_gesprek',
  'backup_melding',
  'bewaking_mail',
  'bewaking_signaal',
  'cloud_partij',
  'cloud_partij_afgewezen',
  'datalek_adres',
  'datalek_controle',
  'datalek_instelling',
  'datalek_treffer',
  'datalek_zoekopdracht',
  'dkim_selector',
  'dmarc_afzender',
  'dmarc_rapport',
  'dmarc_rij',
  'domein_suggestie_afgewezen',
  'dreiging_toets',
  'gratis_check',
  'kantooraansluiting',
  'nagemaakt_beoordeling',
  'netwerk_connector',
  'ontvangst_adres',
  'org_contact',
  'org_note',
  'reputatie_ronde',
  'reputatie_stand',
  'scanopdracht',
  'shodan_adres',
  'shodan_monitor',
  'shodan_waarneming',
  'signup',
  'source', // alleen zonder geheimen: met source_secret blokkeert het samenvoegen
  'startgids_stap',
  'support_ticket',
  'systeem',
  'system_error',
  'website_bereikbaarheid',
  'weekmail_verzonden',
  'wp_koppeling',
  'zelfopgave',
]);

/** Gaat niet mee: apart afgehandeld, blokkeert het samenvoegen, of hoort echt bij de kopie. */
export const SAMENVOEGEN_NIET = new Set([
  // Apart en eerst, met ontdubbeling:
  'domain',
  'asset',
  'asset_identifier',
  // Alleen-toevoegen: wordt gekopieerd in plaats van verplaatst.
  'action_task_log',
  // Versleuteld met de organisatie-id in de sleutelcontext: kan niet zomaar mee, blokkeert.
  'meldkanaal',
  'meldkanaal_bericht',
  'source_secret',
  // Per gebruiker of toegang tot de kopie: vervalt met de kopie.
  'membership',
  'membership_blokkade',
  'invitation',
  'org_laatst_gebruikt',
  'melding_gelezen',
  'melding_gelezen_tot',
  // Geld, partners, audits, support: blokkeert het samenvoegen als er iets is.
  'subscription',
  'payment',
  'payment_customer',
  'payment_mandate',
  'invoice',
  'vat_check',
  'collection_item',
  'collection_followup',
  'partner_profiel',
  'audit_order',
  'agent_proposal',
  'deal',
  // Tellers en limieten per organisatie (een limiet die support voor de kopie zette, hoort
  // niet bij de organisatie die blijft).
  'usage_daily',
  'usage_limit_override',
]);

async function kant(q: Queryable, userId: string, organizationId: string): Promise<SamenvoegKant & { kind: string }> {
  const r = await one<{ id: string; name: string; kind: string; created_at: Date; domeinen: string[] | null; scans: number; at: Date | null }>(
    q,
    `SELECT o.id, o.name, o.kind, o.created_at,
            (SELECT array_agg(name ORDER BY name) FROM domain WHERE organization_id = o.id) AS domeinen,
            (SELECT count(*)::int FROM scan s JOIN domain d ON d.id = s.domain_id WHERE d.organization_id = o.id) AS scans,
            (SELECT at FROM org_laatst_gebruikt WHERE user_id = $2 AND organization_id = o.id) AS at
       FROM organization o WHERE o.id = $1`,
    [organizationId, userId],
  );
  if (!r) throw notFound('Deze organisatie');
  return { id: r.id, name: r.name, kind: r.kind, createdAt: r.created_at, domeinen: r.domeinen ?? [], scans: r.scans, laatstGebruikt: r.at };
}

/** Wat ervoor zorgt dat de kopie niet automatisch mag opgaan in de andere. */
async function samenvoegBlokkades(q: Queryable, userId: string, vanId: string, naarId: string): Promise<{ blokkades: string[]; proef: boolean }> {
  const c = await one<{
    leden: number;
    partners: number;
    geld: number;
    betaald: number;
    audits: number;
    voorstellen: number;
    proef: number;
    deals: number;
    incasso: number;
    geheimen: number;
    ontvangst: number;
    dubbeleAssets: number;
  }>(
    q,
    `SELECT
       (SELECT count(*)::int FROM asset a WHERE a.organization_id = $1
          AND EXISTS (SELECT 1 FROM asset b WHERE b.organization_id = $3 AND b.type = a.type AND b.value = a.value)) AS "dubbeleAssets",
       (SELECT count(*)::int FROM ontvangst_adres a WHERE a.organization_id = $1
          AND EXISTS (SELECT 1 FROM ontvangst_adres b WHERE b.organization_id = $3 AND b.dienst = a.dienst)) AS ontvangst,
       ((SELECT count(*) FROM meldkanaal WHERE organization_id = $1) + (SELECT count(*) FROM source_secret WHERE organization_id = $1))::int AS geheimen,
       (SELECT count(*)::int FROM deal WHERE organization_id = $1) AS deals,
       ((SELECT count(*) FROM payment_customer WHERE organization_id = $1) + (SELECT count(*) FROM collection_item WHERE organization_id = $1)
        + (SELECT count(*) FROM collection_followup WHERE organization_id = $1))::int AS incasso,
       (SELECT count(*)::int FROM membership WHERE organization_id = $1 AND user_id <> $2) AS leden,
       (SELECT count(*)::int FROM partner_access WHERE (client_org_id = $1 OR partner_org_id = $1) AND revoked_at IS NULL) AS partners,
       ((SELECT count(*) FROM payment WHERE organization_id = $1) + (SELECT count(*) FROM invoice WHERE organization_id = $1)
        + (SELECT count(*) FROM payment_mandate WHERE organization_id = $1)
        + (SELECT count(*) FROM partner_commissie WHERE client_org_id = $1 OR partner_org_id = $1))::int AS geld,
       (SELECT count(*)::int FROM subscription WHERE organization_id = $1 AND status IN ('actief', 'achterstallig', 'opgezegd')) AS betaald,
       (SELECT count(*)::int FROM audit_order WHERE organization_id = $1) AS audits,
       (SELECT count(*)::int FROM agent_proposal WHERE organization_id = $1) AS voorstellen,
       (SELECT count(*)::int FROM subscription WHERE organization_id = $1 AND status = 'proef') AS proef`,
    [vanId, userId, naarId],
  );
  const b: string[] = [];
  // Dezelfde asset in allebei (bijv. twee domeinen op hetzelfde IP-adres): de scanresultaten
  // daarvan hangen aan tabellen zonder organisatie en zouden met de kopie verdwijnen. Liever
  // niets doen dan iets kwijtraken.
  if (c!.dubbeleAssets) {
    b.push(
      `${c!.dubbeleAssets === 1 ? 'Eén server of website staat' : `${c!.dubbeleAssets} servers of websites staan`} in allebei (bijvoorbeeld hetzelfde IP-adres). Dat kunnen we nog niet vanzelf samenvoegen zonder scangeschiedenis kwijt te raken. Neem contact op met support, dan doen wij het.`,
    );
  }
  if (c!.ontvangst) {
    b.push(
      'Beide organisaties hebben een eigen ontvangstadres voor DMARC-rapporten of back-upmeldingen. Zet in je DMARC-record en je back-upsoftware eerst het adres van de organisatie die blijft, en haal het adres in de kopie weg. Anders komen er na het samenvoegen geen rapporten meer binnen.',
    );
  }
  if (c!.betaald) b.push('Op de organisatie die verdwijnt loopt een abonnement. Zeg dat eerst op bij Abonnement, of vraag support om te helpen.');
  if (c!.incasso) b.push('Bij de organisatie die verdwijnt horen betaal- of incassogegevens. Die moeten we bewaren; neem contact op met support.');
  if (c!.geheimen) {
    b.push(
      'Bij de organisatie die verdwijnt staan meldkanalen (Teams, Slack, webhook) of koppelingen met een wachtwoord. Die zijn beveiligd voor die ene organisatie en kunnen niet mee. Stel ze opnieuw in bij de organisatie die blijft en haal ze weg uit de kopie; daarna kun je samenvoegen.',
    );
  }
  if (c!.deals) b.push('Bij de organisatie die verdwijnt hoort een Qbicle Audit-dossier; neem contact op met support.');
  if (c!.geld) b.push('Bij de organisatie die verdwijnt horen betalingen, facturen of een machtiging. Die moeten we bewaren; neem contact op met support.');
  if (c!.audits) b.push('Voor de organisatie die verdwijnt is een Qbicle Audit besteld; neem contact op met support.');
  if (c!.leden) b.push(`Bij de organisatie die verdwijnt ${c!.leden === 1 ? 'kan nog 1 andere gebruiker' : `kunnen nog ${c!.leden} andere gebruikers`}. Haal ${c!.leden === 1 ? 'die' : 'hen'} daar eerst weg bij Account.`);
  if (c!.partners) b.push('Bij de organisatie die verdwijnt is een IT-partner gekoppeld. Trek die toegang eerst in bij Account.');
  if (c!.voorstellen) b.push('Bij de organisatie die verdwijnt staan supportgegevens die we moeten bewaren; neem contact op met support.');
  return { blokkades: b, proef: c!.proef > 0 };
}

export async function organizationMergeInfo(p: Platform, userId: string, vanId: string, naarId: string): Promise<SamenvoegInfo> {
  return mergeInfo(p.pool, userId, vanId, naarId);
}

/** Ook binnen de transactie opnieuw gebruikt, met beide organisaties op slot. */
async function mergeInfo(q: Queryable, userId: string, vanId: string, naarId: string): Promise<SamenvoegInfo> {
  if (!isUuid(vanId) || !isUuid(naarId)) throw notFound('Deze organisatie');
  if (vanId === naarId) throw new PlatformError('ongeldige_invoer', 'Kies twee verschillende organisaties.');
  // Alleen de eigenaar (direct lid, nooit via een partner) ziet deze pagina en de blokkades:
  // die vertellen iets over abonnement, betalingen en andere partners.
  await authorize(q, userId, vanId, 'partners:beheren');
  await authorize(q, userId, naarId, 'partners:beheren');
  const van = await kant(q, userId, vanId);
  const naar = await kant(q, userId, naarId);
  const rollen = await many<{ organization_id: string; role: string }>(
    q,
    'SELECT organization_id, role FROM membership WHERE user_id = $1 AND organization_id = ANY($2::uuid[])',
    [userId, [vanId, naarId]],
  );
  const eigenaar = (id: string) => rollen.some((r) => r.organization_id === id && r.role === 'eigenaar');
  const blokkades: string[] = [];
  if (!samenvoegenAan(userId)) blokkades.push('Samenvoegen staat nog niet aan. Neem contact op met support, dan doen wij het voor je.');
  if (naamSleutel(van.name) !== naamSleutel(naar.name)) blokkades.push('Samenvoegen kan alleen bij twee organisaties met dezelfde naam.');
  if (!eigenaar(vanId) || !eigenaar(naarId)) blokkades.push('Alleen wie van beide organisaties eigenaar is, kan ze samenvoegen.');
  if (van.kind !== 'klant' || naar.kind !== 'klant') blokkades.push('Een partnerorganisatie voeg je samen via support.');
  const dubbel = van.domeinen.filter((d) => naar.domeinen.includes(d));
  if (dubbel.length) {
    blokkades.push(`${dubbel.join(', ')} staat in allebei. Verwijder het eerst uit de organisatie die verdwijnt; daarna kun je samenvoegen.`);
  }
  const r = await samenvoegBlokkades(q, userId, vanId, naarId);
  blokkades.push(...r.blokkades);
  const toegang = await one<{ gebruikers: number; partners: string[] | null; vingerafdruk: string }>(
    q,
    `SELECT ((SELECT count(*) FROM membership WHERE organization_id = $1 AND user_id <> $2)
             + (SELECT count(*) FROM invitation WHERE organization_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()))::int AS gebruikers,
            (SELECT array_agg(o.name ORDER BY o.name) FROM partner_access pa JOIN organization o ON o.id = pa.partner_org_id
              WHERE pa.client_org_id = $1 AND pa.revoked_at IS NULL) AS partners,
            md5(coalesce((SELECT string_agg(user_id::text, ',' ORDER BY user_id) FROM membership WHERE organization_id = $1), '') || '|' ||
                coalesce((SELECT string_agg(id::text, ',' ORDER BY id) FROM invitation
                           WHERE organization_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()), '') || '|' ||
                coalesce((SELECT string_agg(partner_org_id::text, ',' ORDER BY partner_org_id) FROM partner_access
                           WHERE client_org_id = $1 AND revoked_at IS NULL), '')) AS vingerafdruk`,
    [naarId, userId],
  );
  const strip = ({ kind: _k, ...k }: SamenvoegKant & { kind: string }): SamenvoegKant => k;
  return {
    van: strip(van),
    naar: strip(naar),
    blokkades,
    proefStopt: r.proef,
    naarToegang: { gebruikers: toegang!.gebruikers, itPartners: toegang!.partners ?? [], vingerafdruk: toegang!.vingerafdruk },
  };
}

/** Vingerafdruk van wie er na het samenvoegen bij de gegevens kan (ids van gebruikers en partners). */
export function toegangVingerafdruk(t: SamenvoegInfo['naarToegang']): string {
  return t.vingerafdruk;
}

/** Unieke sleutels (alleen gewone kolommen) per tabel die organization_id bevatten. */
async function uniekeSleutels(q: Queryable): Promise<Map<string, string[][]>> {
  const rows = await many<{ tabel: string; kolommen: string[]; expressie: boolean }>(
    q,
    `SELECT c.relname AS tabel,
            array(SELECT a.attname FROM unnest(i.indkey) k JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k WHERE k <> 0)::text[] AS kolommen,
            (i.indexprs IS NOT NULL OR i.indpred IS NOT NULL) AS expressie
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE i.indisunique AND n.nspname = current_schema()`,
  );
  const m = new Map<string, string[][]>();
  for (const r of rows) {
    if (!r.kolommen.includes('organization_id')) continue;
    // Een expressie-index (bijv. lower(naam)) of een index met WHERE kunnen we niet netjes
    // vergelijken: een botsing daarop breekt de hele transactie af (er verandert niets).
    if (r.expressie) continue;
    m.set(r.tabel, [...(m.get(r.tabel) ?? []), r.kolommen.filter((k) => k !== 'organization_id')]);
  }
  return m;
}

const ident = (x: string) => `"${x.replace(/"/g, '""')}"`;

export interface SamenvoegResultaat {
  naar: string;
  naam: string;
  domeinen: number;
  assets: number;
  /** Tabellen waarvan iets is meegegaan, met het aantal rijen. */
  verplaatst: Record<string, number>;
}

export async function mergeOrganizations(
  p: Platform,
  actor: UserActor,
  vanId: string,
  naarId: string,
  bevestiging: { bevestigd?: boolean; toegang: string },
): Promise<SamenvoegResultaat> {
  const info = await organizationMergeInfo(p, actor.userId, vanId, naarId);
  if (info.blokkades.length) throw new PlatformError('conflict', info.blokkades[0]!);
  if (bevestiging.bevestigd !== true) {
    throw new PlatformError('ongeldige_invoer', 'Vink aan dat je de twee organisaties wilt samenvoegen. Er is niets veranderd.');
  }
  return withTransaction(p.pool, async (q) => {
    // Beide op slot, altijd in dezelfde volgorde (geen deadlock bij twee tegelijk).
    await q.query('SELECT 1 FROM organization WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[vanId, naarId]]);
    // Alle controles opnieuw, nu beide op slot staan (rol, naam, soort, vlag, domeinen, geld).
    const opnieuw = await mergeInfo(q, actor.userId, vanId, naarId);
    // De pagina toonde wie er daarna bij de gegevens kan; is dat intussen veranderd, dan eerst opnieuw laten zien.
    const toegangGewijzigd = bevestiging.toegang !== toegangVingerafdruk(opnieuw.naarToegang);
    if (opnieuw.blokkades.length || toegangGewijzigd) {
      throw new PlatformError('conflict', 'Er is net iets veranderd aan deze organisaties. Ververs de pagina. Er is niets samengevoegd.');
    }

    // 1. Domeinen, met hun scans, assets en bevindingen (zelfde logica als één domein verplaatsen).
    const domeinen = await many<{ id: string }>(q, 'SELECT id FROM domain WHERE organization_id = $1 ORDER BY created_at', [vanId]);
    let assets = 0;
    for (const d of domeinen) assets += (await verplaatsDomeinIn(q, d.id, vanId, naarId)).length;

    // 2. Assets zonder domein (handmatig, uit koppelingen). Een dubbele blijft achter.
    const los = await many<{ id: string }>(
      q,
      `UPDATE asset a SET organization_id = $2
        WHERE a.organization_id = $1
          AND NOT EXISTS (SELECT 1 FROM asset x WHERE x.organization_id = $2 AND x.type = a.type AND x.value = a.value)
        RETURNING a.id`,
      [vanId, naarId],
    );
    const losIds = los.map((r) => r.id);
    if (losIds.length) {
      await q.query(
        `DELETE FROM asset_identifier i WHERE i.asset_id = ANY($1::uuid[])
           AND EXISTS (SELECT 1 FROM asset_identifier x WHERE x.organization_id = $2 AND x.type = i.type AND x.value = i.value AND x.scope = i.scope)`,
        [losIds, naarId],
      );
      await q.query('UPDATE asset_identifier SET organization_id = $2 WHERE asset_id = ANY($1::uuid[])', [losIds, naarId]);
    }
    assets += losIds.length;

    // 3. Al het andere dat naar de organisatie verwijst. De lijst komt uit de database zelf,
    //    Elke tabel staat bewust op SAMENVOEGEN_MEE of SAMENVOEGEN_NIET; een onbekende breekt
    //    het samenvoegen af. Wat de organisatie die blijft al heeft
    //    (zelfde unieke sleutel), blijft in de kopie en verdwijnt met haar: dat was dubbel.
    const tabellen = await many<{ tabel: string }>(
      q,
      `SELECT DISTINCT t.relname AS tabel
         FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
         JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.contype = 'f' AND c.confrelid = 'organization'::regclass AND a.attname = 'organization_id'
          AND n.nspname = current_schema()
        ORDER BY 1`,
    );
    const sleutels = await uniekeSleutels(q);
    const verplaatst: Record<string, number> = {};
    const achtergebleven: Record<string, number> = {};
    for (const { tabel } of tabellen) {
      if (SAMENVOEGEN_NIET.has(tabel)) continue;
      if (!SAMENVOEGEN_MEE.has(tabel)) {
        // Nieuwe tabel die nog niemand heeft ingedeeld: liever niets doen dan raden.
        throw new PlatformError('conflict', 'Samenvoegen kan nu even niet. Er is niets veranderd. Neem contact op met support.');
      }
      const nietDubbel = (sleutels.get(tabel) ?? [])
        .map(
          (kol) =>
            ` AND NOT EXISTS (SELECT 1 FROM ${ident(tabel)} x WHERE x.organization_id = $2${kol.map((k) => ` AND x.${ident(k)} IS NOT DISTINCT FROM t.${ident(k)}`).join('')})`,
        )
        .join('');
      try {
        const r = await q.query(`UPDATE ${ident(tabel)} t SET organization_id = $2 WHERE t.organization_id = $1${nietDubbel}`, [vanId, naarId]);
        if (r.rowCount) verplaatst[tabel] = r.rowCount;
      } catch (err) {
        // Een botsing die we niet rij voor rij kunnen ontdubbelen (bijv. een cloudpartij met
        // dezelfde naam in allebei), of een tabel die niet gewijzigd mag worden: dan liever
        // niets doen dan een hele tabel kwijtraken. De transactie draait alles terug.
        const code = (err as { code?: string }).code;
        if (code === '23505' || code === '23503' || code === 'P0001') {
          throw new PlatformError(
            'conflict',
            'Een deel van de gegevens staat in allebei en kan niet vanzelf samen. Er is niets veranderd. Neem contact op met support, dan doen wij het.',
          );
        }
        throw err;
      }
      const rest = await one<{ n: number }>(q, `SELECT count(*)::int AS n FROM ${ident(tabel)} WHERE organization_id = $1`, [vanId]);
      if (rest!.n) achtergebleven[tabel] = rest!.n;
    }

    // Ingetrokken partnertoegang van de kopie hoort bij de kopie (die partner had hier nooit
    // toegang): die verdwijnt met de kopie; de ids staan in de logboekregel.
    const oudePartners = await many<{ id: string }>(q, 'SELECT id FROM partner_access WHERE client_org_id = $1 AND revoked_at IS NOT NULL', [vanId]);

    // 3b. Verwijzingen naar een dubbele asset die in de kopie achterbleef: naar dezelfde asset
    //     in de organisatie die blijft (bijv. een WordPress-koppeling op dezelfde website).
    const verwijzingen = await many<{ tabel: string; kolom: string; doel: string; doelkolom: string }>(
      q,
      `SELECT t.relname AS tabel, a.attname AS kolom, d.relname AS doel, da.attname AS doelkolom
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
         JOIN pg_class d ON d.oid = c.confrelid
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         JOIN pg_attribute da ON da.attrelid = c.confrelid AND da.attnum = c.confkey[1]
        WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND n.nspname = current_schema()
          AND c.confrelid <> 'organization'::regclass
          AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.conrelid AND x.attname = 'organization_id' AND NOT x.attisdropped)
          AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.confrelid AND x.attname = 'organization_id' AND NOT x.attisdropped)`,
    );
    try {
      for (const v of verwijzingen.filter((x) => x.doel === 'asset' && x.doelkolom === 'id')) {
        await q.query(
          `UPDATE ${ident(v.tabel)} t SET ${ident(v.kolom)} = n.id
             FROM asset o JOIN asset n ON n.organization_id = $2 AND n.type = o.type AND n.value = o.value
            WHERE t.organization_id = $2 AND o.id = t.${ident(v.kolom)} AND o.organization_id = $1`,
          [vanId, naarId],
        );
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505' || code === '23503') {
        throw new PlatformError('conflict', 'Een deel van de gegevens staat in allebei en kan niet vanzelf samen. Er is niets veranderd. Neem contact op met support, dan doen wij het.');
      }
      throw err;
    }
    // Controle: niets in de organisatie die blijft mag nog naar iets in de kopie wijzen, want
    // dat zou met de kopie verdwijnen. Anders alles terug.
    for (const v of verwijzingen) {
      const los = await one<{ n: number }>(
        q,
        `SELECT count(*)::int AS n FROM ${ident(v.tabel)} t JOIN ${ident(v.doel)} d ON d.${ident(v.doelkolom)} = t.${ident(v.kolom)}
          WHERE t.organization_id = $2 AND d.organization_id = $1`,
        [vanId, naarId],
      );
      if (los!.n > 0) {
        throw new PlatformError('conflict', 'Een deel van de gegevens hangt nog aan de kopie en kan niet vanzelf mee. Er is niets veranderd. Neem contact op met support, dan doen wij het.');
      }
    }

    // 4. Het actielogboek is alleen-toevoegen: kopiëren naar de organisatie die blijft.
    const logKolommen = await many<{ column_name: string }>(
      q,
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'action_task_log'
          AND column_name NOT IN ('id', 'organization_id') AND is_identity = 'NO' AND is_generated = 'NEVER'
        ORDER BY ordinal_position`,
    );
    const kol = logKolommen.map((k) => ident(k.column_name)).join(', ');
    const log = await q.query(
      `INSERT INTO action_task_log (organization_id, ${kol}) SELECT $2, ${kol} FROM action_task_log WHERE organization_id = $1 ORDER BY seq`,
      [vanId, naarId],
    );
    if (log.rowCount) verplaatst.action_task_log = log.rowCount;

    // 5. Logboek en de lege kopie weg. Wat nog in de kopie staat, was dubbel.
    const detail = {
      van: vanId,
      van_naam: opnieuw.van.name,
      van_aangemaakt: opnieuw.van.createdAt.toISOString(),
      naar: naarId,
      domeinen: opnieuw.van.domeinen,
      assets,
      verplaatst,
      // Ingetrokken partnertoegang van de kopie (verdwijnt met de kopie).
      partnertoegang_uit_kopie: oudePartners.map((r) => r.id),
      // Wat in de kopie bleef omdat de organisatie die blijft het al had; verdwijnt met de kopie.
      achtergebleven,
      proef_gestopt: opnieuw.proefStopt,
    };
    await audit(q, actor, { organizationId: vanId, action: 'org.samengevoegd', subject: naarId, detail });
    await audit(q, actor, { organizationId: naarId, action: 'org.samengevoegd', subject: vanId, detail });
    try {
      await q.query('DELETE FROM organization WHERE id = $1', [vanId]);
    } catch (err) {
      // Iets dat bewaard moet blijven (RESTRICT) hangt nog aan de kopie: alles terug.
      if ((err as { code?: string }).code === '23503') {
        throw new PlatformError('conflict', 'Een deel van de gegevens moet bewaard blijven en kan niet mee. Er is niets veranderd. Neem contact op met support, dan doen wij het.');
      }
      throw err;
    }
    await q.query(
      `INSERT INTO org_laatst_gebruikt (user_id, organization_id) VALUES ($1, $2)
       ON CONFLICT (user_id, organization_id) DO UPDATE SET at = now()`,
      [actor.userId, naarId],
    );
    return { naar: naarId, naam: opnieuw.naar.name, domeinen: domeinen.length, assets, verplaatst };
  });
}
