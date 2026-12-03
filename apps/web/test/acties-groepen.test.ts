import { describe, expect, it } from 'vitest';
import type { ChecklistItem } from '@qbicle/platform';
import { ActieGroepen } from '../src/pages/acties.tsx';

const item = (key: string, title: string, forWho: ChecklistItem['forWho'], level: ChecklistItem['level'] = 'warn'): ChecklistItem => ({
  key,
  title,
  why: '',
  forWho,
  level,
  findingCount: 1,
  assets: [],
  status: 'open',
  nogNietOpgelost: false,
  statusLabel: 'Open',
  note: null,
  reason: null,
  assignedTo: null,
  assigneeName: null,
  updatedAt: null,
  updatedBy: null,
  updatedVia: null,
  doneAt: null,
  doneBy: null,
  doneVia: null,
  stillSeenAt: null,
  confirmedAt: null,
  reasonKind: null,
  reviewAt: null,
  reviewSoon: false,
  reviewDue: false,
  log: [],
});

const lijst = [
  item('firmware-bijwerken', 'Laat de software van je router bijwerken', 'it-partner', 'crit'),
  item('dmarc-instellen', 'Zet DMARC aan', 'zelf'),
  item('cert-automatisch', 'Certificaat automatisch verlengen', 'webbouwer'),
  item('software-bijwerken', 'Werk software bij', 'webbouwer'),
];

const html = (indeling: 'onderdeel' | 'wie') => String(ActieGroepen({ items: lijst, orgId: "org1", mag: true, indeling }));

describe('pagina Acties: ingedeeld in groepen', () => {
  it('toont per onderdeel een kop met teller, belangrijkste groep eerst', () => {
    const h = html('onderdeel');
    const kop = (naam: string) => h.indexOf(`>${naam} <span class="groep-teller">`);
    expect(kop('Netwerk en apparaten')).toBeGreaterThan(-1);
    expect(kop('Netwerk en apparaten')).toBeLessThan(kop('Mail'));
    expect(kop('Mail')).toBeLessThan(kop('Website en hosting'));
    expect(h).toContain('<span class="groep-teller">2</span>');
    expect(h).toContain('1 om nu te doen');
  });

  it('heeft een rij om naar elke groep te springen, met aantallen', () => {
    const h = html('onderdeel');
    expect(h).toContain('href="#groep-website"');
    expect(h).toContain('id="groep-website"');
    expect(h).toMatch(/groep-chip heeft-urgent" href="#groep-netwerk">Netwerk en apparaten <b>1<\/b>/);
  });

  it('kan wisselen naar indeling per wie het oplost', () => {
    const h = html('wie');
    expect(h).toContain('href="/o/org1/acties?indeling=wie" aria-selected="true"');
    expect(h).toContain('Kun je zelf');
    expect(h).toContain('Voor je webbouwer');
    expect(h.indexOf('Werk software bij')).toBeGreaterThan(h.indexOf('Certificaat automatisch verlengen'));
  });

  it('verliest geen actie', () => {
    const h = html('onderdeel');
    for (const i of lijst) expect(h).toContain(`id="actie-${i.key}"`);
  });
});

describe('pagina Acties: filter vanaf het overzicht', () => {
  const metGroep = lijst.map((i, n) => ({ ...i, assets: [{ id: `a${n}`, label: 'x', group: (n === 0 ? 'netwerk' : 'websites') as 'netwerk' | 'websites' }] }));
  it('zegt wat er gefilterd is, met een knop om te wissen', () => {
    const h = String(ActieGroepen({ items: metGroep, orgId: 'org1', mag: true, indeling: 'onderdeel', filter: { onderdeel: 'websites' } }));
    expect(h).toContain('3 acties bij Websites en certificaten.');
    expect(h).toContain('Van de 4 open acties.');
    expect(h).toContain('href="/o/org1/acties">Filter wissen');
    expect(h).not.toContain('id="actie-firmware-bijwerken"');
    // wisselen van indeling houdt het filter vast
    expect(h).toContain('href="/o/org1/acties?onderdeel=websites&amp;indeling=wie"');
  });
  it('lege uitkomst zegt dat er niets openstaat', () => {
    const h = String(ActieGroepen({ items: metGroep, orgId: 'org1', mag: true, indeling: 'onderdeel', filter: { onderdeel: 'apparaten' } }));
    expect(h).toContain('Hier staan geen open acties.');
  });
});
