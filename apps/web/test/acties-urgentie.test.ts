import { describe, expect, it } from 'vitest';
import type { ChecklistItem } from '@qbicle/platform';
import { ActieGroepen, toonUrgentie, URGENTIE_LABEL } from '../src/pages/acties.tsx';

const item = (key: string, level: ChecklistItem['level'], status: ChecklistItem['status'] = 'open'): ChecklistItem => ({
  key, title: `Actie ${key}`, why: '', forWho: 'zelf', level, findingCount: 1, assets: [], status, nogNietOpgelost: false,
  statusLabel: 'Nog niet opgepakt', note: null, reason: null, assignedTo: null, assigneeName: null, updatedAt: null, updatedBy: null,
  updatedVia: null, doneAt: null, doneBy: null, doneVia: null, stillSeenAt: null, confirmedAt: null, reasonKind: null, reviewAt: null,
  reviewSoon: false, reviewDue: false, log: [],
});

const html = (items: ChecklistItem[]) => String(ActieGroepen({ items, orgId: 'org1', mag: true, indeling: 'onderdeel' }));

describe('actiekaart: urgentie altijd zichtbaar naast de status', () => {
  it('heeft voor elk niveau een woord en een uitleg, ook voor lichte punten (Mag wachten)', () => {
    for (const l of ['crit', 'warn', 'info', 'unk', 'ok'] as const) {
      expect(URGENTIE_LABEL[l].tekst).toBeTruthy();
      expect(URGENTIE_LABEL[l].uitleg).toBeTruthy();
    }
    expect([URGENTIE_LABEL.crit.tekst, URGENTIE_LABEL.warn.tekst, URGENTIE_LABEL.info.tekst]).toEqual(['Nu doen', 'Binnenkort', 'Mag wachten']);
    expect(URGENTIE_LABEL.unk.tekst).toBe('Nog niet zeker');
    expect(URGENTIE_LABEL.unk.uitleg).toContain('niet hetzelfde als in orde');
  });

  it('toont Nu doen, Binnenkort en Mag wachten als pil in dezelfde rij als de status', () => {
    const h = html([item('a', 'crit'), item('upnp-uitzetten', 'info'), item('c', 'warn')]);
    for (const [k, t] of [['crit', 'Nu doen'], ['warn', 'Binnenkort'], ['info', 'Mag wachten']]) expect(h).toContain(`<span class="status st-${k}"><i aria-hidden="true"></i>${t}</span>`);
    expect(h).toContain('title="Weegt zwaar in je urgentie. Pak dit deze week op."');
    expect(h).toContain('<span class="sr-only">Urgentie: </span>');
    expect(h).not.toContain('class="small lvl-');
  });

  it('laat de urgentie weg als de status al alles zegt', () => {
    expect(toonUrgentie(item('a', 'warn', 'gedaan'))).toBe(false);
    expect(toonUrgentie(item('a', 'warn', 'genegeerd'))).toBe(false);
    expect(toonUrgentie(item('a', 'ok', 'bevestigd'))).toBe(false);
    expect(toonUrgentie(item('a', 'info', 'bezig'))).toBe(true);
    expect(toonUrgentie({ ...item('a', 'crit', 'gedaan'), nogNietOpgelost: true })).toBe(true);
  });

  it('rustiger kaart: één rij knoppen met Zo los je het op, de rest op één regel eronder', () => {
    const h = html([{ ...item('a', 'warn'), assets: [{ id: 'as1', label: 'Synology NAS DS218', group: 'servers' }], log: [{} as ChecklistItem['log'][number]] }]);
    const knoppen = h.slice(h.indexOf('class="row actie-knoppen"'), h.indexOf('class="actie-meer"'));
    expect(knoppen).toContain('Afvinken: dit is gedaan');
    expect(knoppen).toContain('Ik pak het op');
    expect(knoppen).toContain('class="actie-oplossen" href="/o/org1/assets/as1?uitleg=a#uitleg"');
    const meer = h.slice(h.indexOf('class="actie-meer"'), h.indexOf('</li>'));
    expect(meer).toContain('<summary>Uitstellen</summary>');
    expect(meer).toContain('<summary>Notitie of toewijzen</summary>');
    expect(meer).toContain('>Bekijk in logboek</a>');
    expect(h).not.toContain('btn secondary klein');
  });

  it('wie alleen mag kijken, ziet wel hoe je het oplost maar geen knoppen', () => {
    const h = String(ActieGroepen({ items: [{ ...item('a', 'warn'), assets: [{ id: 'as1', label: 'x', group: 'servers' }] }], orgId: 'org1', mag: false, indeling: 'onderdeel' }));
    expect(h).toContain('Zo los je het op');
    expect(h).not.toContain('Afvinken');
    expect(h).not.toContain('<summary>Uitstellen</summary>');
  });
});
