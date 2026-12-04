/**
 * Bekende ontvangers die DMARC-rapporten sturen. Bron: `dmarc-rapporteurs` in config/bronnen.json
 * (eigen lijst, mens keurt).
 *
 * Een rapport telt alleen als "aantoonbaar van die partij" als (a) de rapportmail precies één
 * From-kopregel heeft met precies dit adres, en (b) onze eigen mailserver een geldige
 * DKIM-handtekening zag van precies dit domein (geen subdomeinen). Domeinen waarmee ook gewone
 * gebruikers mailen (outlook.com, hotmail.com, yahoo.com, gmail.com) zijn geen bewijs: een gratis
 * account ondertekent daar ook geldig. Daarom alleen het eigen bedrijfsdomein met het vaste
 * afzenderadres van de rapporten.
 * Een partij die hier ontbreekt, kost alleen dekking (haar rapporten kunnen "kan veilig" dan wel
 * tegenhouden, niet aanzetten), geen veiligheid. Yahoo pas toevoegen na een echt rapport.
 * Te verifiëren met echte rapporten (docs/mail-namens-jou.md, punt 4).
 */
export interface BekendeRapporteur {
  id: string;
  naam: string;
  /** Het vaste afzenderadres van de rapportmail (kleine letters). */
  van: string;
  /** Het DKIM-domein (header.d), exact. */
  dkim: string;
}

export const BEKENDE_RAPPORTEURS: readonly BekendeRapporteur[] = [
  { id: 'google', naam: 'Google', van: 'noreply-dmarc-support@google.com', dkim: 'google.com' },
  { id: 'microsoft', naam: 'Microsoft', van: 'dmarcreport@microsoft.com', dkim: 'microsoft.com' },
];

/**
 * Welke bekende ontvanger stuurde dit aantoonbaar? `van` = het enige From-adres (null als er geen
 * of meer dan één From-kopregel was). null = niet bewezen.
 */
export function bekendeRapporteur(dkim: { resultaat: string; domein: string }[], van: string | null): string | null {
  if (!van) return null;
  const r = BEKENDE_RAPPORTEURS.find((b) => b.van === van.toLowerCase());
  if (!r) return null;
  return dkim.some((u) => u.resultaat === 'pass' && u.domein === r.dkim) ? r.id : null;
}
