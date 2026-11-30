import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  addMeldkanaal,
  berichtVoor,
  controleerAdres,
  createOrganization,
  extractToken,
  inviteMember,
  kluisUitSleutels,
  listMeldkanalen,
  MAX_FOUTEN,
  meldViaKanalen,
  one,
  removeMeldkanaal,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const SLACK = 'https://hooks.slack.com/services/T000/B000/abcdefXYZ123';
const TEAMS = 'https://prod-12.westeurope.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=geheim123';

describe('Teams en Slack: adressen en berichten', () => {
  it('alleen echte webhookadressen van Slack en Microsoft', () => {
    expect(controleerAdres('slack', SLACK)).toBeNull();
    expect(controleerAdres('teams', TEAMS)).toBeNull();
    expect(controleerAdres('teams', 'https://contoso.webhook.office.com/webhookb2/x')).toBeNull();
    expect(controleerAdres('slack', 'https://evil.example/services/a/b/c')).toContain('Slack');
    expect(controleerAdres('teams', 'http://prod.logic.azure.com/x')).toContain('https');
    expect(controleerAdres('teams', 'https://169.254.169.254/latest')).toContain('Teams');
    expect(controleerAdres('teams', 'https://logic.azure.com.evil.example/x')).toContain('Teams');
  });

  it('bericht met alleen titel, regels en link', () => {
    const m = { ernst: 'crit' as const, titel: 'Lek in WordPress', regels: ['a', 'b'], link: 'https://app.qbicle.test/o/1/bewaking' };
    expect((berichtVoor('slack', m) as { text: string }).text).toContain('*Direct nakijken: Lek in WordPress*');
    const t = JSON.stringify(berichtVoor('teams', m));
    expect(t).toContain('AdaptiveCard');
    expect(t).toContain('Bekijk in Qbicle');
  });
});

describe.skipIf(!hasDb)('Teams en Slack koppelen en melden', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let lezer: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  const posts: { url: string; body: string }[] = [];
  let antwoord = 200;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    posts.push({ url, body: String(init.body) });
    return new Response('ok', { status: antwoord });
  }) as unknown as typeof fetch;

  beforeAll(async () => {
    p = await createTestPlatform();
    p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    eigenaar = await loginAs(p, 'eigenaar@kanalen.nl');
    lezer = await loginAs(p, 'lezer@kanalen.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Kanalen BV', kind: 'klant' })).id;
    await inviteMember(p, eigenaar, org, { email: lezer.email, role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last(lezer.email)!.text, 'qbu_')!);
  });
  afterAll(async () => p?.close());

  it('koppelen stuurt een testbericht en bewaart het adres versleuteld', async () => {
    const k = await addMeldkanaal(p, eigenaar, org, { soort: 'slack', adres: SLACK, naam: 'IT-partner', drempel: 'crit' }, { fetch: fakeFetch });
    expect(k).toMatchObject({ naam: 'IT-partner', adresEind: `…${SLACK.slice(-6)}`, drempel: 'crit', actief: true });
    expect(posts.at(-1)!.url).toBe(SLACK);
    const row = await one<{ url_versleuteld: string }>(p.pool, 'SELECT url_versleuteld FROM meldkanaal WHERE id = $1', [k.id]);
    expect(row!.url_versleuteld).not.toContain('hooks.slack.com');
    const lijst = await listMeldkanalen(p, lezer.userId, org);
    expect(lijst).toMatchObject({ kanMaken: false, kluis: true });
    expect(JSON.stringify(lijst)).not.toContain('abcdefXYZ');
    await expect(addMeldkanaal(p, lezer, org, { soort: 'slack', adres: SLACK }, { fetch: fakeFetch })).rejects.toThrow('rol');
  });

  it('testbericht komt niet aan: niet gekoppeld', async () => {
    antwoord = 404;
    await expect(addMeldkanaal(p, eigenaar, org, { soort: 'teams', adres: TEAMS }, { fetch: fakeFetch })).rejects.toThrow('HTTP 404');
    antwoord = 200;
  });

  it('melden volgt de drempel; fouten tellen op tot het kanaal uitgaat', async () => {
    posts.length = 0;
    const m = { titel: 'Er is iets veranderd', regels: ['x'], link: 'https://app.qbicle.test' };
    expect(await meldViaKanalen(p.pool, p.kluis, org, { ...m, ernst: 'warn' }, { fetch: fakeFetch })).toEqual({ verstuurd: 0, mislukt: 0, overgeslagen: 0 });
    expect(await meldViaKanalen(p.pool, p.kluis, org, { ...m, ernst: 'crit' }, { fetch: fakeFetch })).toEqual({ verstuurd: 1, mislukt: 0, overgeslagen: 0 });
    antwoord = 500;
    for (let i = 0; i < MAX_FOUTEN; i++) await meldViaKanalen(p.pool, p.kluis, org, { ...m, titel: `Fout ${i}`, ernst: 'crit' }, { fetch: fakeFetch });
    antwoord = 200;
    const [k] = (await listMeldkanalen(p, eigenaar.userId, org)).kanalen;
    expect(k).toMatchObject({ actief: false, laatsteFout: 'HTTP 500' });
    await removeMeldkanaal(p, eigenaar, org, k!.id);
    expect((await listMeldkanalen(p, eigenaar.userId, org)).kanalen).toEqual([]);
  });
});
