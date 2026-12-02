import { herinneringVoor, HERINNERING_SOORTEN, HERINNERINGEN, WEIGHTS } from '@qbicle/score';
import { datalekLancering, datalekStand, datalekZichtbaar } from './datalek.ts';
import type { Platform } from './context.ts';
import { assetLabel, CRIT_WEIGHT } from './dashboard.ts';
import { many, one } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { achterlopendeDomeinen, type AchterDomein } from './bewaking.ts';

/**
 * Notificaties (het belletje). Eén bron: alles wordt afgeleid uit wat Qbicle al weet
 * (open bevindingen, herinneringen, afgeronde scans, geaccepteerde risico's, koppelingen).
 * Er is dus geen tweede lijst die kan afwijken van Acties of Herinneringen:
 * - een herinnering is dezelfde bevinding die ook in Acties staat, met dezelfde link;
 * - is de bevinding opgelost of geaccepteerd, dan verdwijnt de melding vanzelf;
 * - elke melding heeft een vaste sleutel, zodat "gelezen" blijft kloppen.
 * Alleen "gelezen" slaan we op (melding_gelezen, melding_gelezen_tot).
 */

export type MeldingSoort = 'urgent' | 'bewaking' | 'herinnering' | 'herbeoordelen' | 'koppeling' | 'scan';
export type MeldingGroep = 'aandacht' | 'info';

export interface Notificatie {
  /** Vaste sleutel, bijvoorbeeld 'bevinding:<id>'. */
  sleutel: string;
  soort: MeldingSoort;
  groep: MeldingGroep;
  /** Eén zin. */
  titel: string;
  /** Waar het over gaat (asset, domein of koppeling). */
  over: string | null;
  at: Date;
  /** Link naar de plek waar je het oplost of bekijkt. */
  href: string;
  gelezen: boolean;
}

export interface Notificaties {
  items: Notificatie[];
  ongelezen: number;
  /** Krijgt deze gebruiker meldingen ook per mail? */
  mail: boolean;
  /** Krijgt deze gebruiker de weekmail "Maandag één ding"? */
  weekmail: boolean;
}

/** Koppelingen leven (nog) buiten de database, in testmodus; de web-app geeft hun stand mee. */
export interface KoppelingMeldingInput {
  id: string;
  naam: string;
  status: 'fout' | 'let_op';
  melding: string | null;
  sinds: Date | null;
  /** Optioneel: eigen titel en link (voor meldingen die geen koppeling zijn, zoals de datalekcheck in testmodus). */
  titel?: string;
  href?: string;
}

/** Hoe ver we terugkijken. Ouder is geen nieuws meer; het staat dan in Acties of het logboek. */
export const MELDING_DAGEN = 30;
/** Afgeronde scans tonen we korter: dat is ter info. */
export const MELDING_SCAN_DAGEN = 7;
const MAX = 50;

const SLEUTEL = /^[a-z]+:[A-Za-z0-9:_.-]{1,180}$/;

export const MELDING_GROEP_LABEL: Record<MeldingGroep, string> = {
  aandacht: 'Vraagt aandacht',
  info: 'Ter info',
};

interface Bron {
  findings: { id: string; asset_id: string; type: string; value: string; finding_key: string; title: string; certainty: string; first_seen: Date }[];
  scans: { id: string; name: string; finished_at: Date }[];
  reviews: { action_key: string; review_at: Date }[];
  /** Bewaking: open afwijkingen (urgent of aandacht) die de klant nog moet beoordelen. */
  signalen?: { id: string; ernst: 'crit' | 'warn'; titel: string; label: string; created_at: Date }[];
  /** Bewaking: domeinen die we te lang niet konden controleren. */
  achter?: AchterDomein[];
}

