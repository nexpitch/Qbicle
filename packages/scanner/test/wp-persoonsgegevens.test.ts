import { describe, expect, it } from 'vitest';
import { beoordeelPersoonsgegevens, bewaartermijnBericht, schoonPersoonsgegevens, type WpPersoonsgegevensIn } from '../src/wp-persoonsgegevens.ts';

const NOW = new Date('2026-11-30T12:00:00Z');
const PG: WpPersoonsgegevensIn = {
  bronnen: [
    { bron: 'flamingo', perJaar: { '2019': 20, '2025': 50, '2026': 30 }, oudste: '2019-02-01', ouderDan: { '6': 60, '12': 70, '24': 20, '84': 0 } },
    { bron: 'woocommerce', perJaar: { '2018': 5, '2026': 100 }, ouderDan: { '6': 40, '12': 5, '24': 5, '84': 5 }, opschonen: null },
    { bron: 'wpmailsmtp', perJaar: { '2026': 12 }, ouderDan: { '6': 0, '12': 0, '24': 0, '84': 0 }, opschonen: 6 },
    { bron: 'reacties', perJaar: { '2020': 9 }, ouderDan: { '6': 9, '12': 9, '24': 9, '84': 0 } },
  ],
  zonderOpslag: ['Contact Form 7'],
};

describe('persoonsgegevens per jaar', () => {
  it('meet formulieren tegen de gekozen termijn, bestellingen tegen 7 jaar, reacties alleen ter informatie', () => {
    const o = beoordeelPersoonsgegevens(PG, 12);
    const bron = (k: string) => o.bronnen.find((b) => b.bron === k)!;
    expect(bron('flamingo')).toMatchObject({ stand: 'te-oud', ouder: 70, termijn: 12, totaal: 100 });
    expect(bron('woocommerce')).toMatchObject({ stand: 'te-oud', ouder: 5, termijn: 84 });
    expect(bron('woocommerce').uitleg).toContain('fiscale bewaarplicht');
    expect(bron('wpmailsmtp')).toMatchObject({ stand: 'ok' });
    expect(bron('wpmailsmtp').uitleg).toContain('Automatisch opschonen staat aan (6 maanden)');
    expect(bron('reacties').stand).toBe('info');
    expect(o.teOud).toBe(75);
    expect(o.oudsteJaar).toBe(2018);
    expect(o.jaren).toEqual([2018, 2019, 2020, 2025, 2026]);
    expect(o.bronnen[0]!.bron).toBe('flamingo');
    expect(beoordeelPersoonsgegevens(PG, 24).bronnen.find((b) => b.bron === 'flamingo')!.ouder).toBe(20);
  });

  it('het bericht voor de webbouwer noemt elke bron met hoe je het instelt', () => {
    const b = bewaartermijnBericht('www.voorbeeld.nl', beoordeelPersoonsgegevens(PG, 12));
    expect(b.onderwerp).toContain('www.voorbeeld.nl');
    expect(b.tekst).toContain('maximaal {maanden} maanden');
    expect(b.tekst).toContain('Contact Form 7 (opgeslagen in Flamingo) (100 opgeslagen, oudste uit 2019)');
    expect(b.tekst).toContain('WP Mail SMTP');
    expect(b.tekst).toContain('7 jaar voor de Belastingdienst');
  });

  it('neemt van de plug-in alleen bekende bronnen, jaren en aantallen aan', () => {
    const s = schoonPersoonsgegevens(
      {
        bronnen: [
          { bron: 'flamingo', perJaar: { '2020': 3, '1800': 5, abc: 1, '2030': 4, '2021': -1 }, ouderDan: { '12': 3, '99': 1 }, oudste: '2020-01-01', inhoud: 'jan@x.nl' },
          { bron: 'flamingo', perJaar: { '2022': 1 }, ouderDan: {} },
          { bron: 'onbekend', perJaar: { '2022': 1 }, ouderDan: {} },
        ],
        zonderOpslag: ['Contact Form 7<script>'],
      },
      NOW,
    )!;
    expect(s.bronnen).toEqual([{ bron: 'flamingo', perJaar: { '2020': 3 }, ouderDan: { '12': 3 }, oudste: '2020-01-01' }]);
    expect(s.zonderOpslag).toEqual(['Contact Form 7script']);
    expect(schoonPersoonsgegevens('x')).toBeUndefined();
  });
});
