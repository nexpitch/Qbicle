import { describe, expect, it } from 'vitest';
import { filterLogboek, leesLogFilter, taskLogTekst, type ChecklistItem, type TaskLogEntry } from '@qbicle/platform';
import { ActieGroepen, actieLogboekUrl } from '../src/pages/acties.tsx';

const log: TaskLogEntry[] = [
  { at: new Date('2026-12-02T10:00:00Z'), who: 'petra@voorbeeld.nl', via: null, kind: 'status', fromStatus: 'open', toStatus: 'bezig', text: null },
  { at: new Date('2026-12-02T11:00:00Z'), who: 'petra@voorbeeld.nl', via: null, kind: 'notitie', fromStatus: null, toStatus: null, text: 'Webbouwer gebeld' },
];

const item = (key: string, title: string, metLog: boolean): ChecklistItem => ({
  key,
  title,
  why: '',
  forWho: 'zelf',
  level: 'warn',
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
  log: metLog ? log : [],
});

describe('Acties: één centraal logboek, geen logboek per actie', () => {
  const h = String(
    ActieGroepen({ items: [item('dmarc-instellen', 'Zet DMARC aan', true), item('spf', 'Zet SPF goed', false)], orgId: 'org1', mag: true, indeling: 'onderdeel' }),
  );

  it('toont geen uitklapper "Logboek (n)" meer bij een actie', () => {
    expect(h).not.toContain('Logboek (');
    expect(h).not.toContain('item-logboek');
    expect(h).not.toContain('Webbouwer gebeld');
  });

  it('linkt naar het centrale logboek, vooraf gefilterd op deze actie', () => {
    expect(h).toContain('href="/o/org1/logboek?zoek=Zet+DMARC+aan&amp;soort=acties"');
    expect(h.match(/Bekijk in logboek/g)).toHaveLength(1); // alleen bij de actie met regels
  });

  it('het filter uit de link vindt precies de regels van deze actie', () => {
    const q = new URLSearchParams(actieLogboekUrl('org1', 'Zet DMARC aan').split('?')[1]);
    const f = leesLogFilter({ soort: q.get('soort'), zoek: q.get('zoek') });
    const regel = (titel: string, l: TaskLogEntry) => ({ at: l.at, soort: 'acties' as const, wie: l.who, wieSoort: 'medewerker' as const, tekst: `${titel}: ${taskLogTekst(l)}` });
    const rijen = [...log.map((l) => regel('Zet DMARC aan', l)), regel('Zet SPF goed', log[0]!)];
    const uit = filterLogboek(rijen, f, new Date('2026-12-03T00:00:00Z'));
    expect(uit.regels).toHaveLength(2);
    expect(uit.regels.every((r) => r.tekst.startsWith('Zet DMARC aan:'))).toBe(true);
  });
});
