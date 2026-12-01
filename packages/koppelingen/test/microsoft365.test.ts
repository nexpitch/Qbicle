import { describe, expect, it } from 'vitest';
import {
  beoordeelM365,
  controleerTenantDomeinen,
  GraphClient,
  GraphFout,
  KoppelingenTeststand,
  leesbaarAdres,
  leesM365,
  leesM365VoorOrganisatie,
  M365_RECHTEN,
  M365_TEST_DOMEINEN,
  M365_TEST_NU,
  M365_TEST_TENANT,
  M365_TEST_VARIANTEN,
  m365TestClient,
  m365TestFetch,
  testRuwM365,
  TenantFout,
  vindKoppeling,
  type M365Ruw,
} from '../src/index.ts';

const controle = (u: ReturnType<typeof beoordeelM365>, code: string) => u.controles.find((c) => c.code === code)!;

describe('Microsoft 365: rechten', () => {
  it('vraagt zes alleen-lezen rechten, nooit iets dat inhoud leest of wijzigt', () => {
    expect(M365_RECHTEN).toHaveLength(6);
    for (const r of M365_RECHTEN) {
      expect(r).toMatch(/\.Read(\.All|\.Directory)?$/);
      expect(r).not.toMatch(/Write|^Mail\.|^Files\.|^Sites\.|^Chat|^Calendars|MailboxSettings|UserAuthenticationMethod/);
    }
  });

  it('de catalogus toont precies dezelfde rechten als de code vraagt', () => {
    const k = vindKoppeling('microsoft365')!;
    expect(k.rechten.map((r) => r.naam).sort()).toEqual([...M365_RECHTEN].sort());
    expect(k.beta?.versie).toMatch(/^microsoft365-beta-/);
    expect(k.zien).toHaveLength(5);
  });
});

describe('Microsoft 365: lezen via de nagemaakte Graph', () => {
  it('leest alles met één token, volgt paginering en blijft op graph.microsoft.com', async () => {
    const verzoeken: string[] = [];
    const r = await leesM365(m365TestClient('normaal', verzoeken), M365_TEST_NU);
    expect(r.gebruikers).toHaveLength(12); // twee pagina's
    expect(verzoeken.filter((u) => u.includes('login.microsoftonline.com'))).toHaveLength(1);
    for (const u of verzoeken) expect(new URL(u).hostname).toMatch(/^(graph\.microsoft\.com|login\.microsoftonline\.com)$/);
    // Nooit mailboxen of inhoud.
    expect(verzoeken.some((u) => /mailFolders|messages|\/drive|\/sites|authentication\/methods/.test(u))).toBe(false);
  });

  it('levert via het netwerk hetzelfde op als de synchrone testdata (teststand)', async () => {
    for (const v of ['normaal', 'zonder_p1', 'alles_goed', 'te_veel_rechten'] as const) {
      const r = await leesM365(m365TestClient(v), M365_TEST_NU);
      expect(beoordeelM365(r, M365_TEST_NU)).toEqual(beoordeelM365(testRuwM365(v), M365_TEST_NU));
    }
  });

  it('wacht bij 429 (te veel verzoeken) en probeert opnieuw', async () => {
    const r = await leesM365(m365TestClient('druk'), M365_TEST_NU);
    expect(r.fouten).toEqual({});
    expect(r.gebruikers).toHaveLength(12);
  });

  it('meldt rechten die te ver gaan uit het token, en zet de koppeling op let op', async () => {
    const r = await leesM365(m365TestClient('te_veel_rechten'), M365_TEST_NU);
    expect(r.teVeelRechten).toEqual(['Directory.ReadWrite.All', 'Mail.Read']);
    expect(beoordeelM365(r, M365_TEST_NU).teVeelRechten).toHaveLength(2);
  });

  it('weigert een token voor een andere tenant', async () => {
    const f = m365TestFetch('normaal');
    const andere = '99999999-2222-4333-8444-555555555555';
    const vervalst: typeof fetch = async (input, init) => {
      const res = await f(input, init);
      if (!String(input).includes('login.microsoftonline.com')) return res;
      const claims = Buffer.from(JSON.stringify({ tid: andere, roles: [...M365_RECHTEN] })).toString('base64url');
      return new Response(JSON.stringify({ access_token: `x.${claims}.`, expires_in: 3600 }), { status: 200 });
    };
    const c = new GraphClient({ tenantId: M365_TEST_TENANT, clientId: 'x', clientSecret: 'y', fetch: vervalst, wacht: async () => {} });
    await expect(c.claims()).rejects.toThrow(/andere tenant/);
  });

  it('volgt geen nextLink naar een ander adres', async () => {
    const c = m365TestClient('normaal');
    await expect(c.get('https://evil.example/v1.0/users')).rejects.toBeInstanceOf(GraphFout);
    await expect(c.get('http://graph.microsoft.com/v1.0/users')).rejects.toBeInstanceOf(GraphFout);
  });

  it('accepteert geen tenant-ID die geen GUID is', () => {
    expect(() => new GraphClient({ tenantId: 'contoso.onmicrosoft.com/../x', clientId: 'a', clientSecret: 'b' })).toThrow(GraphFout);
  });

  it('geeft geen foutomschrijving van Microsoft door als het token mislukt', async () => {
    const f: typeof fetch = async () => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'AADSTS7000215: geheim abc123 ongeldig' }), { status: 401 });
    const c = new GraphClient({ tenantId: M365_TEST_TENANT, clientId: 'a', clientSecret: 'b', fetch: f });
    const e = await c.claims().catch((x: Error) => x);
    expect(e).toBeInstanceOf(GraphFout);
    expect((e as Error).message).not.toMatch(/AADSTS|abc123/);
  });
});

