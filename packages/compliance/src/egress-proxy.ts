import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { lookup } from 'node:dns/promises';
import { connect, isIP, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { isPublicIp } from '@qbicle/scanner';

/**
 * Uitgaande proxy voor de headless browser van de cookiecheck.
 *
 * Waarom: Chromium doet zijn eigen DNS-lookup. Een site kan na onze controle
 * (context.route) alsnog naar 127.0.0.1, 10.x of 169.254.169.254 wijzen
 * (DNS-rebinding), en WebSockets lopen niet eens langs context.route. Daarom
 * gaat al het verkeer van de browser door deze proxy, die zelf de DNS-lookup
 * doet, alleen publieke adressen toestaat en verbindt met precies het adres
 * dat hij heeft gecontroleerd (geen tweede lookup).
 *
 * Draait alleen op 127.0.0.1, op een willekeurige vrije poort, en alleen zolang
 * de cookiecheck loopt.
 */

export type Resolve = (host: string) => Promise<{ address: string } | { blocked: string }>;

/** Standaard: alle adressen van de host moeten publiek zijn; we verbinden met het eerste. */
export const resolvePublic: Resolve = async (host) => {
  const h = host.replace(/^\[|\]$/g, '');
  if (isIP(h)) return isPublicIp(h) ? { address: h } : { blocked: 'intern of gereserveerd adres' };
  try {
    const addrs = await lookup(h, { all: true });
    if (addrs.length === 0) return { blocked: 'host niet gevonden' };
    if (!addrs.every((a) => isPublicIp(a.address))) return { blocked: 'intern of gereserveerd adres' };
    return { address: addrs[0]!.address };
  } catch {
    return { blocked: 'host niet gevonden' };
  }
};

export interface EgressProxy {
  /** Voor Playwright: { server: url }. */
  url: string;
  /** Geweigerde verbindingen (voor log en tests). */
  blocked: { host: string; reden: string }[];
  close(): Promise<void>;
}

const ALLOWED_PORTS = new Set([80, 443]);

export async function startEgressProxy(opts: { resolve?: Resolve; allowedPorts?: Set<number> } = {}): Promise<EgressProxy> {
  const resolve = opts.resolve ?? resolvePublic;
  const ports = opts.allowedPorts ?? ALLOWED_PORTS;
  const blocked: EgressProxy['blocked'] = [];
  const sockets = new Set<Duplex>();

  const check = async (host: string, port: number): Promise<string | { reden: string }> => {
    if (!ports.has(port)) return { reden: `poort ${port} niet toegestaan` };
    const r = await resolve(host);
    if ('blocked' in r) return { reden: r.blocked };
    return r.address;
  };

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // Gewone http-verzoeken komen met een volledige URL ("GET http://host/pad").
    let target: URL;
    try {
      target = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (target.protocol !== 'http:') {
      res.writeHead(403).end();
      return;
    }
    const port = Number(target.port || 80);
    const ok = await check(target.hostname, port);
    if (typeof ok !== 'string') {
      blocked.push({ host: target.hostname, reden: ok.reden });
      res.writeHead(403, { 'content-type': 'text/plain' }).end('Geblokkeerd door Qbicle');
      return;
    }
    const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: target.host };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    const upstream = httpRequest(
      { host: ok, port, method: req.method, path: target.pathname + target.search, headers },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    req.pipe(upstream);
  });

  // https en wss: CONNECT host:poort.
  server.on('connect', async (req: IncomingMessage, client: Duplex, head: Buffer) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    const m = (req.url ?? '').match(/^\[?([^\]]+?)\]?:(\d{1,5})$/);
    if (!m) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const host = m[1]!;
    const port = Number(m[2]);
    const ok = await check(host, port);
    if (typeof ok !== 'string') {
      blocked.push({ host, reden: ok.reden });
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream: Socket = connect({ host: ok, port }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on('close', () => sockets.delete(upstream));
    upstream.on('error', () => client.destroy());
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    blocked,
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}

/**
 * Chromium-opties: alles via de proxy, ook localhost (standaard slaat Chromium
 * loopback over), en WebRTC mag niet buiten de proxy om UDP gebruiken.
 */
export function proxiedLaunchArgs(): string[] {
  return ['--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp'];
}
