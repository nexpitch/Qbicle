import { describe, expect, it } from 'vitest';
import { scanDomain } from '../src/scan.ts';
import { namenOnder, vindSubdomeinen } from '../src/subdomeinen.ts';
import { herkenInlog } from '../src/inlog.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from './fake-net.ts';
import { NOW } from './helpers.ts';

const D = 'bakkerij.nl';

function scan(cfg: FakeNetConfig, ctNamen?: string[] | null) {
  return scanDomain(D, { net: fakeNet(cfg), now: NOW, ...(ctNamen !== undefined ? { ct: async () => (ctNamen ? { namen: ctNamen } : null) } : {}) });
}

describe('subdomeinen vinden', () => {
  it('namen uit het certificaatlogboek: alleen onder het domein, geen wildcards, niet het domein zelf', () => {
    expect(namenOnder(D, ['bakkerij.nl', '*.bakkerij.nl', 'portaal.bakkerij.nl', 'PORTAAL.bakkerij.nl.', 'shop.ander.nl', 'www.bakkerij.nl'], ['www.bakkerij.nl'])).toEqual(['portaal.bakkerij.nl']);
  });

  it('vindt namen uit het logboek en uit de vaste lijst, alleen als ze in DNS bestaan', async () => {
    const cfg = healthyConfig(D);
    cfg.addresses = { ...cfg.addresses, 'portaal.bakkerij.nl': ['203.0.114.30'], 'mail.bakkerij.nl': ['203.0.114.31'] };
    const w = await vindSubdomeinen(fakeNet(cfg), D, { ctNamen: ['portaal.bakkerij.nl', 'weg.bakkerij.nl'] });
    expect(w.subdomeinen.map((s) => [s.naam, s.bronnen])).toEqual([
      ['portaal.bakkerij.nl', ['certificaat', 'vaste-naam']],
      ['mail.bakkerij.nl', ['vaste-naam']],
    ]);
    expect(w.certificaatlogboek).toBe(true);
  });

  it('tweede bron (Shodan DNS): namen erbij, alleen als ze in DNS bestaan, na het logboek', async () => {
    const cfg = healthyConfig(D);
    cfg.addresses = { ...cfg.addresses, 'portaal.bakkerij.nl': ['203.0.114.30'], 'kassa.bakkerij.nl': ['203.0.114.32'] };
    const w = await vindSubdomeinen(fakeNet(cfg), D, { ctNamen: ['portaal.bakkerij.nl'], shodanNamen: ['kassa.bakkerij.nl', 'portaal.bakkerij.nl', 'oud.bakkerij.nl', 'x.ander.nl'] });
    expect(w.subdomeinen.map((s) => [s.naam, s.bronnen])).toEqual([
      ['portaal.bakkerij.nl', ['certificaat', 'shodan', 'vaste-naam']],
      ['kassa.bakkerij.nl', ['shodan']],
    ]);
    const r = await scanDomain(D, { net: fakeNet(cfg), now: NOW, extraSubdomeinen: async () => ({ namen: ['kassa.bakkerij.nl'] }) });
    expect(r.assets.find((a) => a.value === 'kassa.bakkerij.nl')).toMatchObject({ type: 'subdomein', source: 'shodan-dns' });
  });

  it('wildcard: de vaste lijst telt niet, want elke naam antwoordt', async () => {
    const net = fakeNet(healthyConfig(D));
    const wild = { ...net, resolveAddresses: async () => ['203.0.114.99'] };
    const w = await vindSubdomeinen(wild, D, { ctNamen: ['portaal.bakkerij.nl'] });
    expect(w.wildcard).toBe(true);
    expect(w.subdomeinen).toEqual([]);
  });

  it('subdomeinen komen als asset onder het domein; www (al een website) niet nog eens', async () => {
    const cfg = healthyConfig(D);
    cfg.addresses = { ...cfg.addresses, [`www.${D}`]: ['203.0.114.10'], 'portaal.bakkerij.nl': ['203.0.114.30'] };
    const r = await scan(cfg, ['www.bakkerij.nl', 'portaal.bakkerij.nl']);
    expect(r.assets.filter((a) => a.type === 'subdomein').map((a) => [a.value, a.source])).toEqual([['portaal.bakkerij.nl', 'certificaatlogboek']]);
    expect(r.subdomeinen?.subdomeinen.map((s) => s.naam)).toEqual(['portaal.bakkerij.nl']);
  });

  it('DNS werkt niet: subdomeinen onbekend, nooit "geen subdomeinen"', async () => {
    const net = fakeNet(healthyConfig(D));
    const kapot = { ...net, resolveAddresses: async () => Promise.reject(new Error('SERVFAIL')), resolveCname: async () => Promise.reject(new Error('SERVFAIL')) };
    await expect(vindSubdomeinen(kapot, D)).rejects.toThrow();
  });
});