describe('Microsoft 365: tenantverificatie', () => {
  it('leest alleen als een eigen domein van de tenant ook in Qbicle geverifieerd is', async () => {
    const r = await leesM365VoorOrganisatie(m365TestClient('normaal'), M365_TEST_DOMEINEN, M365_TEST_NU);
    expect(r.gedeeldeDomeinen).toEqual(['voorbeeld.nl']);
  });

  it('weigert een tenant van een ander bedrijf en leest dan niets anders dan de organisatie', async () => {
    const verzoeken: string[] = [];
    await expect(leesM365VoorOrganisatie(m365TestClient('ander_bedrijf', verzoeken), M365_TEST_DOMEINEN, M365_TEST_NU)).rejects.toBeInstanceOf(TenantFout);
    const graph = verzoeken.filter((u) => u.includes('graph.microsoft.com'));
    expect(graph).toHaveLength(1);
    expect(graph[0]).toContain('/organization');
  });

  it('telt *.onmicrosoft.com en het eerste domein van de tenant nooit als bewijs', () => {
    expect(() => controleerTenantDomeinen([{ name: 'voorbeeld.onmicrosoft.com', isInitial: true }], ['voorbeeld.onmicrosoft.com'])).toThrow(TenantFout);
    expect(controleerTenantDomeinen([{ name: 'Voorbeeld.NL.' }], ['voorbeeld.nl'])).toEqual(['voorbeeld.nl']);
  });
});

