import type Anthropic from '@anthropic-ai/sdk';
import { loadUsageConfig } from '@qbicle/ops';
import { createOrganization } from '@qbicle/platform';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { loginAs } from '../../platform/test/support/users.ts';
import {
  DEFAULT_ASSISTENT_CONFIG,
  geefFeedback,
  helpagentCijfers,
  laadKennisbank,
  leerOverzicht,
  naarSupport,
  registreerLeervraag,
  ruimLeervragenOp,
  stelVraag,
  type Assistent,
  type ModelClient,
} from '../src/index.ts';

type Stap = (params: Anthropic.MessageCreateParamsNonStreaming) => Partial<Anthropic.Message>;

class NepModel implements ModelClient {
  aanroepen: Anthropic.MessageCreateParamsNonStreaming[] = [];
  constructor(private stappen: Stap[]) {}
  async create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    this.aanroepen.push(structuredClone(params));
    const stap = this.stappen.shift();
    if (!stap) throw new Error('nepmodel: geen stap meer');
    return {
      id: 'msg_test', type: 'message', role: 'assistant', model: params.model, content: [], stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 2000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      ...stap(params),
    } as Anthropic.Message;
  }
}
const json = (j: Record<string, unknown>): Stap => () => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify({ weet_niet: false, vervolgvragen: [], ...j }), citations: null } as Anthropic.TextBlock],
});
const tool = (name: string, input: Record<string, unknown> = {}): Stap => () => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: `tu_${Math.random().toString(36).slice(2, 8)}`, name, input } as Anthropic.ToolUseBlock],
});

