import { describe, expect, it } from 'vitest';
import { scanDomain } from '../src/scan.ts';
import { mailAssetDeel, mailGroepen, mailProviderFor, mxCheck } from '../src/checks/mx.ts';
import { mailGroepenUit } from '../src/scan.ts';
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
  it('vijf Google-records zijn één e-mailasset (Google Workspace), met de records op prioriteit', async () => {
    const r = await scanDomain('nexpitch-test.nl', { net: fakeNet(nexpitchAchtig()), now: NOW, checks: [mxCheck] });
    expect(mxResult(r).outcome).toBe('ok');
    expect(mxResult(r).evidence.provider).toBe('google-workspace');
    expect(r.assets.filter((a) => a.type === 'mailserver').map((a) => a.value)).toEqual(['e-mail:nexpitch-test.nl:google-workspace']);
    expect(mailAssetDeel('e-mail:nexpitch-test.nl:google-workspace')).toEqual({ domein: 'nexpitch-test.nl', key: 'google-workspace', naam: 'Google Workspace' });
    const [g] = mailGroepenUit(r.checks);
    expect(g!.records.map((x) => `${x.priority} ${x.host}`)).toEqual([
      '1 aspmx.l.google.com', '5 alt1.aspmx.l.google.com', '5 alt2.aspmx.l.google.com', '10 alt3.aspmx.l.google.com', '10 alt4.aspmx.l.google.com',
    ]);
  });

  it('alleen echt verschillende maildiensten worden aparte assets', () => {
    const g = mailGroepen([
      { host: 'aspmx.l.google.com', priority: 1 },
      { host: 'mailstore1.secureserver.net', priority: 10 },
      { host: 'smtp.secureserver.net', priority: 0 },
    ]);
    expect(g.map((x) => [x.key, x.naam, x.records.length])).toEqual([['google-workspace', 'Google Workspace', 1], ['secureserver.net', 'secureserver.net', 2]]);
    expect(mailGroepen([{ host: 'mx1.provider.co.uk', priority: 1 }, { host: 'mx2.provider.co.uk', priority: 2 }]).map((x) => x.key)).toEqual(['provider.co.uk']);
  });

  it('kijkt bij www (doorverwijzing naar Wix) naar het hoofddomein', async () => {
    const r = await scanDomain('www.nexpitch-test.nl', { net: fakeNet(nexpitchAchtig()), now: NOW, checks: [mxCheck] });
    expect(mxResult(r).outcome).toBe('ok');
    expect(mxResult(r).evidence.measuredOn).toBe('nexpitch-test.nl');
    expect(r.assets.some((a) => a.type === 'mailserver' && a.value === 'e-mail:nexpitch-test.nl:google-workspace')).toBe(true);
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