describe('Microsoft 365: de vijf controles', () => {
  it('normaal (Business Premium): alle vijf vragen aandacht, met bewijs', () => {
    const u = beoordeelM365(testRuwM365('normaal'), M365_TEST_NU);
    expect(u.controles.map((c) => c.stand)).toEqual(['aandacht', 'aandacht', 'aandacht', 'aandacht', 'aandacht']);
    const codes = u.bevindingen.map((b) => b.code);
    expect(codes).toEqual(expect.arrayContaining(['m365.mfa.accounts', 'm365.mfa.niet_verplicht', 'm365.beheerders.mfa', 'm365.beheerders.te_veel', 'm365.mail.doorsturen', 'm365.oud.niet_geblokkeerd', 'm365.gasten.ongebruikt', 'm365.accounts.vergeten']));
    // Uitgeschakelde accounts (oud-medewerker, gedeelde mailbox) tellen niet mee.
    const mfa = u.bevindingen.find((b) => b.code === 'm365.mfa.accounts')!;
    expect(mfa.bewijs).toEqual(['it@voorbeeld.nl', 'joost@voorbeeld.nl', 'balie@voorbeeld.nl']);
    // Mislukte inlog met POP telt niet als gebruik.
    expect(u.bevindingen.find((b) => b.code === 'm365.oud.niet_geblokkeerd')!.bewijs.join()).not.toContain('POP3');
    // Een regel "alleen rapport" blokkeert niets.
    expect(controle(u, 'oud.inloggen').stand).toBe('aandacht');
    // Gasten met gewoon adres.
    expect(u.bevindingen.find((b) => b.code === 'm365.gasten.ongebruikt')!.bewijs[0]).toContain('accountant@cijfers.nl');
    expect(u.bevindingen[0]!.urgentie).toBe('crit');
  });

  it('alles goed: vijf keer in orde, geen bevindingen', () => {
    const u = beoordeelM365(testRuwM365('alles_goed'), M365_TEST_NU);
    expect(u.controles.every((c) => c.stand === 'in_orde')).toBe(true);
    expect(u.bevindingen).toEqual([]);
    expect(u.secureScore).toBe(76);
  });

  it('zonder Entra ID P1: wat Microsoft niet vrijgeeft is niet gecontroleerd, nooit in orde', () => {
    const u = beoordeelM365(testRuwM365('zonder_p1'), M365_TEST_NU);
    // MFA-registratie onbekend, maar wél zeker dat MFA nergens verplicht is: aandacht.
    expect(controle(u, 'mfa.iedereen').stand).toBe('aandacht');
    expect(controle(u, 'mfa.iedereen').reden).toMatch(/P1/);
    expect(u.bevindingen.some((b) => b.code === 'm365.mfa.accounts')).toBe(false);
    expect(controle(u, 'beheerders').reden).toMatch(/weten we niet of MFA/);
    expect(u.dekking.find((d) => d.onderdeel === 'laatste inlog')!.status).toBe('niet_gecontroleerd');
    expect(u.dekking.find((d) => d.onderdeel === 'mfa-registratie')!.status).toBe('niet_gecontroleerd');
    expect(u.controles.some((c) => c.stand === 'in_orde')).toBe(false);
  });

  it('niet gecontroleerd is nooit in orde, ook als niets te lezen was', () => {
    const leeg: M365Ruw = {
      tenantId: M365_TEST_TENANT,
      organisatie: null,
      gebruikers: null,
      laatsteInlogBekend: false,
      registraties: null,
      securityDefaults: null,
      beleid: null,
      rollen: null,
      secureScore: null,
      oudeInlogs: null,
      fouten: { accounts: 'Geen leesrecht voor dit onderdeel.' },
      teVeelRechten: [],
      ontbrekendeRechten: [...M365_RECHTEN],
    };
    const u = beoordeelM365(leeg, M365_TEST_NU);
    expect(u.controles).toHaveLength(5);
    expect(u.controles.every((c) => c.stand === 'niet_gecontroleerd')).toBe(true);
    expect(u.bevindingen).toEqual([]);
  });

  it('iedereen heeft MFA maar verplicht onbekend: niet gecontroleerd', () => {
    const r = testRuwM365('alles_goed');
    const u = beoordeelM365({ ...r, beleid: null, fouten: { 'voorwaardelijke toegang': 'Geen leesrecht voor dit onderdeel.' } }, M365_TEST_NU);
    expect(controle(u, 'mfa.iedereen').stand).toBe('niet_gecontroleerd');
    expect(controle(u, 'oud.inloggen').stand).toBe('niet_gecontroleerd');
  });

  it('beveiligingsstandaarden aan: MFA verplicht en oude inlogmethoden geblokkeerd', () => {
    const r = testRuwM365('normaal');
    const u = beoordeelM365({ ...r, securityDefaults: true, beleid: [] }, M365_TEST_NU);
    expect(controle(u, 'oud.inloggen').stand).toBe('in_orde');
    expect(u.bevindingen.some((b) => b.code === 'm365.mfa.niet_verplicht')).toBe(false);
  });

  it('één globale beheerder is een bevinding (buitensluiten)', () => {
    const r = testRuwM365('alles_goed');
    const u = beoordeelM365({ ...r, rollen: r.rollen!.filter((x) => x.principal?.userPrincipalName !== 'it@voorbeeld.nl') }, M365_TEST_NU);
    expect(u.bevindingen.map((b) => b.code)).toContain('m365.beheerders.een');
  });

  it('doorsturen zonder bekende Secure Score-maatregel is niet gecontroleerd', () => {
    const r = testRuwM365('alles_goed');
    const u = beoordeelM365({ ...r, secureScore: { score: 10, max: 80, maatregelen: [] } }, M365_TEST_NU);
    expect(controle(u, 'doorsturen').stand).toBe('niet_gecontroleerd');
  });

  it('gastadressen leesbaar', () => {
    expect(leesbaarAdres('jan_bedrijf.nl#EXT#@voorbeeld.onmicrosoft.com')).toBe('jan@bedrijf.nl');
    expect(leesbaarAdres('sanne@voorbeeld.nl')).toBe('sanne@voorbeeld.nl');
  });

  it('alle varianten van de testmodus draaien zonder fouten', async () => {
    for (const v of M365_TEST_VARIANTEN) {
      const r = await leesM365VoorOrganisatie(m365TestClient(v), M365_TEST_DOMEINEN, M365_TEST_NU).then(
        () => 'ok',
        (e: Error) => e.constructor.name,
      );
      expect(r).toBe(v === 'ander_bedrijf' ? 'TenantFout' : 'ok');
    }
  });
});

