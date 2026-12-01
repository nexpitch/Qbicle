/**
 * Vlaggen voor "Internetaansluiting herkennen". Beide staan standaard UIT.
 *
 *   QBICLE_AANSLUITING=aan
 *     De pagina Internetaansluiting, de knop "Dit is ons kantooradres" en het passief
 *     herkennen van provider, vast/wisselend adres en gedeeld adres (CGNAT). Passief:
 *     we sturen niets naar het adres van de klant, we lezen alleen openbare registers
 *     (RIPE-RDAP, reverse DNS, IP-naar-ASN).
 *
 *   QBICLE_AANSLUITING_BEREIKBAAR=aan
 *     De bereikbaarheidscheck: één TCP-handdruk op poort 443 en 80 van het bevestigde
 *     kantooradres. Dat is wél contact met het adres van de klant. Blijft uit tot de
 *     jurist akkoord is (zie docs/aansluiting.md, vragen voor de jurist). Werkt alleen
 *     als QBICLE_AANSLUITING ook aan staat.
 *
 * Elke andere waarde (of niets) is uit. De vlag wordt bij elke aanroep opnieuw gelezen.
 */
export function aansluitingAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_AANSLUITING ?? '').trim().toLowerCase() === 'aan';
}

export function bereikbaarheidAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return aansluitingAan(env) && (env.QBICLE_AANSLUITING_BEREIKBAAR ?? '').trim().toLowerCase() === 'aan';
}

/** Hoe lang de klik "Dit is ons kantooradres" geldig is (besluit Erik, 1-12-2026). */
export const BEVESTIGING_GELDIG_DAGEN = 7;
/** Hoe lang we een vervangen of verlopen adres nog bewaren (voorstel, jurist toetst). */
export const BEWAREN_NA_EINDE_DAGEN = 30;
/** Hooguit één bereikbaarheidscheck per organisatie per zoveel uur. */
export const BEREIKBAAR_INTERVAL_UUR = 24;
