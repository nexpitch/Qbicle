import { referentieVoor, type MailOpmaak } from './mailsjabloon.ts';

/**
 * De bewakingsmail in het gedeelde sjabloon: de verandering in één zin, "Dit klopt" en
 * "Dit herken ik niet" (beide naar de melding in Qbicle: beoordelen gebeurt ingelogd, nooit met
 * een klik in de mail zelf, want virusscanners openen links), "Meer info" en de referentie.
 */
export function signaalOpmaak(
  origin: string,
  organizationId: string,
  organisatie: string | null,
  melden: { id: string; ernst: 'crit' | 'warn' | 'info'; titel: string }[],
  tekst: { titel: string; inleiding: string },
  now = new Date(),
): MailOpmaak {
  const base = `${origin}/o/${organizationId}/bewaking`;
  const een = melden.length === 1 ? melden[0]! : null;
  const urgent = melden.some((m) => m.ernst === 'crit');
  const naarMelding = een ? `${base}?signaal=${een.id}#signaal-${een.id}` : `${base}#afwijkend`;
  const zin = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);
  const inleiding = tekst.inleiding.replace(/:\s*$/, '.');
  return {
    label: 'Bewaking',
    ernst: urgent ? 'crit' : 'warn',
    ernstLabel: urgent ? 'Belangrijk: direct nakijken' : 'Even nakijken',
    kop: zin(een ? een.titel : tekst.titel),
    voorvertoning: een ? `${zin(een.titel)} Klopt dit? Eén klik is genoeg.` : `${melden.length} veranderingen. Klopt dit? Eén klik is genoeg.`,
    blokken: [
      { soort: 'alinea', tekst: inleiding },
      ...(een
        ? []
        : [
            {
              soort: 'lijst' as const,
              regels: [
                ...melden.slice(0, 5).map((m) => ({ tekst: zin(m.titel), ref: referentieVoor(m.id), ...(m.ernst === 'crit' ? { urgent: true } : {}) })),
                ...(melden.length > 5 ? [{ tekst: `En nog ${melden.length - 5} meer in Qbicle.` }] : []),
              ],
            },
          ]),
      { soort: 'alinea', tekst: 'Was dit een bewuste wijziging van jou, je IT-partner of webbouwer? Bevestig het met één klik. Herken je het niet, dan zie je in Qbicle meteen wat je nu moet doen.' },
      {
        soort: 'knoppen',
        knoppen: [
          { label: 'Dit klopt', href: naarMelding, soort: 'hoofd' },
          { label: 'Dit herken ik niet', href: naarMelding, soort: 'waarschuwing' },
        ],
      },
    ],
    meerInfo: { label: 'Meer info over deze melding', href: `${origin}/help/bewaking` },
    ...(een ? { referentie: referentieVoor(een.id) } : {}),
    datum: now,
    reden: `Je ontvangt deze melding omdat je eigenaar of beheerder bent${organisatie ? ` van ${organisatie}` : ''} in Qbicle en meldingen per e-mail aan hebt.`,
    instellingen: { label: 'Meldingen instellen', href: `${origin}/o/${organizationId}/meldingen` },
  };
}

