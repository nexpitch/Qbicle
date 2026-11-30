import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { softwareCheck, type ProfielOnderdeel } from '../src/checks/software.ts';
import { beoordeelWp, setWpSnapshot, type WpSnapshot } from '../src/kennis/wordpress-org.ts';
import { dag, naarItems, ontsnap } from '../src/kennis/wordpress-bijwerken.ts';
import { buildWebProfiles } from '../src/profiel.ts';
import { scanDomain } from '../src/scan.ts';
import { fakeNet, GOOD_HEADERS, healthyConfig } from './fake-net.ts';
import { NOW, ctxFor, keysOf, website } from './helpers.ts';

const SNAP = JSON.parse(readFileSync(new URL('./fixtures/wordpress-org-snapshot.json', import.meta.url), 'utf8')) as WpSnapshot;
const D = 'voorbeeld.nl';

const WP = [
  '<link rel="stylesheet" href="/wp-includes/css/dist/block-library/style.min.css?ver=6.8.2">',
  '<script src="/wp-includes/js/wp-emoji-release.min.js?ver=6.8.2"></script>',
  '<link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/woocommerce.css?ver=9.8.5">',
  '<link rel="stylesheet" href="/wp-content/plugins/contact-form-7/includes/css/styles.css?ver=6.1.3">',
  '<link rel="stylesheet" href="/wp-content/plugins/elementor-pro/assets/css/frontend.min.css?ver=3.30.0">',
  '<script src="/wp-content/plugins/oude-galerij/galerij.js?ver=1.4.2"></script>',
  '<link rel="stylesheet" href="/wp-content/themes/astra/style.css?ver=4.11.1">',
].join('\n');

function site(body: string) {
  const cfg = healthyConfig(D);
  cfg.http![`https://${D}/`] = { headers: {}, body, setCookies: [] };
  return ctxFor(fakeNet(cfg), D, website(D));
}
const deel = (out: { evidence?: Record<string, unknown> }, key: string) => (out.evidence!.profiel as ProfielOnderdeel[]).find((o) => o.key === key)!;

beforeEach(() => setWpSnapshot(SNAP));
afterEach(() => setWpSnapshot(undefined));

describe('beoordeling tegen WordPress.org', () => {
  it('ouder dan de nieuwste versie is achter, gelijk is actueel', () => {
    expect(beoordeelWp('plugin', 'woocommerce', '9.8.5', NOW)).toMatchObject({ status: 'achter', nieuwste: '10.3.5', naam: 'WooCommerce' });
    expect(beoordeelWp('plugin', 'contact-form-7', '6.1.3', NOW)).toMatchObject({ status: 'actueel' });
    expect(beoordeelWp('thema', 'astra', '4.11.1', NOW)).toMatchObject({ status: 'achter', nieuwste: '4.11.15' });
  });

  it('een ?ver= hoger dan de nieuwste versie, of geen versienummer, zegt niets', () => {
    expect(beoordeelWp('plugin', 'woocommerce', '99.0', NOW)!.status).toBe('onbekend');
    expect(beoordeelWp('plugin', 'woocommerce', '1700000000', NOW)!.status).toBe('onbekend');
    expect(beoordeelWp('plugin', 'woocommerce', '', NOW)!.status).toBe('onbekend');
  });

  it('niet op WordPress.org (betaald of zelfgemaakt): geen oordeel', () => {
    expect(beoordeelWp('plugin', 'elementor-pro', '3.30.0', NOW)).toBeNull();
  });

  it('twee jaar zonder update van de maker: verlaten', () => {
    expect(beoordeelWp('plugin', 'oude-galerij', '1.4.2', NOW)).toMatchObject({ status: 'actueel', verlaten: true });
    expect(beoordeelWp('plugin', 'woocommerce', '9.8.5', NOW)!.verlaten).toBe(false);
  });
});

