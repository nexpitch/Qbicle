import { createServer, type Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdresFout,
  bevindingen,
  binnenTijdvenster,
  controleerPeriode,
  deelIn,
  impactOverzicht,
  isOpenbaar,
  magScannen,
  mailOpDomein,
  methodesVoor,
  parseAdressen,
  parseBereik,
  poortscanAan,
  ptrOnderDomein,
  samenvatting,
  scanPoorten,
  tcpVerbind,
  volgendeRun,
  webbestandKlopt,
  type OpdrachtRegels,
  type Verbind,
} from '../src/index.ts';

describe('vlag', () => {
  it('staat standaard uit en gaat alleen aan met precies "aan"', () => {
    expect(poortscanAan({})).toBe(false);
    expect(poortscanAan({ QBICLE_POORTSCAN: 'ja' })).toBe(false);
    expect(poortscanAan({ QBICLE_POORTSCAN: '1' })).toBe(false);
    expect(poortscanAan({ QBICLE_POORTSCAN: ' Aan ' })).toBe(true);
  });
});

describe('adressen', () => {
  it('alleen openbare adressen', () => {
    for (const a of ['10.1.2.3', '192.168.1.1', '172.20.0.1', '100.64.1.1', '127.0.0.1', '169.254.1.1', '203.0.113.5', '224.0.0.1', 'fe80::1', '2001:db8::1'])
      expect(isOpenbaar(a), a).toBe(false);
    for (const a of ['8.8.8.8', '81.204.1.10', '2a02:a440::1']) expect(isOpenbaar(a), a).toBe(true);
  });

  it('bereik wordt losse adressen, hooguit /28', () => {
    expect(parseBereik('81.204.1.8/30')).toEqual(['81.204.1.8', '81.204.1.9', '81.204.1.10', '81.204.1.11']);
    expect(() => parseBereik('81.204.1.0/24')).toThrow(/te groot/);
    expect(() => parseBereik('81.204.1.9/30')).toThrow(/grens/);
    expect(() => parseBereik('192.168.1.0/30')).toThrow(/geen openbaar/);
    expect(() => parseBereik('2a02:a440::/64')).toThrow(AdresFout);
    expect(() => parseBereik('www.voorbeeld.nl')).toThrow(/geen geldig IP/);
  });

  it('invoer met regels en komma, zonder dubbelen, met maximum', () => {
    expect(parseAdressen('81.204.1.10, 81.204.1.10\n8.8.8.8')).toEqual(['81.204.1.10', '8.8.8.8']);
    expect(() => parseAdressen('')).toThrow(/minstens/);
    const veel = Array.from({ length: 5 }, (_, i) => `81.204.${i}.0/28`).join(' ');
    expect(() => parseAdressen(veel)).toThrow(/Hooguit 64/);
  });
});

describe('van wie is het adres', () => {
  it('CDN altijd uitgesloten', () => {
    const i = deelIn({ rdap: { netnaam: 'CLOUDFLARENET', organisatie: 'Cloudflare, Inc.', bereik: null, contactMails: [] }, ptr: [] });
    expect(i).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', partij: 'Cloudflare' });
  });
  it('cloud en hosting vragen bevestiging', () => {
    expect(deelIn({ rdap: { netnaam: 'AMAZON-AMS', organisatie: 'Amazon.com, Inc.', bereik: null, contactMails: [] }, ptr: ['ec2-3-1-2-3.eu-west-1.compute.amazonaws.com'] })).toMatchObject({ soort: 'cloud', regel: 'bevestiging' });
    expect(deelIn({ rdap: { netnaam: 'TRANSIP-NET', organisatie: 'TransIP B.V.', bereik: null, contactMails: [] }, ptr: [] })).toMatchObject({ soort: 'hosting', regel: 'bevestiging' });
  });
  it('providermodem (KPN/Ziggo) in deze versie uitgesloten', () => {
    expect(deelIn({ rdap: { netnaam: 'KPN-ZAKELIJK', organisatie: 'KPN B.V.', bereik: null, contactMails: [] }, ptr: [] })).toMatchObject({ soort: 'provider', regel: 'uitsluiten' });
    expect(deelIn({ rdap: null, ptr: ['5-6-7-8.cable.dynamic.v4.ziggo.nl'] }).soort).toBe('provider');
    expect(deelIn({ rdap: null, ptr: ['host-1.dynamic.example-isp.nl'] }).soort).toBe('provider');
  });
  it('eigen bereik op naam van de klant', () => {
    expect(deelIn({ rdap: { netnaam: 'BAKKERIJ-NET', organisatie: 'Bakkerij Jansen B.V.', bereik: '81.204.1.0/28', contactMails: [] }, ptr: [] }, ['Bakkerij Jansen'])).toMatchObject({ soort: 'eigen', regel: 'bewijs' });
    expect(deelIn({ rdap: { netnaam: 'X', organisatie: 'Iets Anders', bereik: null, contactMails: [] }, ptr: [] }, ['Bakkerij Jansen']).soort).toBe('onbekend');
  });
});

