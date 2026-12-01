import type { Fetch } from '../google/client.ts';
import { GraphClient, M365_RECHTEN } from './graph.ts';
import { APPS_TEST_CLIENT, testAppsM365 } from '../appstoegang/testmodus.ts';
import { GLOBALE_BEHEERDER, OUDE_METHODEN, type M365Beleid, type M365Gebruiker, type M365RolToewijzing, type M365Ruw } from './controles.ts';

/**
 * Testmodus (QBICLE_M365=test of --test): een nagemaakte Microsoft Graph zonder netwerk.
 * De hele leesroute draait echt (token met claims, paginering, 429, licentiefouten), alleen de
 * antwoorden komen uit de voorbeelden hieronder. Niets hiervan is echte data.
 *
 * Varianten:
 *   normaal          Business Premium (Entra ID P1), een mix van goed en fout, zoals bij veel MKB
 *   zonder_p1        Business Standard: MFA per account en laatste inlog geeft Microsoft niet vrij
 *                    (twee globale beheerders, geen ongebruikte gasten: dan blijft het eerlijk "niet gecontroleerd")
 *   alles_goed       alles in orde
 *   te_veel_rechten  de klant gaf ook Mail.Read en Directory.ReadWrite.All
 *   ander_bedrijf    de tenant heeft andere domeinen dan de organisatie in Qbicle
 *   druk             Microsoft vraagt één keer om te wachten (429) per lijst
 */

export type M365TestVariant = 'normaal' | 'zonder_p1' | 'alles_goed' | 'te_veel_rechten' | 'ander_bedrijf' | 'druk';
export const M365_TEST_VARIANTEN: M365TestVariant[] = ['normaal', 'zonder_p1', 'alles_goed', 'te_veel_rechten', 'ander_bedrijf', 'druk'];

export const M365_TEST_TENANT = '11111111-2222-4333-8444-555555555555';
export const M365_TEST_NU = new Date('2026-12-01T10:00:00Z');
const dagenTerug = (d: number) => new Date(M365_TEST_NU.getTime() - d * 86_400_000).toISOString();

interface Persoon extends M365Gebruiker {
  mfa: boolean;
  laatste?: number;
}

function personen(v: M365TestVariant): Persoon[] {
  const goed = v === 'alles_goed';
  const p = (upn: string, x: Partial<Persoon> & { mfa: boolean }): Persoon => ({
    id: `u-${upn.split('@')[0]!.replace(/[^a-z0-9]/gi, '')}`,
    userPrincipalName: upn,
    userType: 'Member',
    accountEnabled: true,
    createdDateTime: dagenTerug(800),
    ...x,
    signInActivity: x.laatste === undefined ? null : { lastSignInDateTime: dagenTerug(x.laatste), lastNonInteractiveSignInDateTime: null },
  });
  const lijst = [
    p('eigenaar@voorbeeld.nl', { mfa: true, laatste: 0 }),
    p('it@voorbeeld.nl', { mfa: goed, laatste: 2 }),
    p('boekhouding@voorbeeld.nl', { mfa: true, laatste: 1 }),
    p('sanne@voorbeeld.nl', { mfa: true, laatste: 0 }),
    p('joost@voorbeeld.nl', { mfa: goed, laatste: 4 }),
    p('balie@voorbeeld.nl', { mfa: goed, laatste: 3 }),
    p('stagiair2025@voorbeeld.nl', { mfa: true, laatste: goed ? 10 : 200 }),
    p('oud-medewerker@voorbeeld.nl', { mfa: false, laatste: 500, accountEnabled: false }),
    p('info@voorbeeld.nl', { mfa: false, accountEnabled: false }), // gedeelde mailbox: inloggen staat uit
    p('ontwerper_studio-x.nl#EXT#@voorbeeld.onmicrosoft.com', { mfa: false, userType: 'Guest', externalUserState: 'Accepted', createdDateTime: dagenTerug(300), laatste: 12 }),
  ];
  if (!goed && v !== 'zonder_p1') {
    lijst.push(
      p('accountant_cijfers.nl#EXT#@voorbeeld.onmicrosoft.com', { mfa: false, userType: 'Guest', externalUserState: 'PendingAcceptance', externalUserStateChangeDateTime: dagenTerug(75), createdDateTime: dagenTerug(75) }),
      p('webbouwer_oud.nl#EXT#@voorbeeld.onmicrosoft.com', { mfa: false, userType: 'Guest', externalUserState: 'Accepted', createdDateTime: dagenTerug(600), laatste: 400 }),
    );
  }
  return lijst;
}

