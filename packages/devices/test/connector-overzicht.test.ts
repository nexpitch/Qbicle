import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  controleerScanopdracht,
  hostsIn,
  isKleinPriveSubnet,
  maakConnectorOverzicht,
  OPDRACHT_GRENZEN,
  OuiDb,
  parseTable,
  runLocal,
  schoonConnectorOverzicht,
  tekenScanopdracht,
  type Scanopdracht,
} from '../src/index.ts';

const OUI = OuiDb.fromCsv(
  ['Registry,Assignment,Organization Name,Organization Address', 'MA-L,7C8BCA,"TP-LINK TECHNOLOGIES CO.,LTD.","Shenzhen CN"', 'MA-L,001BA9,"Brother industries, LTD.","Nagoya JP"'].join('\n'),
);

const PROC_ARP = `IP address       HW type     Flags       HW address            Mask     Device
192.168.2.254    0x1         0x2         88:25:93:01:02:03     *        eth0
192.168.2.20     0x1         0x2         7c:8b:ca:aa:bb:01     *        eth0
192.168.2.30     0x1         0x2         00:1b:a9:aa:bb:cc     *        eth0
192.168.2.41     0x1         0x0         00:00:00:00:00:00     *        eth0
192.168.2.50     0x1         0x2         da:a1:19:12:34:56     *        eth0
`;

describe('/proc/net/arp (Linux)', () => {
  it('leest volledige regels en slaat onvolledige over', () => {
    const c = parseTable({ format: 'proc-net-arp', content: PROC_ARP });
    expect(c.map((x) => x.ip)).toEqual(['192.168.2.254', '192.168.2.20', '192.168.2.30', '192.168.2.50']);
    expect(c[1]!.mac).toBe('7c:8b:ca:aa:bb:01');
  });
});

describe('subnetten', () => {
  it('alleen privé en hooguit /24', () => {
    expect(isKleinPriveSubnet('192.168.2.0/24')).toBe(true);
    expect(isKleinPriveSubnet('10.0.0.0/16')).toBe(false);
    expect(isKleinPriveSubnet('8.8.8.0/24')).toBe(false);
    expect(isKleinPriveSubnet('172.32.0.0/24')).toBe(false);
    expect(hostsIn('192.168.2.0/24')).toHaveLength(254);
    expect(hostsIn('192.168.2.128/26')[0]).toBe('192.168.2.129');
    expect(hostsIn('8.8.8.0/24')).toEqual([]);
  });
});

describe('scanopdracht', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const now = new Date('2026-12-01T10:00:00Z');
  const o: Scanopdracht = {
    versie: 1,
    soort: 'apparaten-zoeken',
    connectorId: 'c1',
    subnet: '192.168.2.0/24',
    gateway: 'abc123abc123abc123abc123',
    geldigVan: '2026-12-01T09:00:00Z',
    geldigTot: '2026-12-02T09:00:00Z',
    grenzen: OPDRACHT_GRENZEN,
  };
  const eigen = { connectorId: 'c1', subnet: '192.168.2.0/24', gateway: 'abc123abc123abc123abc123' };

  it('geldig: juiste handtekening, eigen Connector, eigen netwerk, binnen looptijd', () => {
    const t = tekenScanopdracht(o, Buffer.from(priv).toString('base64'));
    expect(controleerScanopdracht(t, pub, eigen, now)).toEqual({ ok: true, opdracht: o });
  });

  it('weigert zonder sleutel, met vervalste inhoud, voor een andere Connector of een ander netwerk, en na afloop', () => {
    const t = tekenScanopdracht(o, priv);
    expect(controleerScanopdracht(t, undefined, eigen, now).ok).toBe(false);
    const [, sig] = t.split('.');
    const vals = `${Buffer.from(JSON.stringify({ ...o, subnet: '10.0.0.0/24' })).toString('base64url')}.${sig}`;
    expect(controleerScanopdracht(vals, pub, eigen, now)).toMatchObject({ ok: false, reden: expect.stringContaining('handtekening') });
    expect(controleerScanopdracht(t, pub, { ...eigen, connectorId: 'c2' }, now).ok).toBe(false);
    expect(controleerScanopdracht(t, pub, { ...eigen, gateway: 'ander' }, now)).toMatchObject({ ok: false, reden: expect.stringContaining('ander netwerk') });
    expect(controleerScanopdracht(t, pub, eigen, new Date('2026-12-03T00:00:00Z')).ok).toBe(false);
    const ander = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
    expect(controleerScanopdracht(t, ander, eigen, now).ok).toBe(false);
  });
});

