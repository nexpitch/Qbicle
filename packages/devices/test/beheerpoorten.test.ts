import { describe, expect, it } from 'vitest';
import { createServer } from 'node:net';
import { BEHEERPOORTEN, beheerpoortRisico, controleerBeheerpoorten, tcpOpen } from '../src/beheerpoorten.ts';
import { deviceRows } from '../src/rapport.ts';

describe('beheerpoorten-check (eigen netwerk)', () => {
  it('meldt alleen open poorten en blijft binnen het eigen subnet', async () => {
    const gevraagd: string[] = [];
    // 8.8.8.8 is openbaar, 10.8.0.5 is een VPN- of ander privénetwerk, 172.17.0.2 Docker: allemaal overslaan.
    const open = await controleerBeheerpoorten(['192.168.2.40', '8.8.8.8', '10.8.0.5', '172.17.0.2', '192.168.2.40', '192.168.2.255'], {
      subnet: '192.168.2.0/24',
      connect: async (ip, poort) => {
        gevraagd.push(`${ip}:${poort}`);
        return ip === '192.168.2.40' && (poort === 23 || poort === 80);
      },
    });
    expect(gevraagd.every((g) => g.startsWith('192.168.2.40:'))).toBe(true);
    expect(gevraagd).toHaveLength(BEHEERPOORTEN.length);
    expect(open.get('192.168.2.40')?.map((p) => p.poort)).toEqual([23, 80]);
    expect(beheerpoortRisico(open.get('192.168.2.40')!)).toBe('hoog');
    expect(open.has('8.8.8.8')).toBe(false);
  });

  it('doet niets bij een te groot of openbaar subnet', async () => {
    let n = 0;
    const open = await controleerBeheerpoorten(['10.0.5.5'], { subnet: '10.0.0.0/16', connect: async () => (n++, true) });
    expect(n).toBe(0);
    expect(open.size).toBe(0);
  });

  it('telt een fout als dicht', async () => {
    const open = await controleerBeheerpoorten(['10.0.0.5'], { subnet: '10.0.0.0/24', connect: async () => { throw new Error('x'); } });
    expect(open.size).toBe(0);
  });

  it('zet een riskante beheerpoort als risico en bevinding in de apparaatregel', () => {
    const asset = {
      key: 'a1', kind: 'apparaat', category: 'camera', lastSeen: '2026-12-02T20:00:00Z',
      identifiers: [{ type: 'ip', value: '192.168.2.40' }], attributes: {},
    } as never;
    const telnet = BEHEERPOORTEN.find((p) => p.poort === 23)!;
    const http = BEHEERPOORTEN.find((p) => p.poort === 80)!;
    const [rij] = deviceRows({ assets: [asset], findings: [], clients: [] }, new Map(), new Map([['192.168.2.40', [telnet, http]]]));
    expect(rij!.risk).toBe('hoog');
    expect(rij!.findings).toEqual(['Telnet staat open in je netwerk (poort 23)']);
    expect(rij!.beheerpoorten?.map((p) => p.poort)).toEqual([23, 80]);
    const [zonder] = deviceRows({ assets: [asset], findings: [], clients: [] });
    expect(zonder!.beheerpoorten).toBeUndefined();
  });

  it('tcpOpen: verbindt echt, stuurt niets en ziet een dichte poort als dicht', async () => {
    let ontvangen = 0;
    const srv = createServer((sock) => sock.on('data', (d) => (ontvangen += d.length)));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const poort = (srv.address() as { port: number }).port;
    expect(await tcpOpen('127.0.0.1', poort, 1000)).toBe(true);
    await new Promise<void>((r) => srv.close(() => r()));
    expect(ontvangen).toBe(0);
    expect(await tcpOpen('127.0.0.1', poort, 500)).toBe(false);
  });
});
