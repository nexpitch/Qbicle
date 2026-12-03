import { promises as dnsp, lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { isPublicIp } from './ip.ts';

/**
 * Alles wat de scanner met het netwerk doet, loopt via deze interface.
 * Tests gebruiken een nep-implementatie; productie gebruikt `createNodeNet`.
 *
 * Regels voor elke implementatie:
 * - "bestaat niet" (NXDOMAIN, geen records) geeft een lege lijst, geen fout;
 * - echte fouten (time-out, SERVFAIL) gooien, zodat de check "onbekend" wordt
 *   in plaats van stilzwijgend "in orde".
 */
export interface Net {
  /**
   * Bestaat de naam in DNS? NXDOMAIN geeft false; een naam zonder eigen
   * zone (NODATA) bestaat wel. Storingen gooien een fout.
   */
  domainExists(name: string): Promise<boolean>;
  resolveTxt(name: string): Promise<string[]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
  resolveCaa(name: string): Promise<{ tag: string; value: string; critical: number }[]>;
  /** A- en AAAA-records samen. */
  resolveAddresses(name: string): Promise<string[]>;
  /** CNAME van precies deze naam (leeg als de naam geen doorverwijzing is). */
  resolveCname(name: string): Promise<string[]>;
  /** Naam bij een IP-adres (PTR); leeg als er geen is. Optioneel (alleen voor de hostingherkenning). */
  reverse?(ip: string): Promise<string[]>;
  /** DNSSEC-status via een validerende resolver; null als dat niet lukte. */
  dnssec(name: string): Promise<DnssecStatus | null>;
  /** Nameservers (NS) van een zone. Optioneel: alleen voor de bewaking (wie beheert de DNS). */
  resolveNs?(name: string): Promise<string[]>;
  /**
   * TXT-records van een naam, rechtstreeks gevraagd aan deze DNS-servers (geen cache ertussen).
   * Optioneel: alleen voor "controleer nu" (zie verseTxtNet). Leeg = geen record.
   */
  resolveTxtBij?(servers: string[], name: string): Promise<string[]>;
  tlsHandshake(host: string, port?: number): Promise<TlsInfo>;
  /**
   * Accepteert de server nog TLS 1.0 en 1.1? Per versie één gewone verbinding
   * (geen aanval): true = geaccepteerd, false = geweigerd, null = niet vast te stellen.
   */
  tlsLegacy(host: string, port?: number): Promise<LegacyTls>;
  /** Eén HTTP(S)-verzoek, zonder redirects te volgen. */
  httpGet(url: string): Promise<HttpResponse>;
}

export interface LegacyTls {
  'TLSv1': boolean | null;
  'TLSv1.1': boolean | null;
}

export interface DnssecStatus {
  /** Er staat een DS-record in de bovenliggende zone. */
  hasDs: boolean;
  /** Een validerende resolver bevestigt de handtekeningen (AD-vlag). */
  validated: boolean;
  /** De resolver gaf SERVFAIL, maar zonder validatie wel een antwoord: DNSSEC is kapot. */
  bogus: boolean;
}

export interface TlsInfo {
  protocol: string | null;
  /** Keten klopt tegen de vertrouwde CA's van Node (Mozilla-lijst). */
  authorized: boolean;
  authorizationError: string | null;
  /** Naam op het certificaat past bij de host. */
  nameMatches: boolean;
  cert: {
    subjectCn: string | null;
    altNames: string[];
    issuer: string | null;
    validFrom: string;
    validTo: string;
    fingerprint256: string;
  } | null;
}

export interface HttpResponse {
  url: string;
  status: number;
  /** Headernamen in kleine letters; meerdere waarden met ", " samengevoegd. */
  headers: Record<string, string>;
  setCookies: string[];
  /** Begin van de body (maximaal MAX_BODY_BYTES). */
  body: string;
}

/** Fout met een vaste code, zodat checks onderscheid kunnen maken. */
export class NetError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const SCANNER_VERSION = '0.3.2';
export const MAX_BODY_BYTES = 256 * 1024;

export interface NodeNetOptions {
  timeoutMs?: number;
  /** DNS-over-HTTPS JSON-endpoint (validerende resolver) voor de DNSSEC-check. */
  dohUrl?: string;
  /** Link naar de uitlegpagina, komt in de User-Agent. */
  infoUrl?: string;
  /**
   * Publieke DNS-servers voor als de resolver van het systeem (bijv. die van Docker)
   * faalt. Standaard 1.1.1.1 en 8.8.8.8; een lege lijst zet de terugval uit.
   */
  fallbackDns?: string[];
  /** Andere DNS-servers dan die van het systeem (vooral voor tests). */
  dnsServers?: string[];
}

export const DEFAULT_FALLBACK_DNS = ['1.1.1.1', '8.8.8.8'];

/** Fouten van de resolver zelf (niet: "bestaat niet" of "geen record"): dan een andere resolver proberen. */
const RESOLVER_FAILURE = new Set(['ESERVFAIL', 'ETIMEOUT', 'ECONNREFUSED', 'EREFUSED', 'ECONNRESET', 'EBADRESP', 'EFORMERR', 'ECANCELLED', 'EAI_AGAIN']);

/** De DNS-opzoeking van Qbicle zelf werkt niet; dat zegt niets over het domein. */
export class DnsLookupError extends NetError {}

/** Tijdelijke netwerkfouten: één keer opnieuw proberen voordat een check "onbekend" wordt. */
const TRANSIENT = new Set(['ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'EAI_AGAIN']);
const RETRY_DELAY_MS = 1000;

export async function withRetry<T>(fn: () => Promise<T>, delayMs = RETRY_DELAY_MS): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!TRANSIENT.has((e as { code?: string }).code ?? '')) throw e;
    await new Promise((r) => setTimeout(r, delayMs));
    return fn();
  }
}

