import { describe, expect, it } from 'vitest';
import {
  beoordeelDigitalOcean,
  beoordeelHetzner,
  KOPPELINGEN,
  KoppelingenTeststand,
  leesDigitalOcean,
  leesHetzner,
  lijktDigitalOceanToken,
  lijktHetznerToken,
  poortBereik,
  testRuwDigitalOcean,
  testRuwHetzner,
  TokenCloudFout,
  verifieerDigitalOceanToken,
  verifieerHetznerToken,
  VERBODEN_RECHTEN,
  vindCloudPartij,
  TOKEN_CLOUDS,
} from '../src/index.ts';

const HZ = 'a'.repeat(64);
const DO = `dop_v1_${'0'.repeat(64)}`;

/** Nep-fetch: per pad een antwoord; onthoudt elke aanroep (methode, url, headers). */
function nep(antwoorden: Record<string, { status?: number; body: unknown }>) {
  const calls: { method: string; url: string; auth: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    calls.push({ method: init?.method ?? 'GET', url, auth: h.get('authorization') ?? '' });
    const pad = new URL(url).pathname;
    const a = antwoorden[pad] ?? { status: 404, body: {} };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('Hetzner Cloud', () => {
  it('herkent de vorm van een token', () => {
    expect(lijktHetznerToken(HZ)).toBe(true);
    expect(lijktHetznerToken('kort')).toBe(false);
  });
  it('beoordeling: open databasepoort, server zonder firewall, los IP; rechten eerlijk niet gecontroleerd', () => {
    const u = beoordeelHetzner(testRuwHetzner());
    expect(u.bevindingen.map((b) => b.code)).toEqual(['hz.fw.open', 'hz.server.geen-firewall', 'hz.ip.los']);
    expect(u.bevindingen[0]!.bewijs.join()).toContain('5432');
    expect(u.bevindingen[0]!.bewijs.join()).not.toContain('22 (SSH)'); // SSH alleen vanaf kantoor
    expect(u.bevindingen[1]!.bewijs).toEqual(['staging (203.0.113.32)']);
    expect(u.assets.filter((a) => a.scannen).map((a) => a.waarde)).toEqual(['203.0.113.31', '203.0.113.32', '203.0.113.33', '203.0.113.40', '203.0.113.50']);
    expect(u.dekking.find((d) => d.onderdeel === 'rechten van het token')?.status).toBe('niet_gecontroleerd');
  });
  it('zonder firewalls te kunnen lezen geen "geen firewall"-bevinding (niet gecontroleerd is niet in orde, maar ook niet fout)', () => {
    const u = beoordeelHetzner({ ...testRuwHetzner(), firewalls: null });
    expect(u.bevindingen.some((b) => b.code === 'hz.server.geen-firewall')).toBe(false);
    expect(u.dekking.find((d) => d.onderdeel === 'firewalls')?.status).toBe('niet_gecontroleerd');
  });
  it('echte uitlezing: alleen GET, token alleen in de header, ontbrekend recht = niet gecontroleerd', async () => {
    const { f, calls } = nep({
      '/v1/servers': { body: { servers: [{ name: 'web', public_net: { ipv4: { ip: '203.0.113.9' }, ipv6: null, firewalls: [] } }], meta: { pagination: { next_page: null } } } },
      '/v1/primary_ips': { body: { primary_ips: [], meta: { pagination: {} } } },
      '/v1/floating_ips': { body: { floating_ips: [], meta: { pagination: {} } } },
      '/v1/load_balancers': { status: 403, body: { error: { code: 'forbidden' } } },
      '/v1/firewalls': { body: { firewalls: [], meta: { pagination: {} } } },
    });
    const ruw = await leesHetzner(HZ, f);
    expect(calls.every((c) => c.method === 'GET' && c.auth === `Bearer ${HZ}` && !c.url.includes(HZ))).toBe(true);
    expect(ruw.servers).toHaveLength(1);
    expect(ruw.loadbalancers).toBeNull();
    const u = beoordeelHetzner(ruw);
    expect(u.dekking.find((d) => d.onderdeel === 'load balancers')?.status).toBe('niet_gecontroleerd');
    expect(u.bevindingen.map((b) => b.code)).toContain('hz.server.geen-firewall');
  });
  it('ongeldig token: fout zonder het token in de tekst', async () => {
    const { f } = nep({ '/v1/servers': { status: 401, body: {} } });
    const fout = await verifieerHetznerToken(HZ, f).catch((e) => e);
    expect(fout).toBeInstanceOf(TokenCloudFout);
    expect(fout.code).toBe('ongeldig');
    expect(String(fout.message)).not.toContain(HZ);
  });
});

describe('DigitalOcean', () => {
  it('herkent de vorm van een token', () => {
    expect(lijktDigitalOceanToken(DO)).toBe(true);
    expect(lijktDigitalOceanToken('dop_v1_kort')).toBe(false);
  });
  it('beoordeling: RDP open, droplet zonder firewall (tags tellen mee), DNS-hostnamen in de scan', () => {
    const u = beoordeelDigitalOcean(testRuwDigitalOcean());
    expect(u.bevindingen.map((b) => b.code)).toEqual(['do.fw.open', 'do.droplet.geen-firewall', 'do.ip.los']);
    expect(u.bevindingen[0]!.bewijs.join()).toContain('3389');
    expect(u.bevindingen[1]!.bewijs).toEqual(['test-oud (203.0.113.62)']);
    const hosts = u.assets.filter((a) => a.soort === 'hostnaam').map((a) => a.waarde);
    expect(hosts).toEqual(['voorbeeld-app.nl', 'beheer.voorbeeld-app.nl', 'www.voorbeeld-app.nl']);
  });
  it('vraagt nooit database:read of schrijfrechten', () => {
    const k = KOPPELINGEN.find((x) => x.id === 'digitalocean')!;
    expect(k.rechten.map((r) => r.naam)).not.toContain('database:read');
    for (const r of k.rechten) {
      expect(r.naam).toMatch(/:read$/);
      for (const v of VERBODEN_RECHTEN) expect(v.test(r.naam), r.naam).toBe(false);
    }
  });
  it('echte uitlezing: ontbrekend recht noemt het recht; records per domein', async () => {
    const { f, calls } = nep({
      '/v2/droplets': { body: { droplets: [{ id: 1, name: 'a', tags: [], networks: { v4: [{ ip_address: '203.0.113.5', type: 'public' }, { ip_address: '10.0.0.5', type: 'private' }] } }], links: {} } },
      '/v2/reserved_ips': { body: { reserved_ips: [], links: {} } },
      '/v2/load_balancers': { body: { load_balancers: [], links: {} } },
      '/v2/firewalls': { status: 403, body: { id: 'forbidden' } },
      '/v2/domains': { body: { domains: [{ name: 'x.nl' }], links: {} } },
      '/v2/domains/x.nl/records': { body: { domain_records: [{ type: 'A', name: '@', data: '203.0.113.5' }], links: {} } },
    });
    const ruw = await leesDigitalOcean(DO, f);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(ruw.droplets![0]!.ipv4).toEqual(['203.0.113.5']);
    const u = beoordeelDigitalOcean(ruw);
    expect(u.dekking.find((d) => d.onderdeel === 'firewalls')?.reden).toContain('firewall:read');
    expect(u.bevindingen.some((b) => b.code === 'do.droplet.geen-firewall')).toBe(false);
    expect(u.assets.some((a) => a.soort === 'hostnaam' && a.waarde === 'x.nl')).toBe(true);
  });
  it('ongeldig token: fout zonder het token in de tekst', async () => {
    const { f } = nep({ '/v2/droplets': { status: 401, body: {} } });
    const fout = await verifieerDigitalOceanToken(DO, f).catch((e) => e);
    expect(fout.code).toBe('ongeldig');
    expect(String(fout.message)).not.toContain(DO);
  });
});

describe('gedeeld', () => {
  it('poortbereik', () => {
    expect(poortBereik('22')).toEqual({ van: 22, tot: 22 });
    expect(poortBereik('8000-9000')).toEqual({ van: 8000, tot: 9000 });
    expect(poortBereik('all')).toEqual({ van: undefined, tot: undefined });
    expect(poortBereik('0')).toEqual({ van: undefined, tot: undefined });
  });
  it('catalogus: bèta-tekst, 5 stappen met schermen, in MKB; partijenlijst wijst naar de koppeling', () => {
    for (const tc of TOKEN_CLOUDS) {
      const k = KOPPELINGEN.find((x) => x.id === tc.id)!;
      expect(k.beta?.versie).toMatch(new RegExp(`^${tc.id}-beta-`));
      expect(k.stappen).toHaveLength(5);
      expect(k.verdieping?.schermen).toHaveLength(5);
      expect(k.pakket).toBe('mkb');
      expect(vindCloudPartij(tc.id)!.koppeling).toBe(tc.id);
    }
    expect(vindCloudPartij('vercel')!.koppeling).toBeNull();
    expect(vindCloudPartij('cloudflare')!.koppeling).toBe('cloudflare');
  });
  it('teststand: assets en dekking na toestemming; alleen de laatste 4 tekens in het logboek', () => {
    const t = new KoppelingenTeststand();
    t.starten('o', 'hetzner', 'mkb', 'a@b');
    t.cloudGegevens('o', 'hetzner', { tokenEinde: 'WXYZ' }, 'a@b');
    const s = t.testToestemming('o', 'hetzner', 'gelukt');
    expect(s.assets!.length).toBeGreaterThan(3);
    expect(s.dekking!.some((d) => d.status === 'niet_gecontroleerd')).toBe(true);
    expect(JSON.stringify(s)).toContain('…WXYZ');
  });
});

describe('Cloudflare: AI-bots blokkeren (vindbaarheid)', () => {
  it('leest ai_bots_protection; zonder recht is het niet gecontroleerd', async () => {
    const { leesCloudflare, cloudflareAiBotsZin } = await import('../src/cloud/cloudflare.ts');
    const antwoord = (result: unknown, ok = true) => new Response(JSON.stringify({ success: ok, result, errors: ok ? [] : [{ message: 'Authentication error' }] }), { status: ok ? 200 : 403, headers: { 'content-type': 'application/json' } });
    const f = (async (input: string | URL | Request) => {
      const u = String(input);
      if (u.includes('/zones?')) return antwoord([{ id: 'z1', name: 'voorbeeld.nl', status: 'active' }, { id: 'z2', name: 'tweede.nl', status: 'active' }]);
      if (u.endsWith('/z1/bot_management')) return antwoord({ ai_bots_protection: 'block' });
      if (u.endsWith('/z2/bot_management')) return antwoord(null, false);
      return antwoord([]);
    }) as typeof fetch;
    const r = await leesCloudflare('x'.repeat(40), f);
    expect(r.zones!.map((z) => z.aiBots)).toEqual(['block', null]);
    expect(cloudflareAiBotsZin(r.zones![0]!)).toMatchObject({ stand: 'info' });
    expect(cloudflareAiBotsZin(r.zones![0]!).zin).toContain('"AI-bots blokkeren" aan voor voorbeeld.nl');
    expect(cloudflareAiBotsZin(r.zones![1]!).stand).toBe('niet');
  });
});
