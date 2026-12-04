/**
 * Bekende ontvangers die DMARC-rapporten sturen, met de domeinen waarmee ze hun rapportmail
 * ondertekenen (DKIM). Bron: `dmarc-rapporteurs` in config/bronnen.json (eigen lijst, mens keurt).
 *
 * Alleen een rapport waarvan onze eigen mailserver een geldige DKIM-handtekening van een van deze
 * domeinen zag, telt als "aantoonbaar van die partij". Een domein dat hier ten onrechte ontbreekt,
 * kost alleen dekking (het rapport telt dan niet), geen veiligheid: niemand anders kan geldig
 * ondertekenen namens google.com. Daarom liever te weinig dan te veel.
 * Te verifiëren met echte rapporten (docs/mail-namens-jou.md, blokkerende punten 2 en 4).
 */
export interface BekendeRapporteur {
  id: string;
  naam: string;
  /** DKIM-domeinen (header.d); een subdomein telt ook. */
  dkim: string[];
}

export const BEKENDE_RAPPORTEURS: readonly BekendeRapporteur[] = [
  { id: 'google', naam: 'Google', dkim: ['google.com'] },
  { id: 'microsoft', naam: 'Microsoft', dkim: ['microsoft.com', 'outlook.com'] },
  { id: 'yahoo', naam: 'Yahoo', dkim: ['yahoo.com', 'yahooinc.com'] },
];

/** Welke bekende ontvanger ondertekende geldig (dkim=pass)? null = geen. */
export function bekendeRapporteur(dkim: { resultaat: string; domein: string }[]): string | null {
  for (const u of dkim) {
    if (u.resultaat !== 'pass') continue;
    const r = BEKENDE_RAPPORTEURS.find((b) => b.dkim.some((d) => u.domein === d || u.domein.endsWith(`.${d}`)));
    if (r) return r.id;
  }
  return null;
}
