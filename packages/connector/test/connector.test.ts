import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { OuiDb, tekenScanopdracht, OPDRACHT_GRENZEN } from '@qbicle/devices';
import { apparatenUit, controleerApiUrl, encodeName, leesAntwoord, QbicleApi, ronde, standaardRoute, hexNaarIp, StaatOpslag, vindEigenNetwerk, zoekSubnet, vraag, inSubnet } from '../src/index.ts';

const ROUTE = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
eth0\t0002A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0
eth0\t00000000\tFE02A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0
`;
const ARP = `IP address       HW type     Flags       HW address            Mask     Device
192.168.2.254    0x1         0x2         88:25:93:01:02:03     *        eth0
192.168.2.20     0x1         0x2         7c:8b:ca:aa:bb:01     *        eth0
192.168.2.30     0x1         0x2         00:1b:a9:aa:bb:cc     *        eth0
`;
const OUI = OuiDb.fromCsv(['Registry,Assignment,Organization Name,Organization Address', 'MA-L,001BA9,"Brother industries, LTD.","Nagoya JP"'].join('\n'));
const NET = { interfaceNaam: 'eth0', eigenIp: '192.168.2.5', gateway: '192.168.2.254', subnet: '192.168.2.0/24', prefix: 24 };

describe('eigen netwerk vinden', () => {
  it('standaardroute en subnet uit /proc en de netwerkkaart', () => {
    expect(hexNaarIp('FE02A8C0')).toBe('192.168.2.254');
    expect(standaardRoute(ROUTE)).toEqual({ interfaceNaam: 'eth0', gateway: '192.168.2.254' });
    const n = vindEigenNetwerk({
      routeTabel: ROUTE,
      interfaces: { eth0: [{ address: '192.168.2.5', netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false, cidr: '192.168.2.5/24' }] },
    });
    expect(n).toEqual(NET);
  });

  it('groot netwerk: alleen het eigen /24-deel', () => {
    expect(zoekSubnet('10.20.30.40', 16)).toBe('10.20.30.0/24');
    expect(zoekSubnet('192.168.2.200', 25)).toBe('192.168.2.128/25');
    expect(inSubnet('192.168.2.7', '192.168.2.0/24')).toBe(true);
    expect(inSubnet('192.168.3.7', '192.168.2.0/24')).toBe(false);
  });
});

/** Bouwt een mDNS-antwoord zoals een printer het stuurt. */
function antwoord(records: Array<{ naam: string; type: number; data: Buffer }>): Buffer {
  const h = Buffer.alloc(12);
  h.writeUInt16BE(0x8400, 2);
  h.writeUInt16BE(records.length, 6);
  const rr = records.map((r) => {
    const tail = Buffer.alloc(10);
    tail.writeUInt16BE(r.type, 0);
    tail.writeUInt16BE(1, 2);
    tail.writeUInt32BE(120, 4);
    tail.writeUInt16BE(r.data.length, 8);
    return Buffer.concat([encodeName(r.naam), tail, r.data]);
  });
  return Buffer.concat([h, ...rr]);
}
const txt = (kv: string[]) => Buffer.concat(kv.map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)])));

describe('Bonjour', () => {
  it('vraag bevat PTR-vragen voor het groepsadres', () => {
    const q = vraag(['_services._dns-sd._udp.local']);
    expect(q.readUInt16BE(4)).toBe(1);
    expect(q.includes(Buffer.from('_dns-sd'))).toBe(true);
  });

  it('leest naam, dienst en model uit een antwoord', () => {
    const srv = Buffer.concat([Buffer.alloc(6), encodeName('BRN001BA9AABBCC.local')]);
    const pakket = antwoord([
      { naam: '_ipp._tcp.local', type: 12, data: encodeName('Brother HL._ipp._tcp.local') },
      { naam: 'Brother HL._ipp._tcp.local', type: 33, data: srv },
      { naam: 'Brother HL._ipp._tcp.local', type: 16, data: txt(['ty=Brother HL-L2350DW', 'usb_MFG=Brother']) },
      { naam: 'BRN001BA9AABBCC.local', type: 1, data: Buffer.from([192, 168, 2, 30]) },
    ]);
    const records = leesAntwoord(pakket);
    expect(records).toHaveLength(4);
    const [c] = apparatenUit([{ van: '192.168.2.30', records }], '2026-12-01T10:00:00Z');
    expect(c).toMatchObject({ ip: '192.168.2.30', hostname: 'BRN001BA9AABBCC', services: ['_ipp._tcp'], model: 'Brother HL-L2350DW', vendor: 'Brother' });
  });

  it('kapotte pakketten leveren niets op (geen crash)', () => {
    expect(leesAntwoord(Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0xc0, 0x0c]))).toEqual([]);
    expect(leesAntwoord(Buffer.alloc(3))).toEqual([]);
  });
});

describe('verbinding met Qbicle', () => {
  it('alleen https; http alleen in testmodus naar een lokaal adres', () => {
    expect(controleerApiUrl('https://app.qbicle.nl/api/v1/', false).href).toBe('https://app.qbicle.nl/api/v1');
    expect(() => controleerApiUrl('http://app.qbicle.nl/api/v1', false)).toThrow(/https/);
    expect(() => controleerApiUrl('http://app.qbicle.nl/api/v1', true)).toThrow(/https/);
    expect(controleerApiUrl('http://web:3000/api/v1', true).protocol).toBe('http:');
    expect(() => controleerApiUrl('https://user:pw@app.qbicle.nl', false)).toThrow(/wachtwoord/);
  });

  it('stuurt de sleutel als Bearer en volgt geen doorverwijzingen', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, volgende: 'x' }), { status: 200 }));
    const api = new QbicleApi(new URL('https://app.qbicle.nl/api/v1'), f as unknown as typeof fetch);
    await api.stuurOverzicht('qbc_abc', { versie: 1 } as never);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://app.qbicle.nl/api/v1/connector/overzicht');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer qbc_abc');
    expect(init.redirect).toBe('error');
  });
});

describe('staat', () => {
  it('bestand alleen leesbaar voor de Connector', () => {
    const map = mkdtempSync(join(tmpdir(), 'qbc-'));
    const s = new StaatOpslag(map);
    const a = s.laad();
    expect(Buffer.from(a.lokaleSleutel, 'base64')).toHaveLength(32);
    expect(statSync(s.pad).mode & 0o777).toBe(0o600);
    expect(s.laad().lokaleSleutel).toBe(a.lokaleSleutel);
  });
});

describe('ronde', () => {
  const staat = { versie: 1 as const, lokaleSleutel: Buffer.alloc(32, 3).toString('base64') };
  const basis = { netwerk: NET, arpTabel: ARP, oui: OUI, bonjourFn: async () => [], lokaal: { locate: async () => undefined }, now: new Date('2026-12-01T10:00:00Z') };

  it('zonder opdracht: alleen meekijken, niet aantikken', async () => {
    const tik = vi.fn(async () => 0);
    const r = await ronde({ ...basis, staat, tikAan: tik });
    expect(tik).not.toHaveBeenCalled();
    expect(r.actief).toBe(false);
    expect(r.overzicht.zoeken).toBe('meekijken');
    expect(r.overzicht.apparaten.length).toBeGreaterThanOrEqual(2);
    expect(r.netwerk.subnet).toBe('192.168.2.0/24');
    expect(JSON.stringify(r.overzicht)).not.toContain('7c:8b:ca:aa:bb:01');
  });

  it('in een ander netwerk dan bij het koppelen: niets doen', async () => {
    const tik = vi.fn(async () => 0);
    const r = await ronde({ ...basis, staat: { ...staat, connectorId: 'c1', subnet: '192.168.2.0/24', gateway: 'iets-anders', gatewayIp: '192.168.2.254' }, tikAan: tik, scanopdracht: 'x.y' });
    expect(r.anderNetwerk).toBe(true);
    expect(r.overzicht.apparaten).toEqual([]);
    expect(tik).not.toHaveBeenCalled();
  });

  it('met geldige opdracht: aantikken; met vervalste opdracht: niet', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const eerst = await ronde({ ...basis, staat });
    const gekoppeld = { ...staat, connectorId: 'c1', subnet: '192.168.2.0/24', gateway: eerst.netwerk.gateway, gatewayIp: '192.168.2.254' };
    const token = tekenScanopdracht(
      { versie: 1, soort: 'apparaten-zoeken', connectorId: 'c1', subnet: '192.168.2.0/24', gateway: eerst.netwerk.gateway, geldigVan: '2026-12-01T09:00:00Z', geldigTot: '2026-12-02T09:00:00Z', grenzen: OPDRACHT_GRENZEN },
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    );
    const tik = vi.fn(async () => 254);
    const describe = vi.fn(async () => new Map());
    const r = await ronde({ ...basis, staat: gekoppeld, scanopdracht: token, opdrachtSleutel: pub, tikAan: tik, lokaal: { locate: async () => undefined, describe } });
    expect(tik).toHaveBeenCalledWith('192.168.2.0/24', { eigenIp: '192.168.2.5' });
    expect(describe).toHaveBeenCalled();
    expect(r.overzicht.zoeken).toBe('scanopdracht');

    const tik2 = vi.fn(async () => 254);
    const ander = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const r2 = await ronde({ ...basis, staat: gekoppeld, scanopdracht: token, opdrachtSleutel: ander, tikAan: tik2 });
    expect(tik2).not.toHaveBeenCalled();
    expect(r2.opdrachtReden).toMatch(/handtekening/);
  });

  it('weigert een openbaar of te groot netwerk', async () => {
    await expect(ronde({ ...basis, staat, netwerk: { ...NET, eigenIp: '192.0.2.5', gateway: '192.0.2.1', subnet: '192.0.2.0/24' } })).rejects.toThrow(/privé/);
  });
});
