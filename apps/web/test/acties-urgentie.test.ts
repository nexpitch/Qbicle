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
  it('heeft voor elk niveau een woord, ook voor lichte punten (Ter info)', () => {
    for (const l of ['crit', 'warn', 'info', 'unk', 'ok'] as const) expect(URGENTIE_LABEL[l].tekst).toBeTruthy();
    expect(URGENTIE_LABEL.info.tekst).toBe('Ter info');
    expect(URGENTIE_LABEL.unk.tekst).not.toMatch(/orde/i);
  });

  it('toont Urgent, Aandacht en Ter info als pil in dezelfde rij als de status', () => {
    const h = html([item('a', 'crit'), item('upnp-uitzetten', 'info'), item('c', 'warn')]);
    for (const t of ['Urgent', 'Aandacht', 'Ter info']) expect(h).toContain(`<span class="status st-${t === 'Urgent' ? 'crit' : t === 'Aandacht' ? 'warn' : 'info'}"><i aria-hidden="true"></i>${t}</span>`);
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
});