describe.skipIf(!hasDb)('Helpagent (database)', () => {
  let p: TestPlatform;
  let anna: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const usage = loadUsageConfig();
  const kennisbank = laadKennisbank();
  const maak = (stappen: Stap[]): { a: Assistent; m: NepModel } => {
    const m = new NepModel(stappen);
    return { a: { client: m, config: { ...DEFAULT_ASSISTENT_CONFIG, modus: 'aan' }, usage, kennisbank }, m };
  };
  const leervragen = async () => (await p.pool.query('SELECT * FROM help_leervraag ORDER BY bron, sleutel')).rows;

  beforeAll(async () => {
    p = await createTestPlatform();
    anna = await loginAs(p, 'anna@helpagent.nl');
    org = (await createOrganization(p, anna, { name: 'Helpagent test', kind: 'klant' })).id;
  });
  beforeEach(async () => {
    await p.pool.query('DELETE FROM help_leervraag');
  });
  afterAll(async () => p?.close());

  it('zonder artikel boven de drempel: geen modelaanroep, eerlijk "weet ik niet", geschoonde les zonder organisatie', async () => {
    const { a, m } = maak([]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Wat wordt het weer morgen in Utrecht? Bel 06-12345678' });
    expect(m.aanroepen).toHaveLength(0);
    expect(r).toMatchObject({ weetNiet: true, reden: 'geen_bron' });
    const { rows } = await p.pool.query('SELECT reden, model, kosten_micros FROM assistent_gesprek WHERE id = $1', [r.gesprekId]);
    expect(rows[0]).toMatchObject({ reden: 'geen_bron', model: null, kosten_micros: '0' });
    const l = await leervragen();
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ bron: 'weet_niet', reden: 'geen_bron', tekst: 'Wat wordt het weer morgen in Utrecht? Bel [telefoon]' });
    expect(JSON.stringify(l[0])).not.toContain(org);
  });

  it('helpvraag zonder klantgegevens: alleen de gevonden artikelen naar het goedkopere model, met bron', async () => {
    const { a, m } = maak([(params) => {
      const tekst = JSON.stringify(params.messages);
      expect(tekst).toContain('kb:dmarc');
      expect(params.tools).toBeUndefined();
      return json({ antwoord: 'DMARC vertelt mailservers wat ze met nepmail namens jou moeten doen.', bron_ids: ['kb:dmarc'], over_eigen_situatie: false })(params);
    }]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Wat is DMARC?' });
    expect(m.aanroepen).toHaveLength(1);
    expect(m.aanroepen[0]!.model).toBe('claude-haiku-5-5');
    expect(r).toMatchObject({ weetNiet: false, reden: null });
    expect(r.bronnen.map((b) => b.id)).toEqual(['kb:dmarc']);
    expect(await leervragen()).toHaveLength(0);
  });

  it('gaat de helpvraag toch over de eigen situatie, dan neemt de volledige assistent het over', async () => {
    const { a, m } = maak([
      json({ antwoord: '', bron_ids: [], weet_niet: true, over_eigen_situatie: true }),
      tool('overzicht'),
      json({ antwoord: 'Begin met de bovenste actie.', bron_ids: ['overzicht'] }),
    ]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Is het certificaat in orde?' });
    expect(m.aanroepen.map((x) => x.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-sonnet-5-5']);
    expect(r).toMatchObject({ weetNiet: false, antwoord: 'Begin met de bovenste actie.' });
  });

  it('een helpmodel mag geen bron noemen die het niet kreeg', async () => {
    const { a } = maak([json({ antwoord: 'Zo werkt het.', bron_ids: ['kb:bestaat-niet'], over_eigen_situatie: false })]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Wat is DMARC?' });
    expect(r).toMatchObject({ weetNiet: true, reden: 'geen_geldige_bron' });
  });

  it('citaatcontrole: een verzonnen DNS-waarde of bedrag wordt "weet ik niet" en een les', async () => {
    const { a } = maak([json({ antwoord: 'Zet dit TXT-record neer: v=DMARC1; p=reject; pct=37', bron_ids: ['kb:dmarc'], over_eigen_situatie: false })]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Wat is DMARC?' });
    expect(r).toMatchObject({ weetNiet: true, reden: 'waarde_onbekend', bronnen: [] });
    expect((await leervragen())[0]).toMatchObject({ bron: 'weet_niet', reden: 'waarde_onbekend' });

    // Met tools: een bedrag dat niet in de abonnementsgegevens staat.
    const t = maak([tool('abonnement'), json({ antwoord: 'Een extra domein kost €12,50 per maand.', bron_ids: ['abonnement'] })]);
    const r2 = await stelVraag(t.a, p, anna, { organizationId: org, vraag: 'Wat kost een extra domein?' });
    expect(r2).toMatchObject({ weetNiet: true, reden: 'waarde_onbekend' });
  });

  it('duim omlaag en doorsturen naar support worden één keer een les', async () => {
    const { a } = maak([json({ antwoord: 'DMARC houdt nepmail tegen.', bron_ids: ['kb:dmarc'], over_eigen_situatie: false })]);
    const r = await stelVraag(a, p, anna, { organizationId: org, vraag: 'Wat is DMARC?' });
    await geefFeedback(p, anna.userId, { organizationId: org, gesprekId: r.gesprekId, duim: -1 });
    await geefFeedback(p, anna.userId, { organizationId: org, gesprekId: r.gesprekId, duim: -1 });
    await naarSupport(p, anna, { organizationId: org, gesprekId: r.gesprekId });
    const l = await leervragen();
    expect(l.map((x) => [x.bron, x.aantal])).toEqual([['duim_omlaag', 1], ['support', 1]]);
  });

  it('een vraag met een wachtwoord wordt nooit bewaard als les', async () => {
    expect(await registreerLeervraag(p.pool, { bron: 'zoeken', vraag: 'mijn wachtwoord is Geheim123! werkt niet' })).toBe(false);
    expect(await leervragen()).toHaveLength(0);
  });

  it('weekoverzicht: telt dezelfde vraag op, met het dichtstbijzijnde artikel', async () => {
    for (let i = 0; i < 3; i++) await registreerLeervraag(p.pool, { bron: 'zoeken', vraag: 'Hoe exporteer ik naar Excel?' });
    await registreerLeervraag(p.pool, { bron: 'weet_niet', vraag: 'hoe exporteer ik naar excel', reden: 'geen_bron' });
    await registreerLeervraag(p.pool, { bron: 'duim_omlaag', vraag: 'Wat is DMARC?' });
    const o = await leerOverzicht(p.pool, kennisbank, { weken: 1 });
    expect(o.totaal).toBe(5);
    expect(o.onderwerpen[0]).toMatchObject({ aantal: 4, bronnen: { zoeken: 3, weet_niet: 1 }, redenen: ['geen_bron'] });
    const dmarc = o.onderwerpen.find((x) => x.sleutel === 'wat is dmarc');
    expect(dmarc).toMatchObject({ artikel: { id: 'dmarc' }, artikelZeker: true });
  });

  it('ruimt leervragen na de bewaartermijn op en telt cijfers zonder inhoud', async () => {
    await p.pool.query("INSERT INTO help_leervraag (week, bron, sleutel, tekst) VALUES (current_date - 400, 'zoeken', 'oud', 'oud')");
    await registreerLeervraag(p.pool, { bron: 'zoeken', vraag: 'nieuw' });
    expect(await ruimLeervragenOp(p.pool, 26)).toBe(1);
    expect(await leervragen()).toHaveLength(1);
    const c = await helpagentCijfers(p.pool, 28);
    expect(c.vragen).toBeGreaterThan(0);
    expect(c.perReden.geen_bron).toBeGreaterThan(0);
    expect(c.perModel['claude-haiku-5-5']).toBeGreaterThan(0);
  });
});
