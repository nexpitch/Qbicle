/**
 * Bronvermelding. Voorwaarde van Shodan (mail 1-12-2026): op elke pagina en in elke pdf
 * met Shodan-gegevens staat "Shodan" als bron. Gebruik deze constanten overal, zodat de
 * tekst op één plek staat.
 */
export const SHODAN_BRON = {
  naam: 'Shodan',
  tekst: 'Bron: Shodan',
  url: 'https://www.shodan.io',
  /** Langere uitleg onder een overzicht. */
  uitleg:
    'Bron: Shodan (www.shodan.io). Shodan kijkt van buitenaf naar wat internetadressen laten zien. Het zijn waarnemingen op een moment, geen volledige controle.',
} as const;

/** Link naar de openbare Shodan-pagina van één adres. */
export function shodanHostUrl(ip: string): string {
  return `${SHODAN_BRON.url}/host/${encodeURIComponent(ip)}`;
}
