import { describe, expect, it } from 'vitest';
import {
  bouwWeekmail,
  datalekAan,
  datalekBronFromEnv,
  datalekLancering,
  datalekStand,
  datalekTestdomeinen,
  gegevensInGewoneTaal,
  HibpBron,
  isEersteMaandag,
  isWeekmailMoment,
  kiesEenDing,
  maandagVan,
  verbergAdres,
  vertaalHibp,
  type DashboardAction,
  type DingInput,
} from '../src/index.ts';

const actie = (key: string, level: DashboardAction['level'], weight: number, extra: Partial<DashboardAction> = {}): DashboardAction => ({
  key,
  title: `Titel ${key}`,
  why: `Waarom ${key}. Tweede zin die niet in de mail hoeft.`,
  forWho: 'it-partner',
  weight,
  level,
  findingCount: 1,
  assets: [{ id: 'a1', label: 'voorbeeld.nl' }],
  ...extra,
});

const input = (d: Partial<DingInput['dashboard']> = {}, rest: Partial<DingInput> = {}): DingInput => ({
  organisatieId: 'o1',
  organisatie: 'Bakkerij Jan',
  dashboard: {
    hasData: true,
    urgency: 40,
    urgencyBefore: 55,
    level: 'warn',
    actions: [],
    domains: { total: 1, verified: 1, namen: ['bakkerij-jan.nl'], onbevestigd: [] },
    lastScanAt: new Date('2026-11-30T10:00:00Z'),
    ...d,
  },
  alOpgepakt: new Set(),
  ...rest,
});

describe('weekmail: het moment', () => {
  it('maandag na 07:00 Nederlandse tijd, in winter- en zomertijd', () => {
    // Winter (CET, UTC+1): 06:30 UTC = 07:30 NL.
    expect(isWeekmailMoment(new Date('2026-12-07T06:30:00Z'))).toBe(true);
    expect(isWeekmailMoment(new Date('2026-12-07T05:30:00Z'))).toBe(false);
    // Zomer (CEST, UTC+2): 05:30 UTC = 07:30 NL.
    expect(isWeekmailMoment(new Date('2027-06-07T05:30:00Z'))).toBe(true);
    // Dinsdag niet; zondag 23:30 UTC is in NL al maandag 00:30, maar nog vóór 07:00.
    expect(isWeekmailMoment(new Date('2026-12-08T09:00:00Z'))).toBe(false);
    expect(isWeekmailMoment(new Date('2026-12-06T23:30:00Z'))).toBe(false);
  });

  it('de week is de maandag in Nederland', () => {
    expect(maandagVan(new Date('2026-12-07T06:30:00Z'))).toBe('2026-12-07');
    expect(maandagVan(new Date('2026-12-13T22:30:00Z'))).toBe('2026-12-07'); // zondag 23:30 NL
    expect(maandagVan(new Date('2026-12-13T23:30:00Z'))).toBe('2026-12-14'); // al maandag in NL
    expect(maandagVan(new Date('2027-01-01T12:00:00Z'))).toBe('2026-12-28');
  });

  it('eerste maandag van de maand', () => {
    expect(isEersteMaandag(new Date('2026-12-07T08:00:00Z'))).toBe(true);
    expect(isEersteMaandag(new Date('2026-12-14T08:00:00Z'))).toBe(false);
  });
});

