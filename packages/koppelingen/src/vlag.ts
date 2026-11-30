import type { KoppelingId } from './catalogus.ts';

/**
 * Vlag voor échte koppelingen (niet de testmodus). Standaard uit voor iedereen.
 *
 * Aan gaat pas na de externe pentest en securityreview, de hertest en het akkoord van de jurist
 * op de verwerking (zie docs/google-live.md). Tot die tijd alleen voor de eigen organisatie van
 * Qbicle of lokaal testen.
 *
 *   QBICLE_ECHTE_KOPPELINGEN=google-workspace,google-cloud     welke koppelingen echt mogen
 *   QBICLE_ECHTE_KOPPELINGEN_ORGS=<organisatie-id>,...          voor welke organisaties
 *
 * "*" bij organisaties (iedereen) mag alleen buiten productie; in productie geldt het als uit.
 * De echte route in de klantomgeving (bouwplan stap 2) moet altijd eerst deze vlag controleren.
 */
export function echteKoppelingAan(koppeling: KoppelingId, organisatieId: string, env: Record<string, string | undefined> = process.env): boolean {
  const lijst = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!lijst(env.QBICLE_ECHTE_KOPPELINGEN).includes(koppeling)) return false;
  const orgs = lijst(env.QBICLE_ECHTE_KOPPELINGEN_ORGS);
  if (orgs.includes('*')) return env.NODE_ENV !== 'production';
  return orgs.includes(organisatieId);
}
