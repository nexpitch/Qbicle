import { HERINNERING_MAX_DAGEN, HERINNERING_MIN_DAGEN, HERINNERING_SOORTEN, HERINNERINGEN, herinneringDagen, type HerinneringDagen, type HerinneringSoort } from '@qbicle/score';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { one } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';

/**
 * Instelling per organisatie: hoeveel dagen van tevoren Qbicle herinnert aan iets met een
 * vervaldatum. De herinnering zelf is een gewone bevinding (scanner), plus een melding
 * op het overzicht en een mail (worker). Eén plek, geen losse agenda.
 */
export interface HerinneringInstelling {
  soort: HerinneringSoort;
  label: string;
  dagen: number;
  standaard: number;
}

export async function getHerinneringen(p: Platform, userId: string, organizationId: string): Promise<HerinneringInstelling[]> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  const r = await one<{ herinnering_dagen: HerinneringDagen }>(p.pool, 'SELECT herinnering_dagen FROM organization WHERE id = $1', [organizationId]);
  return HERINNERING_SOORTEN.map((s) => ({ soort: s, label: HERINNERINGEN[s].label, dagen: herinneringDagen(s, r?.herinnering_dagen), standaard: HERINNERINGEN[s].standaardDagen }));
}

export async function setHerinneringen(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  input: Record<string, unknown>,
): Promise<HerinneringInstelling[]> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  const nieuw: HerinneringDagen = {};
  for (const s of HERINNERING_SOORTEN) {
    const raw = input[s];
    if (raw === undefined || raw === null || raw === '') continue;
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isInteger(n) || n < HERINNERING_MIN_DAGEN || n > HERINNERING_MAX_DAGEN) {
      throw new PlatformError('ongeldige_invoer', `Kies voor ${HERINNERINGEN[s].label} een aantal dagen tussen ${HERINNERING_MIN_DAGEN} en ${HERINNERING_MAX_DAGEN}.`);
    }
    if (n !== HERINNERINGEN[s].standaardDagen) nieuw[s] = n;
  }
  await p.pool.query('UPDATE organization SET herinnering_dagen = $2 WHERE id = $1', [organizationId, JSON.stringify(nieuw)]);
  await audit(p.pool, actor, { organizationId, action: 'herinneringen.gewijzigd', subject: JSON.stringify(nieuw) });
  return getHerinneringen(p, actor.userId, organizationId);
}
