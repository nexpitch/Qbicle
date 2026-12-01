/**
 * Versies van het privacybeleid en de algemene voorwaarden. Wie zich registreert, vinkt aan dat
 * hij akkoord gaat; we bewaren welke versie en wanneer (tabel terms_acceptance).
 *
 * Verander de versie zodra de tekst inhoudelijk wijzigt. Beide teksten zijn nog een concept:
 * de jurist moet ze nalopen voordat Qbicle live gaat (Erik, 30-11-2026).
 */
export const VOORWAARDEN_VERSIE = '2026-11-30-concept';
export const PRIVACY_VERSIE = '2026-11-30-concept';
/** true zolang de jurist de teksten nog niet heeft goedgekeurd: de pagina's zeggen dat erbij. */
export const VOORWAARDEN_CONCEPT = true;

export type AanmeldMethode = 'email' | 'microsoft' | 'google';

export const AKKOORD_NODIG = 'Vink aan dat je akkoord gaat met het privacybeleid en de algemene voorwaarden.';

/** Een vinkje uit een formulier: "aan", "ja", "true" of true. */
export function isAkkoord(x: unknown): boolean {
  return x === true || x === 'aan' || x === 'ja' || x === 'true' || x === 'on';
}