describe('bevinding en profiel', () => {
  it('één bevinding per website voor alle achterlopende plug-ins en thema\'s, altijd mogelijk', async () => {
    const { keys, out } = await keysOf(softwareCheck, site(WP));
    expect(keys.filter((k) => k === 'web.plugin_update_achter')).toHaveLength(1);
    const f = out.findings!.find((x) => x.key === 'web.plugin_update_achter')!;
    expect(f.certainty).toBe('mogelijk');
    expect(f.title).toBe("2 plug-ins of thema's hebben een nieuwere versie");
    expect(f.detail).toContain('WooCommerce 9.8.5 (nieuwste 10.3.5)');
    expect(f.detail).toContain('Astra 4.11.1 (nieuwste 4.11.15)');
    expect(f.detail).not.toContain('Contact Form 7');
    expect(f.sources!.map((s) => s.url)).toContain('https://wordpress.org/plugins/woocommerce/');
  });

  it('profiel: status, naam van WordPress.org, uitleg in gewone taal en bron', async () => {
    const { out } = await keysOf(softwareCheck, site(WP));
    expect(deel(out, 'plugin:woocommerce')).toMatchObject({ status: 'achter', nieuwste: '10.3.5', wie: 'webbouwer' });
    expect(deel(out, 'plugin:woocommerce').uitleg).toContain('loopt achter');
    expect(deel(out, 'plugin:woocommerce').bronnen[0]).toMatchObject({ name: 'WordPress.org' });
    expect(deel(out, 'plugin:contact-form-7').status).toBe('actueel');
    expect(deel(out, 'plugin:elementor-pro').status).toBe('onbekend');
    expect(deel(out, 'plugin:elementor-pro').uitleg).toContain('niet bij de populaire plug-ins op WordPress.org');
    expect(deel(out, 'plugin:oude-galerij').uitleg).toContain('niet meer bijgewerkt');
    expect(out.evidence!.wpStand).toBe('2026-11-30');
  });

  it('alles actueel: geen bevinding', async () => {
    const body = '<script src="/wp-includes/js/wp-emoji-release.min.js?ver=6.8.2"></script>\n<link href="/wp-content/plugins/contact-form-7/x.css?ver=6.1.3">\n<link href="/wp-content/themes/twentytwentyfive/style.css?ver=1.3">';
    const { keys } = await keysOf(softwareCheck, site(body));
    expect(keys).not.toContain('web.plugin_update_achter');
  });

  it('zonder snapshot verandert er niets: niet te beoordelen, geen bevinding', async () => {
    setWpSnapshot(null);
    const { keys, out } = await keysOf(softwareCheck, site(WP));
    expect(keys).not.toContain('web.plugin_update_achter');
    expect(deel(out, 'plugin:woocommerce').status).toBe('onbekend');
  });

  it('de stand komt in het websiteprofiel', async () => {
    const cfg = healthyConfig(D);
    cfg.http![`https://${D}/`] = { headers: { ...GOOD_HEADERS, server: 'nginx' }, body: WP };
    const r = await scanDomain(D, { net: fakeNet(cfg), now: NOW });
    const [p] = buildWebProfiles(r.checks).filter((x) => x.website === `https://${D}`);
    expect(p!.wpStand).toBe('2026-11-30');
  });
});

describe('bijwerken uit de API van WordPress.org', () => {
  it('leest naam, versie en datum, en maakt HTML-tekens leesbaar', () => {
    expect(ontsnap('Elementor &#8211; Builder &amp; meer')).toBe('Elementor – Builder & meer');
    expect(dag('2026-11-20 3:14pm GMT')).toBe('2026-11-20');
    expect(naarItems([{ slug: 'Akismet', name: 'Akismet Anti-spam', version: '5.5', last_updated: '2026-10-01 1:00pm GMT' }, { slug: 'zonder-versie' }])).toEqual({
      akismet: { naam: 'Akismet Anti-spam', versie: '5.5', bijgewerkt: '2026-10-01' },
    });
  });
});