/** Puur, voor tests: zet de bronnen om in meldingen (zonder gelezen-stand). */
export function bouwMeldingen(base: string, b: Bron, koppelingen: KoppelingMeldingInput[] = [], now = new Date()): Omit<Notificatie, 'gelezen'>[] {
  const out: Omit<Notificatie, 'gelezen'>[] = [];
  const grens = now.getTime() - MELDING_DAGEN * 86_400_000;
  for (const f of b.findings) {
    const label = assetLabel(f);
    const actie = WEIGHTS[f.finding_key]?.action;
    const uitleg = `${base}/assets/${f.asset_id}${actie ? `?uitleg=${encodeURIComponent(actie)}#uitleg` : ''}`;
    if (herinneringVoor(f.finding_key)) {
      // Herinneringen blijven staan zolang de bevinding open is (ook na 30 dagen): het verloopt echt.
      out.push({ sleutel: `herinnering:${f.id}`, soort: 'herinnering', groep: 'aandacht', titel: `Herinnering: ${f.title}`, over: label, at: f.first_seen, href: uitleg });
      continue;
    }
    if (f.first_seen.getTime() < grens) continue;
    const w = WEIGHTS[f.finding_key];
    if (!w || w.b < CRIT_WEIGHT) continue;
    if (f.certainty !== 'vastgesteld' && f.certainty !== 'opgegeven') continue;
    out.push({ sleutel: `bevinding:${f.id}`, soort: 'urgent', groep: 'aandacht', titel: f.title, over: label, at: f.first_seen, href: uitleg });
  }
  for (const s of b.signalen ?? []) {
    out.push({
      sleutel: `bewaking:${s.id}`,
      soort: s.ernst === 'crit' ? 'urgent' : 'bewaking',
      groep: 'aandacht',
      titel: s.ernst === 'crit' ? `Direct nakijken: ${s.titel}` : s.titel,
      over: s.label,
      at: s.created_at,
      href: `${base}/bewaking#afwijkend`,
    });
  }
  for (const a of b.achter ?? []) {
    out.push({
      // Per dag van de laatste geslaagde controle: lukt het weer en loopt het daarna opnieuw achter, dan is het een nieuwe melding.
      sleutel: `achter:${a.name}:${a.laatstOk.toISOString().slice(0, 10)}`,
      soort: 'bewaking',
      groep: 'aandacht',
      titel: `${a.name} is al een tijd niet gecontroleerd`,
      over: 'Dat betekent niet dat alles in orde is.',
      at: a.laatstOk,
      href: `${base}/bewaking`,
    });
  }
  for (const r of b.reviews) {
    out.push({
      sleutel: `herbeoordelen:${r.action_key}:${r.review_at.toISOString().slice(0, 10)}`,
      soort: 'herbeoordelen',
      groep: 'aandacht',
      titel: 'Een geaccepteerd risico moet opnieuw beoordeeld worden',
      over: null,
      at: r.review_at,
      href: `${base}/acties#actie-${r.action_key}`,
    });
  }
  for (const k of koppelingen) {
    out.push({
      sleutel: `koppeling:${k.id}:${k.status}`,
      soort: 'koppeling',
      groep: 'aandacht',
      titel: k.titel ?? (k.status === 'fout' ? `De koppeling met ${k.naam} werkt niet meer` : `De koppeling met ${k.naam} vraagt aandacht`),
      over: k.melding,
      at: k.sinds ?? now,
      href: k.href ?? `${base}/koppelingen/${k.id}`,
    });
  }
  for (const s of b.scans) {
    out.push({ sleutel: `scan:${s.id}`, soort: 'scan', groep: 'info', titel: `Scan van ${s.name} is klaar`, over: null, at: s.finished_at, href: `${base}/scans/${s.id}` });
  }
  out.sort((x, y) => (x.groep === y.groep ? y.at.getTime() - x.at.getTime() : x.groep === 'aandacht' ? -1 : 1));
  return out.slice(0, MAX);
}

async function laadBronnen(p: Platform, organizationId: string): Promise<Bron> {
  const herinneringKeys = HERINNERING_SOORTEN.flatMap((s) => HERINNERINGEN[s].findingKeys);
  const urgentKeys = Object.entries(WEIGHTS)
    .filter(([, w]) => w.b >= CRIT_WEIGHT)
    .map(([k]) => k);
  const [findings, scans, reviews, signalen, achter] = await Promise.all([
    many<Bron['findings'][number]>(
      p.pool,
      `SELECT f.id, f.asset_id, a.type, a.value, f.finding_key, f.title, f.certainty, f.first_seen
         FROM finding f JOIN asset a ON a.id = f.asset_id
        WHERE a.organization_id = $1 AND a.status = 'actief' AND f.resolved_at IS NULL AND f.accepted_at IS NULL
          AND (f.finding_key = ANY($2::text[]) OR (f.finding_key = ANY($3::text[]) AND f.first_seen > now() - make_interval(days => $4)))
        ORDER BY f.first_seen DESC LIMIT 200`,
      [organizationId, herinneringKeys, urgentKeys, MELDING_DAGEN],
    ),
    many<Bron['scans'][number]>(
      p.pool,
      `SELECT s.id, d.name, s.finished_at FROM scan s JOIN domain d ON d.id = s.domain_id
        WHERE d.organization_id = $1 AND s.status = 'klaar' AND s.check_keys IS NULL AND s.finished_at > now() - make_interval(days => $2)
        ORDER BY s.finished_at DESC LIMIT 20`,
      [organizationId, MELDING_SCAN_DAGEN],
    ),
    many<Bron['reviews'][number]>(
      p.pool,
      `SELECT action_key, review_at FROM action_task WHERE organization_id = $1 AND status = 'genegeerd' AND review_at IS NOT NULL AND review_at <= now()`,
      [organizationId],
    ),
    many<NonNullable<Bron['signalen']>[number]>(
      p.pool,
      `SELECT s.id, s.ernst, s.titel, CASE WHEN a.type = 'website' THEN regexp_replace(a.value, '^https?://', '') ELSE a.value END AS label, s.created_at
         FROM bewaking_signaal s JOIN asset a ON a.id = s.asset_id
        WHERE s.organization_id = $1 AND s.status IN ('nieuw', 'niet_herkend') AND s.ernst IN ('crit', 'warn')
        ORDER BY s.created_at DESC LIMIT 20`,
      [organizationId],
    ),
    achterlopendeDomeinen(p.pool, organizationId),
  ]);
  return { findings, scans, reviews, signalen, achter };
}