const NO_DATA = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN', 'ENONAME']);

async function orEmpty<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p;
  } catch (e) {
    if (NO_DATA.has((e as NodeJS.ErrnoException).code ?? '')) return [];
    throw e;
  }
}

/**
 * DNS-lookup die alleen publieke adressen doorlaat. Wordt gebruikt voor elke
 * verbinding, ook na redirects, zodat DNS-rebinding geen intern adres oplevert.
 */
export function safeLookup(
  hostname: string,
  options: { all?: boolean; family?: number } | number,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  const opts = typeof options === 'number' ? { family: options } : options;
  dnsLookup(hostname, { all: true, family: opts.family ?? 0 }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as LookupAddress[];
    const bad = list.find((a) => !isPublicIp(a.address));
    if (bad || list.length === 0) {
      const e = new NetError(
        'EQBICLE_PRIVATE_ADDRESS',
        `${hostname} wijst naar een intern of gereserveerd adres; daar maakt Qbicle geen verbinding mee.`,
      ) as unknown as NodeJS.ErrnoException;
      return callback(e, '');
    }
    if (opts.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

export function createNodeNet(opts: NodeNetOptions = {}): Net {
  const timeoutMs = opts.timeoutMs ?? 5000;
  const dohUrl = opts.dohUrl ?? 'https://cloudflare-dns.com/dns-query';
  const userAgent = `QbicleScanner/${SCANNER_VERSION} (+${opts.infoUrl ?? 'https://qbicle.example/scanner'})`;
  const resolver = new dnsp.Resolver({ timeout: timeoutMs, tries: 2 });
  if (opts.dnsServers?.length) resolver.setServers(opts.dnsServers);
  // QBICLE_DNS_TERUGVAL="9.9.9.9,1.1.1.1" of "uit".
  const envFallback = process.env.QBICLE_DNS_TERUGVAL;
  const fallbackServers =
    opts.fallbackDns ?? (envFallback === 'uit' ? [] : envFallback ? envFallback.split(',').map((x) => x.trim()).filter(Boolean) : DEFAULT_FALLBACK_DNS);
  let fallback: dnsp.Resolver | null = null;
  if (fallbackServers.length) {
    fallback = new dnsp.Resolver({ timeout: timeoutMs, tries: 2 });
    fallback.setServers(fallbackServers);
  }

  /**
   * Vraag eerst de resolver van het systeem; faalt die zelf (EBADRESP, SERVFAIL,
   * time-out...), dan dezelfde vraag aan een publieke resolver.
   */
  async function ask<T>(fn: (r: dnsp.Resolver) => Promise<T>): Promise<T> {
    try {
      return await fn(resolver);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (!fallback || !RESOLVER_FAILURE.has(code)) throw e;
      return fn(fallback);
    }
  }

  /**
   * Voor vragen waar "niet aanwezig" grote gevolgen heeft (MX, SPF op de naam zelf):
   * zegt de resolver van het systeem "bestaat niet" of "geen record", dan vragen we
   * het na bij een publieke resolver. Geeft die wél records, dan tellen die (de
   * resolver van het systeem, bijv. Docker, zat ernaast). Faalt de navraag, dan
   * weten we het niet en gooien we de fout door: dat wordt "kon niet controleren".
   */
  async function askConfirmed<T>(fn: (r: dnsp.Resolver) => Promise<T[]>, confirm: Set<string>): Promise<T[]> {
    try {
      const v = await ask(fn);
      if (v.length || !fallback) return v;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (!confirm.has(code)) throw e;
      if (!fallback) return NO_DATA.has(code) ? [] : Promise.reject(e);
    }
    try {
      return await fn(fallback!);
    } catch (e) {
      if (NO_DATA.has((e as NodeJS.ErrnoException).code ?? '')) return [];
      throw e;
    }
  }

  async function doh(name: string, type: string, extra: Record<string, string> = {}) {
    const u = new URL(dohUrl);
    u.searchParams.set('name', name);
    u.searchParams.set('type', type);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    const res = await fetch(u, {
      headers: { accept: 'application/dns-json', 'user-agent': userAgent },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new NetError('EDOH', `DoH-resolver gaf HTTP ${res.status}`);
    return (await res.json()) as { Status: number; AD?: boolean; Answer?: { type: number }[] };
  }

  return {
    async domainExists(name) {
      try {
        await ask((r) => r.resolveSoa(name));
        return true;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code ?? '';
        if (code === 'ENODATA') return true;
        if (code === 'ENOTFOUND' || code === 'NXDOMAIN') {
          // Sommige resolvers (ook die van Docker) melden een DNSSEC-fout (SERVFAIL)
          // als "bestaat niet". Vraag het na zonder validatie: bestaat de naam dan
          // wel, dan is DNSSEC kapot en hoort dat in het rapport.
          try {
            const unchecked = await doh(name, 'SOA', { cd: '1' });
            return unchecked.Status === 0;
          } catch {
            return false;
          }
        }
        // Een naam met een CNAME (vaak www.voorbeeld.nl) geeft op een SOA-vraag een
        // antwoord zonder SOA; Node meldt dat als EBADRESP. Kijk dan of de naam wel
        // ergens naar wijst.
        try {
          const [cname, a, aaaa] = await Promise.all([
            orEmpty(ask((r) => r.resolveCname(name))),
            orEmpty(ask((r) => r.resolve4(name))),
            orEmpty(ask((r) => r.resolve6(name))),
          ]);
          if (cname.length || a.length || aaaa.length) return true;
        } catch {
          // valt door naar de foutmelding hieronder
        }
        throw new DnsLookupError(code || 'EDNS', `DNS-opzoeking van ${name} werkte niet (${code || 'onbekende fout'}).`);
      }
    },
    async resolveTxt(name) {
      // DKIM-selectors en andere _-namen: veel vragen, "niet gevonden" is daar normaal.
      const recs = name.startsWith('_') || name.includes('._')
        ? await orEmpty(ask((r) => r.resolveTxt(name)))
        : await askConfirmed((r) => r.resolveTxt(name), NO_DATA);
      return recs.map((chunks) => chunks.join(''));
    },
    resolveMx: (name) => askConfirmed((r) => r.resolveMx(name), NO_DATA),
    async resolveNs(name) {
      return orEmpty(ask((r) => r.resolveNs(name)));
    },
    async resolveTxtBij(servers, name) {
      const direct = new dnsp.Resolver({ timeout: Math.min(timeoutMs, 4000), tries: 1 });
      direct.setServers(servers);
      try {
        return (await direct.resolveTxt(name)).map((chunks) => chunks.join(''));
      } catch (e) {
        if (NO_DATA.has((e as NodeJS.ErrnoException).code ?? '')) return [];
        throw e;
      }
    },
    async resolveCaa(name) {
      const recs = await orEmpty(ask((r) => r.resolveCaa(name)));
      return recs.map((r) => {
        const { critical, ...rest } = r as unknown as Record<string, unknown> & { critical: number };
        const [tag, value] = Object.entries(rest)[0] ?? ['', ''];
        return { tag, value: String(value), critical };
      });
    },
    async resolveAddresses(name) {
      const [a, aaaa] = await Promise.all([
        orEmpty(ask((r) => r.resolve4(name))),
        orEmpty(ask((r) => r.resolve6(name))),
      ]);
      return [...a, ...aaaa];
    },
    resolveCname: (name) => orEmpty(ask((r) => r.resolveCname(name))),
    reverse: (ip) => orEmpty(ask((r) => r.reverse(ip))),
    async dnssec(name) {
      try {
        const ds = await doh(name, 'DS');
        // Alleen NOERROR of NXDOMAIN is een echt antwoord; een storing (SERVFAIL e.d.) is "onbekend", niet "staat uit".
        if (ds.Status !== 0 && ds.Status !== 3) return null;
        const hasDs = ds.Status === 0 && (ds.Answer ?? []).some((a) => a.type === 43);
        const soa = await doh(name, 'SOA', { do: '1' });
        if (soa.Status === 2) {
          const unchecked = await doh(name, 'SOA', { do: '1', cd: '1' });
          // Ook zonder controle geen antwoord: een storing, geen DNSSEC-fout.
          if (unchecked.Status !== 0) return null;
          return { hasDs, validated: false, bogus: true };
        }
        if (soa.Status !== 0 && soa.Status !== 3) return null;
        return { hasDs, validated: soa.AD === true, bogus: false };
      } catch {
        return null;
      }
    },
    async tlsLegacy(host, port = 443) {
      const tryVersion = (v: 'TLSv1' | 'TLSv1.1') =>
        new Promise<boolean | null>((resolve) => {
          const socket = tls.connect({
            host,
            port,
            servername: host,
            rejectUnauthorized: false,
            lookup: safeLookup as never,
            timeout: timeoutMs,
            minVersion: v,
            maxVersion: v,
            // OpenSSL 3 biedt oude versies alleen aan op beveiligingsniveau 0.
            ciphers: 'DEFAULT@SECLEVEL=0',
          });
          const done = (r: boolean | null) => {
            socket.destroy();
            resolve(r);
          };
          socket.once('secureConnect', () => done(true));
          socket.once('timeout', () => done(null));
          socket.once('error', (e: NodeJS.ErrnoException) => {
            // Een TLS-alert of "geen gedeelde versie/cipher" is een weigering; netwerkfouten zijn onbekend.
            const msg = `${e.code ?? ''} ${e.message ?? ''}`;
            done(/ERR_SSL|alert|protocol version|no protocols|handshake failure|wrong version|unsupported protocol|ECONNRESET/i.test(msg) ? false : null);
          });
        });
      return { 'TLSv1': await tryVersion('TLSv1'), 'TLSv1.1': await tryVersion('TLSv1.1') };
    },
    tlsHandshake(host, port = 443) {
      return withRetry(() => new Promise<TlsInfo>((resolve, reject) => {
        const socket = tls.connect({
          host,
          port,
          servername: host,
          rejectUnauthorized: false,
          lookup: safeLookup as never,
          timeout: timeoutMs,
        });
        const fail = (e: Error) => {
          socket.destroy();
          reject(e);
        };
        socket.once('timeout', () => fail(new NetError('ETIMEDOUT', `Geen antwoord van ${host}:${port}`)));
        socket.once('error', fail);
        socket.once('secureConnect', () => {
          const peer = socket.getPeerCertificate(false);
          const hasCert = peer && Object.keys(peer).length > 0;
          const idErr = hasCert ? tls.checkServerIdentity(host, peer) : new Error('geen certificaat');
          const info: TlsInfo = {
            protocol: socket.getProtocol(),
            authorized: socket.authorized,
            authorizationError: socket.authorizationError
              ? String((socket.authorizationError as unknown as { code?: string }).code ?? socket.authorizationError)
              : null,
            nameMatches: !idErr,
            cert: hasCert
              ? {
                  subjectCn: (peer.subject?.CN as string | undefined) ?? null,
                  altNames: (peer.subjectaltname ?? '')
                    .split(/,\s*/)
                    .filter((s) => s.startsWith('DNS:'))
                    .map((s) => s.slice(4)),
                  issuer: (peer.issuer?.O as string | undefined) ?? (peer.issuer?.CN as string | undefined) ?? null,
                  validFrom: new Date(peer.valid_from).toISOString(),
                  validTo: new Date(peer.valid_to).toISOString(),
                  fingerprint256: peer.fingerprint256,
                }
              : null,
          };
          socket.end();
          resolve(info);
        });
      }));
    },
    httpGet(url) {
      return withRetry(() => new Promise<HttpResponse>((resolve, reject) => {
        const u = new URL(url);
        const lib = u.protocol === 'https:' ? https : u.protocol === 'http:' ? http : null;
        if (!lib) return reject(new NetError('EPROTO', `Niet-ondersteund protocol ${u.protocol}`));
        const req = lib.request(
          u,
          {
            method: 'GET',
            headers: { 'user-agent': userAgent, accept: 'text/html,*/*;q=0.8' },
            lookup: safeLookup as never,
            timeout: timeoutMs,
            // Certificaatfouten beoordeelt de TLS-check; hier willen we de headers zien.
            rejectUnauthorized: false,
          },
          (res) => {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (c: Buffer) => {
              if (size < MAX_BODY_BYTES) chunks.push(c);
              size += c.length;
              if (size >= MAX_BODY_BYTES) res.destroy();
            });
            const done = () => {
              const headers: Record<string, string> = {};
              for (const [k, v] of Object.entries(res.headers)) {
                if (k === 'set-cookie' || v === undefined) continue;
                headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
              }
              resolve({
                url,
                status: res.statusCode ?? 0,
                headers,
                setCookies: res.headers['set-cookie'] ?? [],
                body: Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8'),
              });
            };
            res.once('end', done);
            res.once('close', done);
            res.once('error', reject);
          },
        );
        req.once('timeout', () => req.destroy(new NetError('ETIMEDOUT', `Geen antwoord van ${u.host}`)));
        req.once('error', reject);
        req.end();
      }));
    },
  };
}

/**
 * Voor "Ik heb het gedaan, controleer nu": vraagt TXT-records (DMARC, SPF, MTA-STS...) eerst
 * rechtstreeks aan de nameservers van het domein. Een gewone resolver bewaart een antwoord zo
 * lang als de TTL zegt (vaak een uur), en een "bestaat niet" soms nog langer. Zonder dit zou
 * een klant die net iets aanpaste nog de oude waarde te zien krijgen.
 *
 * Geven de nameservers een record, dan telt dat (het is wat er nu echt staat). Geven ze niets
 * of lukt het niet, dan vragen we het zoals altijd via de resolver; zo werkt een _dmarc-naam
 * die met een CNAME naar een andere partij wijst ook. Alleen publieke adressen.
 */
export function verseTxtNet(base: Net): Net {
  if (!base.resolveTxtBij || !base.resolveNs) return base;
  const bij = base.resolveTxtBij.bind(base);
  const ns = base.resolveNs.bind(base);
  const zones = new Map<string, Promise<string[] | null>>();

  /** IPv4-adressen van de nameservers van de zone waar de naam onder valt; null = niet gevonden. */
  async function nameservers(name: string): Promise<string[] | null> {
    const labels = name.replace(/\.$/, '').toLowerCase().split('.');
    for (let i = 0; i < labels.length - 1; i++) {
      const zone = labels.slice(i).join('.');
      if (!zones.has(zone)) {
        zones.set(
          zone,
          (async () => {
            const hosts = await ns(zone).catch(() => [] as string[]);
            if (!hosts.length) return null;
            const ips = (await Promise.all(hosts.slice(0, 4).map((h) => base.resolveAddresses(h).catch(() => [] as string[])))).flat();
            return [...new Set(ips.filter((ip) => !ip.includes(':') && isPublicIp(ip)))].slice(0, 4);
          })(),
        );
      }
      const ips = await zones.get(zone)!;
      if (ips) return ips.length ? ips : null;
    }
    return null;
  }

  return {
    ...base,
    async resolveTxt(name) {
      const ips = await nameservers(name).catch(() => null);
      if (ips) {
        const vers = await bij(ips, name).catch(() => [] as string[]);
        if (vers.length) return vers;
      }
      return base.resolveTxt(name);
    },
  };
}
