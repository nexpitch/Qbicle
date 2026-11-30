/**
 * Herinneringen: alles met een vervaldatum (security.txt, certificaten) meldt Qbicle zelf
 * een tijd van tevoren, als bevinding in de actielijst, als melding in de app en per mail.
 * Geen agenda nodig. De klant stelt per soort in hoeveel dagen van tevoren.
 *
 * Later komen hier ook bij: geaccepteerd risico met einddatum, domeinregistratie en
 * verlopende koppelingen (zodra Qbicle die datums kent).
 */
export const HERINNERING_SOORTEN = ['securitytxt', 'certificaat'] as const;
export type HerinneringSoort = (typeof HERINNERING_SOORTEN)[number];

export interface HerinneringDef {
  label: string;
  /** Hoeveel dagen van tevoren, als de klant niets instelt. */
  standaardDagen: number;
  /** Bevindingen die bij deze herinnering horen (bijna verlopen en verlopen). */
  findingKeys: string[];
}

export const HERINNERINGEN: Record<HerinneringSoort, HerinneringDef> = {
  securitytxt: { label: 'security.txt (meldpunt voor beveiligingsproblemen)', standaardDagen: 14, findingKeys: ['web.securitytxt_bijna_verlopen', 'web.securitytxt_expired'] },
  certificaat: { label: 'Websitecertificaat', standaardDagen: 14, findingKeys: ['cert.expires_14d', 'cert.expired'] },
};

export const HERINNERING_MIN_DAGEN = 1;
export const HERINNERING_MAX_DAGEN = 90;

export type HerinneringDagen = Partial<Record<HerinneringSoort, number>>;

/** Dagen van tevoren voor een soort: de instelling van de klant, anders de standaard. */
export function herinneringDagen(soort: HerinneringSoort, ingesteld?: HerinneringDagen | null): number {
  const v = ingesteld?.[soort];
  return typeof v === 'number' && Number.isInteger(v) && v >= HERINNERING_MIN_DAGEN && v <= HERINNERING_MAX_DAGEN ? v : HERINNERINGEN[soort].standaardDagen;
}

/** Hoort deze bevinding bij een herinnering? */
export function herinneringVoor(findingKey: string): HerinneringSoort | null {
  for (const s of HERINNERING_SOORTEN) if (HERINNERINGEN[s].findingKeys.includes(findingKey)) return s;
  return null;
}