/** De meldingen van een organisatie voor deze gebruiker, met wat hij al las. */
export async function getMeldingen(p: Platform, userId: string, organizationId: string, koppelingen: KoppelingMeldingInput[] = []): Promise<Notificaties> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const [bron, tot, gelezen, u] = await Promise.all([
    laadBronnen(p, organizationId),
    one<{ tot: Date }>(p.pool, 'SELECT tot FROM melding_gelezen_tot WHERE user_id = $1 AND organization_id = $2', [userId, organizationId]),
    many<{ sleutel: string }>(p.pool, 'SELECT sleutel FROM melding_gelezen WHERE user_id = $1 AND organization_id = $2', [userId, organizationId]),
    one<{ meldingen_mail: boolean; weekmail: boolean }>(p.pool, 'SELECT meldingen_mail, weekmail FROM app_user WHERE id = $1', [userId]),
  ]);
  const las = new Set(gelezen.map((g) => g.sleutel));
  // Datalekcheck in testmodus: één vaste melding voor wie hem test (alleen organisaties met een testdomein).
  const extra = [...koppelingen];
  if (datalekStand() === 'test' && (await datalekZichtbaar(p.pool, organizationId))) {
    const l = datalekLancering();
    const open = l.stappen.filter((x) => !x.klaar).length;
    extra.push({
      id: 'datalekcheck',
      naam: 'Datalekcheck',
      status: 'let_op',
      titel: `Datalekcheck staat in testmodus: nog ${open} ${open === 1 ? 'stap' : 'stappen'} voor klanten`,
      melding: l.stappen.map((x, i) => `${i + 1}. ${x.titel}${x.klaar ? ' (klaar)' : ''}`).join(' · '),
      sinds: null,
      href: `/o/${organizationId}/datalekken`,
    });
  }
  const items = bouwMeldingen(`/o/${organizationId}`, bron, extra).map((m) => ({
    ...m,
    gelezen: las.has(m.sleutel) || Boolean(tot && m.at <= tot.tot),
  }));
  return { items, ongelezen: items.filter((m) => !m.gelezen).length, mail: u?.meldingen_mail ?? true, weekmail: u?.weekmail ?? true };
}

/** Alleen het aantal ongelezen (voor het puntje bij het belletje). */
export async function countOngelezen(p: Platform, userId: string, organizationId: string, koppelingen: KoppelingMeldingInput[] = []): Promise<number> {
  return (await getMeldingen(p, userId, organizationId, koppelingen)).ongelezen;
}

/** Eén melding als gelezen markeren, of (zonder sleutel) alles tot nu. */
export async function markeerGelezen(p: Platform, userId: string, organizationId: string, sleutel?: string): Promise<void> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (sleutel === undefined) {
    await p.pool.query(
      `INSERT INTO melding_gelezen_tot (user_id, organization_id, tot) VALUES ($1, $2, now())
       ON CONFLICT (user_id, organization_id) DO UPDATE SET tot = now()`,
      [userId, organizationId],
    );
    // Losse markeringen van vóór nu zijn overbodig geworden.
    await p.pool.query('DELETE FROM melding_gelezen WHERE user_id = $1 AND organization_id = $2', [userId, organizationId]);
    return;
  }
  if (!SLEUTEL.test(sleutel)) throw new PlatformError('ongeldige_invoer', 'Onbekende melding.');
  await p.pool.query(
    `INSERT INTO melding_gelezen (user_id, organization_id, sleutel) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, organization_id, sleutel) DO NOTHING`,
    [userId, organizationId, sleutel],
  );
  await p.pool.query(`DELETE FROM melding_gelezen WHERE user_id = $1 AND gelezen_op < now() - interval '60 days'`, [userId]);
}

/** E-mail bij meldingen: één schakelaar per gebruiker (geldt voor al zijn organisaties). */
export async function setMeldingenMail(p: Platform, userId: string, aan: boolean): Promise<void> {
  await p.pool.query('UPDATE app_user SET meldingen_mail = $2 WHERE id = $1', [userId, aan]);
}
