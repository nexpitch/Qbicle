import { describe, expect, it } from 'vitest';
import { domeinVerloopCheck } from '../src/checks/domeinverloop.ts';
import { leesRdap } from '../src/rdap.ts';
import type { CheckContext } from '../src/types.ts';
import { fakeNet } from './fake-net.ts';

const NU = new Date('2026-12-02T12:00:00Z');

function ctx(domein: string, rdap: unknown | null, org = domein): CheckContext {
  const net = fakeNet({ http: rdap === null ? {} : { [`https://rdap.org/domain/${org}`]: { body: JSON.stringify(rdap) } } });
  const memo = new Map<string, Promise<unknown>>();
  return {
    domain: domein,
    orgDomain: org,
    net,
    now: NU,
    asset: { type: 'domein', value: domein, source: 'opgegeven', visibility: 'primair' },
    memo: <T,>(k: string, fn: () => Promise<T>) => {
      if (!memo.has(k)) memo.set(k, fn());
      return memo.get(k) as Promise<T>;
    },
  } as unknown as CheckContext;
}

const met = (verloopt?: string, status?: string[]) => ({
  events: verloopt ? [{ eventAction: 'expiration', eventDate: verloopt }] : [],
  ...(status ? { status } : {}),
  entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Voorbeeld Registrar']]] }],
});

describe('domeinverloop', () => {
  it('leest verloopdatum en status uit RDAP', () => {
    const r = leesRdap({ events: [{ eventAction: 'expiration', eventDate: '2027-01-01T00:00:00Z' }], status: ['Active', 'client transfer prohibited'] });
    expect(r.verlooptOp).toBe('2027-01-01T00:00:00Z');
    expect(r.status).toEqual(['active', 'client transfer prohibited']);
  });

  it('ver weg: in orde, met de datum', async () => {
    const o = await domeinVerloopCheck.run(ctx('voorbeeld.com', met('2027-11-01T00:00:00Z', ['active'])));
    expect(o.outcome).toBe('ok');
    expect(o.message).toContain('2027');
  });

  it('binnen 30 dagen: mogelijk, vraag om automatisch verlengen te controleren', async () => {
    const o = await domeinVerloopCheck.run(ctx('voorbeeld.com', met('2026-12-20T00:00:00Z', ['active'])));
    expect(o.outcome).toBe('finding');
    expect(o.findings![0]!.key).toBe('domein.verloopt_binnenkort');
    expect(o.findings![0]!.certainty).toBe('mogelijk');
    expect(o.findings![0]!.detail).toContain('Voorbeeld Registrar');
  });

  it('opzegfase of geblokkeerd: vastgesteld', async () => {
    const a = await domeinVerloopCheck.run(ctx('voorbeeld.com', met('2026-11-01T00:00:00Z', ['redemption period'])));
    expect(a.findings![0]).toMatchObject({ key: 'domein.opzegfase', certainty: 'vastgesteld' });
    const b = await domeinVerloopCheck.run(ctx('voorbeeld.com', met('2027-11-01T00:00:00Z', ['client hold'])));
    expect(b.findings![0]).toMatchObject({ key: 'domein.geblokkeerd', certainty: 'vastgesteld' });
  });

  it('.nl zonder verloopdatum: eerlijk niet van toepassing, nooit "in orde"', async () => {
    const o = await domeinVerloopCheck.run(ctx('voorbeeld.nl', met(undefined, ['active'])));
    expect(o.outcome).toBe('not_applicable');
    expect(o.message).toContain('SIDN');
  });

  it('geen antwoord: onbekend; subdomein: niet van toepassing', async () => {
    expect((await domeinVerloopCheck.run(ctx('voorbeeld.com', null))).outcome).toBe('unknown');
    expect((await domeinVerloopCheck.run(ctx('shop.voorbeeld.com', met('2027-01-01T00:00:00Z'), 'voorbeeld.com'))).outcome).toBe('not_applicable');
  });
});