const ROL_EXCHANGE = '29232cdf-9323-42fd-ade2-1d097af3e4de';
function rollen(v: M365TestVariant, ps: Persoon[]): M365RolToewijzing[] {
  const u = (upn: string) => ps.find((x) => x.userPrincipalName === upn)!;
  const toewijzing = (rol: string, upn: string): M365RolToewijzing => ({ roleDefinitionId: rol, principal: { '@odata.type': '#microsoft.graph.user', id: u(upn).id, userPrincipalName: upn } });
  if (v === 'alles_goed' || v === 'zonder_p1') return [toewijzing(GLOBALE_BEHEERDER, 'eigenaar@voorbeeld.nl'), toewijzing(GLOBALE_BEHEERDER, 'it@voorbeeld.nl'), toewijzing(ROL_EXCHANGE, 'boekhouding@voorbeeld.nl')];
  return [
    toewijzing(GLOBALE_BEHEERDER, 'eigenaar@voorbeeld.nl'),
    toewijzing(GLOBALE_BEHEERDER, 'it@voorbeeld.nl'),
    toewijzing(GLOBALE_BEHEERDER, 'boekhouding@voorbeeld.nl'),
    toewijzing(GLOBALE_BEHEERDER, 'sanne@voorbeeld.nl'),
    toewijzing(GLOBALE_BEHEERDER, 'joost@voorbeeld.nl'),
    toewijzing(ROL_EXCHANGE, 'balie@voorbeeld.nl'),
    // Een rol die niet bevoorrecht is (Rapportenlezer): telt niet mee.
    { roleDefinitionId: '4a5d8f65-41da-4de4-8968-e035b65339cf', principal: { '@odata.type': '#microsoft.graph.user', id: u('sanne@voorbeeld.nl').id, userPrincipalName: 'sanne@voorbeeld.nl' } },
  ];
}

function beleid(v: M365TestVariant): M365Beleid[] {
  if (v === 'zonder_p1') return [];
  const mfaBeheerders: M365Beleid = {
    displayName: 'MFA voor beheerders',
    state: 'enabled',
    conditions: { users: { includeRoles: [GLOBALE_BEHEERDER] }, applications: { includeApplications: ['All'] }, clientAppTypes: ['all'] },
    grantControls: { builtInControls: ['mfa'] },
  };
  if (v !== 'alles_goed') return [mfaBeheerders, { displayName: 'Oude inlogmethoden blokkeren (alleen rapport)', state: 'enabledForReportingButNotEnforced', conditions: { users: { includeUsers: ['All'] }, applications: { includeApplications: ['All'] }, clientAppTypes: ['exchangeActiveSync', 'other'] }, grantControls: { builtInControls: ['block'] } }];
  return [
    mfaBeheerders,
    { displayName: 'MFA voor iedereen', state: 'enabled', conditions: { users: { includeUsers: ['All'], excludeUsers: ['u-noodaccount'] }, applications: { includeApplications: ['All'] }, clientAppTypes: ['all'] }, grantControls: { builtInControls: ['mfa'] } },
    { displayName: 'Oude inlogmethoden blokkeren', state: 'enabled', conditions: { users: { includeUsers: ['All'] }, applications: { includeApplications: ['All'] }, clientAppTypes: ['exchangeActiveSync', 'other'] }, grantControls: { builtInControls: ['block'] } },
  ];
}

const DOORSTUREN_ID = 'BlockMailForward';
function secureScore(v: M365TestVariant) {
  const goed = v === 'alles_goed';
  return {
    score: { currentScore: goed ? 61 : 23, maxScore: 80, controlScores: [{ controlName: DOORSTUREN_ID, score: goed ? 8 : 0 }, { controlName: 'AdminMFAV2', score: goed ? 10 : 5 }] },
    profielen: [
      { id: DOORSTUREN_ID, title: 'Block mail forwarding to external domains', maxScore: 8 },
      { id: 'AdminMFAV2', title: 'Ensure multifactor authentication is enabled for all users in administrative roles', maxScore: 10 },
    ],
  };
}

function oudeInlogs(v: M365TestVariant) {
  if (v === 'alles_goed') return [];
  return [
    { userPrincipalName: 'joost@voorbeeld.nl', clientAppUsed: 'IMAP4', status: { errorCode: 0 } },
    { userPrincipalName: 'joost@voorbeeld.nl', clientAppUsed: 'IMAP4', status: { errorCode: 0 } },
    { userPrincipalName: 'balie@voorbeeld.nl', clientAppUsed: 'Authenticated SMTP', status: { errorCode: 0 } },
    { userPrincipalName: 'it@voorbeeld.nl', clientAppUsed: 'POP3', status: { errorCode: 50126 } }, // mislukt: telt niet
  ];
}

