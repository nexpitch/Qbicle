import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnthropicVraagClient, SYSTEEM, VRAAG_FEATURE } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { loadUsageConfig, meteredAiCall } from '../src/index.ts';

/** Vraag Qbicle via de echte SDK (met nep-netwerk) en de meter: tokens en kosten per klant. */
describe.skipIf(!hasDb)('Vraag Qbicle telt mee in het AI-gebruik', () => {
  let p: TestPlatform;
  let orgId: string;
  const verzoeken: Record<string, unknown>[] = [];
  let stop = 'end_turn';
  const nepFetch = (async (_url: string, init: RequestInit) => {
    verzoeken.push(JSON.parse(String(init.body)));
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: stop === 'refusal' ? [] : [{ type: 'text', text: 'Begin met DMARC.' }],
        stop_reason: stop,
        stop_sequence: null,
        usage: { input_tokens: 1200, output_tokens: 80 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as unknown as typeof fetch;

  beforeAll(async () => {
    p = await createTestPlatform();
    orgId = (await p.pool.query("INSERT INTO organization (name, kind) VALUES ('Meter BV', 'klant') RETURNING id")).rows[0].id;
  });
  afterAll(async () => p?.close());

  it('stuurt fallbacks mee, telt tokens per klant en geeft de tekst terug', async () => {
    const ctx = { pool: p.pool, config: loadUsageConfig() };
    const client = new AnthropicVraagClient('sk-test', 'claude-opus-5-5', (meta, call) => meteredAiCall(ctx, meta, call), nepFetch);
    const a = await client.beantwoord({ system: SYSTEEM, context: '{}', vraag: 'Wat eerst?', organizationId: orgId });
    expect(a).toEqual({ tekst: 'Begin met DMARC.', geweigerd: false });
    expect(verzoeken[0]).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default' });
    expect(JSON.stringify(verzoeken[0])).not.toContain(orgId);

    stop = 'refusal';
    expect((await client.beantwoord({ system: SYSTEEM, context: '{}', vraag: 'x y z', organizationId: orgId })).geweigerd).toBe(true);

    const r = await p.pool.query(`SELECT outcome, input_tokens, output_tokens, cost_micros FROM ai_call WHERE organization_id = $1 AND feature = $2 ORDER BY id`, [
      orgId,
      VRAAG_FEATURE,
    ]);
    expect(r.rows.map((x) => x.outcome)).toEqual(['ok', 'geweigerd']);
    expect(r.rows[0]).toMatchObject({ input_tokens: 1200, output_tokens: 80 });
    expect(Number(r.rows[0].cost_micros)).toBeGreaterThan(0);
  });
});
