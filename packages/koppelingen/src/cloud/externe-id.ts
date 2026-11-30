import { createHmac } from 'node:crypto';

/**
 * Externe ID per organisatie voor de AWS-rol (bescherming tegen "confused deputy").
 *
 * Qbicle gebruikt één eigen AWS-rol om bij álle klanten binnen te komen. Zonder externe ID
 * kan klant A de rol-ARN van klant B invullen en, als B Qbicle heeft toegelaten, B's
 * gegevens zien. Met een externe ID die alleen bij díe organisatie hoort, weigert AWS dat:
 * de rol van B vertrouwt alleen de code van B.
 *
 * De code is afgeleid (HMAC) van het organisatie-id met een geheim van Qbicle, dus niet te
 * raden en altijd hetzelfde voor dezelfde organisatie, zonder dat we hem hoeven op te slaan.
 * Het geheim (QBICLE_KOPPEL_GEHEIM) komt in productie uit de kluis, nooit uit de repository.
 * Geen geheim voor de klant: hij mag de code zien, alleen kiezen kan hij hem niet.
 */
export const EXTERNE_ID_PATROON = /^qbicle-[a-f0-9]{32}$/;

/** Alleen lokaal en in tests: vaste waarde als QBICLE_KOPPEL_GEHEIM ontbreekt. */
const TEST_GEHEIM = 'alleen-voor-testmodus-nooit-in-productie-gebruiken';

export function koppelGeheim(env: Record<string, string | undefined> = process.env): string {
  const g = env.QBICLE_KOPPEL_GEHEIM ?? '';
  if (g.length >= 32) return g;
  if (env.NODE_ENV === 'production') throw new Error('QBICLE_KOPPEL_GEHEIM ontbreekt of is te kort (minimaal 32 tekens).');
  return TEST_GEHEIM;
}

export function externeIdVoor(organisatieId: string, geheim: string): string {
  if (geheim.length < 32) throw new Error('Het koppelgeheim is te kort (minimaal 32 tekens).');
  return 'qbicle-' + createHmac('sha256', geheim).update(`aws-externe-id:${organisatieId}`).digest('hex').slice(0, 32);
}
