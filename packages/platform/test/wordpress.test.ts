import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  createOrganization,
  extractToken,
  getAssetDetail,
  inviteMember,
  kaleHost,
  koppelWpPlugin,
  maakWpKoppelcode,
  normaliseerCode,
  nieuweKoppelcode,
  ontvangWpOverzicht,
  schoonInventaris,
  startSubscription,
  trekWpKoppelingIn,
  wpKoppeling,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const OVERZICHT = {
  wordpress: '6.8.2',
  php: '8.1.31',
  database: { soort: 'MariaDB', versie: '10.6.20' },
  server: { webserver: 'nginx', webserverVersie: '1.18.0', os: 'ubuntu', osVersie: '22.04' },
  autoUpdatesKern: false,
  plugins: [{ slug: 'woocommerce', naam: 'WooCommerce', versie: '9.8.5', actief: true, update: '10.3.5' }],
  themas: [{ slug: 'astra', naam: 'Astra', versie: '4.11.1', actief: true }],
  // Mag de plug-in niet zelf aanleveren:
  lekken: [{ soort: 'plugin', slug: 'woocommerce', id: 'X', titel: 'nep', opgelostIn: '99', bron: { name: 'x', url: 'https://x' } }],
  voorbeeld: true,
};

describe('koppelcode en schoonmaken (zonder database)', () => {
  it('koppelcode: makkelijk over te typen, streepjes en hoofdletters maken niet uit', () => {
    const c = nieuweKoppelcode();
    expect(c).toMatch(/^QB-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/);
    expect(normaliseerCode(c.toLowerCase().replace(/-/g, ' '))).toBe(c.slice(3).replace('-', ''));
    expect(normaliseerCode('QB-00000-00000')).toBeNull();
  });

  it('site vergelijken zonder www en zonder pad', () => {
    expect(kaleHost('https://www.bakker.nl/')).toBe('bakker.nl');
    expect(kaleHost('bakker.nl/wp')).toBe('bakker.nl');
  });

  it('neemt alleen verwachte velden aan, nooit lekken of voorbeeld', () => {
    const s = schoonInventaris({ ...OVERZICHT, plugins: [...OVERZICHT.plugins, { slug: '../etc', versie: '1' }, { slug: 'x', versie: '<script>' }] }, 'https://www.bakker.nl')!;
    expect(s.lekken).toBeUndefined();
    expect(s.voorbeeld).toBeUndefined();
    expect(s.plugins.map((x) => x.slug)).toEqual(['woocommerce']);
    expect(s.site).toBe('https://www.bakker.nl');
    expect(schoonInventaris({ php: '8.2' }, 'x')).toBeNull();
    // Plug-in 0.5: soort besturingssysteem, kernel en beheerde hosting; onbekende hosting en rommel vallen weg.
    expect(schoonInventaris({ ...OVERZICHT, server: { osFamilie: 'Linux', kernel: '5.15.0-91-generic', hosting: 'kinsta' } }, 'https://www.bakker.nl')!.server).toEqual({
      osFamilie: 'linux',
      kernel: '5.15.0-91-generic',
      hosting: 'kinsta',
    });
    expect(schoonInventaris({ ...OVERZICHT, server: { kernel: '5.15; rm -rf', hosting: '__proto__' } }, 'https://www.bakker.nl')!.server).toBeUndefined();
  });

  it('extra controles: alleen booleans, aantallen, datums en slugs; tekst en namen vallen weg', () => {
    const s = schoonInventaris(
      {
        ...OVERZICHT,
        signalen: {
          versie: 1,
          instellingen: { registratieOpen: true, standaardRol: '<b>administrator</b>', debugZichtbaar: false, bestandseditor: true, beheerders: 3, gebruikerAdmin: false, namen: ['jan'] },
          tweestap: { plugins: ['wp-2fa', 'kwaad<script>'], beheerders: 3, beheerdersMet: 1 },
          avg: { open: 2, ouderDan30Dagen: 1, oudste: '2026-10-01T10:00:00+00:00', emails: ['a@b.nl'] },
          privacy: { ingesteld: true, gepubliceerd: true, bijgewerkt: 'gisteren' },
          backup: {
            bronnen: [{ plugin: 'updraftplus', laatste: '2026-11-28T03:00:00Z', gelukt: true, extern: 'ja' }],
            bestanden: [{ plek: 'ai1wm', aantal: 2, openbaar: true, bestand: '/var/www/geheim.wpress' }, { plek: 'x', aantal: -1, openbaar: true }],
          },
        },
      },
      'https://www.bakker.nl',
    )!;
    expect(s.signalen).toEqual({
      versie: 1,
      instellingen: { registratieOpen: true, standaardRol: 'onbekend', debugZichtbaar: false, bestandseditor: true, beheerders: 3, gebruikerAdmin: false },
      tweestap: { plugins: ['wp-2fa'], beheerders: 3, beheerdersMet: 1 },
      avg: { open: 2, ouderDan30Dagen: 1, oudste: '2026-10-01T10:00:00.000Z' },
      privacy: { ingesteld: true, gepubliceerd: true },
      backup: {
        bronnen: [{ plugin: 'updraftplus', laatste: '2026-11-28T03:00:00.000Z', gelukt: true, extern: null }],
        bestanden: [{ plek: 'ai1wm', aantal: 2, openbaar: true }],
      },
    });
    expect(schoonInventaris({ ...OVERZICHT, signalen: { versie: 2 } }, 'x')!.signalen).toBeUndefined();
  });

  it('persoonsgegevens: alleen aantallen per jaar komen door', () => {
    const s = schoonInventaris(
      { ...OVERZICHT, persoonsgegevens: { bronnen: [{ bron: 'elementor', perJaar: { '2024': 7 }, ouderDan: { '12': 7 }, namen: ['Jan'] }] } },
      'https://www.bakker.nl',
    )!;
    expect(s.persoonsgegevens).toEqual({ bronnen: [{ bron: 'elementor', perJaar: { '2024': 7 }, ouderDan: { '12': 7 } }] });
  });
});