describe('vergeten subdomeinen (overname)', () => {
  it('wijst naar een Azure-naam die niet meer bestaat: bevinding, vastgesteld', async () => {
    const cfg = healthyConfig(D);
    cfg.cname = { 'oud.bakkerij.nl': 'bakkerij-oud.azurewebsites.net' };
    cfg.nxdomain = ['bakkerij-oud.azurewebsites.net'];
    const r = await scan(cfg, ['oud.bakkerij.nl']);
    const f = r.findings.find((x) => x.key === 'subdomein.overname');
    expect(f?.asset.value).toBe('oud.bakkerij.nl');
    expect(f?.certainty).toBe('vastgesteld');
    expect(f?.title).toContain('Microsoft Azure');
  });

  it('wijst naar GitHub Pages waar geen site meer staat: bevinding', async () => {
    const cfg = healthyConfig(D);
    cfg.cname = { 'docs.bakkerij.nl': 'bakkerij.github.io' };
    cfg.addresses = { ...cfg.addresses, 'bakkerij.github.io': ['185.199.108.153'] };
    cfg.http = { ...cfg.http, 'https://docs.bakkerij.nl/': { status: 404, body: "<h1>There isn't a GitHub Pages site here.</h1>" } };
    const r = await scan(cfg, ['docs.bakkerij.nl']);
    expect(r.findings.map((x) => x.key)).toContain('subdomein.overname');
  });

  it('GitHub Pages met een echte site: geen bevinding', async () => {
    const cfg = healthyConfig(D);
    cfg.cname = { 'docs.bakkerij.nl': 'bakkerij.github.io' };
    cfg.addresses = { ...cfg.addresses, 'bakkerij.github.io': ['185.199.108.153'] };
    cfg.http = { ...cfg.http, 'https://docs.bakkerij.nl/': { status: 200, body: '<title>Handleiding</title>' } };
    const r = await scan(cfg, ['docs.bakkerij.nl']);
    expect(r.findings.filter((x) => x.key.startsWith('subdomein.'))).toEqual([]);
  });

  it('wijst naar een domein dat helemaal niet meer bestaat: iedereen kan het registreren', async () => {
    const cfg = healthyConfig(D);
    cfg.cname = { 'actie.bakkerij.nl': 'lp.oudbureau-campagnes.nl' };
    cfg.nxdomain = ['oudbureau-campagnes.nl', 'lp.oudbureau-campagnes.nl'];
    const r = await scan(cfg, ['actie.bakkerij.nl']);
    const f = r.findings.find((x) => x.key === 'subdomein.overname');
    expect(f?.title).toBe('actie.bakkerij.nl wijst naar oudbureau-campagnes.nl, maar dat domein bestaat niet meer');
  });

  it('gewone verwijzing naar een werkende dienst: geen bevinding', async () => {
    const cfg = healthyConfig(D);
    cfg.cname = { 'shop.bakkerij.nl': 'shops.myshopify.com' };
    cfg.addresses = { ...cfg.addresses, 'shops.myshopify.com': ['23.227.38.65'] };
    cfg.http = { ...cfg.http, 'https://shop.bakkerij.nl/': { status: 200, body: '<title>Bakkerij webshop</title>' } };
    const r = await scan(cfg, ['shop.bakkerij.nl']);
    expect(r.findings.filter((x) => x.key.startsWith('subdomein.'))).toEqual([]);
  });
});

describe('inlogpagina’s', () => {
  it('herkent beheerschermen, VPN, webmail en centrale aanmelding', () => {
    const h = (body: string, url = 'https://x.bakkerij.nl/', headers: Record<string, string> = {}) => herkenInlog({ url, status: 200, headers, body });
    expect(h('<title>phpMyAdmin</title>')?.soort).toBe('beheer');
    expect(h('', 'https://vpn.bakkerij.nl/remote/login?lang=en')).toMatchObject({ product: 'FortiGate SSL-VPN', soort: 'op-afstand' });
    expect(h('<title>Outlook</title>')?.soort).toBe('mail');
    expect(herkenInlog({ url: 'https://portal.bakkerij.nl/', status: 302, headers: {}, body: '', doorNaar: 'https://login.microsoftonline.com/abc' })?.soort).toBe('sso');
    expect(h('<form><input type="password" name="pw"></form>')).toMatchObject({ product: null, soort: 'algemeen' });
    expect(h('<title>Onze router-reparatieservice</title>')).toBeNull();
  });

  it('beheerscherm op een subdomein: bevinding "voor iedereen bereikbaar"', async () => {
    const cfg = healthyConfig(D);
    cfg.addresses = { ...cfg.addresses, 'nas.bakkerij.nl': ['203.0.114.40'] };
    cfg.http = { ...cfg.http, 'https://nas.bakkerij.nl/': { status: 200, body: '<title>Synology DiskStation - bakkerij</title>' } };
    const r = await scan(cfg, null);
    const f = r.findings.find((x) => x.key === 'inlog.beheer_open');
    expect(f?.title).toBe('Het beheerscherm van Synology DSM op nas.bakkerij.nl is voor iedereen bereikbaar');
    const c = r.checks.find((x) => x.checkKey === 'subdomein.website' && x.asset.value === 'nas.bakkerij.nl');
    expect((c?.evidence.inlog as { soort: string }).soort).toBe('beheer');
  });

  it('inlog zonder https: wachtwoorden gaan onversleuteld', async () => {
    const cfg = healthyConfig(D);
    cfg.addresses = { ...cfg.addresses, 'webmail.bakkerij.nl': ['203.0.114.41'] };
    cfg.http = { ...cfg.http, 'http://webmail.bakkerij.nl/': { status: 200, body: '<title>Roundcube Webmail :: Welkom</title>' } };
    const r = await scan(cfg, null);
    expect(r.findings.filter((x) => x.asset.value === 'webmail.bakkerij.nl').map((x) => x.key)).toEqual(['inlog.zonder_https']);
  });

  it('WordPress-site: inlog herkend, maar met https geen bevinding', async () => {
    const cfg = healthyConfig(D);
    cfg.http![`https://${D}/`] = { ...cfg.http![`https://${D}/`] as object, body: '<link href="/wp-content/themes/x/style.css">' };
    cfg.http![`https://${D}/wp-login.php`] = { status: 200, body: '<form name="loginform" id="loginform" action="https://bakkerij.nl/wp-login.php" method="post"><input type="password"></form>' };
    const r = await scan(cfg);
    const c = r.checks.find((x) => x.checkKey === 'web.inlog');
    expect(c?.outcome).toBe('ok');
    expect((c?.evidence.inlog as { product: string }).product).toBe('WordPress');
  });
});
