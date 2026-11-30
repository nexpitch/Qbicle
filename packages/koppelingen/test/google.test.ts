import { generateKeyPairSync, createVerify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  beoordeelCloud,
  beoordeelWorkspace,
  CLOUD_SCOPES,
  GoogleClient,
  GoogleFout,
  KoppelingenTeststand,
  leesCloud,
  leesSleutel,
  leesWorkspace,
  maakJwt,
  openPoorten,
  TEST_NU,
  testClient,
  GOOGLE_WORKSPACE_SCOPES_REGEL,
  KOPPELINGEN,
  vindKoppeling,
  normaliseerPolicy,
  appsUitTokens,
  cloudUitdaging,
  EigendomFout,
  leesCloudVoorOrganisatie,
  leesWorkspaceVoorOrganisatie,
  testFetch,
  testSleutelVoorTestmodus,
  VERBODEN_RECHTEN,
  WORKSPACE_SCOPES,
  type Fetch,
} from '../src/index.ts';

const codes = (u: { bevindingen: { code: string }[] }) => u.bevindingen.map((b) => b.code);

describe('Google: scopes', () => {
  it('vraagt alleen readonly-scopes en nooit Gmail- of Drive-inhoud', () => {
    for (const s of [...WORKSPACE_SCOPES, ...CLOUD_SCOPES]) {
      expect(s, s).toMatch(/readonly|read-only/);
      const kort = s.replace('https://www.googleapis.com/auth/', '');
      for (const re of VERBODEN_RECHTEN) expect(re.test(kort), s).toBe(false);
    }
  });
});

describe('Google: sleutel en JWT', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  it('leest alleen serviceaccount-sleutels', () => {
    expect(() => leesSleutel('{"type":"authorized_user"}')).toThrow(GoogleFout);
    expect(() => leesSleutel('geen json')).toThrow(/geen geldige JSON/);
    expect(leesSleutel(JSON.stringify({ type: 'service_account', client_email: 'a@b.iam.gserviceaccount.com', private_key: pem })).client_email).toBe('a@b.iam.gserviceaccount.com');
  });

  it('ondertekent de JWT met RS256 en zet sub alleen voor Workspace', () => {
    const jwt = maakJwt({ client_email: 'qb@x.iam.gserviceaccount.com', private_key: pem }, WORKSPACE_SCOPES, 'admin@voorbeeld.nl', TEST_NU);
    const [kop, claims, sig] = jwt.split('.');
    expect(createVerify('RSA-SHA256').update(`${kop}.${claims}`).verify(publicKey, Buffer.from(sig!, 'base64url'))).toBe(true);
    const c = JSON.parse(Buffer.from(claims!, 'base64url').toString());
    expect(c).toMatchObject({ iss: 'qb@x.iam.gserviceaccount.com', sub: 'admin@voorbeeld.nl', aud: 'https://oauth2.googleapis.com/token' });
    expect(c.exp - c.iat).toBe(3600);
    const zonder = JSON.parse(Buffer.from(maakJwt({ client_email: 'x', private_key: pem }, CLOUD_SCOPES, undefined, TEST_NU).split('.')[1]!, 'base64url').toString());
    expect(zonder.sub).toBeUndefined();
  });

  it('praat alleen met googleapis.com', async () => {
    const c = testClient('cloud');
    await expect(c.get('https://evil.example/x')).rejects.toThrow(/Alleen Google/);
    await expect(c.get('http://compute.googleapis.com/x')).rejects.toThrow(/Alleen Google/);
  });
});

