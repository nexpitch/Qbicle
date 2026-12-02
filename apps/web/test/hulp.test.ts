import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('meldingen, systeemstatus en helpcentrum', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;

  const send = (path: string, method: string, body: unknown, c = cookie) =>
    web.request(path, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: c }, body: JSON.stringify(body) });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await web.request('/api/v1/registratie', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'hulp@test.nl', organisatie: 'Hulp BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }),
    });
    const token = extractToken(p.mailer.last('hulp@test.nl')!.text, 'qbl_')!;
    const login = await web.request('/api/v1/auth/inloggen', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => p?.close());

  it('kop: status, help, belletje en profiel; zonder inline stijl', async () => {
    const html = await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text();
    expect(html).toContain('data-status-bron="/status.json"');
    expect(html).toContain(`data-meldingen-teller="/api/v1/organisaties/${org}/meldingen/aantal"`);
    expect(html).toContain('aria-label="Helpcentrum"');
    expect(html).toContain('class="profiel"');
    expect(html).toContain('Uitloggen');
    expect(html).not.toMatch(/style="/);
  });

  it('meldingen: pagina, gelezen markeren en de mail-schakelaar', async () => {
    const asset = (await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility, exposure) VALUES ($1, 'website', 'https://hulp.nl', 'scanner', 'primair', 'internet') RETURNING id", [org])).rows[0].id;
    await p.pool.query(
      "INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'tls', 'cert.expires_14d', 'h1', 'h1', 'vastgesteld', 'Het certificaat van hulp.nl verloopt over 10 dagen', 'd', now(), now())",
      [asset],
    );
    expect(await (await web.request(`/api/v1/organisaties/${org}/meldingen/aantal`, { headers: { cookie } })).json()).toEqual({ ongelezen: 1 });
    const page = await (await web.request(`/o/${org}/meldingen`, { headers: { cookie } })).text();
    expect(page).toContain('Herinnering: Het certificaat van hulp.nl verloopt over 10 dagen');
    expect(page).toContain('Vraagt aandacht');
    expect(page).toContain('aria-checked="true"');

    expect((await send(`/api/v1/organisaties/${org}/meldingen/gelezen`, 'POST', {})).status).toBe(204);
    expect(await (await web.request(`/api/v1/organisaties/${org}/meldingen/aantal`, { headers: { cookie } })).json()).toEqual({ ongelezen: 0 });

    expect((await send('/api/v1/ik/meldingen-mail', 'PUT', { aan: 'nee' })).status).toBe(204);
    expect(await (await web.request(`/o/${org}/meldingen`, { headers: { cookie } })).text()).toContain('aria-checked="false"');
  });

  it('openbare statuspagina zonder klantgegevens, eerlijk over wat niet gemeten is', async () => {
    const res = await web.request('/status');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Scans en bewaking');
    expect(html).toContain('Niet gemeten');
    expect(html).not.toContain('Hulp BV');
    expect(html).not.toContain('hulp.nl');
    const j = (await (await web.request('/status.json')).json()) as any;
    expect(j.onderdelen.map((o: any) => o.onderdeel)).toEqual(['scans', 'mail', 'app', 'koppelingen']);
    expect(j.onderdelen.find((o: any) => o.onderdeel === 'koppelingen').stand).toBe('onbekend');
    expect(JSON.stringify(j)).not.toContain('hulp');
  });

  it('vinkje in de kop houdt het menu: statuspagina opent met dezelfde organisatie (2-12-2026)', async () => {
    const overzicht = await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text();
    const vinkje = overzicht.match(/<a class="top-icoon" href="([^"]+)" data-status-bron/)?.[1];
    expect(vinkje).toBe(`/status?org=${org}`);
    // Ook de links onderaan houden de organisatie vast.
    expect(overzicht).toContain(`href="/status?org=${org}">Systeemstatus</a>`);
    expect(overzicht).toContain(`href="/help?org=${org}">Help</a>`);
    // Volg de link: het hoofdmenu van de organisatie staat er nog, en het vinkje is de huidige pagina.
    const status = await (await web.request(vinkje!, { headers: { cookie } })).text();
    expect(status).toContain(`href="/o/${org}/acties"`);
    expect(status).toContain(`href="/o/${org}/assets"`);
    expect(status).toMatch(/<a class="top-icoon" href="[^"]+" data-status-bron="\/status.json" aria-label="Systeemstatus van Qbicle" title="Systeemstatus" aria-current="page"/);
    // Zonder inlog blijft de pagina openbaar, met het publieke menu.
    const publiek = await (await web.request(`/status?org=${org}`)).text();
    expect(publiek).toContain('href="/inloggen"');
    expect(publiek).not.toContain('Hulp BV');
  });

  it('Waarom-links en het helpcentrum houden het menu van de organisatie vast', async () => {
    // "Hoe lees ik dit?" op de statuspagina en "Wat staat hier?" op meldingen.
    const status = await (await web.request(`/status?org=${org}`, { headers: { cookie } })).text();
    expect(status).toContain(`href="/help/systeemstatus?org=${org}"`);
    const meldingen = await (await web.request(`/o/${org}/meldingen`, { headers: { cookie } })).text();
    expect(meldingen).toContain(`href="/help/meldingen?org=${org}"`);
    // In een artikel: kruimelpad, zie ook en links in de tekst zelf.
    const art = await (await web.request(`/help/systeemstatus?org=${org}`, { headers: { cookie } })).text();
    expect(art).toContain(`href="/o/${org}/acties"`);
    expect(art).toContain(`href="/help?org=${org}">Helpcentrum</a>`);
    expect(art).not.toMatch(/href="\/(help|status)(\/[a-z0-9-]+)?"/);
    // Zoeken neemt de organisatie mee.
    const help = await (await web.request(`/help?org=${org}`, { headers: { cookie } })).text();
    expect(help).toContain(`<input type="hidden" name="org" value="${org}"/>`);
    // Uitgelogd: gewone links, geen parameters.
    expect(await (await web.request('/status')).text()).toContain('href="/help/systeemstatus"');
  });

  it('vinkje in het partnerportaal houdt het partnermenu vast', async () => {
    const vlag = process.env.QBICLE_PARTNERPORTAAL;
    process.env.QBICLE_PARTNERPORTAAL = 'aan';
    try {
      const uid = (await p.pool.query("SELECT id FROM app_user WHERE email = 'hulp@test.nl'")).rows[0].id;
      const partner = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ('Hulp IT', 'it-partner', $1) RETURNING id", [uid])).rows[0].id;
      await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [partner, uid]);
      const status = await (await web.request(`/status?partner=${partner}`, { headers: { cookie } })).text();
      expect(status).toContain(`href="/p/${partner}"`);
      expect(status).toContain(`href="/p/${partner}/commissie"`);
      expect(status).toContain(`href="/status?partner=${partner}"`);
      expect(status).toContain(`href="/help/systeemstatus?partner=${partner}"`);
      const help = await (await web.request(`/help/meldingen?partner=${partner}`, { headers: { cookie } })).text();
      expect(help).toContain(`href="/p/${partner}"`);
      // Geen lid: geen partnermenu, ook niet met een geldig id.
      expect(await (await web.request(`/status?partner=${partner}`)).text()).not.toContain('Hulp IT');
    } finally {
      if (vlag === undefined) delete process.env.QBICLE_PARTNERPORTAAL;
      else process.env.QBICLE_PARTNERPORTAAL = vlag;
    }
  });

  it('helpcentrum: openbaar, zoeken, artikel; vraag stellen wordt een ticket', async () => {
    expect(await (await web.request('/help')).text()).toContain('Hoe kunnen we helpen?');
    expect(await (await web.request('/help?q=dmarc')).text()).toContain('Wat is DMARC en waarom heb je het nodig?');
    // Eerlijk zoeken (2-12-2026): de hackvraag vindt het eigen artikel, niet acht losse artikelen.
    const hack = await (await web.request(`/help?q=${encodeURIComponent('kan ik Qbicle ook hacken en hoe moet ik dit doen?')}`)).text();
    expect(hack).toContain('Kan ik Qbicle zelf testen of hacken?');
    expect(hack).not.toContain('Wat is DMARC en waarom heb je het nodig?');
    expect(hack).not.toContain('Hier hebben we geen artikel over');
    // Geen artikel: dat zeggen we, met support en de populaire artikelen.
    const geen = await (await web.request(`/help?q=${encodeURIComponent('Wat wordt het weer morgen in Utrecht?')}`)).text();
    expect(geen).toContain('Hier hebben we geen artikel over');
    expect(geen).toContain('Log in om je vraag aan support te stellen');
    expect(geen).toContain('Wat het getal op je overzicht betekent');
    expect(geen).not.toContain('Kom je er niet uit?');
    const art = await (await web.request('/help/domein-bevestigen')).text();
    expect(art).toContain('Bevestigen met een DNS-regel');
    expect((await web.request('/help/bestaat-niet')).status).toBe(404);
    expect((await web.request('/help/contact')).headers.get('location')).toBe('/inloggen');

    const r = await send('/api/v1/support', 'POST', { onderwerp: 'Scan duurt lang', bericht: 'Mijn scan staat al een uur in de wachtrij.', organisatie: org, categorie: 'scan', pagina: '/o/x/overzicht' });
    expect(r.status, await r.clone().text()).toBe(201);
    const { nummer } = (await r.json()) as any;
    const t = (await p.pool.query('SELECT organization_id, channel, category, requester_email::text FROM support_ticket WHERE number = $1', [nummer])).rows[0];
    expect(t).toEqual({ organization_id: org, channel: 'app', category: 'scan', requester_email: 'hulp@test.nl' });
    const klaar = await (await web.request(`/help/contact?verstuurd=${nummer}`, { headers: { cookie } })).text();
    expect(klaar).toContain('Je vraag is binnen');
  });

  it('helpagent: zoeken zonder artikel wordt een geschoonde les (alleen ingelogd), met knop naar de helpagent', async () => {
    await p.pool.query('DELETE FROM help_leervraag');
    // Anoniem zoeken legt niets vast.
    await web.request(`/help?q=${encodeURIComponent('Hoe exporteer ik naar Excel?')}`);
    expect((await p.pool.query('SELECT count(*)::int AS n FROM help_leervraag')).rows[0].n).toBe(0);
    const html = await (await web.request(`/help?q=${encodeURIComponent('Kan ik exporteren naar Excel voor hulp-bv.nl?')}&org=${org}`, { headers: { cookie } })).text();
    expect(html).toContain('data-as-vraag="Kan ik exporteren naar Excel voor hulp-bv.nl?"');
    expect(html).toContain('Vraag de helpagent');
    const { rows } = await p.pool.query('SELECT bron, tekst FROM help_leervraag');
    expect(rows).toEqual([{ bron: 'zoeken', tekst: 'Kan ik exporteren naar Excel voor [domein]?' }]);
    // Een zoekvraag met een goed artikel is geen les.
    await web.request('/help?q=dmarc', { headers: { cookie } });
    expect((await p.pool.query('SELECT count(*)::int AS n FROM help_leervraag')).rows[0].n).toBe(1);
  });

  it('helpagent: leervragen alleen met het juiste token, zonder organisatie', async () => {
    const pad = '/api/v1/intern/helpagent/leervragen?weken=2';
    delete process.env.QBICLE_HELPAGENT_TOKEN;
    expect((await web.request(pad)).status).toBe(404);
    process.env.QBICLE_HELPAGENT_TOKEN = 't'.repeat(40);
    try {
      expect((await web.request(pad, { headers: { authorization: 'Bearer fout' } })).status).toBe(404);
      const res = await web.request(pad, { headers: { authorization: `Bearer ${'t'.repeat(40)}` } });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { totaal: number; onderwerpen: { vraag: string }[] };
      expect(body.onderwerpen[0]!.vraag).toBe('Kan ik exporteren naar Excel voor [domein]?');
      expect(JSON.stringify(body)).not.toContain(org);
    } finally {
      delete process.env.QBICLE_HELPAGENT_TOKEN;
    }
  });
});
