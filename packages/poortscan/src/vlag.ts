/**
 * Feature-vlag voor actief poortscannen. Staat standaard UIT en blijft uit tot
 * de jurist de scanopdracht, de voorwaarden en de werkwijze heeft goedgekeurd
 * (Erik, 29-11-2026). Zolang de vlag uit staat:
 *   - weigert de API alles rond scanopdrachten,
 *   - toont de klantomgeving alleen "binnenkort",
 *   - voert de runner nooit een scan uit, ook niet als er al een actieve opdracht is.
 *
 * Aanzetten: QBICLE_POORTSCAN=aan. Elke andere waarde (of niets) is uit.
 * De vlag wordt bij elke aanroep opnieuw gelezen, zodat uitzetten meteen werkt
 * als noodrem: lopende runs stoppen bij de volgende poort.
 */
export function poortscanAan(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.QBICLE_POORTSCAN ?? '').trim().toLowerCase() === 'aan';
}

/** Vaste afzender-IP's van de scanner (komma-gescheiden). Klanten en hun hosters kunnen ons zo herkennen. */
export function bronIps(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.QBICLE_POORTSCAN_BRON_IPS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Versie van de tekst die de klant tekent. Bij elke wijziging ophogen; opdrachten bewaren de versie. */
export const VOORWAARDEN_VERSIE = 'scanopdracht-concept-2026-11-29';
/** Versie van het impactoverzicht dat de klant vooraf ziet. */
export const IMPACT_VERSIE = 'impact-2026-11-29';
