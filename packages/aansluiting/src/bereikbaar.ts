import { Socket } from 'node:net';
import { BEREIKBAAR_INTERVAL_UUR, BEVESTIGING_GELDIG_DAGEN } from './vlag.ts';
import type { Herkenning } from './herken.ts';

/**
 * Bereikbaarheidscheck: "kunnen we het adres pingen?"
 *
 * Wat het is: per poort één TCP-handdruk (verbinding openen en meteen weer sluiten) op 443
 * en 80 van het BEVESTIGDE kantooradres. Geen ICMP-ping: dat vraagt extra rechten op de
 * server, en KPN- en Ziggo-modems antwoorden er standaard vaak niet op. Geen inloggen, geen
 * verzoek, geen andere poorten. Hetzelfde als iemand die het adres in een browser typt.
 *
 * Wat het oplevert: "antwoordt" (er draait een webpagina, vaak de beheerpagina van modem,
 * NAS of camera), "weigert" (het adres leeft maar laat niets door) of "stil" (geen antwoord,
 * het normale geval achter een KPN- of Ziggo-modem). "stil" is NIET "in orde": de andere
 * 65.533 poorten hebben we niet bekeken.
 *
 * Wat het NIET is: de route-keuze. Die maken we volledig passief uit de herkenning
 * (provider, vast/wisselend, gedeeld). De check voegt alleen toe of er op de twee
 * webpoorten iets openstaat.
 *
 * Regels (allemaal nodig):
 *   - vlag QBICLE_AANSLUITING_BEREIKBAAR=aan (uit tot de jurist akkoord is);
 *   - geldige bevestiging "Dit is ons kantooradres" van een beheerder, hooguit 7 dagen oud;
 *   - het adres is een kantooraansluiting, niet gedeeld (geen CGNAT/mobiel, geen VPN/cloud);
 *   - hooguit één keer per 24 uur per organisatie, alleen als de beheerder op de knop drukt;
 *   - alleen het adres uit de bevestiging, nooit een adres dat iemand intypt.
 */

export const BEREIKBAAR_POORTEN = [443, 80] as const;
export const BEREIKBAAR_TIMEOUT_MS = 3000;

export type PoortAntwoord = 'open' | 'weigert' | 'stil';
export interface Bereikbaarheid {
  at: string;
  adres: string;
  poorten: { poort: number; antwoord: PoortAntwoord }[];
  uitkomst: 'antwoordt' | 'weigert' | 'stil';
}

export type Prober = (adres: string, poort: number, timeoutMs: number) => Promise<PoortAntwoord>;

export interface MagBereikbaarheidInvoer {
  vlagAan: boolean;
  bevestigdAt: Date | null;
  herkenning: Herkenning | null;
  laatsteCheck: Date | null;
}

export function magBereikbaarheid(a: MagBereikbaarheidInvoer, nu: Date): { mag: true } | { mag: false; reden: string } {
  if (!a.vlagAan) return { mag: false, reden: 'De bereikbaarheidscheck staat nog uit tot de juridische toets klaar is.' };
  if (!a.bevestigdAt || !a.herkenning) return { mag: false, reden: 'Bevestig eerst op kantoor dat dit jullie kantooradres is.' };
  if (nu.getTime() - a.bevestigdAt.getTime() > BEVESTIGING_GELDIG_DAGEN * 86_400_000) {
    return { mag: false, reden: 'De bevestiging van het kantooradres is verlopen. Bevestig opnieuw op kantoor.' };
  }
  const h = a.herkenning;
  if (h.soortAdres !== 'aansluiting') return { mag: false, reden: 'Dit adres is geen eigen kantooraansluiting; we sturen er niets naartoe.' };
  if (h.gedeeld.waarde !== 'nee') return { mag: false, reden: 'Het is niet zeker dat alleen jullie dit adres gebruiken; we sturen er niets naartoe.' };
  if (a.laatsteCheck && nu.getTime() - a.laatsteCheck.getTime() < BEREIKBAAR_INTERVAL_UUR * 3_600_000) {
    return { mag: false, reden: 'De bereikbaarheid is de afgelopen 24 uur al gecontroleerd.' };
  }
  return { mag: true };
}

/** Eén TCP-handdruk, direct weer sluiten. */
export const tcpProber: Prober = (adres, poort, timeoutMs) =>
  new Promise((resolve) => {
    const s = new Socket();
    let klaar = false;
    const einde = (a: PoortAntwoord) => {
      if (klaar) return;
      klaar = true;
      s.destroy();
      resolve(a);
    };
    s.setTimeout(timeoutMs, () => einde('stil'));
    s.once('connect', () => einde('open'));
    s.once('error', (e: NodeJS.ErrnoException) => einde(e.code === 'ECONNREFUSED' ? 'weigert' : 'stil'));
    s.connect(poort, adres);
  });

export async function controleerBereikbaarheid(adres: string, nu: Date, prober: Prober = tcpProber): Promise<Bereikbaarheid> {
  const poorten: Bereikbaarheid['poorten'] = [];
  // Na elkaar, niet tegelijk: zo min mogelijk verkeer.
  for (const poort of BEREIKBAAR_POORTEN) poorten.push({ poort, antwoord: await prober(adres, poort, BEREIKBAAR_TIMEOUT_MS) });
  const uitkomst = poorten.some((p) => p.antwoord === 'open') ? 'antwoordt' : poorten.some((p) => p.antwoord === 'weigert') ? 'weigert' : 'stil';
  return { at: nu.toISOString(), adres, poorten, uitkomst };
}
