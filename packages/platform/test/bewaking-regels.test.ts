import { describe, expect, it } from 'vitest';
import { signalenVoorAsset, uitgeverNietToegestaan, vergelijk } from '../src/bewaking-regels.ts';

const domein = { type: 'domein', value: 'voorbeeld.nl' };
const site = { type: 'website', value: 'https://voorbeeld.nl' };

describe('bewakingsregels', () => {
  it('leerscan en bekende waarden geven geen afwijking', () => {
    expect(vergelijk([], 'reject')).toBeNull();
    expect(vergelijk(['reject', 'none'], 'none')).toBeNull();
    expect(vergelijk(['reject'], 'none')).toBe('reject');
    expect(vergelijk([undefined], 'none')).toBeNull();
  });

  it('SPF met +all is urgent; een extra include is aandacht', () => {
    const plusAll = signalenVoorAsset(domein, { 'mail.spf': ['v=spf1 +all'] }, [{ 'mail.spf': ['v=spf1 include:x.example -all'] }]);
    expect(plusAll[0]).toMatchObject({ ernst: 'crit' });
    const extra = signalenVoorAsset(domein, { 'mail.spf': ['v=spf1 include:x.example include:y.example -all'] }, [{ 'mail.spf': ['v=spf1 include:x.example -all'] }]);
    expect(extra[0]).toMatchObject({ ernst: 'warn' });
  });

  it('DMARC sterker is goed nieuws (info), zwakker is urgent', () => {
    expect(signalenVoorAsset(domein, { 'mail.dmarc': 'reject' }, [{ 'mail.dmarc': 'none' }])[0]).toMatchObject({ ernst: 'info' });
    expect(signalenVoorAsset(domein, { 'mail.dmarc': 'geen' }, [{ 'mail.dmarc': 'quarantine' }])[0]).toMatchObject({ ernst: 'crit' });
  });

  it('nieuwe mailserver bij dezelfde partij is aandacht, andere partij is urgent', () => {
    const voor = { 'mail.mx': ['voorbeeld-nl.mail.protection.outlook.com'] };
    expect(signalenVoorAsset(domein, { 'mail.mx': ['voorbeeld-nl02.mail.protection.outlook.com'] }, [voor])[0]).toMatchObject({ ernst: 'warn' });
    expect(signalenVoorAsset(domein, { 'mail.mx': ['mx.andere.example'] }, [voor])[0]).toMatchObject({ ernst: 'crit' });
  });

  it('CAA: alleen zeker "niet toegestaan" bij bekende uitgevers', () => {
    expect(uitgeverNietToegestaan("Let's Encrypt", ['letsencrypt.org'])).toBe(false);
    expect(uitgeverNietToegestaan('Google Trust Services', ['letsencrypt.org', 'pki.goog'])).toBe(false);
    expect(uitgeverNietToegestaan('Sectigo Limited', ['letsencrypt.org'])).toBe(true);
    // Onbekende CAA-waarde: we zeggen niets.
    expect(uitgeverNietToegestaan('Sectigo Limited', ['eigen-ca.example'])).toBe(false);
  });

  it('nieuwe software van hetzelfde product is een update (info); een ander product is aandacht', () => {
    expect(signalenVoorAsset(site, { 'web.software': ['WordPress 6.8'] }, [{ 'web.software': ['WordPress 6.7'] }])[0]).toMatchObject({ ernst: 'info' });
    expect(signalenVoorAsset(site, { 'web.software': ['Joomla 5.1'] }, [{ 'web.software': ['WordPress 6.7'] }])[0]).toMatchObject({ ernst: 'warn' });
  });

  it('verloren beveiligingsheader is aandacht', () => {
    const s = signalenVoorAsset(site, { 'web.headers': ['x-content-type-options'] }, [{ 'web.headers': ['strict-transport-security', 'x-content-type-options'] }]);
    expect(s[0]).toMatchObject({ ernst: 'warn' });
    expect(s[0]!.uitleg).toContain('strict-transport-security');
  });
});