const domeinen = (v: M365TestVariant) =>
  v === 'ander_bedrijf'
    ? [{ name: 'ander-bedrijf.nl', isDefault: true, isInitial: false }, { name: 'anderbedrijf.onmicrosoft.com', isDefault: false, isInitial: true }]
    : [{ name: 'voorbeeld.nl', isDefault: true, isInitial: false }, { name: 'voorbeeld-shop.nl', isDefault: false, isInitial: false }, { name: 'voorbeeld.onmicrosoft.com', isDefault: false, isInitial: true }];

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const geenP1 = () => json(403, { error: { code: 'Authentication_RequestFromNonPremiumTenantOrB2CTenant', message: 'Neither tenant is B2C or tenant doesn’t have premium license' } });
const fakeJwt = (claims: object) => `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.`;

/** Velden die Graph terugstuurt (zonder onze hulpvelden mfa/laatste). */
const alsGraph = (p: Persoon, metInlog: boolean): M365Gebruiker => {
  const { mfa: _m, laatste: _l, signInActivity, ...rest } = p;
  return metInlog ? { ...rest, signInActivity } : rest;
};

/** Nagemaakte Graph. `verzoeken` houdt bij welke adressen zijn opgevraagd (voor tests). */
export function m365TestFetch(variant: M365TestVariant = 'normaal', verzoeken: string[] = []): Fetch {
  const ps = personen(variant);
  const p1 = variant !== 'zonder_p1';
  const al429 = new Set<string>();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    verzoeken.push(url.href);
    if (url.hostname === 'login.microsoftonline.com') {
      if (!url.pathname.startsWith(`/${M365_TEST_TENANT}/`)) return json(400, { error: 'invalid_request', error_codes: [90002] });
      // De aparte app voor Apps met toegang heeft alleen Directory.Read.All.
      const client = new URLSearchParams(String(init?.body ?? '')).get('client_id');
      const apps = client === APPS_TEST_CLIENT;
      const basis = apps ? ['Directory.Read.All'] : [...M365_RECHTEN];
      const roles = variant === 'te_veel_rechten' ? [...basis, 'Mail.Read', 'Directory.ReadWrite.All'] : basis;
      return json(200, { token_type: 'Bearer', expires_in: 3599, access_token: fakeJwt({ tid: M365_TEST_TENANT, roles, appid: apps ? APPS_TEST_CLIENT : '00000000-0000-4000-8000-000000000abc' }) });
    }
    if (url.hostname !== 'graph.microsoft.com') return json(404, {});
    const pad = url.pathname.replace(/^\/v1\.0/, '');
    if (variant === 'druk' && !al429.has(pad)) {
      al429.add(pad);
      return json(429, { error: { code: 'TooManyRequests' } }, { 'retry-after': '1' });
    }
    if (pad === '/organization') return json(200, { value: [{ displayName: variant === 'ander_bedrijf' ? 'Ander Bedrijf BV' : 'Voorbeeld BV', verifiedDomains: domeinen(variant) }] });
    if (pad === '/users') {
      const metInlog = (url.searchParams.get('$select') ?? '').includes('signInActivity');
      if (metInlog && !p1) return geenP1();
      // Twee pagina's, om de paginering te testen.
      if (url.searchParams.get('$skiptoken') === 'p2') return json(200, { value: ps.slice(6).map((x) => alsGraph(x, metInlog)) });
      const volgende = new URL(url.href);
      volgende.searchParams.set('$skiptoken', 'p2');
      return json(200, { value: ps.slice(0, 6).map((x) => alsGraph(x, metInlog)), '@odata.nextLink': volgende.href });
    }
    if (pad === '/reports/authenticationMethods/userRegistrationDetails') {
      if (!p1) return geenP1();
      return json(200, { value: ps.map((x) => ({ id: x.id, userPrincipalName: x.userPrincipalName, isMfaRegistered: x.mfa, userType: x.userType === 'Guest' ? 'guest' : 'member' })) });
    }
    if (pad === '/policies/identitySecurityDefaultsEnforcementPolicy') return json(200, { isEnabled: false });
    if (pad === '/identity/conditionalAccess/policies') return p1 ? json(200, { value: beleid(variant) }) : geenP1();
    if (pad === '/roleManagement/directory/roleAssignments') return json(200, { value: rollen(variant, ps) });
    if (pad === '/security/secureScores') return json(200, { value: [secureScore(variant).score] });
    if (pad === '/security/secureScoreControlProfiles') return json(200, { value: secureScore(variant).profielen });
    // Apps met toegang (marktdienst 3): bedrijfstoepassingen, toestemmingen en applicatierechten.
    const apps = testAppsM365(variant === 'alles_goed');
    if (pad === '/servicePrincipals') {
      const filter = url.searchParams.get('$filter') ?? '';
      const appId = /appId eq '([^']+)'/.exec(filter)?.[1];
      return json(200, { value: appId ? apps.sps.filter((x) => x.appId === appId) : apps.sps.map(({ appRoles: _r, ...x }) => x) });
    }
    const toegewezen = /^\/servicePrincipals\/([^/]+)\/appRoleAssignedTo$/.exec(pad);
    if (toegewezen) return json(200, { value: apps.rollen.find((x) => x.resource.id === decodeURIComponent(toegewezen[1]!))?.toewijzingen ?? [] });
    if (pad === '/oauth2PermissionGrants') return json(200, { value: apps.grants });
    if (pad === '/auditLogs/signIns') return p1 ? json(200, { value: oudeInlogs(variant) }) : geenP1();
    return json(404, { error: { code: 'Request_ResourceNotFound', message: `Niet in de testdata: ${pad}` } });
  }) as Fetch;
}

