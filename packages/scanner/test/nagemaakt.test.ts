import { describe, expect, it } from 'vitest';
import { scanDomain } from '../src/scan.ts';
import { dmarcStandVan, lookalikeCheck, MAX_BEVINDINGEN, nagemaaktUitleg, spfStandVan, varianten, type NagemaaktDomein } from '../src/checks/nagemaakt.ts';
import { fakeNet } from './fake-net.ts';

const NOW = new Date('2026-11-30T10:00:00Z');
const res = (r: Awaited<ReturnType<typeof scanDomain>>) => r.checks.find((c) => c.checkKey === 'mail.nagemaakt')!;

describe('nagemaakte domeinen', () => {
  it('maakt de bekende soorten varianten, zonder het eigen domein', () => {
    const v = varianten('nexpitch.com');
    expect(v).toContain('nexpitch.nl'); // ander einde
    expect(v).toContain('nexp1tch.com'); // letter die erop lijkt
    expect(v).toContain('nexpich.com'); // letter weg
    expect(v).toContain('nexiptch.com'); // omgedraaid
    expect(v).toContain('nexpitch-factuur.com'); // toevoeging
    expect(v).toContain('nexpitvh.com'); // buurtoets
    expect(v).not.toContain('nexpitch.com');
    expect(v.length).toBeLessThanOrEqual(120);
    expect(varianten('ab.nl')).toEqual([]);
    expect(varianten('xn--bcher-kva.nl')).toEqual([]);
  });

  it('meldt alleen varianten waar iets aan hangt; met mail is het een bevinding "mogelijk"', async () => {
    const net = fakeNet({
      mx: { 'nexpitvh.com': [{ exchange: 'mx.zoho.eu', priority: 10 }] },
      addresses: { 'nexpitch.nl': ['203.0.113.5'], 'nexpitvh.com': ['203.0.113.9'] },
      txt: { 'nexpitch-factuur.com': ['v=spf1 include:spf.brevo.com ~all'] },
    });
    const r = await scanDomain('nexpitch.com', { net, now: NOW, checks: [lookalikeCheck] });
    const c = res(r);
    expect(c.outcome).toBe('finding');
    expect(c.findings.map((f) => f.title)).toEqual(['nexpitvh.com lijkt op jouw domein en kan gebruikt worden voor nepmail']);
    expect(c.findings[0]!.certainty).toBe('mogelijk');
    expect(c.findings[0]!.detail).toMatch(/MX-records\) die naar mx\.zoho\.eu wijzen\. Of er echt een mailbox is, kunnen we van buitenaf niet zien/);
    expect(c.findings[0]!.detail).toMatch(/geen strenge SPF- of DMARC-regel/);
    // Alleen een website: wel in het bewijs, geen bevinding. Alleen SPF zonder adres of MX zien we niet (geen vraag).
    const lijst = c.evidence.nagemaakt as { domein: string; kanMailen: boolean }[];
    expect(lijst.map((x) => x.domein)).toEqual(['nexpitvh.com', 'nexpitch.nl']);
    expect(c.message).toMatch(/Nog 1 met alleen een website/);
  });

  it('MX met strenge SPF of DMARC reject: geen bevinding; GoDaddy-standaard-MX en parkeerpagina worden herkend', async () => {
    const net = fakeNet({
      mx: {
        'nexpitch.nl': [{ exchange: 'mailstore1.secureserver.net', priority: 10 }, { exchange: 'smtp.secureserver.net', priority: 0 }],
        'nexpitch.net': [{ exchange: 'mx.example.net', priority: 10 }],
      },
      addresses: { 'nexpitch.nl': ['34.102.136.180'] },
      txt: { 'nexpitch.net': ['v=spf1 -all'] },
    });
    const r = await scanDomain('nexpitch.com', { net, now: NOW, checks: [lookalikeCheck] });
    const lijst = res(r).evidence.nagemaakt as NagemaaktDomein[];
    const nl = lijst.find((x) => x.domein === 'nexpitch.nl')!;
    expect(nl).toMatchObject({ kanMailen: true, spfStand: 'geen', dmarc: 'geen', standaardMx: 'GoDaddy', parkeren: 'GoDaddy' });
    expect(nagemaaktUitleg(nl).zinnen.join(' ')).toMatch(/standaardinstelling van GoDaddy.*mailbox.*parkeerpagina \(GoDaddy\)/);
    expect(lijst.find((x) => x.domein === 'nexpitch.net')).toMatchObject({ kanMailen: false, spfStand: 'streng' });
    expect(res(r).findings).toHaveLength(1);
  });

  it('SPF- en DMARC-stand lezen', () => {
    expect(spfStandVan(['v=spf1 include:_spf.google.com ~all'])).toEqual({ stand: 'zacht', verzenders: true });
    expect(spfStandVan(['v=spf1 -all'])).toEqual({ stand: 'streng', verzenders: false });
    expect(spfStandVan(['v=spf1 +all']).stand).toBe('open');
    expect(spfStandVan([]).stand).toBe('geen');
    expect(spfStandVan(null).stand).toBe('onbekend');
    expect(dmarcStandVan(['v=DMARC1; p=reject'])).toBe('reject');
    expect(dmarcStandVan(['v=DMARC1; p=none; rua=mailto:x@y.z'])).toBe('none');
    expect(dmarcStandVan([])).toBe('geen');
  });

  it('niets in gebruik: ok, met hoeveel varianten we bekeken', async () => {
    const r = await scanDomain('nexpitch.com', { net: fakeNet({}), now: NOW, checks: [lookalikeCheck] });
    expect(res(r).outcome).toBe('ok');
    expect(res(r).message).toMatch(/We keken naar \d+ varianten/);
  });

  it('te veel mislukte opvragingen: onbekend, niet "geen nagemaakte domeinen"', async () => {
    const net = fakeNet({});
    net.resolveMx = () => Promise.reject(Object.assign(new Error('t'), { code: 'ETIMEOUT' }));
    const r = await scanDomain('nexpitch.com', { net, now: NOW, checks: [lookalikeCheck] });
    expect(res(r).outcome).toBe('unknown');
  });

  it('hooguit een paar bevindingen, ook als er veel zijn', async () => {
    const mx = Object.fromEntries(varianten('nexpitch.com').map((d) => [d, [{ exchange: 'mx.parking.example', priority: 1 }]]));
    const r = await scanDomain('nexpitch.com', { net: fakeNet({ mx }), now: NOW, checks: [lookalikeCheck] });
    expect(res(r).findings.length).toBe(MAX_BEVINDINGEN);
  });
});
