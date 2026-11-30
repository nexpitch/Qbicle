import { describe, expect, it } from 'vitest';
import { leesRdap, rdapVoor } from '../src/rdap.ts';
import { fakeNet } from './fake-net.ts';

const org = (rol: string, naam: string, extra: unknown[] = []) => ({
  roles: [rol],
  vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['kind', {}, 'text', 'org'], ['fn', {}, 'text', naam], ...extra]],
});

const VOORBEELD = {
  events: [
    { eventAction: 'registration', eventDate: '2019-04-02T10:00:00Z' },
    { eventAction: 'last changed', eventDate: '2026-01-01T00:00:00Z' },
  ],
  entities: [
    { ...org('registrar', 'Voorbeeld Registrar B.V.'), entities: [{ roles: ['abuse'], vcardArray: ['vcard', [['email', {}, 'text', 'abuse@registrar.example']]] }] },
    org('registrant', 'Ander Bedrijf B.V.'),
  ],
};

describe('RDAP (houder en leeftijd van een domein)', () => {
  it('leest registratiedatum, organisatie als houder, registrar en misbruikadres', () => {
    expect(leesRdap(VOORBEELD as never)).toEqual({
      geregistreerdOp: '2019-04-02T10:00:00Z',
      houder: 'Ander Bedrijf B.V.',
      registrar: 'Voorbeeld Registrar B.V.',
      misbruikAdres: 'abuse@registrar.example',
    });
  });

  it('toont nooit de naam van een persoon, en geen afgeschermde houder', () => {
    const persoon = { entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['kind', {}, 'text', 'individual'], ['fn', {}, 'text', 'Jan Jansen']]] }] };
    expect(leesRdap(persoon as never).houder).toBeNull();
    const afgeschermd = { entities: [org('registrant', 'REDACTED FOR PRIVACY')] };
    expect(leesRdap(afgeschermd as never).houder).toBeNull();
    expect(leesRdap({}).geregistreerdOp).toBeNull();
  });

  it('volgt de doorverwijzing van rdap.org naar de registry (alleen https)', async () => {
    const net = fakeNet({
      http: {
        'https://rdap.org/domain/nexpitch.co': { status: 302, headers: { location: 'https://rdap.registry.example/domain/nexpitch.co' } },
        'https://rdap.registry.example/domain/nexpitch.co': { body: JSON.stringify(VOORBEELD) },
      },
    });
    expect((await rdapVoor(net, 'nexpitch.co'))?.houder).toBe('Ander Bedrijf B.V.');
    const http = fakeNet({ http: { 'https://rdap.org/domain/x.co': { status: 302, headers: { location: 'http://onveilig.example/x' } } } });
    expect(await rdapVoor(http, 'x.co')).toBeNull();
  });

  it('geen antwoord of onzin: null, de controle gaat gewoon door', async () => {
    expect(await rdapVoor(fakeNet({}), 'nexpitch.co')).toBeNull();
    expect(await rdapVoor(fakeNet({ http: { 'https://rdap.org/domain/a.co': { body: 'geen json' } } }), 'a.co')).toBeNull();
  });
});