describe('bewijs', () => {
  it('methodes per soort', () => {
    expect(methodesVoor('cdn')).toEqual([]);
    expect(methodesVoor('provider')).toEqual([]);
    expect(methodesVoor('hosting')).toEqual(['ptr', 'webbestand']);
    expect(methodesVoor('eigen')).toContain('ripe-mail');
  });
  it('ptr en mail alleen onder een bevestigd domein', () => {
    expect(ptrOnderDomein('mail.bakkerij.nl.', ['bakkerij.nl'])).toBe('bakkerij.nl');
    expect(ptrOnderDomein('bakkerij.nl.evil.com', ['bakkerij.nl'])).toBeNull();
    expect(ptrOnderDomein('nepbakkerij.nl', ['bakkerij.nl'])).toBeNull();
    expect(mailOpDomein('noc@bakkerij.nl', ['bakkerij.nl'])).toBe('bakkerij.nl');
    expect(mailOpDomein('abuse@kpn.com', ['bakkerij.nl'])).toBeNull();
  });
  it('webbestand moet precies de code bevatten', () => {
    expect(webbestandKlopt('qbicle-scanopdracht=abc123\n', 'abc123')).toBe(true);
    expect(webbestandKlopt('xqbicle-scanopdracht=abc123', 'abc123')).toBe(false);
    expect(webbestandKlopt('qbicle-scanopdracht=abc1234', 'abc123')).toBe(false);
  });
});

describe('scanopdracht', () => {
  const nu = new Date('2026-12-10T23:30:00Z'); // 00:30 in NL
  const o: OpdrachtRegels = { status: 'actief', frequentie: 'maandelijks', vanaf: new Date('2026-12-01'), tot: new Date('2027-06-01'), uurVan: 22, uurTot: 6, profiel: 'basis' };
  const d = { regel: 'bewijs' as const, bevestigd: false, bewijsMethode: 'ptr' as const, bewijsOp: new Date('2026-12-05') };

  it('alles klopt: mag', () => expect(magScannen(o, d, nu, true)).toEqual({ ok: true }));
  it('vlag uit: nooit', () => expect(magScannen(o, d, nu, false).ok).toBe(false));
  it('niet actief, buiten periode of venster: niet', () => {
    expect(magScannen({ ...o, status: 'ingetrokken' }, d, nu, true).ok).toBe(false);
    expect(magScannen({ ...o, status: 'concept' }, d, nu, true).ok).toBe(false);
    expect(magScannen(o, d, new Date('2027-07-01T23:30:00Z'), true).ok).toBe(false);
    expect(magScannen(o, d, new Date('2026-12-10T12:00:00Z'), true).ok).toBe(false);
  });
  it('zonder bewijs, verlopen bewijs, uitgesloten of onbevestigd: niet', () => {
    expect(magScannen(o, { ...d, bewijsMethode: null, bewijsOp: null }, nu, true).ok).toBe(false);
    expect(magScannen(o, { ...d, bewijsOp: new Date('2026-10-01') }, nu, true).ok).toBe(false);
    expect(magScannen(o, { ...d, regel: 'uitsluiten' }, nu, true).ok).toBe(false);
    expect(magScannen(o, { ...d, regel: 'bevestiging' }, nu, true).ok).toBe(false);
    expect(magScannen(o, { ...d, regel: 'bevestiging', bevestigd: true }, nu, true).ok).toBe(true);
  });
  it('tijdvenster over middernacht en hele dag', () => {
    expect(binnenTijdvenster(22, 6, new Date('2026-12-10T21:30:00Z'))).toBe(true); // 22:30 NL
    expect(binnenTijdvenster(22, 6, new Date('2026-12-10T05:30:00Z'))).toBe(false); // 06:30 NL
    expect(binnenTijdvenster(0, 0, new Date())).toBe(true);
  });
  it('periode hooguit een jaar', () => {
    expect(controleerPeriode({ vanaf: new Date('2026-12-01'), tot: new Date('2028-01-01'), uurVan: 22, uurTot: 6 }, nu)).toMatch(/jaar/);
    expect(controleerPeriode({ vanaf: new Date('2026-12-01'), tot: new Date('2027-03-01'), uurVan: 22, uurTot: 6 }, nu)).toBeNull();
  });
  it('volgende run', () => {
    const v = new Date('2026-12-01T22:00:00Z');
    expect(volgendeRun('eenmalig', null, v)).toEqual(v);
    expect(volgendeRun('eenmalig', v, v)).toBeNull();
    expect(volgendeRun('wekelijks', v, v)).toEqual(new Date('2026-12-08T22:00:00Z'));
  });
});