describe('overzicht van de Connector', () => {
  const sleutel = Buffer.alloc(32, 7);

  it('stuurt geen MAC-adressen, wel een vaste id en het fabrikantdeel', async () => {
    const r = await runLocal({
      gateway: '192.168.2.254',
      tables: [{ format: 'proc-net-arp', content: PROC_ARP }],
      bonjour: [{ ip: '192.168.2.30', hostname: 'BRN001BA9AABBCC', services: ['_ipp._tcp'], model: 'Brother HL-L2350DW' }],
      oui: OUI,
      now: new Date('2026-12-01T10:00:00Z'),
      locate: async () => undefined,
      pseudonymKey: sleutel,
    });
    const o = maakConnectorOverzicht(r, { sleutel, subnet: '192.168.2.0/24', connectorVersie: '0.1.0', zoeken: 'meekijken' });
    const json = JSON.stringify(o);
    expect(json).not.toMatch(/7c:8b:ca:aa:bb:01|00:1b:a9:aa:bb:cc|da:a1:19:12:34:56/);
    const printer = o.apparaten.find((a) => a.ip === '192.168.2.30')!;
    expect(printer.type).toBe('Printer');
    expect(printer.macPrefix).toBe('00:1b:a9');
    expect(printer.id).toMatch(/^[0-9a-f]{16}$/);
    // Privacy-MAC-adres: ook het fabrikantdeel niet.
    const tel = o.apparaten.find((a) => a.ip === '192.168.2.50')!;
    expect(tel.privacyMac).toBe(true);
    expect(tel.macPrefix).toBeUndefined();
    // Zelfde apparaat, volgende ronde: zelfde id.
    const o2 = maakConnectorOverzicht(r, { sleutel, subnet: '192.168.2.0/24', connectorVersie: '0.1.0', zoeken: 'meekijken' });
    expect(o2.apparaten.map((a) => a.id)).toEqual(o.apparaten.map((a) => a.id));
    expect(o.netwerk.poortenUitgelezen).toBe(false);
    // Wat Qbicle aanneemt, is hetzelfde.
    expect(schoonConnectorOverzicht(JSON.parse(json))).toEqual(o);
  });

  it('Qbicle neemt alleen verwachte velden aan', () => {
    const s = schoonConnectorOverzicht({
      versie: 1,
      connectorVersie: '0.1.0<script>',
      netwerk: { subnet: '192.168.2.0/24', gateway: '192.168.2.254', wanIps: ['84.1.2.3', 'x'], poortenUitgelezen: true, poorten: [{ protocol: 'tcp', buiten: 3389, naarIp: '192.168.2.10', naarPoort: 3389 }, { buiten: 99999 }] },
      zoeken: 'iets',
      apparaten: [
        { id: '0123456789abcdef', ip: '192.168.2.10', type: 'Laptop', mac: 'aa:bb:cc:dd:ee:ff', zekerheid: 'Zeker', risico: 'eng', bronnen: ['ARP-tabel', 5], wachtwoord: 'x' },
        { id: 'kort', ip: '192.168.2.11' },
        { id: '0123456789abcdef', ip: '192.168.2.12' },
      ],
      meldingen: ['ok\u0000'],
    })!;
    expect(s.connectorVersie).toBe('0.1.0script');
    expect(s.zoeken).toBe('meekijken');
    expect(s.netwerk.wanIps).toEqual(['84.1.2.3']);
    expect(s.netwerk.poorten).toHaveLength(1);
    expect(s.apparaten).toHaveLength(1);
    expect(s.apparaten[0]).toEqual({ id: '0123456789abcdef', ip: '192.168.2.10', type: 'Laptop', zekerheid: 'Onbekend', risico: 'onbekend', bronnen: ['ARP-tabel'], redenen: [], bevindingen: [] });
    expect(s.meldingen).toEqual(['ok']);
    expect(schoonConnectorOverzicht({ versie: 1, netwerk: { subnet: 'x' }, apparaten: [] })).toBeNull();
  });
});