describe('weekmail: het ene ding kiezen', () => {
  it('de zwaarste open actie, met de knop naar de uitleg', () => {
    const d = kiesEenDing(input({ actions: [actie('dmarc', 'warn', 12), actie('spf', 'warn', 6)] }));
    expect(d).toMatchObject({ soort: 'actie', actie: 'dmarc', zin: 'Titel dmarc', voorWie: 'Voor je IT-partner', urgentie: 40, urgentieVorige: 55 });
    expect(d.waarom).toBe('Waarom dmarc.');
    expect(d.knop.pad).toBe('/o/o1/assets/a1?uitleg=dmarc#uitleg');
  });

  it('afgevinkt of uitgesteld telt niet, ter info ook niet', () => {
    const d = kiesEenDing(input({ actions: [actie('dmarc', 'warn', 12), actie('hsts', 'info', 2), actie('spf', 'warn', 6)] }, { alOpgepakt: new Set(['dmarc']) }));
    expect(d.actie).toBe('spf');
  });

  it('een nieuw datalek gaat voor een gewone actie, maar niet voor een zware', () => {
    const datalek = { adressen: 2, inlog: true };
    expect(kiesEenDing(input({ actions: [actie('dmarc', 'warn', 12)] }, { datalek })).soort).toBe('datalek');
    expect(kiesEenDing(input({ actions: [actie('cert-vernieuwen', 'crit', 30)] }, { datalek })).soort).toBe('actie');
    const d = kiesEenDing(input({}, { datalek }));
    expect(d.zin).toBe('2 zakelijke mailadressen staan in een nieuw bekend datalek met wachtwoorden: laat die wachtwoorden wijzigen.');
    expect(d.knop.pad).toBe('/o/o1/datalekken');
    // Nooit een adres of wachtwoord in de mail zelf.
    expect(JSON.stringify(d)).not.toMatch(/@/);
  });

  it('niet gecontroleerd is nooit in orde', () => {
    const onbevestigd = kiesEenDing(input({ domains: { total: 1, verified: 0, namen: ['bakkerij-jan.nl'], onbevestigd: ['bakkerij-jan.nl'] }, lastScanAt: null }));
    expect(onbevestigd).toMatchObject({ soort: 'bevestigen', urgentie: null });
    expect(onbevestigd.zin).toContain('bakkerij-jan.nl');
    expect(kiesEenDing(input({ domains: { total: 0, verified: 0, namen: [], onbevestigd: [] }, lastScanAt: null })).soort).toBe('domein-toevoegen');
    expect(kiesEenDing(input({ lastScanAt: null })).soort).toBe('eerste-scan');
    expect(kiesEenDing(input()).soort).toBe('in-orde');
  });
});

describe('weekmail: de mail zelf', () => {
  const o = { appOrigin: 'https://app.qbicle.nl', afmeldUrl: 'https://app.qbicle.nl/weekmail/afmelden/qbw_x' };

  it('één getal, één zin, één knop, en afmelden', () => {
    const m = bouwWeekmail(kiesEenDing(input({ actions: [actie('dmarc', 'warn', 12)] })), o);
    expect(m.subject).toBe('Maandag één ding: Titel dmarc');
    expect(m.text).toContain('Qbicle · Maandag één ding · Bakkerij Jan\n\nHallo,\n\n40 / 100 urgentie, was 55: beter\n\nTitel dmarc');
    expect(m.text).toContain('https://app.qbicle.nl/o/o1/assets/a1?uitleg=dmarc#uitleg');
    expect(m.text).toContain('Afmelden: https://app.qbicle.nl/weekmail/afmelden/qbw_x');
    expect(m.html.match(/<a /g)).toHaveLength(2); // de knop en afmelden
    // Alleen het woordmerk, op een vast adres zonder parameters: geen tracking.
    expect(m.html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining('src="https://app.qbicle.nl/static/woordmerk-mail.png"')]);
  });

  it('zonder controle geen getal (0 zou "in orde" lijken)', () => {
    const m = bouwWeekmail(kiesEenDing(input({ lastScanAt: null, domains: { total: 1, verified: 0, namen: ['a.nl'], onbevestigd: ['a.nl'] } })), o);
    expect(m.text).toContain('[Nog niet gecontroleerd]');
    expect(m.html).not.toContain('/ 100');
  });

  it('andere organisaties krijgen één regel, en namen worden ge-escaped', () => {
    const m = bouwWeekmail(kiesEenDing(input({ actions: [actie('dmarc', 'warn', 12)] }, { organisatie: 'Jan & <Zn>' })), { ...o, elders: 2 });
    expect(m.text).toContain('Bij 2 andere organisaties staat ook iets klaar.');
    expect(m.html).toContain('Jan &amp; &lt;Zn&gt;');
    expect(m.html).not.toContain('<Zn>');
  });

  it('adres half verborgen op de afmeldpagina', () => {
    expect(verbergAdres('jan@bakkerij-jan.nl')).toBe('j***@bakkerij-jan.nl');
  });
});