describe('Google Workspace (testmodus)', () => {
  it('leest via de nagebootste Google en beoordeelt in gewone taal', async () => {
    const u = beoordeelWorkspace(await leesWorkspace(testClient('workspace'), TEST_NU), TEST_NU);
    expect(codes(u)).toEqual(
      expect.arrayContaining(['gw.2sv.beheerders', 'gw.2sv.accounts', 'gw.2sv.niet_verplicht', 'gw.accounts.slapend', 'gw.apps.risico', 'gw.gmail.doorsturen', 'gw.gmail.pop_imap', 'gw.drive.openbaar', 'gw.domein.niet_geverifieerd']),
    );
    expect(u.bevindingen[0]!.urgentie).toBe('crit');
    const accounts = u.bevindingen.find((b) => b.code === 'gw.2sv.accounts')!;
    // Opgeschort account telt niet mee; beheerder staat in een eigen bevinding.
    expect(accounts.titel).toBe('2 van de 6 accounts loggen in zonder tweestapsverificatie');
    expect(accounts.bewijs).not.toContain('oud-medewerker@voorbeeld.nl');
    expect(u.bevindingen.find((b) => b.code === 'gw.apps.risico')!.bewijs.join()).not.toContain('Slack');
    expect(u.bevindingen.find((b) => b.code === 'gw.gmail.pop_imap')!.titel).toBe('IMAP staat aan voor mail');
    expect(u.assets.map((a) => a.waarde)).toEqual(['voorbeeld.nl', 'voorbeeld-shop.nl', 'oude-naam.nl']);
    expect(u.dekking.every((d) => d.status === 'gecontroleerd')).toBe(true);
    expect(u.teVeelRechten).toEqual([]);
  });

  it('meldt te veel rechten als Google ons een token voor Drive-inhoud geeft', async () => {
    const u = beoordeelWorkspace(await leesWorkspace(testClient('workspace', 'te_veel_rechten'), TEST_NU), TEST_NU);
    expect(u.teVeelRechten).toEqual(['https://www.googleapis.com/auth/drive.readonly (bestanden in Drive lezen)']);
  });

  it('eerlijke dekking: onderdeel zonder recht is "niet gecontroleerd", niet "in orde"', async () => {
    const basis = testFetch();
    // Policy API weigert: instellingen niet gecontroleerd, rest wel.
    const f: Fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('cloudidentity')) return new Response(JSON.stringify({ error: { message: 'Forbidden' } }), { status: 403 });
      return basis(input, init);
    }) as Fetch;
    const c = new GoogleClient({ sleutel: testSleutelVoorTestmodus(), scopes: WORKSPACE_SCOPES, namens: 'a@voorbeeld.nl', fetch: f, nu: () => TEST_NU });
    const u = beoordeelWorkspace(await leesWorkspace(c, TEST_NU), TEST_NU);
    expect(u.dekking.find((d) => d.onderdeel === 'instellingen')).toEqual({ onderdeel: 'instellingen', status: 'niet_gecontroleerd', reden: 'Geen leesrecht voor dit onderdeel.' });
    expect(codes(u)).not.toContain('gw.gmail.doorsturen');
    expect(codes(u)).toContain('gw.2sv.accounts');
  });

  it('alles in orde: groene bevinding, geen waarschuwingen', () => {
    const u = beoordeelWorkspace(
      {
        gebruikers: [
          { primaryEmail: 'a@x.nl', isAdmin: true, isEnrolledIn2Sv: true, isEnforcedIn2Sv: true, lastLoginTime: TEST_NU.toISOString(), creationTime: TEST_NU.toISOString() },
          { primaryEmail: 'b@x.nl', isAdmin: true, isEnrolledIn2Sv: true, isEnforcedIn2Sv: true, lastLoginTime: TEST_NU.toISOString(), creationTime: TEST_NU.toISOString() },
        ],
        domeinen: [],
        apps: [],
        instellingen: [],
        fouten: {},
        teVeelRechten: [],
      },
      TEST_NU,
    );
    expect(codes(u)).toEqual(['gw.2sv.ok']);
  });
});

