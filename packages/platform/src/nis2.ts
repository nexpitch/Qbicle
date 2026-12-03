import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { one } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

/**
 * Geldt NIS2 (in Nederland: de Cyberbeveiligingswet, Cbw) voor deze klant? (Erik, 2-12-2026)
 *
 * Optioneel en nooit een juridisch oordeel. Qbicle geeft een indicatie op sector ÉN grootte
 * (branche en medewerkers uit het bedrijfsprofiel) en pakket; zekerheid komt alleen van de klant
 * zelf, met één vraag en drie knoppen: "geldt voor ons", "geldt niet", "regelen we al elders".
 * Pas bij "geldt voor ons" bieden we het register van kritieke systemen aan als vast onderdeel.
 *
 * Grondslag (indicatie, jurist controleert de indeling): NIS2-richtlijn (EU) 2022/2555,
 * bijlagen I en II (sectoren) en art. 2 (vanaf middelgroot: 50 medewerkers of meer, of meer dan
 * 10 miljoen euro omzet en balans). Enkele diensten vallen er ongeacht grootte onder (o.a. DNS,
 * domeinregistratie, vertrouwensdiensten, openbare telecom). Omzet vragen we niet, dus een klein
 * bedrijf met veel omzet krijgt "onwaarschijnlijk" terwijl het kan gelden: daarom altijd "check het".
 */

export const NIS2_KEUZES = ['geldt', 'geldt-niet', 'elders'] as const;
export type Nis2Keuze = (typeof NIS2_KEUZES)[number];
export type Nis2Niveau = 'waarschijnlijk' | 'mogelijk' | 'onwaarschijnlijk' | 'onbekend';

/** Branches die meestal in een NIS2-sector vallen (zorg, vervoer, bank, digitale infrastructuur, maakindustrie). */
const SECTOR = new Set(['zorg', 'transport-logistiek', 'financieel', 'ict', 'industrie-productie']);
/** Branches waar het soms geldt (overheid, onderzoek, ICT-dienstverleners in "zakelijke dienstverlening", onbekend). */
const SOMS = new Set(['overheid-nonprofit', 'onderwijs', 'zakelijke-dienstverlening', 'anders']);
const GROOT = new Set(['51-250', '250+']);
const KLEIN = new Set(['1-10', '11-50']);
const GROTE_PAKKETTEN = new Set(['business', 'corporate']);

export const NIS2_BRON = {
  naam: 'NCSC: informatiebrochure Cyberbeveiligingswet',
  url: 'https://www.ncsc.nl/api/media/sites/default/files/Informatiebrochure%20Cyberbeveiligingswet.pdf',
};

export interface Nis2Indicatie {
  niveau: Nis2Niveau;
  /** Eén zin in gewone taal, altijd met "check het": nooit een oordeel. */
  zin: string;
}

export function nis2Indicatie(branche: string | null, medewerkers: string | null, plan: string | null): Nis2Indicatie {
  const groot = medewerkers !== null && GROOT.has(medewerkers);
  const klein = medewerkers !== null && KLEIN.has(medewerkers);
  if (branche && groot && SECTOR.has(branche))
    return { niveau: 'waarschijnlijk', zin: 'Bedrijven in jullie branche en van jullie grootte vallen vaak onder NIS2. Check of het voor jullie geldt.' };
  if (branche && groot && SOMS.has(branche))
    return { niveau: 'mogelijk', zin: 'Bij jullie grootte kan NIS2 gelden, afhankelijk van wat jullie precies doen. Check het.' };
  if (branche === 'ict' && klein)
    return { niveau: 'mogelijk', zin: 'Sommige ICT-diensten, zoals DNS of domeinregistratie, vallen ongeacht de grootte onder NIS2. Check het als jullie zoiets aanbieden.' };
  if (branche && (groot || klein)) return { niveau: 'onwaarschijnlijk', zin: 'Voor jullie branche en grootte geldt NIS2 meestal niet.' };
  if (plan && GROTE_PAKKETTEN.has(plan)) return { niveau: 'mogelijk', zin: 'NIS2 kan voor jullie gelden. Check het.' };
  return { niveau: 'onbekend', zin: 'Vul branche en aantal medewerkers in, dan zeggen we of NIS2 voor jullie kan gelden.' };
}

export interface Nis2Stand {
  keuze: Nis2Keuze | null;
  indicatie: Nis2Indicatie;
  /** Systemen als eigen menu-item. */
  systemenInMenu: boolean;
  /** Herinneren (startgids): nog geen keuze en het kan gelden. */
  checkVragen: boolean;
}

/**
 * Systemen in het menu: als de klant bevestigt dat NIS2 geldt, of (zonder keuze) bij Business of
 * Corporate, waar het register bij het pakket hoort. "Geldt niet" en "elders geregeld" halen het weg.
 */
export function nis2Stand(keuze: Nis2Keuze | null, branche: string | null, medewerkers: string | null, plan: string | null): Nis2Stand {
  const indicatie = nis2Indicatie(branche, medewerkers, plan);
  return {
    keuze,
    indicatie,
    systemenInMenu: keuze === 'geldt' || (keuze === null && plan !== null && GROTE_PAKKETTEN.has(plan)),
    checkVragen: keuze === null && (indicatie.niveau === 'waarschijnlijk' || indicatie.niveau === 'mogelijk'),
  };
}

async function laad(p: Pick<Platform, 'pool'>, organizationId: string): Promise<Nis2Stand> {
  const r = await one<{ nis2: Nis2Keuze | null; branche: string | null; medewerkers: string | null; plan: string | null }>(
    p.pool,
    `SELECT o.nis2, o.branche, o.medewerkers,
            (SELECT plan FROM subscription s WHERE s.organization_id = o.id AND s.status IN ('proef', 'actief', 'achterstallig', 'opgezegd') LIMIT 1) AS plan
       FROM organization o WHERE o.id = $1`,
    [organizationId],
  );
  return nis2Stand(r?.nis2 ?? null, r?.branche ?? null, r?.medewerkers ?? null, r?.plan ?? null);
}

/** Voor het menu: geen autorisatie (de aanroeper heeft de organisatie al geopend). */
export async function nis2VoorMenu(p: Pick<Platform, 'pool'>, organizationId: string): Promise<Nis2Stand> {
  return laad(p, organizationId);
}

export async function getNis2(p: Pick<Platform, 'pool'>, userId: string, organizationId: string): Promise<Nis2Stand> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  return laad(p, organizationId);
}

/** De klant kiest zelf; null zet het terug naar "nog niet gekozen". */
export async function zetNis2(p: Pick<Platform, 'pool'>, actor: Actor & { userId: string }, organizationId: string, keuze: string | null): Promise<Nis2Stand> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  const k = keuze === '' ? null : keuze;
  if (k !== null && !(NIS2_KEUZES as readonly string[]).includes(k)) throw new PlatformError('ongeldige_invoer', 'Onbekende keuze.');
  await p.pool.query('UPDATE organization SET nis2 = $2 WHERE id = $1', [organizationId, k]);
  await audit(p.pool, actor, { organizationId, action: 'org.gewijzigd', subject: organizationId, detail: { nis2: k } });
  return laad(p, organizationId);
}