describe('datalekcheck: bron', () => {
  const catalogus = new Map([
    ['Webwinkel', { Name: 'Webwinkel', Title: 'Webwinkel', BreachDate: '2025-03-14', DataClasses: ['Email addresses', 'Passwords', 'Names'] }],
    ['Dating', { Name: 'Dating', Title: 'Datingsite', BreachDate: '2024-01-01', DataClasses: ['Email addresses'], IsSensitive: true }],
    ['Spam', { Name: 'Spam', Title: 'Spamlijst', DataClasses: ['Email addresses'], IsSpamList: true }],
  ]);

  it('gevoelige lekken, spamlijsten en onbekende lekken vallen weg; wachtwoorden eerst', () => {
    const t = vertaalHibp({ Info: ['Webwinkel', 'Dating', 'Spam', 'Onbekend'], 'x@y': ['Webwinkel'] }, catalogus);
    expect(t).toEqual([{ alias: 'info', lek: 'Webwinkel', titel: 'Webwinkel', datum: '2025-03-14', gegevens: ['wachtwoorden', 'e-mailadres', 'namen'] }]);
    expect(gegevensInGewoneTaal(['Vehicle details', 'Passwords'])).toEqual(['wachtwoorden', 'overige gegevens']);
  });

  it('HIBP: 404 is geen lek, 403 is niet toegestaan, de sleutel lekt nergens', async () => {
    const calls: string[] = [];
    const nep = (status: number, body: unknown) =>
      (async (url: string | URL | Request) => {
        calls.push(String(url));
        if (String(url).endsWith('/breaches')) return new Response(JSON.stringify([...catalogus.values()]), { status: 200 });
        return new Response(body === null ? null : JSON.stringify(body), { status });
      }) as typeof fetch;
    expect(await new HibpBron({ apiKey: 'geheim123', fetch: nep(404, null) }).zoekDomein('a.nl')).toEqual({ status: 'ok', treffers: [] });
    const verboden = await new HibpBron({ apiKey: 'geheim123', fetch: nep(403, null) }).zoekDomein('a.nl');
    expect(verboden.status).toBe('niet_toegestaan');
    expect(JSON.stringify(verboden)).not.toContain('geheim123');
    const ok = await new HibpBron({ apiKey: 'geheim123', fetch: nep(200, { info: ['Webwinkel'] }) }).zoekDomein('a.nl');
    expect(ok).toMatchObject({ status: 'ok', treffers: [{ alias: 'info', lek: 'Webwinkel' }] });
    expect(calls).toContain('https://haveibeenpwned.com/api/v3/breacheddomain/a.nl');
    expect(JSON.stringify(new HibpBron({ apiKey: 'geheim123' }))).not.toContain('geheim123');
  });

  it('vlag: uit, test of aan; drie stappen tot livegang', () => {
    expect(datalekStand({})).toBe('uit');
    expect(datalekStand({ QBICLE_DATALEK: 'test' })).toBe('test');
    expect(datalekStand({ QBICLE_DATALEK: 'AAN' })).toBe('aan');
    expect(datalekAan({ QBICLE_DATALEK: 'test' })).toBe(false); // geen menu-item voor klanten in testmodus
    expect(datalekTestdomeinen({ QBICLE_DATALEK_TESTDOMEINEN: ' Nexpitch.nl, ,qbicle.nl' })).toEqual(['nexpitch.nl', 'qbicle.nl']);
    const l = datalekLancering({ QBICLE_DATALEK: 'test' });
    expect(l.stappen.map((x) => x.klaar)).toEqual([false, false, false]);
    expect(datalekLancering({ QBICLE_DATALEK: 'aan', QBICLE_HIBP_API_KEY: 'x', QBICLE_DATALEK_JURIST: 'akkoord' }).stappen.every((x) => x.klaar)).toBe(true);
  });

  it('nagemaakte HIBP loopt door dezelfde code als de echte', async () => {
    const b = datalekBronFromEnv({ QBICLE_DATALEK: 'test', QBICLE_DATALEK_BRON: 'nep-hibp' })!;
    expect(b.vermelding.tekst).toContain('nagemaakte');
    const r = await b.zoekDomein('nexpitch.nl');
    expect(r.status).toBe('ok');
    // Datingsite (gevoelig) en spamlijst vallen weg: jan@ verschijnt niet.
    expect(r.status === 'ok' && [...new Set(r.treffers.map((t) => t.alias))].sort()).toEqual(['boekhouding', 'info']);
    expect(await b.zoekDomein('geen-lekken.nl')).toEqual({ status: 'ok', treffers: [] });
    expect((await b.zoekDomein('niet-geverifieerd.nl')).status).toBe('niet_toegestaan');
    expect(() => datalekBronFromEnv({ QBICLE_DATALEK: 'test', QBICLE_DATALEK_BRON: 'nep-hibp', NODE_ENV: 'production' })).toThrow();
  });

  it('vlag standaard uit; testbron niet in productie', () => {
    expect(datalekBronFromEnv({})).toBeNull();
    expect(datalekBronFromEnv({ QBICLE_DATALEK: 'aan' })).toBeNull(); // geen sleutel: geen bron
    expect(datalekBronFromEnv({ QBICLE_DATALEK: 'aan', QBICLE_DATALEK_BRON: 'test' })?.naam).toBe('test');
    expect(() => datalekBronFromEnv({ QBICLE_DATALEK: 'aan', QBICLE_DATALEK_BRON: 'test', NODE_ENV: 'production' })).toThrow();
  });
});