describe('Google Cloud (testmodus)', () => {
  it('vindt openbare opslag, open poorten en databases, en de assets', async () => {
    const u = beoordeelCloud(await leesCloud(testClient('cloud')));
    expect(codes(u)).toEqual(['gc.opslag.openbaar', 'gc.firewall.open', 'gc.sql.open', 'gc.firewall.ssh', 'gc.sql.tls', 'gc.sql.backup', 'gc.opslag.uniform', 'gc.run.openbaar']);
    expect(u.bevindingen.find((b) => b.code === 'gc.opslag.openbaar')!.bewijs).toEqual(['voorbeeld-webshop/voorbeeld-facturen-backup']);
    // publicAccessPrevention=enforced: niet openbaar en geen waarschuwing.
    expect(u.assets.find((a) => a.waarde === 'gs://voorbeeld-logs')!.openbaar).toBe(false);
    expect(u.assets.filter((a) => a.soort === 'server' || a.soort === 'ip').map((a) => a.waarde)).toEqual(['203.0.113.10', '203.0.113.99']);
    expect(u.assets.find((a) => a.soort === 'url')!.waarde).toBe('https://shop-api-abc123-ez.a.run.app');
    expect(u.teVeelRechten).toEqual([]);
  });

  it('zoekt zelf projecten als er geen project-id is, en meldt te veel rechten', async () => {
    const r = await leesCloud(testClient('cloud', 'te_veel_rechten'));
    expect(r.projecten.map((p) => p.projectId)).toEqual(['voorbeeld-webshop']);
    expect(beoordeelCloud(r).teVeelRechten).toEqual(['voorbeeld-webshop: storage.objects.get (bestanden in opslag lezen)']);
  });

  it('weigert vreemde project-id’s', async () => {
    await expect(leesCloud(testClient('cloud'), ['../../evil'])).rejects.toThrow(/Ongeldige project-id/);
  });

  it('herkent gevaarlijke poorten in reeksen en "alles"', () => {
    expect(openPoorten({ name: 'x', allowed: [{ IPProtocol: 'tcp', ports: ['3000-4000'] }] })).toEqual(['3306 (MySQL)', '3389 (extern bureaublad (RDP))']);
    expect(openPoorten({ name: 'x', allowed: [{ IPProtocol: 'all' }] })).toEqual(['alle poorten']);
    expect(openPoorten({ name: 'x', allowed: [{ IPProtocol: 'tcp', ports: ['443'] }] })).toEqual([]);
    expect(openPoorten({ name: 'x', allowed: [{ IPProtocol: 'icmp' }] })).toEqual([]);
  });
});

describe('teststand: Google gebruikt de echte beoordeling', () => {
  it('laat bevindingen uit de voorbeelddata zien', () => {
    const t = new KoppelingenTeststand(() => TEST_NU);
    t.starten('o', 'google-workspace', 'mkb', 'x');
    const s = t.testToestemming('o', 'google-workspace', 'gelukt');
    expect(s.bevindingen.some((b) => b.titel.includes('doorsturen'))).toBe(true);
    t.starten('o', 'google-cloud', 'business', 'x');
    const c = t.testToestemming('o', 'google-cloud', 'te_veel_rechten');
    expect(c.status).toBe('let_op');
    expect(c.verleendeRechten).toContain('roles/storage.objectViewer');
    expect(c.bevindingen[0]!.urgentie).toBe('crit');
  });
});

