import { describe, expect, it } from 'vitest';
import { platformLabel, websitePlatform } from '../src/index.ts';

type P = Parameters<typeof websitePlatform>[0];

const o = (key: string, naam: string, categorie: string, productZekerheid: 'zeker' | 'waarschijnlijk' = 'zeker') =>
  ({ key, naam, categorie, productZekerheid, bron: `${naam}-kenmerken` }) as never;

describe('platform van een website', () => {
  it('Wix: herkend, updates door het platform', () => {
    const w = websitePlatform({ onderdelen: [o('wix', 'Wix', 'platform')], hosting: null } as P);
    expect(w).toMatchObject({ status: 'herkend', naam: 'Wix', beheer: 'platform', zekerheid: 'zeker' });
    expect(platformLabel(w)).toBe('Wix');
    expect(w.updates).toMatch(/geen invloed/);
  });

  it('platform alleen via DNS (CNAME) heet waarschijnlijk', () => {
    const w = websitePlatform({ onderdelen: [], hosting: { naam: 'Squarespace', soort: 'platform', zekerheid: 'waarschijnlijk', bron: 'cname', uitleg: '' } } as P);
    expect(platformLabel(w)).toBe('Waarschijnlijk Squarespace');
    expect(w.beheer).toBe('platform');
  });

  it('WordPress met WooCommerce: zelf bijwerken', () => {
    const w = websitePlatform({ onderdelen: [o('wordpress', 'WordPress', 'cms'), o('plugin:woocommerce', 'WooCommerce', 'plugin')], hosting: null } as P);
    expect(w).toMatchObject({ naam: 'WordPress', beheer: 'zelf', extra: 'webwinkel met WooCommerce' });
    expect(platformLabel(w)).toBe('WordPress');
  });

  it('WordPress uit paden is waarschijnlijk', () => {
    const w = websitePlatform({ onderdelen: [o('wordpress', 'WordPress', 'cms', 'waarschijnlijk')], hosting: null } as P);
    expect(platformLabel(w)).toBe('Waarschijnlijk WordPress');
  });

  it('webwinkels en andere CMS', () => {
    expect(platformLabel(websitePlatform({ onderdelen: [o('joomla', 'Joomla', 'cms')], hosting: null } as P))).toBe('Joomla');
    expect(platformLabel(websitePlatform({ onderdelen: [o('magento', 'Magento (Adobe Commerce)', 'webwinkel')], hosting: null } as P))).toBe('Magento (Adobe Commerce)');
  });

  it('hosting speciaal voor WordPress zonder zichtbare WordPress', () => {
    const w = websitePlatform({ onderdelen: [], hosting: { naam: 'WP Engine', soort: 'beheerde-wordpress', zekerheid: 'waarschijnlijk', bron: 'cname', uitleg: '' } } as P);
    expect(platformLabel(w)).toBe('Waarschijnlijk WordPress');
    expect(w.extra).toBe('bij WP Engine');
  });

  it('niets herkend: eerlijk onbekend, niet gokken', () => {
    const w = websitePlatform({ onderdelen: [o('nginx', 'nginx', 'webserver'), o('cloudflare', 'Cloudflare', 'cdn')], hosting: { naam: 'Netlify', soort: 'statisch', zekerheid: 'waarschijnlijk', bron: '', uitleg: '' } } as P);
    expect(w.status).toBe('onbekend');
    expect(platformLabel(w)).toBe('Platform onbekend');
  });

  it('nog niet gescand', () => {
    expect(platformLabel(websitePlatform(null))).toBe('Nog niet bekeken');
  });
});