describe.skipIf(!hasDb)('WordPress-plug-in koppelen en ontvangen', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let lezer: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let site: string;
  let sleutel: string;
  const t0 = new Date('2026-12-01T10:00:00Z');

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eigenaar@bakker.nl');
    lezer = await loginAs(p, 'lezer@bakker.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Bakker BV', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    await inviteMember(p, eigenaar, org, { email: lezer.email, role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last(lezer.email)!.text, 'qbu_')!);
    const a = await p.pool.query(
      `INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://www.bakker.nl', 'dns', 'primair') RETURNING id`,
      [org],
    );
    site = a.rows[0].id;
  });
  afterAll(async () => p?.close());

  it('zonder koppeling: status geen; een lezer mag geen code maken', async () => {
    expect((await wpKoppeling(p, eigenaar.userId, org, site, t0)).status).toBe('geen');
    await expect(maakWpKoppelcode(p, lezer, org, site, t0)).rejects.toMatchObject({ code: 'geen_toegang' });
  });

  it('code maken, plug-in koppelt (alleen op de eigen website), sleutel werkt', async () => {
    const { code, verlooptOp } = await maakWpKoppelcode(p, eigenaar, org, site, t0);
    expect(verlooptOp.getTime() - t0.getTime()).toBe(7 * 86400000);
    expect((await wpKoppeling(p, eigenaar.userId, org, site, t0)).status).toBe('wacht');
    await expect(koppelWpPlugin(p, { code, site: 'https://andere-site.nl' }, '198.51.100.1', t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    const r = await koppelWpPlugin(p, { code: code.toLowerCase(), site: 'https://bakker.nl', pluginVersie: '0.1.0' }, '198.51.100.1', t0);
    expect(r.sleutel).toMatch(/^qbw_/);
    sleutel = r.sleutel;
    // Code is eenmalig.
    await expect(koppelWpPlugin(p, { code, site: 'https://bakker.nl' }, '198.51.100.1', t0)).rejects.toMatchObject({ code: 'niet_gevonden' });
    expect(await wpKoppeling(p, eigenaar.userId, org, site, t0)).toMatchObject({ status: 'gekoppeld', pluginVersie: '0.1.0' });
  });

  it('verlopen code werkt niet', async () => {
    const { code } = await maakWpKoppelcode(p, eigenaar, org, site, t0);
    await expect(koppelWpPlugin(p, { code, site: 'https://bakker.nl' }, '198.51.100.1', new Date(t0.getTime() + 8 * 86400000))).rejects.toMatchObject({ code: 'niet_gevonden' });
    // De bestaande koppeling blijft gewoon werken.
    expect((await wpKoppeling(p, eigenaar.userId, org, site, t0)).status).toBe('gekoppeld');
  });

  it('overzicht ontvangen: komt op de website, zonder lekken van de plug-in; niet vaker dan eens per 10 minuten', async () => {
    await ontvangWpOverzicht(p, sleutel, OVERZICHT, t0);
    const d = await getAssetDetail(p, lezer.userId, org, site);
    expect(d.wordpress).toMatchObject({ voorbeeld: false, aantal: { plugins: 1, uit: 0, themas: 1 } });
    expect(d.wordpress!.regels.find((r) => r.naam === 'WooCommerce')).toMatchObject({ veilig: 'geen-bekend-lek', update: 'nodig', naar: '10.3.5' });
    await expect(ontvangWpOverzicht(p, sleutel, OVERZICHT, new Date(t0.getTime() + 60_000))).rejects.toMatchObject({ code: 'te_veel_verzoeken' });
    await expect(ontvangWpOverzicht(p, 'qbw_' + 'a'.repeat(43), OVERZICHT, t0)).rejects.toMatchObject({ code: 'niet_ingelogd' });
    await expect(ontvangWpOverzicht(p, sleutel, { php: '8.1' }, new Date(t0.getTime() + 3600_000))).rejects.toMatchObject({ code: 'ongeldige_invoer' });
  });

  it('intrekken: sleutel werkt direct niet meer en het overzicht verdwijnt', async () => {
    await trekWpKoppelingIn(p, eigenaar, org, site, t0);
    expect((await wpKoppeling(p, eigenaar.userId, org, site, t0)).status).toBe('ingetrokken');
    await expect(ontvangWpOverzicht(p, sleutel, OVERZICHT, new Date(t0.getTime() + 86400_000))).rejects.toMatchObject({ code: 'niet_ingelogd' });
    expect((await getAssetDetail(p, lezer.userId, org, site)).wordpress).toBeNull();
  });
});
