import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('web-app', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  const json = (path: string, body: unknown, cookie?: string) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });

  it('pakketpagina met prijzen uit het prijzenbestand en een strikte CSP', async () => {
    const res = await web.request('/aanmelden');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Qbicle MKB');
    expect(html).toContain('Qbicle Business');
    // Qbicle Audit is een apart product: een gewone klant ziet het hier niet.
    expect(html).not.toContain('Qbicle Audit');
    expect(html).not.toContain('prod-audit');
    expect(await (await web.request('/aanmelden?product=audit')).text()).not.toContain('Qbicle Audit');
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html).not.toMatch(/fonts\.googleapis|style="/);
  });

  it('statische bestanden en lettertypen komen van onze eigen server', async () => {
    expect((await web.request('/static/app.css')).status).toBe(200);
    expect((await web.request('/static/inter.woff2')).headers.get('content-type')).toBe('font/woff2');
    expect((await web.request('/static/../package.json')).status).toBe(404);
  });

  it('de WordPress-plug-in is als zip te downloaden, met de map qbicle/ erin', async () => {
    const res = await web.request('/downloads/qbicle-wordpress.zip');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    const tekst = buf.toString('latin1');
    for (const f of ['qbicle/qbicle.php', 'qbicle/readme.txt', 'qbicle/uninstall.php']) expect(tekst).toContain(f);
    expect(tekst).toContain('Plugin Name:       Qbicle');
    expect(res.headers.get('content-disposition')).toMatch(/filename="qbicle-wordpress-\d+\.\d+\.\d+\.zip"/);
  });

  it('zonder inloggen naar de inlogpagina; onbekende pagina 404', async () => {
    expect((await web.request('/overzicht')).headers.get('location')).toBe('/inloggen');
    expect((await web.request('/bestaat-niet')).status).toBe(404);
  });

  it('hele route: registreren, inloggen, welkom, testbetaling, factuur', async () => {
    expect((await json('/api/v1/registratie', { email: 'web@test.nl', organisatie: 'Web BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' })).status).toBe(202);
    const token = extractToken(p.mailer.last('web@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token });
    const body = (await login.json()) as any;
    const org = body.registratie.organizationId as string;
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    const welkom = await web.request(`/o/${org}/welkom`, { headers: { cookie } });
    expect(await welkom.text()).toContain('Welkom bij Qbicle, Web BV');

    const pay = (await (await json(`/api/v1/organisaties/${org}/abonnement/betalen`, {}, cookie)).json()) as any;
    expect(pay.betaalpagina).toBe(`${ORIGIN}/betalen/test/${pay.betaling.id}`);
    expect((await web.request(`/betalen/test/${pay.betaling.id}`, { headers: { cookie } })).status).toBe(200);
    await json(`/api/v1/betalingen/${pay.betaling.id}/test-uitkomst`, { uitkomst: 'betaald' }, cookie);

    const done = await (await web.request(`/betaling/${pay.betaling.id}`, { headers: { cookie } })).text();
    expect(done).toContain('je betaling is gelukt');
    const abo = await (await web.request(`/o/${org}/abonnement`, { headers: { cookie } })).text();
    expect(abo).toMatch(/TEST-\d{4}-\d{6}/);
    // MKB per maand: geen knop voor factuur, wel uitleg dat het bij Corporate jaar kan.
    expect(abo).not.toContain('Liever op factuur betalen?');
    expect(abo).toContain('Betalen op factuur kan bij een jaarcontract van Qbicle Business');
    const factAanvraag = await json(`/api/v1/organisaties/${org}/betaalwijze/factuur-aanvragen`, { toelichting: 'Wij werken met inkoopordernummers' }, cookie);
    expect(factAanvraag.status).toBe(409);
    expect(await factAanvraag.text()).toContain("jaarcontract");

    // Aan de slag op het overzicht: één getal, de volgende stap open, en zelf af te vinken.
    const ov = await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text();
    expect(ov).toContain('Aan de slag');
    expect(ov).toMatch(/0 van \d stappen klaar/);
    expect(ov).toContain('Voeg je domein toe');
    expect(ov).not.toContain('Hier komt je overzicht');
    const stap = (key: string, status: string) =>
      web.request(`/api/v1/organisaties/${org}/startgids/${key}`, {
        method: 'PUT',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
        body: JSON.stringify({ status }),
      });
    expect((await stap('kantoor-koppelen', 'overgeslagen')).status).toBe(204);
    expect(await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text()).toMatch(/1 van \d stappen klaar/);
    expect((await stap('bestaat-niet', 'gedaan')).status).toBe(404);
    expect((await stap('kantoor-koppelen', 'iets')).status).toBe(400);
    expect((await stap('verborgen', 'overgeslagen')).status).toBe(204);
    expect(await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text()).not.toContain('stappen klaar');
    expect((await stap('verborgen', '')).status).toBe(204);

    // Account: gegevens, contactpersonen en gebruikers op één plek.
    const acc = await (await web.request(`/o/${org}/account`, { headers: { cookie } })).text();
    expect(acc).toContain('Bedrijfsgegevens');
    expect(acc).toContain('Contact bij een urgent lek');
    expect(acc).toContain('1 van 5 gebruikers');
    expect(acc).toContain('Vul nog in:');
    const put = await web.request(`/api/v1/organisaties/${org}/contactpersonen/security`, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ naam: 'Kees', email: 'kees@web.nl', telefoon: '' }),
    });
    expect(put.status, await put.clone().text()).toBe(200);
    expect(await (await web.request(`/o/${org}/account`, { headers: { cookie } })).text()).toContain('kees@web.nl');
    expect((await web.request('/uitnodiging')).status).toBe(200);

    // Pakket wijzigen: eerst een voorbeeld met kosten, opzeggen met uitleg.
    const wijz = await (await web.request(`/o/${org}/abonnement/wijzigen?pakket=business&interval=maand`, { headers: { cookie } })).text();
    expect(wijz).toContain('Controleer je wijziging');
    expect((await web.request(`/o/${org}/abonnement/wijzigen?pakket=bestaatniet&interval=maand`, { headers: { cookie } })).status).toBe(302);
    // Van jaar naar maand (Erik 2-12-2026): de datum staat in titel, kaart en knop.
    const was = (await p.pool.query(`SELECT billing_interval, current_period_end FROM subscription WHERE organization_id = $1 AND status = 'actief'`, [org])).rows[0];
    await p.pool.query(`UPDATE subscription SET billing_interval = 'jaar', current_period_end = '2027-12-10T23:00:00Z' WHERE organization_id = $1 AND status = 'actief'`, [org]);
    const naarMaand = await (await web.request(`/o/${org}/abonnement/wijzigen?pakket=mkb&interval=maand`, { headers: { cookie } })).text();
    expect(naarMaand).toContain('Overstappen naar maandbetaling per 11 december 2027');
    expect(naarMaand).toContain('Nu, tot en met 10 december 2027');
    expect(naarMaand).toContain('Plan overstap in op 11 december 2027');
    expect(await (await web.request(`/o/${org}/abonnement/wijzigen?pakket=start&interval=maand`, { headers: { cookie } })).text()).toContain('alleen als jaarabonnement');
    await p.pool.query(`UPDATE subscription SET billing_interval = $2, current_period_end = $3 WHERE organization_id = $1 AND status = 'actief'`, [org, was.billing_interval, was.current_period_end]);
    expect(await (await web.request(`/o/${org}/abonnement/opzeggen`, { headers: { cookie } })).text()).toContain('Wat er gebeurt');
    expect(abo).toContain('SEPA-machtiging');
    expect(abo).toContain('Je contract verlengt op');

    // Facturen: overzicht, csv en pdf.
    const fact = await (await web.request(`/o/${org}/facturen`, { headers: { cookie } })).text();
    expect(fact).toMatch(/TEST-\d{4}-\d{6}/);
    const invId = fact.match(/facturen\/([0-9a-f-]{36})\/pdf/)![1]!;
    const csv = await web.request(`/o/${org}/facturen/export.csv`, { headers: { cookie } });
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(await csv.text()).toContain('Factuurnummer;Omschrijving');
    const pdf = await web.request(`/o/${org}/facturen/${invId}/pdf`, { headers: { cookie } });
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await web.request(`/o/${org}/facturen/${invId}/pdf`)).status).toBe(302);
    expect((await web.request(`/o/${org}/account`)).status).toBe(302);

    // Een ander ziet niets van deze organisatie.
    expect((await web.request(`/o/${org}/abonnement`)).status).toBe(302);
  });

  it('registratie vraagt geen land of btw-nummer; de proef toont prijzen excl. btw zonder uitleg over verleggen', async () => {
    const html = await (await web.request('/aanmelden')).text();
    expect(html).not.toContain('name="btwNummer"');
    expect(html).not.toContain('name="land"');
    expect(html).not.toContain('verleg');
    expect(html).not.toContain('VIES');
    expect(html).toContain('Prijzen exclusief btw.');

    // Een oude client die nog land en btw-nummer meestuurt: die worden genegeerd, het account staat op Nederland.
    expect((await json('/api/v1/registratie', { email: 'proef@test.be', organisatie: 'Proef BV', pakket: 'mkb', interval: 'maand', land: 'BE', btwNummer: 'BE0123456789', akkoord: 'aan' })).status).toBe(202);
    const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('proef@test.be')!.text, 'qbl_')! });
    const org = ((await login.json()) as any).registratie.organizationId as string;
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const det = (await (await web.request(`/api/v1/organisaties/${org}/factuurgegevens`, { headers: { cookie } })).json()) as any;
    expect(det).toMatchObject({ land: 'NL', btwNummer: null });
    expect(p.vies.calls.some((c: any) => c.vatNumber === '0123456789')).toBe(false);

    const abo = await (await web.request(`/o/${org}/abonnement`, { headers: { cookie } })).text();
    expect(abo).toContain('excl. btw op');
    expect(abo).not.toContain('verleg');
    expect(abo).toContain(`href="/o/${org}/abonnement/afrekenen"`);
    const welkom = await (await web.request(`/o/${org}/welkom`, { headers: { cookie } })).text();
    expect(welkom).toContain(`href="/o/${org}/abonnement/afrekenen"`);

    // Afrekenstap: land staat standaard op Nederland, het bedrag met 21% btw staat er vóór het betalen.
    const afr = await (await web.request(`/o/${org}/abonnement/afrekenen`, { headers: { cookie } })).text();
    expect(afr).toContain('Controleer en betaal');
    expect(afr).toContain('<option value="NL" selected="">Nederland</option>');
    expect(afr).toContain('name="btwNummer"');
    expect(afr).toContain('21%: €');
    expect(afr).toContain('Akkoord, naar betalen');
    expect(afr).toContain('<dt>Periode</dt>');

    // Betaald jaar met incasso (zoals de screenshot van Erik, 2-12-2026): niet een jaar vooruit laten betalen.
    await p.pool.query(
      `INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method) VALUES ($1, $2, 'mdt_test_afr', 'sepa')`,
      [org, p.payments.name],
    );
    await p.pool.query(
      `UPDATE subscription SET status = 'actief', billing_interval = 'jaar', current_period_start = now() - interval '2 days', current_period_end = now() + interval '363 days' WHERE organization_id = $1`,
      [org],
    );
    const jaar = await (await web.request(`/o/${org}/abonnement/afrekenen`, { headers: { cookie } })).text();
    expect(jaar).toContain('Je hoeft nu niets te betalen');
    expect(jaar).toContain('automatisch af');
    expect(jaar).not.toContain('Akkoord, naar betalen');
    const aboJaar = await (await web.request(`/o/${org}/abonnement`, { headers: { cookie } })).text();
    expect(aboJaar).not.toContain('vooruitbetalen');
    expect(aboJaar).not.toContain('Volgende periode nu betalen');
  });

  it('btw verlegd: Belgisch bedrijf vult land en btw-nummer in bij afrekenen, ziet 0% en krijgt een factuur met "btw verlegd"', async () => {
    const reg = await json('/api/v1/registratie', { email: 'gent@test.be', organisatie: 'Gent BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' });
    expect(reg.status, await reg.clone().text()).toBe(202);
    const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('gent@test.be')!.text, 'qbl_')! });
    const org = ((await login.json()) as any).registratie.organizationId as string;
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    // Eerste keer afrekenen met land en btw-nummer: het tarief verandert, dus eerst terug naar de afrekenpagina.
    const eerst = await json(`/api/v1/organisaties/${org}/abonnement/afrekenen`, { land: 'BE', btwNummer: 'BE 0123.456.789' }, cookie);
    expect(eerst.status, await eerst.clone().text()).toBe(200);
    const eerstJson = (await eerst.json()) as any;
    expect(eerstJson).toMatchObject({ herberekend: true, betaalpagina: `/o/${org}/abonnement/afrekenen?herberekend=1` });
    expect(eerstJson.betaling).toBeUndefined();
    const afr = await (await web.request(`/o/${org}/abonnement/afrekenen?herberekend=1`, { headers: { cookie } })).text();
    expect(afr).toContain('Btw opnieuw berekend');
    expect(afr).toContain('Btw verlegd, 0%');
    expect(afr).toContain('<option value="BE" selected="">');
    expect(afr).toContain('value="BE0123456789"');

    const acc = await (await web.request(`/o/${org}/account`, { headers: { cookie } })).text();
    expect(acc).toContain('Btw verlegd');
    expect(acc).toContain('geldig volgens VIES');

    // Tweede keer, niets gewijzigd: door naar betalen.
    const payRes = await json(`/api/v1/organisaties/${org}/abonnement/afrekenen`, { land: 'BE', btwNummer: 'BE0123456789' }, cookie);
    expect(payRes.status).toBe(201);
    const pay = (await payRes.json()) as any;
    expect(pay.herberekend).toBe(false);
    expect(pay.betaling).toMatchObject({ vatCents: 0, vatCode: 'eu_verlegd' });
    expect(await (await web.request(`/betalen/test/${pay.betaling.id}`, { headers: { cookie } })).text()).toContain('btw verlegd (0%)');
    await json(`/api/v1/betalingen/${pay.betaling.id}/test-uitkomst`, { uitkomst: 'betaald' }, cookie);
    const fact = await (await web.request(`/o/${org}/facturen`, { headers: { cookie } })).text();
    const invId = fact.match(/facturen\/([0-9a-f-]{36})\/pdf/)![1]!;
    const inv = await (await web.request(`/o/${org}/facturen/${invId}`, { headers: { cookie } })).text();
    expect(inv).toContain('Btw verlegd (0%)');
    expect(inv).toContain('reverse charge');
    expect(inv).toContain('BE0123456789');
    expect(inv).toContain('Qbicle is een handelsnaam van Nexpitch BV');
    expect(inv).toContain('Maasdijk 3 · 6624 KN Heerewaarden · KvK 62097563 · Btw NL854647910B01');
    expect(inv).not.toContain('in te stellen');
    const pdf = Buffer.from(await (await web.request(`/o/${org}/facturen/${invId}/pdf`, { headers: { cookie } })).arrayBuffer()).toString('latin1');
    expect(pdf).toContain('reverse charge');

    // Ongeldig formaat geeft een duidelijke melding.
    const bad = await web.request(`/api/v1/organisaties/${org}/factuurgegevens`, {
      method: 'PUT',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ land: 'BE', btwNummer: 'NL123456789B01' }),
    });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('begint met BE');
  });

  it('WordPress-plug-in koppelen: code maken, wacht op installatie, gekoppeld, echte gegevens, ontkoppelen', async () => {
    process.env.QBICLE_DEMODATA = 'aan';
    try {
      expect((await json('/api/v1/registratie', { email: 'wpk@test.nl', organisatie: 'WPK BV', pakket: 'business', interval: 'jaar', akkoord: 'aan' })).status).toBe(202);
      const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('wpk@test.nl')!.text, 'qbl_')! });
      const org = ((await login.json()) as any).registratie.organizationId as string;
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
      const get = async (path: string) => (await web.request(path, { headers: { cookie } })).text();
      expect((await json(`/api/v1/organisaties/${org}/demodata`, {}, cookie)).status).toBe(201);
      const { rows } = await p.pool.query<{ id: string }>(
        `SELECT id FROM asset WHERE organization_id = $1 AND type = 'website' AND value LIKE '%www.voorbeeldbedrijf.example%'`,
        [org],
      );
      const pagina = `/o/${org}/assets/${rows[0]!.id}`;

      let html = await get(pagina);
      expect(html).toContain('Qbicle-plug-in voor WordPress');
      // Voorbeelddata: de zes controles, met een open AVG-verzoek als risico.
      expect(html).toContain('2 van de 6 in orde, 1 met voorrang.');
      expect(html).toContain('data-wp-controle="avg"');
      expect(html).toContain('WP File Manager staat uit');
      expect(html).toContain('data-wp-koppel="geen"');
      // Nog niet verbonden: "Verbind WordPress" staat bovenaan, direct onder de status en vóór de tabbladen.
      expect(html).toContain('Verbind WordPress voor een scherpere check');
      expect(html.indexOf('data-wp-koppel="geen"')).toBeGreaterThan(html.indexOf('asset-status'));
      expect(html.indexOf('data-wp-koppel="geen"')).toBeLessThan(html.indexOf('data-tabs'));
      expect(html).toMatch(/<button class="btn( secondary)?" type="submit"[^>]*>\s*Verbind WordPress\s*<\/button>/);
      expect(html).toContain('href="/downloads/qbicle-wordpress.zip"');
      expect(html).toContain('Stuur naar je webbouwer');
      expect(html).toContain('data-href-sjabloon="mailto:?subject=Verzoek%3A%20Qbicle-plug-in%20installeren%20op%20www.voorbeeldbedrijf.example');
      expect(html).not.toMatch(/style="/);
      // Persoonsgegevens (voorbeeld): per onderdeel een termijn, per formulier uitgesplitst, één knop naar de webbouwer.
      expect(html).toContain('Persoonsgegevens op je website');
      expect(html).toContain('Bewaartermijn per onderdeel');
      expect(html).toContain('name="aantal_formulier"');
      expect(html).toContain('name="bewaren_reactie" value="1" checked');
      expect(html).toContain('Sollicitatie');
      expect(html).toContain('name="form_elementor__7b21e04"');
      expect(html).toContain('wp_offertes_oud');
      expect(html).toContain('Opslaan en verzoek naar je webbouwer');
      expect(html).toContain('geen juridisch advies');
      const termijnen = (body: unknown) =>
        web.request(`/api/v1/organisaties/${org}/assets/${rows[0]!.id}/wordpress/bewaartermijnen`, {
          method: 'PUT',
          headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
          body: JSON.stringify(body),
        });
      expect((await termijnen({ aantal_formulier: '0', eenheid_formulier: 'maanden' })).status).toBe(400);
      const opgeslagen = (await (await termijnen({ aantal_formulier: '3', eenheid_formulier: 'jaar', form_elementor__7b21e04: '6', actie: 'webbouwer' })).json()) as any;
      expect(opgeslagen.termijnen).toMatchObject({ formulier: 36, 'form:elementor:7b21e04': 6 });
      expect(decodeURIComponent(opgeslagen.mailto)).toContain('Formulieren: verwijderen na 3 jaar');
      expect(decodeURIComponent(opgeslagen.mailto)).toContain('Sollicitatie (pagina Werken bij): 6 maanden');
      html = await get(pagina);
      expect(html).toContain('Je hebt deze termijn zelf ingesteld.');
      expect(html).toMatch(/name="aantal_formulier"[^>]*value="3"/);
      // Terug naar de termijn van de sectie.
      expect((await (await termijnen({ form_elementor__7b21e04: 'sectie' })).json() as any).termijnen['form:elementor:7b21e04']).toBeUndefined();

      const code = (await (await json(`/api/v1/organisaties/${org}/assets/${rows[0]!.id}/wordpress/koppelcode`, {}, cookie)).json()) as any;
      expect(code.code).toMatch(/^QB-[2-9A-Z]{5}-[2-9A-Z]{5}$/);
      html = await get(pagina);
      expect(html).toContain('data-wp-koppel="wacht"');
      expect(html).toContain('Wacht op installatie');

      // De plug-in koppelt zonder cookie of Origin, en stuurt daarna het overzicht.
      const plug = (path: string, body: unknown, sleutel?: string) =>
        web.request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(sleutel ? { authorization: `Bearer ${sleutel}` } : {}) },
          body: JSON.stringify(body),
        });
      const k = await plug('/api/v1/wp/koppelen', { code: code.code, site: 'https://www.voorbeeldbedrijf.example/', pluginVersie: '0.1.0' });
      expect(k.status).toBe(201);
      const { sleutel } = (await k.json()) as any;
      const inv = { wordpress: '6.8.3', php: '8.3.14', plugins: [{ slug: 'akismet', naam: 'Akismet Anti-spam', versie: '5.4', actief: true, update: '5.5' }], themas: [] };
      expect((await plug('/api/v1/wp/overzicht', inv, sleutel)).status).toBe(200);

      html = await get(pagina);
      expect(html).toContain('data-wp-koppel="gekoppeld"');
      // Gekoppeld: de status hoort in het tabblad WordPress, niet meer bovenaan.
      expect(html.indexOf('data-wp-koppel="gekoppeld"')).toBeGreaterThan(html.indexOf('data-tabs'));
      expect(html).not.toContain('Verbind WordPress voor een scherpere check');
      expect(html).toContain('plug-in 0.1.0');
      expect(html).toContain('Akismet Anti-spam');
      expect(html).not.toContain('Dit is voorbeelddata');
      // Oude plug-in zonder extra controles: eerlijk niet gecontroleerd.
      expect(html).toContain('Controles via de plug-in');
      expect(html).toContain('0 van de 6 in orde');
      // Nog geen persoonsgegevens van de plug-in: eerlijk "niet gecontroleerd", geen tabel.
      expect(html).not.toContain('data-persoonsgegevens');
      expect(html).toContain('De plug-in geeft nog niet door welke persoonsgegevens');

      const del = await web.request(`/api/v1/organisaties/${org}/assets/${rows[0]!.id}/wordpress`, {
        method: 'DELETE',
        headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
      });
      expect(del.status).toBeLessThan(300);
      html = await get(pagina);
      expect(html).toContain('data-wp-koppel="ingetrokken"');
      expect(html).not.toContain('Akismet Anti-spam');
      expect((await plug('/api/v1/wp/overzicht', inv, sleutel)).status).toBe(401);
      // Voorbeelddata weer weg: het voorbeelddomein mag maar bij één organisatie bevestigd zijn.
      await web.request(`/api/v1/organisaties/${org}/demodata`, { method: 'DELETE', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie } });
    } finally {
      delete process.env.QBICLE_DEMODATA;
    }
  });

  it('dashboard: lege staat, voorbeelddata, assets, detail per asset en domeinen', async () => {
    process.env.QBICLE_DEMODATA = 'aan';
    try {
      expect((await json('/api/v1/registratie', { email: 'dash@test.nl', organisatie: 'Dash BV', pakket: 'business', interval: 'jaar', akkoord: 'aan' })).status).toBe(202);
      const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('dash@test.nl')!.text, 'qbl_')! });
      const org = ((await login.json()) as any).registratie.organizationId as string;
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
      const get = (path: string) => web.request(path, { headers: { cookie } });

      let html = await (await get(`/o/${org}/overzicht`)).text();
      expect(html).toContain('Voeg je domein toe');
      expect(html).toContain('Vul met voorbeelddata');
      // Lege staat toont al alle onderdelen, ingeklapt, met wanneer de scan komt.
      expect(html).toContain('Alles in beeld');
      // Tegels per onderdeel; zonder scan is niets gecontroleerd en zegt niets "in orde".
      expect(html.match(/<article class="tile/g)?.length).toBe(9);
      expect(html).toContain('Niet gecontroleerd');
      expect(html).not.toContain('Geen problemen gevonden');
      expect(html).toContain('0 van de 7');
      expect(html).toContain('Nog niets vastgelegd');
      expect(html).toContain('Voeg een domein toe om te starten');

      expect((await json(`/api/v1/organisaties/${org}/demodata`, {}, cookie)).status).toBe(201);
      html = await (await get(`/o/${org}/overzicht`)).text();
      // Overzicht: totaalbeeld met kerncijfers, korte aandachtlijst (max. 5), verloop en vervaldatums.
      expect(html).toContain('Wat nu aandacht vraagt');
      expect(html).not.toContain('Direct aandacht');
      // De korte aandachtlijst linkt naar uitleg, maar heeft zelf geen uitlegknoppen (herinneringen bij Waarschuwingen mogen dat wel).
      expect(html.match(/<section class="card aandacht-kort".*?<\/section>/s)![0]).not.toContain('Zo los je het op');
      expect(html.match(/<ol class="kort-lijst">.*?<\/ol>/s)![0].match(/<li>/g)!.length).toBeLessThanOrEqual(5);
      expect(html).toContain('class="kerncijfers"');
      expect(html).toContain('Open acties');
      expect(html).toContain('Binnenkort verlopen');
      expect(html).toMatch(/Verloopt over \d+ dagen/);
      expect(html).toContain(`href="/o/${org}/acties"`);
      // Kerncijfers = de open acties per urgentie, samen het getal; elk blok klikt door naar Acties met hetzelfde filter (Erik 1-12).
      const kc = html.match(/<ul class="kerncijfers".*?<\/ul>/s)![0];
      expect(kc).toContain(`href="/o/${org}/acties?urgentie=crit"`);
      expect(kc).toContain(`href="/o/${org}/acties?urgentie=warn"`);
      expect(kc).toContain(`href="/o/${org}/acties?urgentie=info"`);
      expect(kc).toContain('href="#veranderd"');
      const perUrgentie = [...kc.matchAll(/<b>(\d+)<\/b>/g)].map((m) => Number(m[1]));
      const openActies = Number(html.match(/Je <a href="[^"]+">(\d+) open acties?<\/a>, samen goed voor de (\d+)/)![1]);
      expect(perUrgentie.slice(0, 3).reduce((x, y) => x + y, 0)).toBe(openActies);
      // De hoofdactie zegt wat hij met het getal doet.
      expect(html).toMatch(/Lost je dit op, dan daalt je urgentie van <b>\d+<\/b> naar <b>\d+<\/b>/);
      // Dekking: één klikbaar getal boven de tegels, dat doorklikt naar de lijst met dezelfde aantallen (Erik 30-11).
      const kc2 = html.match(/<a class="alles-dekking".*?<\/a>/s)![0];
      expect(kc2).toContain('onderdelen volledig gecontroleerd');
      expect(kc2).toContain(`href="/o/${org}/dekking"`);
      const getal = kc2.match(/<b[^>]*>(\d+)\/(\d+)<\/b>/)!;
      expect(getal[2]).toBe('7');
      // De lange uitleg-alinea is weg: de tegel zelf is gearceerd en de legenda zegt het in één regel.
      expect(html).not.toContain('Je beeld is nog niet compleet');
      expect(html).toContain('Gearceerd is nooit');
      // Tegels: de hele tegel opent het onderdeel; het aantal open acties opent Acties gefilterd op dat onderdeel.
      const tegelDom = html.match(/id="tegel-domeinen".*?<\/article>/s)![0];
      expect(tegelDom).toContain(`href="/o/${org}/assets?soort=domeinen"`);
      expect(tegelDom).toMatch(new RegExp(`class="tile-acties[^"]*" href="/o/${org}/acties\\?onderdeel=domeinen"`));
      expect(html).toMatch(/<article class="tile[^"]*dek-(deels|niet)/);
      const dekking = await (await get(`/o/${org}/dekking`)).text();
      expect(dekking).toContain(`${getal[1]} van de 7 onderdelen volledig gecontroleerd`);
      expect(dekking.match(/<article class="card dekking-kaart/g)?.length).toBe(7);
      expect(dekking.match(/dekking-kaart dk-volledig/g)?.length ?? 0).toBe(Number(getal[1]));
      expect(dekking).toContain('Wat ontbreekt:');
      expect(dekking).toContain('Koppel Microsoft 365');
      expect(dekking).toContain('tellen niet mee');
      expect(dekking).not.toMatch(/style="/);
      // Alle acties met uitleg staan op een eigen pagina.
      const acties = await (await get(`/o/${org}/acties`)).text();
      // De pagina Acties is de checklist: afvinken, voortgang en per actie de uitleg.
      expect(acties).toContain('Checklist');
      expect(acties).toContain('acties gedaan');
      expect(acties).toContain('Zo los je het op');
      // Ingedeeld in groepen met teller, en te wisselen naar "per wie het oplost".
      expect(acties).toContain('Per onderdeel');
      expect(acties).toContain('class="groep-teller"');
      const perWie = await (await get(`/o/${org}/acties?indeling=wie`)).text();
      expect(perWie).toContain(`href="/o/${org}/acties?indeling=wie" aria-selected="true"`);
      const perTegel = await (await get(`/o/${org}/acties?onderdeel=websites&urgentie=onzin`)).text();
      expect(perTegel).toMatch(/\d+ acties? bij Websites en certificaten\./);
      expect(perTegel).toContain('Filter wissen');
      expect(acties).not.toMatch(/style="/);
      // Logboek: nieuwste eerst, per dag, tijden met seconden, filter, zoeken en CSV.
      expect(acties).toContain(`href="/o/${org}/logboek"`);
      const logboek = await (await get(`/o/${org}/logboek`)).text();
      expect(logboek).toContain('Nieuwste eerst');
      expect(logboek).toMatch(/<time class="log-tijd"[^>]*>\d{2}:\d{2}:\d{2}<\/time>/);
      expect(logboek).toContain('name="zoek"');
      for (const veld of ['wie', 'soort', 'periode', 'volgorde']) expect(logboek).toContain(`<select name="${veld}"`);
      expect(logboek).toContain('<option value="partner">IT-partner</option>');
      expect(logboek).toMatch(/<b>\d+<\/b> gebeurtenis/);
      expect(logboek).toContain(`href="/o/${org}/logboek/export.csv"`);
      // Met filter: teller "x van y", Filter wissen, en de export neemt het filter mee.
      const gefilterd = await (await get(`/o/${org}/logboek?soort=gevonden&wie=qbicle&periode=30`)).text();
      expect(gefilterd).toMatch(/<b>\d+<\/b> van \d+ gebeurtenis/);
      expect(gefilterd).toContain('Filter wissen');
      expect(gefilterd).toContain(`href="/o/${org}/logboek/export.csv?wie=qbicle&amp;soort=gevonden&amp;periode=30"`);
      expect(gefilterd).toContain('<option value="gevonden" selected="">');
      const csv = await get(`/o/${org}/logboek/export.csv`);
      expect(csv.headers.get('content-type')).toContain('text/csv');
      expect(await csv.text()).toContain('Tijdstip;Eerste keer;Aantal;Soort;Wie;Rol;Wat');
      const csvFilter = await (await get(`/o/${org}/logboek/export.csv?wie=partner`)).text();
      expect(csvFilter).not.toContain(';Medewerker;');
      expect(html).toContain('id="tegel-koppelingen"');
      // Ring: één meter met één betekenis (urgentie); de dekking per onderdeel staat op de tegels.
      const ring = html.match(/<div class="ring">.*?<\/svg>/s)![0];
      expect(ring.match(/class="ring-meter/g)?.length).toBe(1);
      expect(ring).toMatch(/aria-label="Urgentie \d+ van 100: [^"]+Hoe hoger, hoe eerder je iets moet doen\."/);
      expect(ring).not.toContain('ring-boog');
      // Mail via Microsoft 365, alleen DNS bekeken: gedeeltelijk, met de juiste koppeling als knop.
      const mail = html.match(/id="tegel-mail".*?<\/article>/s)![0];
      expect(mail).toContain('Gedeeltelijk');
      expect(mail).toContain('Koppel Microsoft 365');
      const soort = await (await get(`/o/${org}/assets?soort=servers`)).text();
      expect(soort).toContain('Wat we gecontroleerd hebben');
      expect(html).toContain('Verloop');
      // Verloop: kopzin, staafjes per urgentie, weekregel en teller met echte opgeloste punten.
      const verloop = html.match(/id="verloop".*?<\/section>/s)![0];
      expect(verloop).toMatch(/Sinds \d+ \w+ (is 1 punt|zijn \d+ punten) opgelost\./);
      expect(verloop).toContain('class="vl-staaf');
      expect(verloop).toContain('data-weekregel');
      // Voorbeelddata heeft geen afgevinkte acties: dus geen claim "met Qbicle".
      expect(verloop).toMatch(/punten? opgelost/);
      expect(verloop).not.toContain('met Qbicle');
      expect(verloop).toContain('niet volledige controle die week');
      expect(verloop).toContain('Geen controle in deze week');
      expect(verloop).not.toMatch(/sneller dan|in orde/i);
      expect(html).toContain('Netwerkapparatuur');
      expect(html).not.toMatch(/style="/);

      const assets = await (await get(`/o/${org}/assets?soort=netwerk`)).text();
      expect(assets).toContain('KPN Box 12');
      expect(assets).not.toContain('Synology');
      const vpn = assets.match(/href="(\/o\/[^"]+\/assets\/[0-9a-f-]{36})"/);
      expect(vpn).toBeTruthy();
      const detail = await get(vpn![1]!);
      expect(detail.status).toBe(200);
      // Assetpagina: één status bovenaan (getal, zin, knop), onderdelen als tabbladen; details pas na een klik.
      const dt = await detail.text();
      expect(dt).toContain('class="card asset-status"');
      expect(dt).toContain('Belangrijkst nu:');
      expect(dt).toMatch(/role="tab"[^>]*aria-selected="true"/);
      expect(dt).toContain('id="paneel-gegevens"');
      expect((await get(`${vpn![1]!}?tab=gegevens`)).status).toBe(200);
      expect(await (await get(`${vpn![1]!}?tab=gegevens`)).text()).toMatch(/id="tab-gegevens"[^>]*aria-selected="true"/);

      // Toegankelijkheid: eigen tabblad bij websites, eerlijk "niet gecontroleerd" bij een app-pagina.
      const sites = await (await get(`/o/${org}/assets?soort=websites`)).text();
      const siteLinks = [...sites.matchAll(/href="(\/o\/[^"]+\/assets\/[0-9a-f-]{36})"/g)].map((m) => m[1]!);
      const paginas = await Promise.all([...new Set(siteLinks)].map(async (l) => (await get(`${l}?tab=toegankelijkheid`)).text()));
      const a11y = paginas.map((t) => t.match(/<section class="card stack" aria-labelledby="a11y-kop".*?<\/section>/s)?.[0] ?? '');
      expect(a11y.filter(Boolean).length).toBeGreaterThanOrEqual(3);
      expect(paginas.every((t) => !t.includes('id="paneel-toegankelijkheid"') || /id="tab-toegankelijkheid"[^>]*aria-selected="true"/.test(t))).toBe(true);
      const metPunten = a11y.find((x) => x.includes('Stuur de punten naar je webbouwer'))!;
      expect(metPunten).toContain('Beschrijving bij afbeeldingen');
      // Contrast gemeten: kleurpaar met voorgestelde kleur, als SVG-staal (geen inline style).
      expect(metPunten).toContain('Contrast van tekst');
      expect(metPunten).toMatch(/Gebruik <code>#[0-9a-f]{6}<\/code>/);
      expect(metPunten).toContain('class="a11y-staal"');
      expect(metPunten).toContain('geen juridisch advies');
      expect(metPunten).toContain('Telt niet mee in je urgentiescore');
      expect(metPunten).toMatch(/href="mailto:\?subject=Toegankelijkheid/);
      expect(a11y.some((x) => x.includes('pas in de browser opgebouwd'))).toBe(true);
      expect(a11y.join('')).not.toMatch(/style="/);
      // Per pagina (2-12-2026): bovenaan welke pagina's, per punt waar en hoe je het oplost, en een rapport + pdf.
      const a11yWww = a11y.find((x) => x.includes('/contact'))!;
      expect(a11yWww).toContain('Gecontroleerd: 4 pagina&#39;s');
      expect(a11yWww).toContain('https://www.voorbeeldbedrijf.example/privacy');
      expect(a11yWww).toContain('niet gecontroleerd: De website gaf foutcode 500');
      expect(a11yWww).toContain('<b>Waar:</b>');
      expect(a11yWww).toContain('Zo los je het op');
      expect(a11yWww).toContain('Offerteformulier');
      const rapportHref = a11yWww.match(/href="(\/o\/[^"]+\/toegankelijkheid)" data-a11y-rapport/)![1]!;
      const rapport = await get(rapportHref);
      expect(rapport.status).toBe(200);
      const rt = await rapport.text();
      for (const t of ['Wat we controleerden', 'Bevindingen per pagina', 'Voor de hele website', 'Per WCAG-criterium', 'Niet-tekstuele content', 'Wat we niet controleerden', 'Tekst voor je webbouwer', 'Gemeten op ']) expect(rt).toContain(t);
      expect(rt).toContain('https://www.voorbeeldbedrijf.example/contact');
      expect(rt).not.toMatch(/style="/);
      const pdf = await get(`${rapportHref}.pdf`);
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      expect(pdf.headers.get('content-disposition')).toMatch(/Qbicle-toegankelijkheid-www\.voorbeeldbedrijf\.example-\d{4}-\d{2}-\d{2}\.pdf/);
      expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
      // Een ander bedrijf komt er niet bij.
      expect((await web.request(rapportHref)).status).toBe(302);

      // Vindbaarheid: eigen tabblad (voorbeelddata), één zin per punt, eerlijk wat we niet controleren.
      const vbPaginas = await Promise.all([...new Set(siteLinks)].map(async (l) => (await get(`${l}?tab=vindbaarheid`)).text()));
      const vb = vbPaginas.map((t) => t.match(/<section class="card stack" aria-labelledby="vb-kop".*?<\/section>/s)?.[0] ?? '');
      expect(vb.filter(Boolean).length).toBe(3);
      const shop = vb.find((x) => x.includes('Stuur naar je webbouwer of marketingpartij'))!;
      expect(shop).toContain('vraagt Google en Bing om de website niet te lezen');
      expect(shop).toContain('om haar niet in zoekresultaten te tonen');
      expect(shop).toContain('test.webbouwer-voorbeeld.example');
      expect(shop).toMatch(/href="mailto:\?subject=Vindbaarheid/);
      expect(shop).toContain('Wat we niet controleren: je plek in Google');
      const www = vb.find((x) => x.includes('AI-training') && x.includes('OpenAI'))!;
      expect(www).toContain('dat zoekmachines tegenhoudt');
      // Via de WordPress-plug-in: echt bezoek van Google, gecontroleerd op afzender.
      expect(www).toMatch(/Google las www\.voorbeeldbedrijf\.example voor het laatst op \d+ \w+\./);
      expect(www).not.toContain('Stuur naar je webbouwer of marketingpartij');
      expect(vb.join('')).not.toMatch(/style="/);
      // Partnersoort: heeft de klant een partner voor webbouw of marketing, dan gaat de knop naar die partner.
      const partner = (await p.pool.query<{ id: string }>(`INSERT INTO organization (name, kind, partner_soorten) VALUES ('Webbureau Zon', 'it-partner', '{webbouw,marketing}') RETURNING id`)).rows[0]!.id;
      const pu = (await p.pool.query<{ id: string }>(`INSERT INTO app_user (email) VALUES ('info@webbureau-zon.example') RETURNING id`)).rows[0]!.id;
      await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [partner, pu]);
      await p.pool.query(`INSERT INTO partner_access (partner_org_id, client_org_id, access) VALUES ($1, $2, 'lezer')`, [partner, org]);
      const shopLink = [...new Set(siteLinks)][vb.indexOf(shop)]!;
      const metPartner = (await (await get(`${shopLink}?tab=vindbaarheid`)).text()).match(/<section class="card stack" aria-labelledby="vb-kop".*?<\/section>/s)![0];
      expect(metPartner).toContain('Stuur naar Webbureau Zon');
      expect(metPartner).toContain('href="mailto:info%40webbureau-zon.example?subject=Vindbaarheid');
      expect(metPartner).toContain('Webbureau Zon helpt je ook met vindbaarheid.');
      await p.pool.query(`DELETE FROM partner_access WHERE partner_org_id = $1`, [partner]);

      // Kop van het overzicht: één zin met één link, geen lijst met domeinnamen of "en 1 meer".
      const kop = html.match(/<p class="kop-domeinen">.*?<\/p>/s)![0];
      expect(kop).toMatch(/domein(en)? (vraagt|vragen) aandacht|in orde|nog niet gecontroleerd/);
      expect(kop).toContain(`href="/o/${org}/assets?onderdeel=domeinen"`);
      expect(kop).not.toContain('voorbeeldbedrijf.example');
      expect(html).not.toMatch(/en \d+ meer<\/p>/);
      // Voorbeelddata staat tussen eigen gegevens: bovenaan gezegd, met één knop om weg te halen.
      expect(html).toContain('Je ziet voorbeelddata.');
      expect(html).toContain('Voorbeelddata weghalen');
      // De hoofdactie zegt waarom hij bovenaan staat en wat elk onderdeel is.
      expect(html).toMatch(/Dit verlaagt je urgentie het meest|Belangrijkste actie, 1 van \d+|Je enige actie/);
      expect(html).toMatch(/Staat bovenaan van je \d+ acties|Dit is je enige open actie/);
      expect(html).toMatch(/Hoe hoger, hoe eerder je iets moet doen\. Dit getal komt uit je \d+ open acties\./);
      // Voorbeelddata heeft geen urgente actie: dan geen "Direct oppakken" bij het getal.
      expect(html).not.toMatch(/class="stand-band"[^]*?Direct oppakken[^]*?class="ring-uitleg"/);
      const domHtml = await (await get(`/o/${org}/assets?onderdeel=domeinen`)).text();
      expect(domHtml).toContain('voorbeeldbedrijf.example');
      // Domeinen staan onder Assets (2-12-2026): geen los menu-item, beheer in Assets › Domeinen.
      expect(html).not.toMatch(/<nav aria-label="Hoofdmenu">[^]*?>Domeinen<\/a>[^]*?<\/nav>/);
      expect(domHtml).toContain('aria-current="page">Assets</a>');
      expect(domHtml).toContain('id="domein-toevoegen"');
      expect(domHtml).toContain(`href="/o/${org}/assets?onderdeel=domeinen#domein-toevoegen"`);
      expect(domHtml).toContain('class="card stack assetlijst"');
      // Oude adres blijft werken en neemt de meldingen mee.
      const oud = await get(`/o/${org}/domeinen?toegevoegd=1&bestaat=0`);
      expect(oud.status).toBe(301);
      expect(oud.headers.get('location')).toBe(`/o/${org}/assets?onderdeel=domeinen&toegevoegd=1&bestaat=0`);
      await json(`/api/v1/organisaties/${org}/domeinen/lijst`, { domeinen: 'kopieer-test.nl' }, cookie);
      const dom = await (await get(`/o/${org}/assets?onderdeel=domeinen`)).text();
      expect(dom).toContain('data-kopieer="_qbicle-verificatie.kopieer-test.nl"');
      expect(dom).toContain('data-kopieer="_qbicle-verificatie"');
      expect(dom).toMatch(/data-kopieer="qbicle-verificatie=[0-9a-f]{32}"/);
      // Een nog niet bevestigd domein staat in de lijst met "Nog bevestigen", ook in Alles.
      const wacht = dom.match(/<table class="table domein-tabel wachtende-domeinen".*?<\/table>/s)![0];
      expect(wacht).toContain('kopieer-test.nl');
      expect(wacht).toContain('Nog bevestigen');
      expect(wacht).toContain(`href="/o/${org}/assets?onderdeel=domeinen#domein-kopieer-test.nl"`);
      expect(await (await get(`/o/${org}/assets`)).text()).toContain('Domeinen die nog wachten');
      expect((await get(`/o/${org}/assets/00000000-0000-0000-0000-000000000000`)).status).toBe(404);

      // Domein beheren: waarschuwing met gevolgen, verwijderen alleen met de naam ingetypt.
      const demoId = dom.match(/voorbeeldbedrijf\.example<\/h2>.*?\/domeinen\/([0-9a-f-]{36})\/beheren/s)![1]!;
      const beheer = await (await get(`/o/${org}/domeinen/${demoId}/beheren`)).text();
      expect(beheer).toContain('dit kun je niet ongedaan maken');
      expect(beheer).toMatch(/assets gaan naar het archief/);
      expect(beheer).toContain('data-method="DELETE"');
      expect(beheer).toContain('data-typ-bevestig="voorbeeldbedrijf.example"');
      expect(beheer).not.toMatch(/style="/);
      const del = (bevestiging: string) =>
        web.request(`/api/v1/organisaties/${org}/domeinen/${demoId}`, {
          method: 'DELETE',
          headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
          body: JSON.stringify({ bevestiging }),
        });
      expect((await del('verkeerd.nl')).status).toBe(400);
      expect((await del('voorbeeldbedrijf.example')).status).toBe(200);
      const na = await (await get(`/o/${org}/overzicht`)).text();
      expect(na).toContain('Domein voorbeeldbedrijf.example verwijderd');
      expect(na).not.toContain('>www.voorbeeldbedrijf.example<');
    } finally {
      delete process.env.QBICLE_DEMODATA;
    }
  });
});
