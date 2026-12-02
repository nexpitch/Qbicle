import { describe, expect, it } from 'vitest';
import { bouwStartgids, geldigAdres, parseScanAdressen, type GidsInput } from '../src/startgids.ts';

const actie = (key: string, title: string) => ({ key, title, why: '', forWho: 'zelf' as const, weight: 1, level: 'warn' as const, findingCount: 1, assets: [{ id: 'a1', label: 'voorbeeld.nl' }] });

function input(over: Omit<Partial<GidsInput>, 'd'> & { d?: Partial<GidsInput['d']> } = {}): GidsInput {
  const { d, ...rest } = over;
  return {
    base: '/o/x',
    gekoppeld: [],
    actiesGedaan: 0,
    leden: 1,
    uitnodigingen: 0,
    lekContact: false,
    handmatig: new Map(),
    scanAdressen: { adressen: [], nodig: false },
    ...rest,
    d: {
      domains: { total: 0, verified: 0, namen: [], onbevestigd: [] },
      scanPlan: { status: 'geen_domein', volgende: null },
      lastScanAt: null,
      mailMx: null,
      actions: [],
      assets: [],
      counts: { assets: 0, assetsNew: 0, openFindings: 0, vastgesteld: 0, mogelijk: 0, onbekend: 0, actions: 0, actionsZelf: 0, resolved: 0, new: 0 },
      ...d,
    } as GidsInput['d'],
  };
}

