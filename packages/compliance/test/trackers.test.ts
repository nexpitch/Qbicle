import { afterEach, describe, expect, it } from 'vitest';
import {
  cookieDatabase,
  cookieDatabaseMatch,
  cookieDbFromCsv,
  evaluateConsent,
  isKnownService,
  parseCsv,
  registrableDomain,
  setCookieDatabase,
  trackerForCookie,
  trackerForRequest,
  trackerForStorageKey,
  TRACKERS,
  type ConsentObservations,
  type VisitObservation,
} from '../src/index.ts';

const req = (url: string, thirdParty = true) => ({ url, host: new URL(url).hostname, thirdParty });

describe('trackerlijst', () => {
  it('heeft unieke id\'s, nette hosts en een uitleg per tracker', () => {
    expect(new Set(TRACKERS.map((t) => t.id)).size).toBe(TRACKERS.length);
    for (const t of TRACKERS) {
      expect(t.wat.length, t.id).toBeGreaterThan(10);
      for (const h of t.hosts) expect(h, t.id).toMatch(/^[a-z0-9.-]+\.[a-z]{2,}$/);
      expect(t.hosts.length + (t.anyHostPaths?.length ?? 0) + t.cookies.length, t.id).toBeGreaterThan(0);
    }
  });
  it('dezelfde host staat maar bij één tracker, tenzij paden het verschil maken', () => {
    const seen = new Map<string, string>();
    for (const t of TRACKERS) {
      if (t.paths) continue;
      for (const h of t.hosts) {
        expect(seen.get(h), `${h} bij ${t.id} en ${seen.get(h)}`).toBeUndefined();
        seen.set(h, t.id);
      }
    }
  });
  it('is breed: minstens 60 trackers van uiteenlopende soorten', () => {
    expect(new Set(TRACKERS.map((t) => t.name)).size).toBeGreaterThanOrEqual(60);
  });
});

describe('herkennen', () => {
  it.each([
    ['https://px.ads.linkedin.com/collect?pid=1', 'LinkedIn Insight Tag'],
    ['https://analytics.tiktok.com/api/v2/pixel', 'TikTok Pixel'],
    ['https://ct.pinterest.com/v3/', 'Pinterest Tag'],
    ['https://s.pinimg.com/ct/core.js', 'Pinterest Tag'],
    ['https://tr.snapchat.com/p', 'Snapchat Pixel'],
    ['https://t.co/i/adsct?txn_id=1', 'X (Twitter) Pixel'],
    ['https://alb.reddit.com/rp.gif', 'Reddit Pixel'],
    ['https://www.google.com/pagead/1p-conversion/123/', 'Google Ads en DoubleClick'],
    ['https://www.google.nl/ads/ga-audiences', 'Google Ads en DoubleClick'],
    ['https://js.hs-scripts.com/123.js', 'HubSpot'],
    ['https://cdn.leadinfo.net/ping.js', 'Leadinfo'],
    ['https://www.facebook.com/v19.0/plugins/like.php', 'Facebook-knoppen en -berichten'],
    ['https://player.vimeo.com/video/1', 'Vimeo (ingesloten video)'],
    ['https://www.youtube.com/embed/abc', 'YouTube (ingesloten video)'],
    ['https://www.youtube-nocookie.com/embed/abc', 'YouTube (privacyvriendelijke modus)'],
    ['https://plausible.io/js/script.js', 'Plausible'],
  ])('%s → %s', (url, name) => {
    expect(trackerForRequest(req(url))?.name).toBe(name);
  });

  it('pad-regels: s.pinimg.com en google.com tellen niet voor gewone afbeeldingen en zoekpagina\'s', () => {
    expect(trackerForRequest(req('https://i.pinimg.com/originals/a.jpg'))).toBeUndefined();
    expect(trackerForRequest(req('https://www.google.com/search?q=x'))).toBeUndefined();
    expect(trackerForRequest(req('https://www.facebook.com/voorbeeldbedrijf'))).toBeUndefined();
  });

  it('eigen domein telt alleen bij bekende paden (zelf gehoste Matomo, GA4 via eigen server)', () => {
    expect(trackerForRequest(req('https://voorbeeld.nl/matomo.php?idsite=1', false))?.name).toBe('Matomo');
    expect(trackerForRequest(req('https://stats.voorbeeld.nl/js/piwik.js', false))?.name).toBe('Matomo');
    expect(trackerForRequest(req('https://sgtm.voorbeeld.nl/g/collect?v=2', false))?.name).toBe('Google Analytics');
    expect(trackerForRequest(req('https://voorbeeld.nl/snap.licdn.com', false))).toBeUndefined();
    expect(trackerForRequest(req('https://voorbeeld.nl/contact', false))).toBeUndefined();
  });

  it('cookies en opslag', () => {
    expect(trackerForCookie({ name: '_pin_unauth' })?.name).toBe('Pinterest Tag');
    expect(trackerForCookie({ name: '_scid' })?.name).toBe('Snapchat Pixel');
    expect(trackerForCookie({ name: '__hstc' })?.name).toBe('HubSpot');
    expect(trackerForCookie({ name: '_pk_id.1.abcd' })?.name).toBe('Matomo');
    expect(trackerForCookie({ name: 'mp_abc123_mixpanel' })?.name).toBe('Mixpanel');
    expect(trackerForStorageKey('_hjSession_123')?.name).toBe('Hotjar');
    expect(trackerForStorageKey('_gcl_ls')?.name).toBe('Google Ads en DoubleClick');
    expect(trackerForStorageKey('mijn_winkelmand')).toBeUndefined();
  });

  it('lettertypen, cookiebanners en reCAPTCHA zijn bekende diensten, geen trackers', () => {
    expect(isKnownService(req('https://fonts.googleapis.com/css2?family=Inter'))).toBe(true);
    expect(isKnownService(req('https://consent.cookiebot.com/uc.js'))).toBe(true);
    expect(isKnownService(req('https://www.google.com/recaptcha/api.js'))).toBe(true);
    expect(isKnownService(req('https://www.google.com/pagead/x'))).toBe(false);
  });

  it('hoofddomein', () => {
    expect(registrableDomain('pixel.onbekend.example')).toBe('onbekend.example');
    expect(registrableDomain('cdn.voorbeeld.co.uk')).toBe('voorbeeld.co.uk');
    expect(registrableDomain('voorbeeld.nl')).toBe('voorbeeld.nl');
  });
});

