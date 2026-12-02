import { describe, expect, it } from 'vitest';
import { bepaalKritiek, hostVan, scoreContextAan } from '../src/bedrijfscontext.ts';

describe('bedrijfscontext', () => {
  it('vlag staat standaard uit', () => {
    expect(scoreContextAan('o1', {})).toBe(false);
    expect(scoreContextAan('o1', { QBICLE_SCORE_CONTEXT: 'uit' })).toBe(false);
    expect(scoreContextAan('o1', { QBICLE_SCORE_CONTEXT: 'aan' })).toBe(true);
    expect(scoreContextAan('o1', { QBICLE_SCORE_CONTEXT: 'o2, o1' })).toBe(true);
    expect(scoreContextAan('o3', { QBICLE_SCORE_CONTEXT: 'o2,o1' })).toBe(false);
  });

  it('hostnaam uit assetwaarden', () => {
    expect(hostVan('https://VPN.voorbeeld.nl/remote/login')).toBe('vpn.voorbeeld.nl');
    expect(hostVan('vpn.voorbeeld.nl.')).toBe('vpn.voorbeeld.nl');
    expect(hostVan('shop.voorbeeld.nl:8443/x')).toBe('shop.voorbeeld.nl');
  });

  it('mail, inlog op afstand en systeemadres zijn automatisch kritisch; de klant gaat voor', () => {
    const k = bepaalKritiek({
      assets: [
        { id: 'mail', type: 'mailserver', value: 'Microsoft 365' },
        { id: 'vpn-sub', type: 'subdomein', value: 'vpn.voorbeeld.nl' },
        { id: 'vpn-web', type: 'website', value: 'https://vpn.voorbeeld.nl' },
        { id: 'shop', type: 'website', value: 'https://shop.voorbeeld.nl' },
        { id: 'blog', type: 'website', value: 'https://blog.voorbeeld.nl' },
        { id: 'test', type: 'subdomein', value: 'test.voorbeeld.nl', kritiek: 'ja' },
        { id: 'mail2', type: 'mailserver', value: 'oud', kritiek: 'nee' },
      ],
      findings: [{ asset_id: 'vpn-sub', finding_key: 'inlog.op_afstand' }],
      systeemAdressen: ['https://shop.voorbeeld.nl/login'],
    });
    expect(Object.fromEntries(k)).toEqual({
      mail: 'mail',
      'vpn-sub': 'inlog-op-afstand',
      'vpn-web': 'inlog-op-afstand',
      shop: 'systeem',
      test: 'klant',
    });
  });
});
