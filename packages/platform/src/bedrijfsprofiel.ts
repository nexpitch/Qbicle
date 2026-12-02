import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { one } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

/**
 * Bedrijfsprofiel: branche en aantal medewerkers (akkoord Erik 2-12-2026).
 *
 * Optioneel. Nu: adviezen afstemmen op de situatie. Later, vanaf ongeveer 100 klanten:
 * "bedrijven zoals jij" (benchmark). Alleen samengevoegd en geanonimiseerd; dat gebruik moet
 * eerst in voorwaarden en privacyverklaring staan (jurist), en is nog niet gebouwd.
 */
export const BRANCHES = [
  { key: 'zakelijke-dienstverlening', label: 'Zakelijke dienstverlening (advies, bureau, accountant)' },
  { key: 'zorg', label: 'Zorg en welzijn' },
  { key: 'bouw-installatie', label: 'Bouw en installatie' },
  { key: 'detailhandel-webwinkel', label: 'Winkel of webwinkel' },
  { key: 'horeca-recreatie', label: 'Horeca en recreatie' },
  { key: 'industrie-productie', label: 'Industrie en productie' },
  { key: 'transport-logistiek', label: 'Transport en logistiek' },
  { key: 'onderwijs', label: 'Onderwijs' },
  { key: 'overheid-nonprofit', label: 'Overheid, vereniging of stichting' },
  { key: 'ict', label: 'ICT en software' },
  { key: 'financieel', label: 'Financiële dienstverlening' },
  { key: 'juridisch', label: 'Juridisch en notariaat' },
  { key: 'anders', label: 'Iets anders' },
] as const;
export type Branche = (typeof BRANCHES)[number]['key'];

export const MEDEWERKERS = [
  { key: '1-10', label: '1 tot 10' },
  { key: '11-50', label: '11 tot 50' },
  { key: '51-250', label: '51 tot 250' },
  { key: '250+', label: 'Meer dan 250' },
] as const;
export type Medewerkers = (typeof MEDEWERKERS)[number]['key'];

export interface Bedrijfsprofiel {
  branche: Branche | null;
  medewerkers: Medewerkers | null;
}

export function profielCompleet(b: Bedrijfsprofiel): boolean {
  return b.branche !== null && b.medewerkers !== null;
}

export async function getBedrijfsprofiel(p: Pick<Platform, 'pool'>, userId: string, organizationId: string): Promise<Bedrijfsprofiel> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const r = await one<Bedrijfsprofiel>(p.pool, 'SELECT branche, medewerkers FROM organization WHERE id = $1', [organizationId]);
  return { branche: r?.branche ?? null, medewerkers: r?.medewerkers ?? null };
}

export async function zetBedrijfsprofiel(
  p: Pick<Platform, 'pool'>,
  actor: Actor & { userId: string },
  organizationId: string,
  input: { branche?: string | null; medewerkers?: string | null },
): Promise<Bedrijfsprofiel> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  const leeg = (v: string | null | undefined) => (v === undefined || v === null || v === '' ? null : v);
  const branche = leeg(input.branche);
  const medewerkers = leeg(input.medewerkers);
  if (branche !== null && !BRANCHES.some((b) => b.key === branche)) throw new PlatformError('ongeldige_invoer', 'Kies een branche uit de lijst.');
  if (medewerkers !== null && !MEDEWERKERS.some((m) => m.key === medewerkers)) throw new PlatformError('ongeldige_invoer', 'Kies het aantal medewerkers uit de lijst.');
  const r = await one<Bedrijfsprofiel>(
    p.pool,
    'UPDATE organization SET branche = $2, medewerkers = $3 WHERE id = $1 RETURNING branche, medewerkers',
    [organizationId, branche, medewerkers],
  );
  await audit(p.pool, actor, { organizationId, action: 'org.gewijzigd', subject: organizationId, detail: { branche, medewerkers } });
  return { branche: r?.branche ?? null, medewerkers: r?.medewerkers ?? null };
}
