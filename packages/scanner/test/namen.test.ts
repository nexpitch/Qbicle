import { describe, expect, it } from 'vitest';
import { scanDomain } from '../src/scan.ts';
import { fakeNet, healthyConfig } from './fake-net.ts';
import { NOW } from './helpers.ts';

/**
 * Een klant heeft vaak meerdere domeinen (nexpitch.com, nexpitch.nl). Elke bevinding
 * moet daarom zelf zeggen over welk domein of welke website het gaat, met extensie.
 */
const D = 'bakkerij-jansen.nl';

describe('bevindingen noemen het domein', () => {
  it('elke bevinding bevat het domein in titel of uitleg', async () => {
    const cfg = healthyConfig(D);
    cfg.txt![D] = [];
    cfg.txt![`_dmarc.${D}`] = [];
    cfg.txt![`selector1._domainkey.${D}`] = [];
    cfg.caa = {};
    cfg.http![`http://${D}/`] = { status: 200, headers: {} };
    cfg.http![`https://${D}/`] = { status: 200, headers: { server: 'Apache/2.4.41', 'x-powered-by': 'PHP/7.2.1' }, setCookies: ['PHPSESSID=1; path=/'] };
    cfg.http![`https://${D}/.well-known/security.txt`] = { status: 404, headers: {} };
    const r = await scanDomain(D, { net: fakeNet(cfg), now: NOW });
    expect(r.findings.length).toBeGreaterThan(5);
    const zonder = r.findings.filter((f) => !`${f.title} ${f.detail}`.includes(D)).map((f) => `${f.key}: ${f.title}`);
    expect(zonder).toEqual([]);
    // En nergens meer het nietszeggende "dit domein".
    const vaag = r.findings.filter((f) => /\bdit domein\b/i.test(`${f.title} ${f.detail}`)).map((f) => f.key);
    expect(vaag).toEqual([]);
  });
});
