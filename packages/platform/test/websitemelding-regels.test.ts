import { describe, expect, it } from 'vitest';
import {
  ALTIJD_TRAAG_MS,
  beoordeelSnelheid,
  isEigenFout,
  mediaan,
  seconden,
  storingDuur,
  websiteMail,
  websiteMeldingAan,
  websiteMeldingStand,
} from '../src/index.ts';

const ORG = '11111111-2222-3333-4444-555555555555';
const links = { bekijk: 'https://app.qbicle.nl/o/x/bewaking', instellingen: 'https://app.qbicle.nl/o/x/koppelingen/meldingen#website' };

describe('mail bij websitestoring: regels', () => {
  it('vlag: standaard uit, aan voor iedereen of voor een lijst organisaties', () => {
    expect(websiteMeldingAan(ORG, {})).toBe(false);
    expect(websiteMeldingAan(ORG, { QBICLE_WEBSITE_MELDING: 'uit' })).toBe(false);
    expect(websiteMeldingAan(ORG, { QBICLE_WEBSITE_MELDING: 'aan' })).toBe(true);
    expect(websiteMeldingAan(ORG, { QBICLE_WEBSITE_MELDING: `abc, ${ORG}` })).toBe(true);
    expect(websiteMeldingAan('ander', { QBICLE_WEBSITE_MELDING: ORG })).toBe(false);
    expect(websiteMeldingStand({ QBICLE_WEBSITE_MELDING: `${ORG},geen-uuid` })).toEqual({ alles: false, orgs: [ORG] });
    expect(websiteMeldingStand({ QBICLE_WEBSITE_MELDING: 'aan' })).toEqual({ alles: true, orgs: [] });
  });

  it('mediaan', () => {
    expect(mediaan([])).toBeNull();
    expect(mediaan([5, 1, 3])).toBe(3);
    expect(mediaan([1, 2, 3, 10])).toBe(3);
  });

  it('traag pas na drie metingen op rij, ten opzichte van het eigen normaal', () => {
    // Normaal 600 ms: grens is 3 s (3x normaal is minder dan 3 s).
    expect(beoordeelSnelheid([7000, 7000], 600, false)).toBe('onbekend');
    expect(beoordeelSnelheid([7000, 600, 7000], 600, false)).toBe('onbekend');
    expect(beoordeelSnelheid([3100, 4000, 7000], 600, false)).toBe('traag');
    expect(beoordeelSnelheid([2900, 4000, 7000], 600, false)).toBe('onbekend');
    // Trage maar stabiele website (normaal 2,5 s): 4 s is niet "veel trager", 8 s wel.
    expect(beoordeelSnelheid([4000, 4000, 4000], 2500, false)).toBe('onbekend');
    expect(beoordeelSnelheid([8000, 8000, 8000], 2500, false)).toBe('traag');
    // Weer normaal: onder 1,5x normaal.
    expect(beoordeelSnelheid([500, 700, 800], 600, false)).toBe('normaal');
    expect(beoordeelSnelheid([500, 700, 1000], 600, false)).toBe('onbekend');
  });

  it('tijdens het leren alleen boven 10 seconden', () => {
    expect(beoordeelSnelheid([7000, 7000, 7000], null, true)).toBe('normaal');
    expect(beoordeelSnelheid([7000, 7000, 7000], 600, true)).toBe('normaal');
    expect(beoordeelSnelheid([ALTIJD_TRAAG_MS, 12000, 11000], null, true)).toBe('traag');
  });

  it('zijn wij het zelf? eigen internet stuk, of meer dan een vijfde tegelijk plat', () => {
    expect(isEigenFout({ gecontroleerd: 3, neer: 1 }, false)).toBe(true);
    expect(isEigenFout({ gecontroleerd: 3, neer: 3 }, true)).toBe(false); // te weinig websites om iets te zeggen
    expect(isEigenFout({ gecontroleerd: 20, neer: 4 }, true)).toBe(false);
    expect(isEigenFout({ gecontroleerd: 20, neer: 5 }, true)).toBe(true);
    expect(isEigenFout({ gecontroleerd: 20, neer: 1 }, null)).toBe(false);
    // Werkt ons internet wel, dan hooguit drie rondes wachten: een grote hostingstoring moet toch gemeld worden.
    expect(isEigenFout({ gecontroleerd: 20, neer: 10 }, true, 2)).toBe(true);
    expect(isEigenFout({ gecontroleerd: 20, neer: 10 }, true, 3)).toBe(false);
    expect(isEigenFout({ gecontroleerd: 20, neer: 10 }, false, 30)).toBe(true);
  });

  it('teksten: getallen en duur in gewone taal', () => {
    expect(seconden(7240)).toBe('7,2 s');
    expect(seconden(600, true)).toBe('0,6 seconden');
    expect(storingDuur(35 * 60_000)).toBe('35 minuten');
    expect(storingDuur(65 * 60_000)).toBe('1 uur en 5 minuten');
    expect(storingDuur(120 * 60_000)).toBe('2 uur');
  });

  it('mail plat: volledige domeinnaam, wat je nu doet, één knop, link naar instellingen', () => {
    const now = new Date('2026-12-03T08:40:00Z');
    const m = websiteMail({ soort: 'plat', host: 'www.bakkerijjansen.nl', organisatie: 'Bakkerij Jansen', begon: new Date('2026-12-03T08:35:00Z') }, links, now);
    expect(m.subject).toBe('Belangrijk: www.bakkerijjansen.nl is niet bereikbaar');
    expect(m.opmaak.kop).toBe('www.bakkerijjansen.nl is sinds 09:35 niet te openen.');
    expect(m.text).toContain('Bel of mail je webbouwer of hostingpartij');
    expect(m.opmaak.instellingen?.href).toBe(links.instellingen);
    expect(m.opmaak.afmelden).toBeUndefined();
    const knoppen = m.opmaak.blokken.filter((b) => b.soort === 'knoppen');
    expect(knoppen).toHaveLength(1);
  });

  it('mail traag, herstel en samenvatting', () => {
    const now = new Date('2026-12-03T09:15:00Z');
    const t = websiteMail({ soort: 'traag', host: 'www.voorbeeld.nl', organisatie: 'X', ms: 7200, normaalMs: 600 }, links, now);
    expect(t.subject).toBe('www.voorbeeld.nl is erg traag');
    expect(t.opmaak.kop).toBe('De server van www.voorbeeld.nl doet er 7,2 seconden over om te antwoorden. Normaal is dat 0,6 seconden.');
    expect(t.opmaak.getal?.waarde).toBe('7,2 s');

    const h = websiteMail(
      { soort: 'hersteld', wasSoort: 'plat', host: 'www.voorbeeld.nl', organisatie: 'X', begon: new Date('2026-12-03T08:35:00Z'), hersteld: new Date('2026-12-03T09:05:00Z') },
      { ...links, afmelden: 'https://app.qbicle.nl/meldingen/website/afmelden/abc' },
      now,
    );
    expect(h.subject).toBe('www.voorbeeld.nl werkt weer');
    expect(h.opmaak.kop).toBe('www.voorbeeld.nl is sinds 10:05 weer bereikbaar. Hij lag 30 minuten plat (09:35 tot 10:05).');
    expect(h.opmaak.afmelden).toBe('https://app.qbicle.nl/meldingen/website/afmelden/abc');
    expect(h.text).toContain('Geen meldingen meer ontvangen?');

    const s = websiteMail({ soort: 'samenvatting', host: 'www.voorbeeld.nl', organisatie: 'X', keer: 7, minuten: 50 }, links, now);
    expect(s.subject).toBe('www.voorbeeld.nl haperde gisteren 7 keer');
    expect(s.opmaak.kop).toBe('www.voorbeeld.nl haperde gisteren 7 keer, samen 50 minuten.');
  });
});
