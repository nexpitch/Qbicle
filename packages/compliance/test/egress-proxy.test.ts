import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePublic, startEgressProxy, type EgressProxy } from '../src/egress-proxy.ts';

/** Lokale "website" die de rol van een publieke site speelt. */
let site: Server;
let sitePort: number;
let proxy: EgressProxy;

beforeAll(async () => {
  site = createServer((_req, res) => res.end('hallo'));
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  sitePort = (site.address() as AddressInfo).port;
  // publiek.test speelt een publieke site (wijst in deze test naar onze lokale server); al het andere: standaardregels.
  proxy = await startEgressProxy({
    allowedPorts: new Set([80, 443, sitePort]),
    resolve: async (host) => (host === 'publiek.test' ? { address: '127.0.0.1' } : resolvePublic(host)),
  });
});
afterAll(async () => {
  await proxy.close();
  await new Promise<void>((r) => site.close(() => r()));
});

const proxyPort = () => Number(new URL(proxy.url).port);

function viaProxy(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: proxyPort(), method: 'GET', path: url, headers: { host: new URL(url).host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function connectVia(target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const s = connect(proxyPort(), '127.0.0.1', () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    s.once('data', (d) => {
      resolve(d.toString().split('\r\n')[0]!);
      s.destroy();
    });
    s.on('error', reject);
  });
}

describe('uitgaande proxy van de cookiecheck', () => {
  it('laat een toegestane host door en verbindt met het gecontroleerde adres', async () => {
    const r = await viaProxy(`http://publiek.test:${sitePort}/`);
    expect(r).toEqual({ status: 200, body: 'hallo' });
  });

  it('weigert interne adressen, ook via http', async () => {
    const r = await viaProxy(`http://127.0.0.1:${sitePort}/`);
    expect(r.status).toBe(403);
    expect(await connectVia('169.254.169.254:443')).toContain('403');
    expect(await connectVia('[::1]:443')).toContain('403');
    expect(await connectVia('localhost:443')).toContain('403');
  });

  it('weigert andere poorten dan 80 en 443', async () => {
    expect(await connectVia('publiek.test:22')).toContain('403');
    expect(proxy.blocked.some((b) => b.reden.includes('poort 22'))).toBe(true);
  });

  it('CONNECT naar een toegestane host werkt (https/wss)', async () => {
    expect(await connectVia(`publiek.test:${sitePort}`)).toContain('200');
  });
});
