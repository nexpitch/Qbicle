import { describe, expect, it } from 'vitest';
import { verseTxtNet, type Net } from '../src/net.ts';

/** Een resolver met cache (oude waarde) en nameservers met de nieuwe waarde. */
function net(opts: { cache: string[]; bijNameserver: string[] | Error; ns?: Record<string, string[]> }): Net & { gevraagd: string[][] } {
  const gevraagd: string[][] = [];
  return {
    gevraagd,
    resolveTxt: async () => opts.cache,
    resolveNs: async (n: string) => (opts.ns ?? { 'voorbeeld.nl': ['ns1.dns-partij.nl'] })[n] ?? [],
    resolveAddresses: async (h: string) => (h === 'ns1.dns-partij.nl' ? ['185.10.20.53', '2001:db8::53'] : []),
    resolveTxtBij: async (servers: string[], name: string) => {
      gevraagd.push([...servers, name]);
      if (opts.bijNameserver instanceof Error) throw opts.bijNameserver;
      return opts.bijNameserver;
    },
  } as unknown as Net & { gevraagd: string[][] };
}

describe('verseTxtNet (controleer nu)', () => {
  it('neemt de nieuwe waarde van de nameserver, niet de oude uit de cache', async () => {
    const n = net({ cache: ['v=DMARC1; p=none'], bijNameserver: ['v=DMARC1; p=quarantine'] });
    expect(await verseTxtNet(n).resolveTxt('_dmarc.voorbeeld.nl')).toEqual(['v=DMARC1; p=quarantine']);
    // Zone gevonden door omhoog te lopen; alleen IPv4.
    expect(n.gevraagd).toEqual([['185.10.20.53', '_dmarc.voorbeeld.nl']]);
  });

  it('valt terug op de resolver als de nameserver niets geeft (bijv. _dmarc als CNAME) of faalt', async () => {
    expect(await verseTxtNet(net({ cache: ['v=DMARC1; p=reject'], bijNameserver: [] })).resolveTxt('_dmarc.voorbeeld.nl')).toEqual(['v=DMARC1; p=reject']);
    expect(await verseTxtNet(net({ cache: ['oud'], bijNameserver: new Error('ETIMEOUT') })).resolveTxt('_dmarc.voorbeeld.nl')).toEqual(['oud']);
  });

  it('vraagt geen interne adressen en laat een net zonder directe opzoeking ongemoeid', async () => {
    const n = net({ cache: ['oud'], bijNameserver: ['nieuw'] });
    n.resolveAddresses = async () => ['10.0.0.53'];
    expect(await verseTxtNet(n).resolveTxt('_dmarc.voorbeeld.nl')).toEqual(['oud']);
    expect(n.gevraagd).toEqual([]);
    const kaal = { resolveTxt: async () => ['x'] } as unknown as Net;
    expect(verseTxtNet(kaal)).toBe(kaal);
  });
});
