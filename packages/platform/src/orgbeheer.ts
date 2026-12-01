import { audit, type Actor } from './audit.ts';
import { findPlan } from './catalog.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction } from './db.ts';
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