describe('Microsoft 365: teststand van de klantpagina', () => {
  it('toont na toestemming de vijf controles; intrekken wist ze', () => {
    const t = new KoppelingenTeststand();
    t.starten('org1', 'microsoft365', 'mkb', 'a@voorbeeld.nl');
    t.cloudGegevens('org1', 'microsoft365', { tenant: M365_TEST_TENANT }, 'a@voorbeeld.nl');
    const s = t.testToestemming('org1', 'microsoft365', 'gelukt');
    expect(s.controles).toHaveLength(5);
    expect(s.bevindingen.length).toBeGreaterThan(0);
    expect(s.secureScore).toBe(29);
    const weg = t.intrekken('org1', 'microsoft365', 'a@voorbeeld.nl');
    expect(weg.controles).toBeUndefined();
    expect(weg.cloud).toBeUndefined();
  });

  it('bèta: eerst toestemming voor precies deze versie', () => {
    const t = new KoppelingenTeststand();
    expect(() => t.starten('org1', 'microsoft365', 'mkb', 'a@voorbeeld.nl', { beta: true })).toThrow(/toestemming/);
    t.betaToestemming('org1', 'microsoft365', vindKoppeling('microsoft365')!.beta!.versie, 'a@voorbeeld.nl');
    expect(t.starten('org1', 'microsoft365', 'mkb', 'a@voorbeeld.nl', { beta: true }).status).toBe('wacht_op_it');
  });

  it('echte controle met ontbrekend recht: dat recht staat niet als gegeven', () => {
    const t = new KoppelingenTeststand();
    t.starten('org1', 'microsoft365', 'mkb', 'a@voorbeeld.nl');
    const u = beoordeelM365(testRuwM365('normaal'), M365_TEST_NU);
    const s = t.echtGecontroleerd('org1', 'microsoft365', { teVeel: [], uitkomst: u, notitie: 'x', ontbrekend: ['SecurityEvents.Read.All'] });
    expect(s.verleendeRechten).not.toContain('SecurityEvents.Read.All');
    expect(s.controles).toHaveLength(5);
  });
});