describe('impact vooraf', () => {
  it('telt verbindingen en noemt de risico\'s', () => {
    const i = impactOverzicht(4, 'basis');
    expect(i.verbindingen).toBe(4 * i.poortenPerAdres);
    expect(i.risico.join(' ')).toMatch(/oude/i);
    expect(i.nooit.join(' ')).toMatch(/inlogpogingen/);
  });
});

describe('scanner', () => {
  const nep: Verbind = async (_a, poort) => (poort === 3389 ? { uitkomst: 'open', ms: 5 } : poort === 22 ? { uitkomst: 'open', ms: 4, banner: 'SSH-2.0-OpenSSH_9.6' } : { uitkomst: 'dicht', ms: 1 });

  it('logt elke poging en geeft open poorten met urgentie', async () => {
    const log: string[] = [];
    const r = await scanPoorten({ adressen: ['81.204.1.10'], profiel: 'basis', doorgaan: () => true, log: (p) => void log.push(`${p.poort}:${p.uitkomst}`), verbind: nep, slaap: async () => {} });
    expect(r.gestopt).toBe(false);
    expect(log.length).toBe(r.pogingen);
    const b = bevindingen(r.open);
    expect(b[0]).toMatchObject({ poort: 3389, urgentie: 'crit' });
    expect(b.find((x) => x.poort === 22)?.banner).toBe('SSH-2.0-OpenSSH_9.6');
    expect(samenvatting(b)).toMatch(/1 poort staat open/);
  });

  it('stopt meteen als doorgaan false geeft (noodrem)', async () => {
    let n = 0;
    const r = await scanPoorten({ adressen: ['81.204.1.10'], profiel: 'basis', doorgaan: () => n++ < 3, log: () => {}, verbind: nep, slaap: async () => {} });
    expect(r.gestopt).toBe(true);
    expect(r.pogingen).toBe(3);
  });

  it('nooit meer dan 2 tegelijk per adres', async () => {
    let tegelijk = 0;
    let max = 0;
    const traag: Verbind = async () => {
      tegelijk++;
      max = Math.max(max, tegelijk);
      await new Promise((r) => setTimeout(r, 5));
      tegelijk--;
      return { uitkomst: 'dicht', ms: 5 };
    };
    await scanPoorten({ adressen: ['81.204.1.10'], profiel: 'basis', doorgaan: () => true, log: () => {}, verbind: traag, slaap: async () => {} });
    expect(max).toBeLessThanOrEqual(2);
  });

  describe('echte TCP-verbinding op localhost', () => {
    let srv: Server;
    let poort = 0;
    beforeAll(async () => {
      srv = createServer((s) => s.end('220 testserver klaar\r\n'));
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
      poort = (srv.address() as { port: number }).port;
    });
    afterAll(() => new Promise<void>((r) => srv.close(() => r())));

    it('open met banner, en dicht', async () => {
      const open = await tcpVerbind('127.0.0.1', poort, { timeoutMs: 2000 });
      expect(open).toMatchObject({ uitkomst: 'open', banner: '220 testserver klaar' });
      const dicht = await tcpVerbind('127.0.0.1', 1, { timeoutMs: 2000 });
      expect(dicht.uitkomst).toBe('dicht');
    });
  });
});