describe('Open Cookie Database', () => {
  afterEach(() => setCookieDatabase(undefined));

  it('het meegeleverde bestand is geladen, met bron en licentie', () => {
    const db = cookieDatabase();
    expect(db?.aantal).toBeGreaterThan(1500);
    expect(db?.bron).toContain('Open-Cookie-Database');
    expect(db?.licentie).toContain('Apache-2.0');
    // Geen beschrijvingen overgenomen.
    expect(JSON.stringify(db?.cookies.slice(0, 50))).not.toMatch(/"(Description|description)"/);
  });

  it('CSV omzetten: aanhalingstekens, komma\'s, regeleinden, voorvoegsels en domeinen', () => {
    expect(parseCsv('a,"b,c","d ""e"""\r\n1,"2\n3",4\n')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2\n3', '4'],
    ]);
    const csv =
      'ID,Platform,Category,Cookie / Data Key name,Domain,Description,Retention period,Data Controller,User Privacy & GDPR Rights Portals,Wildcard match\n' +
      '1,Adform,Marketing,uid,adform.net (3rd party),"Herkent, bezoekers",60 days,Adform,https://x,0\n' +
      '2,Voorbeeld,Analytics,_vb_,,"Iets",1 year,Voorbeeld BV,,1\n' +
      '3,Kort,Marketing,id,,"Te algemeen",1 year,Kort,,0\n';
    const entries = cookieDbFromCsv(csv);
    expect(entries).toEqual([
      { p: 'Adform', c: 'm', n: 'uid', d: ['adform.net'] },
      { p: 'Voorbeeld', c: 'a', n: '_vb_', w: 1, o: 'Voorbeeld BV' },
      { p: 'Kort', c: 'm', n: 'id' },
    ]);
    setCookieDatabase({ bron: 'test', licentie: 'test', opgehaald: '2026-12-02', aantal: entries.length, cookies: entries });
    // Met domein: alleen op dat domein.
    expect(cookieDatabaseMatch('uid', '.adform.net')).toEqual({ platform: 'Adform', controller: undefined, category: 'marketing' });
    expect(cookieDatabaseMatch('uid', '.voorbeeld.nl')).toBeUndefined();
    // Voorvoegsel.
    expect(cookieDatabaseMatch('_vb_123')?.platform).toBe('Voorbeeld');
    // Korte, algemene naam zonder domein telt niet.
    expect(cookieDatabaseMatch('id', '.voorbeeld.nl')).toBeUndefined();
  });

  it('herkenning alleen via de database telt als mogelijk, met uitleg', () => {
    setCookieDatabase({
      bron: 'test',
      licentie: 'test',
      opgehaald: '2026-12-02',
      aantal: 1,
      cookies: [{ p: 'Advertentienetwerk X', c: 'm', n: 'xnet_uid' }],
    });
    const visit = (scenario: VisitObservation['scenario'], extra: Partial<VisitObservation> = {}): VisitObservation => ({
      scenario,
      url: 'https://voorbeeld.nl/',
      loaded: true,
      banner: { found: true, platform: 'algemeen', acceptFound: true, rejectFound: true },
      cookies: [],
      requests: [],
      storageKeys: [],
      ...extra,
    });
    const obs: ConsentObservations = {
      domain: 'voorbeeld.nl',
      url: 'https://voorbeeld.nl/',
      startedAt: '2026-12-02T07:00:00Z',
      durationMs: 1,
      visits: {
        'geen-keuze': visit('geen-keuze', {
          cookies: [{ name: 'xnet_uid', domain: '.xnet.example', path: '/', expires: -1, secure: true, httpOnly: false, sameSite: 'None' }],
          requests: [
            { url: 'https://cdn.xnet.example/a.js', host: 'cdn.xnet.example', method: 'GET', resourceType: 'script', thirdParty: true },
            { url: 'https://fonts.gstatic.com/a.woff2', host: 'fonts.gstatic.com', method: 'GET', resourceType: 'font', thirdParty: true },
            { url: 'https://cdn.voorbeeld.nl/a.js', host: 'cdn.voorbeeld.nl', method: 'GET', resourceType: 'script', thirdParty: true },
          ],
        }),
        weigeren: visit('weigeren', { clicked: { target: 'reject', ok: true } }),
        accepteren: visit('accepteren', { clicked: { target: 'accept', ok: true } }),
      },
    };
    const ev = evaluateConsent(obs);
    const f = ev.checks.find((c) => c.checkKey === 'consent.voor_keuze')!.findings[0]!;
    expect(f).toMatchObject({ certainty: 'mogelijk', discriminator: 'Advertentienetwerk X' });
    expect(f.detail).toContain('Open Cookie Database');
    expect(ev.unknownThirdPartyCookies).toEqual([]);
    expect(ev.unknownThirdParties).toEqual(['xnet.example']);
    expect(ev.coverage.cookieDatabase?.aantal).toBe(1);
    expect(ev.coverage.nietGecontroleerd.length).toBeGreaterThanOrEqual(4);
  });
});
