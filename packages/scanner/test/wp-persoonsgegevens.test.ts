import { describe, expect, it } from 'vitest';
import { beoordeelPersoonsgegevens, bewaartermijnBericht, perSoort, schoonPersoonsgegevens, schoonTermijnen, type WpPersoonsgegevensIn } from '../src/wp-persoonsgegevens.ts';

const NOW = new Date('2026-11-30T12:00:00Z');
const PG: WpPersoonsgegevensIn = {
  bronnen: [
    {
      bron: 'elementor',
      perJaar: { '2024': 30, '2026': 20 },
      perMaand: { '2024-02': 30, '2026-10': 20 },
      formulieren: [
        { id: 'a1', naam: 'Contactformulier', pagina: 'Contact', perMaand: { '2024-02': 10, '2026-10': 15 } },
        { id: 'b2', naam: 'Sollicitatie', perMaand: { '2024-02': 20, '2026-10': 5 } },
      ],
    },
    { bron: 'wpmailsmtp', perJaar: { '2026': 12 }, perMaand: { '2026-07': 2, '2026-11': 10 }, opschonen: 6 },
    { bron: 'mailpoet', perJaar: { '2020': 100, '2026': 50 }, perMaand: { '2020-05': 7 } },
    { bron: 'woocommerce', perJaar: { '2018': 5, '2026': 100 }, perMaand: { '2018-04': 5, '2026-01': 100 }, opschonen: null },
    { bron: 'reacties', perJaar: { '2020': 9 }, perMaand: { '2020-03': 9 } },
    // Oude plug-in (0.2.0): alleen vaste termijnen.
    { bron: 'flamingo', perJaar: { '2019': 3 }, ouderDan: { '12': 3 } },
  ],
};

const bron = (o: ReturnType<typeof beoordeelPersoonsgegevens>, k: string) => o.bronnen.find((b) => b.bron === k)!;

describe('persoonsgegevens per onderdeel en per formulier', () => {
  it('standaard: formulieren 1 jaar, maillogs 6 maanden, bestellingen 7 jaar anonimiseren, nieuwsbrief alleen afgemelde, reacties bewaren', () => {
    const o = beoordeelPersoonsgegevens(PG, {}, NOW);
    expect(bron(o, 'elementor')).toMatchObject({ termijn: 12, ouder: 30, stand: 'te-oud' });
    expect(bron(o, 'wpmailsmtp')).toMatchObject({ termijn: 6, ouder: 0, stand: 'ok' });
    expect(bron(o, 'mailpoet')).toMatchObject({ termijn: 12, ouder: 7, totaal: 150 });
    expect(bron(o, 'woocommerce')).toMatchObject({ termijn: 84, ouder: 5, actie: 'anonimiseren (niet verwijderen)' });
    expect(bron(o, 'reacties')).toMatchObject({ termijn: null, stand: 'bewaren', ouder: 0 });
    expect(bron(o, 'flamingo')).toMatchObject({ ouder: 3, ongeveer: false });
    expect(o.teOud).toBe(30 + 7 + 5 + 3);
  });

  it('eigen termijn per onderdeel, ook langer dan 2 jaar; korter dan 7 jaar bij bestellingen geeft een waarschuwing', () => {
    const o = beoordeelPersoonsgegevens(PG, { formulier: 36, bestelling: 24, nieuwsbrief: null }, NOW);
    expect(bron(o, 'elementor')).toMatchObject({ termijn: 36, ouder: 0, zelfGekozen: true });
    expect(bron(o, 'woocommerce').let_op).toContain('fiscale bewaarplicht');
    expect(bron(o, 'mailpoet').stand).toBe('bewaren');
  });

  it('per formulier een eigen termijn, anders die van de sectie', () => {
    const o = beoordeelPersoonsgegevens(PG, { formulier: 24, 'form:elementor:b2': 6 }, NOW);
    const [contact, sollicitatie] = ['a1', 'b2'].map((id) => bron(o, 'elementor').formulieren!.find((f) => f.id === id)!);
    expect(contact).toMatchObject({ termijn: 24, eigenTermijn: false, ouder: 10, naam: 'Contactformulier', pagina: 'Contact', totaal: 25 });
    expect(sollicitatie).toMatchObject({ termijn: 6, eigenTermijn: true, ouder: 20 });
    expect(bron(o, 'elementor').ouder).toBe(30);
    expect(perSoort(o).map((x) => x.soort)).toEqual(['formulier', 'maillog', 'nieuwsbrief', 'bestelling', 'reactie']);
  });

  it('het verzoek noemt per onderdeel de termijn en per formulier de eigen termijn', () => {
    const o = beoordeelPersoonsgegevens(PG, { 'form:elementor:b2': 6 }, NOW);
    const b = bewaartermijnBericht('www.voorbeeld.nl', o)!;
    expect(b.onderwerp).toContain('www.voorbeeld.nl');
    expect(b.tekst).toContain('Formulieren: verwijderen na 1 jaar');
    expect(b.tekst).toContain('Sollicitatie: 6 maanden');
    expect(b.tekst).toContain('Bestellingen: anonimiseren (niet verwijderen) na 7 jaar');
    expect(b.tekst).toContain('Niet opschonen (bewaren we bewust): reacties');
    expect(bewaartermijnBericht('x', beoordeelPersoonsgegevens({ bronnen: [PG.bronnen[4]!] }, {}, NOW))).toBeNull();
  });

  it('termijnen van de klant: alleen bekende onderdelen en formulieren, hele maanden tot 100 jaar', () => {
    expect(schoonTermijnen({ formulier: 18, 'form:elementor:a1': null })).toEqual({ formulier: 18, 'form:elementor:a1': null });
    expect(schoonTermijnen({ iets: 3 })).toBeNull();
    expect(schoonTermijnen({ formulier: 0 })).toBeNull();
    expect(schoonTermijnen({ 'form:onbekend:a1': 3 })).toBeNull();
  });

  it('neemt van de plug-in alleen bekende bronnen, aantallen en formuliernamen aan', () => {
    const s = schoonPersoonsgegevens(
      {
        bronnen: [
          {
            bron: 'elementor',
            perJaar: { '2020': 3, '1800': 5, '2021': -1 },
            perMaand: { '2020-01': 3, '2020-13': 1 },
            formulieren: [{ id: 'a1', naam: 'Contact <script>', perMaand: { '2020-01': 3 }, inhoud: 'jan@x.nl' }, { id: '../x', naam: 'x', perMaand: {} }],
            inhoud: 'geheim',
          },
          { bron: 'onbekend', perJaar: { '2022': 1 } },
        ],
      },
      NOW,
    )!;
    expect(s.bronnen).toEqual([
      { bron: 'elementor', perJaar: { '2020': 3 }, perMaand: { '2020-01': 3 }, formulieren: [{ id: 'a1', naam: 'Contact script', perMaand: { '2020-01': 3 } }] },
    ]);
  });
});
