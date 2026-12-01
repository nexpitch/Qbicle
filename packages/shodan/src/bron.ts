/**
 * Bronvermelding. Voorwaarde van Shodan (mail 1-12-2026): op elke pagina en in elke pdf
 * met Shodan-gegevens staat "Shodan" als bron. Erik (1-12-2026): neutraal, de naam niet in
 * de lopende tekst; de bron staat in de voettekst van de pagina en van elke pdf-pagina,
 * en op de pagina Bronnen. Gebruik deze constanten, zodat de tekst op één plek staat.
 */
export const SHODAN_BRON = {
  naam: 'Shodan',
  tekst: 'Bron: Shodan',
  url: 'https://www.shodan.io',
  /** Uitleg voor de pagina Bronnen. */
  uitleg:
    'Shodan kijkt van buitenaf naar wat internetadressen laten zien. Wij gebruiken die openbare waarnemingen voor "Van buiten gezien", alleen voor adressen die bij een bevestigd domein van de klant horen. Het zijn momentopnamen, geen volledige controle.',
} as const;

/** Link naar de openbare Shodan-pagina van één adres. */
export function shodanHostUrl(ip: string): string {
  return `${SHODAN_BRON.url}/host/${encodeURIComponent(ip)}`;
}
