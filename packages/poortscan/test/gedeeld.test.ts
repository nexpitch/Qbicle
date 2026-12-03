import { describe, expect, it } from 'vitest';
import { deelIn, gedeeldeDienst, inBereik } from '../src/index.ts';

describe('gedeelde diensten aan het adres herkennen', () => {
  it('de adressen uit het voorbeeld van Erik zijn Cloudflare', () => {
    expect(gedeeldeDienst('172.66.3.8')).toBe('Cloudflare');
    expect(gedeeldeDienst('162.159.143.12')).toBe('Cloudflare');
    expect(gedeeldeDienst('2606:4700:3030::ac43:a1f')).toBe('Cloudflare');
  });
  it('gewone adressen niet', () => {
    expect(gedeeldeDienst('81.204.10.1')).toBeNull();
    expect(gedeeldeDienst('2a02:a440::1')).toBeNull();
    expect(gedeeldeDienst('geen-ip')).toBeNull();
  });
  it('inBereik werkt voor v4 en v6 en weigert ongeldige invoer', () => {
    expect(inBereik('104.23.255.255', '104.16.0.0/13')).toBe(true);
    expect(inBereik('104.24.0.0', '104.16.0.0/13')).toBe(false);
    expect(inBereik('2a06:98c7:ffff::1', '2a06:98c0::/29')).toBe(true);
    expect(inBereik('2a06:98c8::1', '2a06:98c0::/29')).toBe(false);
    expect(inBereik('::ffff:1.2.3.4', '::ffff:0:0/96')).toBe(true);
    expect(inBereik('1.2.3.4', '2606:4700::/32')).toBe(false);
    expect(inBereik('1.2.3.4', '1.2.3.0/33')).toBe(false);
  });
  it('Cloudflare ook uitgesloten als RDAP niet antwoordt', () => {
    expect(deelIn({ rdap: null, ptr: [], ip: '172.66.3.8' })).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', partij: 'Cloudflare' });
    expect(deelIn({ rdap: null, ptr: [] })).toMatchObject({ soort: 'onbekend' });
  });
  it('websitebouwers en platforms zijn gedeeld', () => {
    const r = (organisatie: string) => ({ rdap: { netnaam: null, organisatie, bereik: null, contactMails: [] }, ptr: [] });
    for (const [org, partij] of [
      ['Wix.com Ltd.', 'Wix'],
      ['Squarespace, Inc.', 'Squarespace'],
      ['Shopify, Inc.', 'Shopify'],
      ['Vercel, Inc', 'Vercel'],
      ['GitHub, Inc.', 'GitHub Pages'],
    ] as const) {
      expect(deelIn(r(org))).toMatchObject({ soort: 'cdn', regel: 'uitsluiten', partij });
    }
  });
});
