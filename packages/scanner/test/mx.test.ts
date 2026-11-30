import { describe, expect, it } from 'vitest';
import { scanDomain } from '../src/scan.ts';
import { mailProviderFor, mxCheck } from '../src/checks/mx.ts';
import { fakeNet } from './fake-net.ts';

const NOW = new Date('2026-11-30T10:00:00Z');
// Exact de MX-regels van nexpitch.com bij Wix (Erik, 30-11), in de volgorde van Wix.
const GOOGLE_MX = [
  { exchange: 'aspmx.l.google.com', priority: 1 },
  { exchange: 'alt2.aspmx.l.google.com', priority: 5 },
  { exchange: 'alt4.aspmx.l.google.com', priority: 10 },
  { exchange: 'alt1.aspmx.l.google.com', priority: 5 },
  { exchange: 'alt3.aspmx.l.google.com', priority: 10 },
];

/** Zoals nexpitch.com op 27-11: zone bij Wix, www naar Wix, mail via Google. */
const nexpitchAchtig = () => ({
  cname: { 'www.nexpitch-test.nl': 'cdn3.wixdns.net' },
  mx: { 'nexpitch-test.nl': GOOGLE_MX },
  txt: { 'nexpitch-test.nl': ['v=spf1 include:_spf.google.com ~all'] },
});

const mxResult = (r: Awaited<ReturnType<typeof scanDomain>>) => r.checks.find((c) => c.checkKey === 'mail.mx')!;

describe('mailservers (MX) als asset', () => {
  it('maakt van elke MX een mailserver-asset en herkent Google Workspace', async () => {
    const r = await scanDomain('nexpitch-test.nl', { net: fakeNet(nexpitchAchtig()), now: NOW, checks: [mxCheck] });
    expect(mxResult(r).outcome).toBe('ok');
    expect(mxResult(r).evidence.provider).toBe('google-workspace');
    expect(r.assets.filter((a) => a.type === 'mailserver').map((a) => a.value)).toEqual(['aspmx.l.google.com', 'alt2.aspmx.l.google.com', 'alt4.aspmx.l.google.com', 'alt1.aspmx.l.google.com', 'alt3.aspmx.l.google.com']);
  });

  it('kijkt bij www (doorverwijzing naar Wix) naar het hoofddomein', async () => {
    const r = await scanDomain('www.nexpitch-test.nl', { net: fakeNet(nexpitchAchtig()), now: NOW, checks: [mxCheck] });
    expect(mxResult(r).outcome).toBe('ok');
    expect(mxResult(r).evidence.measuredOn).toBe('nexpitch-test.nl');
    expect(r.assets.some((a) => a.type === 'mailserver' && a.value === 'aspmx.l.google.com')).toBe(true);
  });

  it('mislukte opvraging is "onbekend", niet "geen mailservers"', async () => {
    const net = fakeNet(nexpitchAchtig());
    net.resolveMx = () => Promise.reject(Object.assign(new Error('time-out'), { code: 'ETIMEOUT' }));
    const r = await scanDomain('nexpitch-test.nl', { net, now: NOW, checks: [mxCheck] });
    expect(mxResult(r).outcome).toBe('unknown');
    expect(mxResult(r).message).toMatch(/niet opzoeken/);
    expect(r.assets.some((a) => a.type === 'mailserver')).toBe(false);
  });

  it('geen MX en null MX zijn "niet van toepassing"', async () => {
    const leeg = await scanDomain('leeg.nl', { net: fakeNet({}), now: NOW, checks: [mxCheck] });
    expect(mxResult(leeg).outcome).toBe('not_applicable');
    const nul = await scanDomain('nul.nl', { net: fakeNet({ mx: { 'nul.nl': [{ exchange: '.', priority: 0 }] } }), now: NOW, checks: [mxCheck] });
    expect(mxResult(nul).outcome).toBe('not_applicable');
    expect(mxResult(nul).message).toMatch(/null MX/);
    expect(nul.assets.some((a) => a.type === 'mailserver')).toBe(false);
  });

  it('herkent de maildienst', () => {
    expect(mailProviderFor(['ASPMX.L.GOOGLE.COM.'])?.id).toBe('google-workspace');
    expect(mailProviderFor(['smtp.google.com'])?.id).toBe('google-workspace');
    expect(mailProviderFor(['bedrijf-nl.mail.protection.outlook.com'])?.id).toBe('microsoft365');
    expect(mailProviderFor(['mx1.transip.email'])?.id).toBe('anders');
    expect(mailProviderFor([])).toBeNull();
  });
});