describe('eigendomscontrole (één serviceaccount voor alle klanten)', () => {
  const GEHEIM = 'test-geheim-dat-lang-genoeg-is-0123456789';
  const metLabels = (labels: Record<string, string>): Fetch => {
    const basis = testFetch();
    const f = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.hostname === 'cloudresourcemanager.googleapis.com' && url.pathname === '/v1/projects/voorbeeld-webshop')
        return new Response(JSON.stringify({ projectId: 'voorbeeld-webshop', labels }), { status: 200 });
      if (url.hostname === 'cloudresourcemanager.googleapis.com' && url.pathname === '/v1/projects') {
        return new Response(JSON.stringify({ projects: [{ projectId: 'voorbeeld-webshop', labels }, { projectId: 'van-iemand-anders', labels: {} }] }), { status: 200 });
      }
      return basis(input, init);
    }) as Fetch;
    return f;
  };
  const client = (f: Fetch, soort: 'workspace' | 'cloud') =>
    new GoogleClient({ sleutel: testSleutelVoorTestmodus(), scopes: soort === 'workspace' ? WORKSPACE_SCOPES : CLOUD_SCOPES, namens: soort === 'workspace' ? 'eigenaar@voorbeeld.nl' : undefined, fetch: f, nu: () => TEST_NU });

  it('Workspace: alleen als het hoofddomein in Qbicle geverifieerd is voor deze organisatie', async () => {
    const r = await leesWorkspaceVoorOrganisatie(testClient('workspace'), ['Voorbeeld.nl'], TEST_NU);
    expect(r.hoofddomein).toBe('voorbeeld.nl');
    expect(r.gebruikers?.length).toBeGreaterThan(0);
    // Klant A met alleen een eigen domein krijgt de omgeving van voorbeeld.nl niet te zien.
    let gelezen = false;
    const basis = testFetch();
    const f = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/users')) gelezen = true;
      return basis(input, init);
    }) as Fetch;
    await expect(leesWorkspaceVoorOrganisatie(client(f, 'workspace'), ['bedrijf-a.nl', 'voorbeeld-shop.nl'], TEST_NU)).rejects.toThrow(EigendomFout);
    expect(gelezen).toBe(false);
  });

  it('Cloud: code is uniek per organisatie en een geldige labelwaarde', () => {
    const a = cloudUitdaging('org-a', GEHEIM);
    expect(a).toMatch(/^[a-z][a-z0-9]{19}$/);
    expect(cloudUitdaging('org-b', GEHEIM)).not.toBe(a);
    expect(() => cloudUitdaging('org-a', 'kort')).toThrow(/te kort/);
  });

  it('Cloud: alleen projecten met het label van deze organisatie', async () => {
    const a = cloudUitdaging('org-a', GEHEIM);
    const r = await leesCloudVoorOrganisatie(client(metLabels({ qbicle: a }), 'cloud'), ['voorbeeld-webshop'], a);
    expect(r.projecten.map((p) => p.projectId)).toEqual(['voorbeeld-webshop']);
    // Klant B vult hetzelfde project in: label hoort bij A, dus geweigerd en niets gelezen.
    const b = cloudUitdaging('org-b', GEHEIM);
    await expect(leesCloudVoorOrganisatie(client(metLabels({ qbicle: a }), 'cloud'), ['voorbeeld-webshop'], b)).rejects.toThrow(EigendomFout);
    // Zonder project-id's: alleen projecten met het juiste label.
    const z = await leesCloudVoorOrganisatie(client(metLabels({ qbicle: a }), 'cloud'), [], a);
    expect(z.projecten.map((p) => p.projectId)).toEqual(['voorbeeld-webshop']);
  });
});

describe('Policy API: snake_case en camelCase', () => {
  it('leest enable_auto_forwarding net zo als enableAutoForwarding', () => {
    const p = normaliseerPolicy({ setting: { type: 'settings/gmail.auto_forwarding', value: { enable_auto_forwarding: true, imap_access_restriction: { allow_all_mail_clients: false } } } });
    expect(p.setting?.value).toEqual({ enableAutoForwarding: true, imapAccessRestriction: { allowAllMailClients: false } });
  });
  it('scope als losse tekst met spaties wordt per scope geteld', () => {
    const apps = appsUitTokens([{ actor: { email: 'a@x.nl' }, events: [{ name: 'authorize', parameters: [{ name: 'client_id', value: '9' }, { name: 'scope', value: 'openid https://mail.google.com/' }] }] }]);
    expect(apps[0]!.scopes).toEqual(['https://mail.google.com/', 'openid']);
  });
});

describe('stappenplan Google Workspace', () => {
  it('regel om te plakken is precies de vier scopes die we vragen', () => {
    expect(GOOGLE_WORKSPACE_SCOPES_REGEL.split(',')).toEqual(WORKSPACE_SCOPES);
    const k = vindKoppeling('google-workspace')!;
    expect(k.verdieping!.kopieer.some((x) => x.waarde === GOOGLE_WORKSPACE_SCOPES_REGEL)).toBe(true);
  });
  it('verdieping heeft per korte stap uitleg, en een mail met plek voor de link', () => {
    for (const k of KOPPELINGEN.filter((x) => x.verdieping)) {
      expect(k.verdieping!.perStap.length, k.id).toBe(k.stappen.length);
      if (k.verdieping!.schermen) expect(k.verdieping!.schermen.length, k.id).toBe(k.stappen.length);
      for (const sc of k.verdieping!.schermen ?? []) expect(sc.elementen.some((e) => e.klik), `${k.id}: ${sc.app}`).toBe(true);
      expect(k.verdieping!.mail.tekst, k.id).toContain('[link]');
      expect(k.verdieping!.fouten.length, k.id).toBeGreaterThan(2);
    }
  });
});