export function m365TestClient(variant: M365TestVariant = 'normaal', verzoeken?: string[]): GraphClient {
  return new GraphClient({ tenantId: M365_TEST_TENANT, clientId: '00000000-0000-4000-8000-000000000abc', clientSecret: 'test-geheim', fetch: m365TestFetch(variant, verzoeken), wacht: async () => {}, nu: () => M365_TEST_NU });
}

/** De aparte app "Qbicle Apps met toegang" tegen dezelfde nagemaakte Graph. */
export function m365AppsTestClient(variant: M365TestVariant = 'normaal', verzoeken?: string[]): GraphClient {
  return new GraphClient({ tenantId: M365_TEST_TENANT, clientId: APPS_TEST_CLIENT, clientSecret: 'test-geheim-apps', fetch: m365TestFetch(variant, verzoeken), wacht: async () => {}, nu: () => M365_TEST_NU });
}

/** Geverifieerde domeinen van de voorbeeldorganisatie in Qbicle. */
export const M365_TEST_DOMEINEN = ['voorbeeld.nl'];

/**
 * Dezelfde voorbeelddata, direct als ruwe uitkomst (zonder nagemaakt netwerk), voor de teststand
 * van de klantpagina Koppelingen, die synchroon werkt. Een test bewaakt dat dit gelijk is aan
 * wat leesM365 via de nagemaakte Graph oplevert.
 */
export function testRuwM365(variant: M365TestVariant = 'normaal'): M365Ruw {
  const ps = personen(variant);
  const p1 = variant !== 'zonder_p1';
  const ss = secureScore(variant);
  const profiel = new Map(ss.profielen.map((x) => [x.id, x]));
  const teVeel = variant === 'te_veel_rechten' ? ['Directory.ReadWrite.All', 'Mail.Read'] : [];
  const geenP1Tekst = 'Hiervoor is Microsoft Entra ID P1 nodig (zit in Microsoft 365 Business Premium).';
  return {
    tenantId: M365_TEST_TENANT,
    organisatie: { naam: variant === 'ander_bedrijf' ? 'Ander Bedrijf BV' : 'Voorbeeld BV', domeinen: domeinen(variant) },
    gebruikers: ps.map((x) => alsGraph(x, p1)),
    laatsteInlogBekend: p1,
    registraties: p1 ? ps.map((x) => ({ id: x.id, userPrincipalName: x.userPrincipalName, isMfaRegistered: x.mfa })) : null,
    securityDefaults: false,
    beleid: beleid(variant),
    rollen: rollen(variant, ps),
    secureScore: { score: ss.score.currentScore, max: ss.score.maxScore, maatregelen: ss.score.controlScores.map((x) => ({ id: x.controlName, titel: profiel.get(x.controlName)?.title ?? x.controlName, score: x.score, max: profiel.get(x.controlName)?.maxScore ?? 0 })) },
    oudeInlogs: p1 ? oudeInlogs(variant).filter((x) => x.status.errorCode === 0 && OUDE_METHODEN.includes(x.clientAppUsed)).map((x) => ({ upn: x.userPrincipalName, methode: x.clientAppUsed })) : null,
    fouten: p1 ? {} : { 'laatste inlog': 'Microsoft geeft de laatste inlog alleen vrij met Entra ID P1 (zit in Business Premium).', 'mfa-registratie': geenP1Tekst, inloglogboek: geenP1Tekst },
    teVeelRechten: teVeel,
    ontbrekendeRechten: [],
  };
}