describe('Aan de slag', () => {
  it('nieuw account: domein toevoegen is de volgende stap, de rest wacht of staat open', () => {
    const g = bouwStartgids(input());
    expect(g.volgende?.key).toBe('domein-toevoegen');
    expect(g.gedaan).toBe(0);
    expect(g.totaal).toBe(7);
    expect(g.stappen.find((s) => s.key === 'domein-bevestigen')?.status).toBe('wacht');
    expect(g.stappen.find((s) => s.key === 'mail-beschermen')?.status).toBe('wacht');
    expect(g.stappen.some((s) => s.key === 'scanadressen')).toBe(false);
    expect(g.verbergen).toBe(false);
  });

  it('vinkt af wat we kunnen zien en noemt de herkende maildienst', () => {
    const g = bouwStartgids(
      input({
        gekoppeld: [],
        d: {
          domains: { total: 1, verified: 1, namen: ['voorbeeld.nl'], onbevestigd: [] },
          lastScanAt: new Date(),
          mailMx: 'gevonden',
          actions: [actie('software-bijwerken', 'Werk WordPress bij'), actie('dmarc-instellen', 'Stel DMARC in')],
          assets: [{ type: 'mailserver', label: 'aspmx.l.google.com', mx: [{ host: 'aspmx.l.google.com', priority: 1 }] }] as never,
        },
      }),
    );
    const s = (k: string) => g.stappen.find((x) => x.key === k)!;
    expect(s('domein-toevoegen').status).toBe('gedaan');
    expect(s('domein-bevestigen').status).toBe('gedaan');
    expect(s('mail-beschermen').status).toBe('open');
    expect(s('mail-beschermen').knop?.href).toBe('/o/x/assets/a1?uitleg=dmarc-instellen#uitleg');
    expect(s('kantoor-koppelen').titel).toBe('Koppel Google Workspace');
    expect(s('kantoor-koppelen').knop?.href).toBe('/o/x/koppelingen/google-workspace');
    // De makkelijkste eerst: DMARC kun je zelf, WordPress niet per se.
    expect(s('eerste-actie').uitleg).toContain('stel DMARC in');
    expect(g.volgende?.key).toBe('mail-beschermen');
    expect(g.gedaan).toBe(2);
  });

  it('geen mail op het domein: geen e-mailstap; geen acties na scan: eerste actie is klaar', () => {
    const g = bouwStartgids(input({ d: { domains: { total: 1, verified: 1, namen: [], onbevestigd: [] }, lastScanAt: new Date(), mailMx: 'geen' } }));
    expect(g.stappen.some((s) => s.key === 'mail-beschermen')).toBe(false);
    expect(g.stappen.find((s) => s.key === 'eerste-actie')?.status).toBe('gedaan');
  });

  it('overslaan alleen waar het mag, "Klaar" alleen bij stappen die we niet zelf zien', () => {
    const handmatig = new Map<string, 'gedaan' | 'overgeslagen'>([
      ['kantoor-koppelen', 'overgeslagen'],
      ['lek-contact', 'overgeslagen'], // mag niet: blijft open
      ['domein-toevoegen', 'gedaan'], // zien we zelf: telt niet
      ['scanadressen', 'gedaan'],
    ]);
    const g = bouwStartgids(input({ handmatig, scanAdressen: { adressen: ['192.0.2.10/32'], nodig: true } }));
    const s = (k: string) => g.stappen.find((x) => x.key === k)!;
    expect(s('kantoor-koppelen').status).toBe('overgeslagen');
    expect(s('lek-contact').status).toBe('open');
    expect(s('domein-toevoegen').status).toBe('open');
    expect(s('scanadressen').status).toBe('gedaan');
    expect(s('scanadressen').kopieer?.waarde).toBe('192.0.2.10/32');
  });

  it('verdwijnt als alles klaar is, of na "Niet meer tonen"', () => {
    const klaar = bouwStartgids(
      input({
        leden: 2,
        lekContact: true,
        gekoppeld: ['microsoft365'],
        d: { domains: { total: 1, verified: 1, namen: [], onbevestigd: [] }, lastScanAt: new Date(), mailMx: 'gevonden' },
      }),
    );
    expect(klaar.gedaan).toBe(klaar.totaal);
    expect(klaar.verbergen).toBe(true);
    expect(klaar.volgende).toBeNull();
    expect(bouwStartgids(input({ handmatig: new Map([['verborgen', 'overgeslagen']]) })).verbergen).toBe(true);
  });

  it('scanadressen: alleen echte adressen, en alleen tonen als het nodig is', () => {
    expect(geldigAdres('18.98.162.96/29')).toBe(true);
    expect(geldigAdres('2001:db8::/32')).toBe(true);
    expect(geldigAdres('1.2.3.4/33')).toBe(false);
    expect(geldigAdres('scan.qbicle.nl')).toBe(false);
    expect(parseScanAdressen({ adressen: [], nodig: true }, {})).toEqual({ adressen: [], nodig: true });
    expect(parseScanAdressen({ adressen: ['192.0.2.1'] }, { QBICLE_SCAN_ADRESSEN: '198.51.100.0/28, 198.51.100.0/28', QBICLE_SCAN_ADRESSEN_NODIG: '1' })).toEqual({
      adressen: ['198.51.100.0/28'],
      nodig: true,
    });
    expect(() => parseScanAdressen({ adressen: ['niet-een-ip'] }, {})).toThrow(/Ongeldige scanadressen/);
    // Nodig maar nog geen adressen: geen stap (niets verzinnen).
    expect(bouwStartgids(input({ scanAdressen: { adressen: [], nodig: true } })).stappen.some((s) => s.key === 'scanadressen')).toBe(false);
  });

  it('WordPress herkend: meteen "Verbind WordPress" als volgende stap na het domein, afgevinkt na koppelen', () => {
    const d = { domains: { total: 1, verified: 1, namen: ['voorbeeld.nl'], onbevestigd: [] }, lastScanAt: new Date(), mailMx: 'geen' as const };
    const zonder = bouwStartgids(input({ d }));
    expect(zonder.stappen.some((s) => s.key === 'wordpress-verbinden')).toBe(false);

    const g = bouwStartgids(input({ d, wordpress: [{ assetId: 'w1', site: 'https://www.voorbeeld.nl/', gekoppeld: false }] }));
    const keys = g.stappen.map((s) => s.key);
    expect(keys.indexOf('wordpress-verbinden')).toBe(keys.indexOf('domein-bevestigen') + 1);
    expect(g.volgende?.key).toBe('wordpress-verbinden');
    expect(g.volgende?.titel).toBe('Verbind WordPress voor een scherpere check');
    expect(g.volgende?.uitleg).toContain('www.voorbeeld.nl draait op WordPress');
    expect(g.volgende?.knop).toEqual({ label: 'Verbind WordPress', href: '/o/x/assets/w1#wpk-kop' });

    const klaar = bouwStartgids(input({ d, wordpress: [{ assetId: 'w1', site: 'https://www.voorbeeld.nl/', gekoppeld: true }] }));
    expect(klaar.stappen.find((s) => s.key === 'wordpress-verbinden')?.status).toBe('gedaan');

    const nietNu = bouwStartgids(input({ d, wordpress: [{ assetId: 'w1', site: 'www.voorbeeld.nl', gekoppeld: false }], handmatig: new Map([['wordpress-verbinden', 'overgeslagen']]) }));
    expect(nietNu.stappen.find((s) => s.key === 'wordpress-verbinden')?.status).toBe('overgeslagen');
  });

  it('waar draait je bedrijf op: noemt het voorstel en vinkt af na bevestigen', () => {
    expect(bouwStartgids(input()).stappen.some((x) => x.key === 'bedrijfskern')).toBe(false);
    expect(bouwStartgids(input({ bedrijfskern: { voorstel: [], bevestigd: false } })).stappen.some((x) => x.key === 'bedrijfskern')).toBe(false);
    const open = bouwStartgids(input({ bedrijfskern: { voorstel: ['Je e-mail', 'Inloggen op afstand', 'Je webshop'], bevestigd: false } })).stappen.find((x) => x.key === 'bedrijfskern')!;
    expect(open.status).toBe('open');
    expect(open.uitleg).toBe('Wij denken: je e-mail, inloggen op afstand en je webshop. Problemen daar zetten we bovenaan je acties. Klopt dat?');
    expect(open.knop!.href).toContain('/waar-draait-je-bedrijf-op');
    expect(bouwStartgids(input({ bedrijfskern: { voorstel: ['Je e-mail'], bevestigd: true } })).stappen.find((x) => x.key === 'bedrijfskern')!.status).toBe('gedaan');
  });

  it('NIS2-check: alleen als het kan gelden, en klaar zodra de klant koos', () => {
    expect(bouwStartgids(input({ nis2: { vragen: false, gekozen: false, zin: 'x' } })).stappen.some((x) => x.key === 'nis2-check')).toBe(false);
    const open = bouwStartgids(input({ nis2: { vragen: true, gekozen: false, zin: 'Check het.' } })).stappen.find((x) => x.key === 'nis2-check')!;
    expect(open).toMatchObject({ status: 'open', uitleg: 'Check het.', overslaan: 'Niet nu' });
    expect(open.knop!.href).toContain('/account#nis2');
    expect(bouwStartgids(input({ nis2: { vragen: false, gekozen: true, zin: 'x' } })).stappen.find((x) => x.key === 'nis2-check')!.status).toBe('gedaan');
  });

  it('bedrijfsprofiel: stap verschijnt alleen als de aanroeper hem meegeeft, en vinkt zichzelf af', () => {
    expect(bouwStartgids(input()).stappen.some((x) => x.key === 'bedrijfsprofiel')).toBe(false);
    const open = bouwStartgids(input({ bedrijfsprofiel: false })).stappen.find((x) => x.key === 'bedrijfsprofiel')!;
    expect(open).toMatchObject({ status: 'open', overslaan: 'Niet nu', automatisch: true });
    expect(open.knop!.href).toContain('/account#bedrijfsprofiel');
    expect(bouwStartgids(input({ bedrijfsprofiel: true })).stappen.find((x) => x.key === 'bedrijfsprofiel')!.status).toBe('gedaan');
  });
});
