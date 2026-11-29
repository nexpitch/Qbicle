import { describe, expect, it } from 'vitest';
import { NVD_WP } from './fixtures/nvd-wp.ts';
import { heeftDistro, leesSoftware, parseCrtSh, parseEpss, parseKev, productVoorKev, raaktInstallatie, uitgeverUit, productByKey } from '../src/index.ts';

describe('dreigingsnieuws: KEV lezen en toetsen', () => {
  it('leest de KEV-feed en slaat kapotte regels over', () => {
    const items = parseKev({
      vulnerabilities: [
        { cveID: 'CVE-2026-40001', vendorProject: 'WordPress', product: 'WordPress', vulnerabilityName: 'WordPress Core Test', dateAdded: '2026-11-27', knownRansomwareCampaignUse: 'Known', shortDescription: 'x', requiredAction: 'Update.' },
        { cveID: 'geen-cve', dateAdded: '2026-11-27' },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ cveId: 'CVE-2026-40001', ransomware: true, toegevoegd: '2026-11-27' });
    expect(() => parseKev({})).toThrow();
  });

  it('koppelt alleen KEV-producten die we van buiten herkennen', () => {
    expect(productVoorKev({ leverancier: 'WordPress', product: 'WordPress' })?.key).toBe('wordpress');
    expect(productVoorKev({ leverancier: 'Apache', product: 'HTTP Server' })?.key).toBe('apache-httpd');
    expect(productVoorKev({ leverancier: 'Microsoft', product: 'Windows' })).toBeNull();
    // Een WordPress-plug-in zien we niet: geen koppeling.
    expect(productVoorKev({ leverancier: 'LiteSpeed Technologies', product: 'LiteSpeed Cache Plugin' })).toBeNull();
  });

  it('leest software uit de bewaking terug', () => {
    expect(leesSoftware('WordPress 6.4.2')).toMatchObject({ product: { key: 'wordpress' }, versie: '6.4.2' });
    expect(leesSoftware('WordPress')).toMatchObject({ versie: null });
    expect(leesSoftware('Iets onbekends 1.0')).toBeNull();
    expect(heeftDistro(['Apache 2.4.52', 'Ubuntu Linux'])).toBe(true);
  });

  it('vergelijkt versies: geraakt, niet geraakt of mogelijk', () => {
    const wp = productByKey('wordpress')!;
    expect(raaktInstallatie('CVE-2026-40001', NVD_WP, wp, '6.4.2', false)).toBe('geraakt');
    expect(raaktInstallatie('CVE-2026-40001', NVD_WP, wp, '6.8.3', false)).toBe('niet_geraakt');
    expect(raaktInstallatie('CVE-2026-40001', NVD_WP, wp, null, false)).toBe('mogelijk');
    expect(raaktInstallatie('CVE-2026-40001', null, wp, '6.4.2', false)).toBe('mogelijk');
    expect(raaktInstallatie('CVE-2026-40001', NVD_WP, wp, '6.4.2', true)).toBe('mogelijk');
  });

  it('leest EPSS', () => {
    expect(parseEpss({ data: [{ cve: 'CVE-2026-40001', epss: '0.91234' }, { cve: 'x', epss: 'nee' }] })).toEqual(new Map([['CVE-2026-40001', 0.91234]]));
  });
});

describe('openbare certificaatlogboeken', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  it('leest namen en uitgevers, zonder verlopen certificaten of andere domeinen', () => {
    const ct = parseCrtSh(
      [
        { name_value: 'www.bakkerij.nl\nbakkerij.nl', issuer_name: "C=US, O=Let's Encrypt, CN=R11", not_before: '2026-11-01T00:00:00', not_after: '2027-01-30T00:00:00' },
        { name_value: 'shop.bakkerij.nl', issuer_name: 'C=GB, O=Sectigo Limited, CN=Sectigo RSA', not_before: '2026-11-20T00:00:00', not_after: '2027-11-20T00:00:00' },
        { name_value: 'oud.bakkerij.nl', issuer_name: 'O=Oud', not_before: '2025-01-01T00:00:00', not_after: '2025-04-01T00:00:00' },
        { name_value: 'bakkerij.nl.evil.example', issuer_name: 'O=X', not_before: '2026-11-01T00:00:00', not_after: '2027-01-30T00:00:00' },
      ],
      'bakkerij.nl',
      now,
    );
    expect(ct.namen).toEqual(['bakkerij.nl', 'shop.bakkerij.nl', 'www.bakkerij.nl']);
    expect(ct.uitgevers).toEqual(["Let's Encrypt", 'Sectigo Limited']);
    expect(ct.recent[0]!.namen).toEqual(['shop.bakkerij.nl']);
  });
  it('uitgever uit de naam', () => {
    expect(uitgeverUit('C=US, O="DigiCert, Inc.", CN=x')).toBe('DigiCert, Inc.');
    expect(uitgeverUit('CN=Alleen CN')).toBe('Alleen CN');
  });
});
