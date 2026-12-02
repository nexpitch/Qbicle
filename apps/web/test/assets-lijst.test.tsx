/** @jsxImportSource hono/jsx */
import { describe, expect, it } from 'vitest';
import type { Dashboard, DashboardAsset } from '@qbicle/platform';
import { ASSET_GROUPS, leesAssetFilter } from '@qbicle/platform';
import { AssetsPage } from '../src/pages/dashboard.tsx';
import { LijstBediening } from '../src/pages/lijstbediening.tsx';

const a = (label: string, type: string, group: DashboardAsset['group'], level: DashboardAsset['level'], openFindings = 0): DashboardAsset => ({
  id: label.replace(/\W/g, ''),
  type,
  typeLabel: type,
  group,
  label,
  level,
  openFindings,
  exposure: 'internet',
  lastSeen: new Date('2026-12-01T10:00:00Z'),
  firstSeen: new Date('2026-11-01T10:00:00Z'),
});

const ASSETS = [
  a('drukkerij.example', 'domein', 'domeinen', 'warn', 1),
  a('www.drukkerij.example', 'website', 'websites', 'warn', 5),
  a('afspraak.drukkerij.example', 'website', 'websites', 'warn', 1),
  a('webshop.drukkerij.example', 'host', 'servers', 'warn', 1),
  a('Mail voor drukkerij.example', 'mailserver', 'mail', 'warn', 2),
  a('Microsoft 365', 'account', 'cloud', 'crit', 1),
  a('kantoor-router', 'netwerkapparaat', 'netwerk', 'crit', 1),
  a('oud.drukkerij.example', 'subdomein', 'domeinen', 'ok'),
  a('Hostingpartij', 'cloudresource', 'cloud', 'unk'),
  a('Laptops en printers', 'apparaat', 'apparaten', 'unk'),
];

const d = {
  assets: ASSETS,
  domains: { verified: 1, namen: ['drukkerij.example'] },
  counts: { assets: ASSETS.length },
  groups: ASSET_GROUPS.map((g) => ({ key: g.key, label: g.label, uitleg: g.uitleg, count: ASSETS.filter((x) => x.group === g.key).length, withIssues: 0, level: 'ok' })),
} as unknown as Dashboard;

const render = (q: Record<string, string> = {}) =>
  (<AssetsPage user={{ email: 'a@b.nl' } as never} org={{ id: 'o1', name: 'Drukkerij' } as never} d={d} filter={leesAssetFilter(q)} gekoppeld={[]} />).toString();

describe('pagina Assets: standaard per onderdeel, met zoeken en filteren', () => {
  it('zonder filter: groepen met teller, belangrijkste onderdeel bovenaan, teller "10 assets"', () => {
    const html = render();
    expect(html).toContain('10 assets');
    const cloud = html.indexOf('id="groep-cloud"');
    const domeinen = html.indexOf('id="groep-domeinen"');
    expect(cloud).toBeGreaterThan(-1);
    expect(cloud).toBeLessThan(domeinen);
    expect(html).toContain('Cloud en accounts <span class="lijst-groep-teller">2</span>');
    expect(html).toContain('1 urgent');
    // Alle zeven onderdelen van de demo staan erin, elk asset precies één keer.
    expect((html.match(/class="lijst-groep"/g) ?? []).length).toBe(7);
    expect((html.match(/href="\/o\/o1\/assets\/kantoorrouter"/g) ?? []).length).toBe(1);
  });

  it('niet gecontroleerd blijft zichtbaar, heeft een eigen filter en heet nooit in orde', () => {
    const html = render();
    expect(html).toContain('href="/o/o1/assets?status=niet_gecontroleerd"');
    expect(html).toContain('Niet gecontroleerd<span>2</span>');
    expect(html).toContain('Dat betekent niet dat het in orde is.');
    const alleen = render({ status: 'niet_gecontroleerd' });
    expect(alleen).toContain('2 van 10 assets');
    expect(alleen).not.toContain('kantoor-router');
  });

  it('zoeken en status samen, met "Filter wissen" dat sortering en indeling laat staan', () => {
    const html = render({ zoek: 'www', indeling: 'lijst', sortering: 'naam' });
    expect(html).toContain('1 van 10 assets');
    expect(html).toContain('www.drukkerij.example');
    expect(html).not.toContain('class="lijst-groep"');
    expect(html).toContain('href="/o/o1/assets?sortering=naam&amp;indeling=lijst">Filter wissen');
    expect(render({ zoek: 'bestaatniet' })).toContain('Niets gevonden met dit filter.');
  });

  it('oude links met ?soort= openen nog het onderdeel, zonder groepen', () => {
    const html = render({ soort: 'websites' });
    expect(html).toContain('<h1>Websites en certificaten</h1>');
    expect(html).toContain('2 assets');
    expect(html).not.toContain('class="lijst-groep"');
    expect(html).not.toContain('Indelen');
  });
});

describe('gedeelde lijstbediening', () => {
  it('kleine lijst: alleen de teller, geen zoekveld of chips (rust door weglaten)', () => {
    const html = (<LijstBediening pad="/x" filter={{}} zoek={{ label: 'Zoek', placeholder: 'Zoek' }} teller={{ getoond: 3, totaal: 3, een: 'domein', meer: 'domeinen' }} />).toString();
    expect(html).toContain('3 domeinen');
    expect(html).not.toContain('type="search"');
  });

  it('zoekformulier werkt zonder JavaScript en neemt de andere filters mee', () => {
    const html = (<LijstBediening pad="/x" filter={{ status: 'urgent', zoek: 'a' }} zoek={{ label: 'Zoek', placeholder: 'Zoek' }} teller={{ getoond: 1, totaal: 2, een: 'klant', meer: 'klanten' }} />).toString();
    expect(html).toContain('method="get" action="/x"');
    expect(html).toContain('<input type="hidden" name="status" value="urgent"/>');
    expect(html).toContain('1 van 2 klanten');
  });
});
