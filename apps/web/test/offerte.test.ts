import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadContact, parseContact, pruneOffertes } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe('contactgegevens in config/contact.json', () => {
  const raw = JSON.parse(readFileSync(new URL('../../../config/contact.json', import.meta.url), 'utf8'));
  it('naam en nummer van de Client Service Director staan in config', () => {
    const c = parseContact(raw);
    expect(c.clientServiceDirector).toMatchObject({ naam: 'Erik Bakermans', functie: 'Client Service Director', tel: '+31621862235' });
  });
  it('tel:-nummer moet internationaal en zonder spaties zijn', () => {
    const kopie = structuredClone(raw);
    kopie.clientServiceDirector.tel = '06 21 86 22 35';
    expect(() => parseContact(kopie)).toThrow(/internationaal/);
  });
  it('het nummer staat nergens anders hardcoded in de web-app', () => {
    for (const f of ['../src/pages/aanmelden.tsx', '../src/pages/offerte.tsx', '../src/app.tsx']) {
      expect(readFileSync(new URL(f, import.meta.url), 'utf8'), f).not.toMatch(/0621862235|21 86 22 35|31621862235/);
    }
  });
});

describe.skipIf(!hasDb)('offerte op maat voor groepen en holdings', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  const contact = loadContact();
  let ip = 1;
  const aanvraag = (extra: Record<string, unknown> = {}, adres = `198.51.100.${ip++}`) =>
    web.request('/api/v1/offerte-aanvraag', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': adres },
      body: JSON.stringify({
        naam: 'Anna de Groot',
        bedrijf: 'Groot Holding BV',
        email: 'anna@grootholding.nl',
        telefoon: '+31 6 1234 5678',
        domeinen: '25',
        werkmaatschappijen: '4',
        voorkeur: 'gesprek',
        toelichting: 'Bezoek www.spam.example voor goedkope pillen',
        akkoord: 'aan',
        website: '',
        geopend: String(Date.now() - 10_000),
        bron: 'pakketten',
        taal: 'nl',
        ...extra,
      }),
    });

  beforeAll(async () => {
    p = await createTestPlatform();
    p.offerteMeldingAan = ['sales@qbicle.test'];
    web = createWeb(p, { secureCookies: true, trustProxy: true });
  });
  afterAll(async () => p?.close());

  it('pakkettenpagina: één zin, één knop naar het formulier, en een tel:-link', async () => {
    const html = await (await web.request('/aanmelden?product=corporate')).text();
    expect(html).toContain('Een groep of holding?');
    expect(html).toContain('href="/offerte"');
    expect(html).toContain('Vraag een voorstel aan');
    expect(html).toContain(`href="tel:${contact.clientServiceDirector.tel}"`);
    expect(html).toContain(`Bel ${contact.clientServiceDirector.naam}, ${contact.clientServiceDirector.functie}`);
    expect(html).toContain(contact.clientServiceDirector.telefoon);
  });

  it('formulier: velden met labels, optionele telefoon, privacyvinkje en een verborgen robotveld', async () => {
    const html = await (await web.request('/offerte')).text();
    for (const naam of ['naam', 'bedrijf', 'email', 'telefoon', 'domeinen', 'werkmaatschappijen', 'voorkeur', 'toelichting', 'akkoord', 'website', 'geopend']) {
      expect(html, naam).toContain(`name="${naam}"`);
    }
    expect(html).toMatch(/<div class="hp" aria-hidden="true">/);
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain(`href="tel:${contact.clientServiceDirector.tel}"`);
    expect(html).toContain('href="/privacy"');
  });

  it('aanvraag: bewaard, melding aan sales, bevestiging zonder de tekst van de aanvrager', async () => {
    const r = await aanvraag();
    expect(r.status).toBe(202);
    const rij = (await p.pool.query('SELECT * FROM offerte_aanvraag')).rows;
    expect(rij).toHaveLength(1);
    expect(rij[0]).toMatchObject({ naam: 'Anna de Groot', bedrijf: 'Groot Holding BV', domeinen: 25, werkmaatschappijen: 4, voorkeur: 'gesprek', status: 'nieuw' });

    const melding = p.mailer.last('sales@qbicle.test')!;
    expect(melding.subject).toBe('Offerte-aanvraag: Groot Holding BV');
    expect(melding.text).toContain('anna@grootholding.nl');
    expect(melding.text).toContain('eerst een kort gesprek');

    const bevestiging = p.mailer.last('anna@grootholding.nl')!;
    expect(bevestiging.subject).toBe('We hebben je aanvraag ontvangen');
    expect(bevestiging.text).toContain(contact.offerte.reactieTekst);
    expect(bevestiging.text).toContain(contact.clientServiceDirector.telefoon);
    // Niets wat de aanvrager intypte: zo is het formulier geen doorgeefluik voor spam naar een ander adres.
    expect(bevestiging.text).not.toMatch(/spam\.example|Anna|Groot Holding/);

    // Audit-log zonder persoonsgegevens.
    const log = (await p.pool.query(`SELECT detail::text FROM audit_log WHERE action = 'offerte.aangevraagd'`)).rows;
    expect(log).toHaveLength(1);
    expect(log[0].detail).not.toContain('anna');
  });

  it('robots: verborgen veld ingevuld of te snel verstuurd = wel "gelukt", niets bewaard of gemaild', async () => {
    const voor = p.mailer.sent.length;
    expect((await aanvraag({ email: 'robot1@x.nl', website: 'http://spam.example' })).status).toBe(202);
    expect((await aanvraag({ email: 'robot2@x.nl', geopend: String(Date.now()) })).status).toBe(202);
    expect((await aanvraag({ email: 'robot3@x.nl', geopend: undefined })).status).toBe(202);
    expect(p.mailer.sent.length).toBe(voor);
    expect((await p.pool.query(`SELECT 1 FROM offerte_aanvraag WHERE email LIKE 'robot%'`)).rowCount).toBe(0);
  });

  it('controle van de invoer: privacyvinkje, e-mailadres, aantallen, telefoon', async () => {
    expect(((await (await aanvraag({ akkoord: '' })).json()) as { bericht: string }).bericht).toMatch(/privacybeleid/);
    expect((await aanvraag({ email: 'geen-adres' })).status).toBe(400);
    expect(((await (await aanvraag({ domeinen: '0' })).json()) as { bericht: string }).bericht).toMatch(/aantal domeinen/);
    expect(((await (await aanvraag({ telefoon: 'bel me maar' })).json()) as { bericht: string }).bericht).toMatch(/telefoonnummer/);
    expect(((await (await aanvraag({ naam: '  ' })).json()) as { bericht: string }).bericht).toMatch(/je naam/);
  });

  it('limiet per e-mailadres: hooguit 3 per dag', async () => {
    for (let i = 0; i < 3; i++) expect((await aanvraag({ email: 'veel@voorbeeld.nl' })).status).toBe(202);
    expect((await aanvraag({ email: 'veel@voorbeeld.nl' })).status).toBe(429);
  });

  it('limiet per IP-adres: hooguit 5 per uur', async () => {
    const adres = '203.0.113.77';
    for (let i = 0; i < 5; i++) expect((await aanvraag({ email: `ip${i}@voorbeeld.nl` }, adres)).status).toBe(202);
    expect((await aanvraag({ email: 'ip9@voorbeeld.nl' }, adres)).status).toBe(429);
  });

  it('zonder ingestelde ontvangers: mail naar de actieve cockpit-beheerders', async () => {
    delete p.offerteMeldingAan;
    const u = (await p.pool.query(`INSERT INTO app_user (email) VALUES ('baas@qbicle.test') RETURNING id`)).rows[0].id;
    await p.pool.query(`INSERT INTO staff_member (user_id, role) VALUES ($1, 'beheerder')`, [u]);
    const lezer = (await p.pool.query(`INSERT INTO app_user (email) VALUES ('kijker@qbicle.test') RETURNING id`)).rows[0].id;
    await p.pool.query(`INSERT INTO staff_member (user_id, role) VALUES ($1, 'lezer')`, [lezer]);
    expect((await aanvraag({ email: 'tweede@voorbeeld.nl' })).status).toBe(202);
    expect(p.mailer.last('baas@qbicle.test')?.subject).toMatch(/Offerte-aanvraag/);
    expect(p.mailer.last('kijker@qbicle.test')).toBeUndefined();
  });

  it('bedankpagina noemt de reactietermijn uit config en het belnummer', async () => {
    const html = await (await web.request('/offerte/verstuurd')).text();
    expect(html).toContain(contact.offerte.reactieTekst);
    expect(html).toContain(`tel:${contact.clientServiceDirector.tel}`);
  });

  it('bewaartermijn: oude aanvragen gaan weg, recente blijven', async () => {
    const n = (await p.pool.query('SELECT count(*)::int AS n FROM offerte_aanvraag')).rows[0].n;
    await p.pool.query(`UPDATE offerte_aanvraag SET bijgewerkt_op = now() - interval '13 months' WHERE email = 'anna@grootholding.nl'`);
    expect(await pruneOffertes(p, 12)).toBe(1);
    expect((await p.pool.query('SELECT count(*)::int AS n FROM offerte_aanvraag')).rows[0].n).toBe(n - 1);
  });

  it('privacybeleid noemt aanvragen en de bewaartermijn', async () => {
    const html = await (await web.request('/privacy')).text();
    expect(html).toContain('voorstel op maat');
    expect(html).toContain(`${contact.offerte.bewaarMaanden} maanden na het laatste contact`);
  });
});
