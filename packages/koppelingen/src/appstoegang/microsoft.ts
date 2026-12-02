import { GraphClient, GraphFout, redenVanGraph } from '../microsoft365/graph.ts';
import type { M365Gebruiker, M365Ruw } from '../microsoft365/controles.ts';
import type { AccountRuw, AppRuw, AppsToegangRuw } from './beoordeel.ts';

/**
 * Microsoft 365: welke apps van andere partijen hebben toegang, en met welke rechten.
 *
 * Twee soorten toestemming:
 *   - Gedelegeerd (oauth2PermissionGrants): een medewerker of beheerder liet de app toe "namens mij".
 *     Microsoft geeft deze lijst aan een app alleen vrij met Directory.Read.All.
 *   - Applicatierecht (appRoleAssignedTo op Graph, Exchange en SharePoint).
 *
 * Borging van Directory.Read.All (Erik koos dit recht op 1-12-2026, best practices in
 * docs/apps-met-toegang.md):
 *   1. Een APARTE Entra-app "Qbicle Apps met toegang" met alleen dit recht (QBICLE_M365_APPS_CLIENT_ID).
 *      De gewone M365-app houdt zijn zes rechten; de klant geeft dit recht apart en kan apart stoppen.
 *   2. Heeft die app meer rechten dan Directory.Read.All, dan lezen we niets.
 *   3. Leesgrens in de code: deze module mag alleen /servicePrincipals en /oauth2PermissionGrants lezen,
 *      met $select op de velden die we gebruiken.
 *   4. ID's van mensen gebruiken we alleen om te tellen; ze komen niet in de uitkomst.
 */

export const APPS_RECHTEN = ['Directory.Read.All'] as const;

/** Tenants van Microsoft zelf: hun eigen apps (Teams, Outlook, enz.) tonen we niet. */
export const MICROSOFT_TENANTS = ['f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47'];

/** Bronnen van rechten: Microsoft Graph, Exchange Online, SharePoint Online. */
export const RESOURCE_APPS = ['00000003-0000-0000-c000-000000000000', '00000002-0000-0ff1-ce00-000000000000', '00000003-0000-0ff1-ce00-000000000000'];

/** Leesgrens: alleen deze paden mag Apps met toegang opvragen (de pentest kan dit nalopen). */
export const APPS_PADEN = /^\/(servicePrincipals(\?|\/[^/?]+\/appRoleAssignedTo\?)|oauth2PermissionGrants\?)/;

export interface MsServicePrincipal {
  id: string;
  appId?: string;
  displayName?: string;
  appOwnerOrganizationId?: string | null;
  verifiedPublisher?: { displayName?: string | null } | null;
  servicePrincipalType?: string;
  appRoles?: { id: string; value?: string | null }[];
}
export interface MsGrant {
  clientId: string;
  consentType?: 'AllPrincipals' | 'Principal' | string;
  principalId?: string | null;
  resourceId?: string;
  scope?: string;
}
export interface MsAppRol {
  principalId: string;
  principalType?: string;
  appRoleId: string;
  resourceId: string;
}

/** Puur: van de drie lijsten naar één regel per app. */
export function appsUitM365(sps: MsServicePrincipal[], grants: MsGrant[] | null, rollen: { resource: MsServicePrincipal; toewijzingen: MsAppRol[] }[], eigenAppIds: string[] = []): AppRuw[] {
  const perId = new Map(sps.map((s) => [s.id, s]));
  const perApp = new Map<string, { rechten: Set<string>; hele: boolean; zonder: boolean; mensen: Set<string> }>();
  const voor = (id: string) => {
    let x = perApp.get(id);
    if (!x) perApp.set(id, (x = { rechten: new Set(), hele: false, zonder: false, mensen: new Set() }));
    return x;
  };
  for (const g of grants ?? []) {
    const x = voor(g.clientId);
    for (const s of (g.scope ?? '').split(/\s+/).filter(Boolean)) x.rechten.add(s);
    if (g.consentType === 'AllPrincipals') x.hele = true;
    else if (g.principalId) x.mensen.add(g.principalId);
  }
  for (const { resource, toewijzingen } of rollen) {
    const waarde = new Map((resource.appRoles ?? []).map((r) => [r.id, r.value ?? r.id]));
    for (const t of toewijzingen) {
      if (t.principalType && t.principalType !== 'ServicePrincipal') continue;
      const x = voor(t.principalId);
      x.rechten.add(waarde.get(t.appRoleId) ?? t.appRoleId);
      x.hele = true;
      x.zonder = true;
    }
  }
  const uit: AppRuw[] = [];
  for (const [id, x] of perApp) {
    const sp = perId.get(id);
    if (sp?.appOwnerOrganizationId && MICROSOFT_TENANTS.includes(sp.appOwnerOrganizationId)) continue;
    if (sp?.appId && eigenAppIds.includes(sp.appId)) continue; // Qbicle zelf
    if (RESOURCE_APPS.includes(sp?.appId ?? '')) continue;
    uit.push({
      id,
      appId: sp?.appId,
      naam: sp?.displayName ?? 'Onbekende app',
      uitgever: sp?.verifiedPublisher?.displayName ?? null,
      rechten: [...x.rechten],
      heleOrganisatie: x.hele,
      zonderGebruiker: x.zonder,
      gebruikers: x.mensen.size,
    });
  }
  return uit;
}

type AccountsBron = Pick<M365Ruw, 'gebruikers' | 'laatsteInlogBekend' | 'fouten'>;

/**
 * Leest de apps met de aparte app "Qbicle Apps met toegang". `m` levert de accounts en de laatste
 * inlog (uit de gewone M365-app, zie leesM365Accounts of leesM365), zodat dit recht daar niet voor nodig is.
 */
export async function leesM365AppsToegang(c: GraphClient, m: AccountsBron, opties: { eigenAppIds?: string[] } = {}): Promise<AppsToegangRuw & { teVeelRechten: string[] }> {
  const fouten: Record<string, string> = {};
  let apps: AppRuw[] | null = null;
  let appsDeels: string | undefined;
  let teVeelRechten: string[] = [];
  const lees = <T>(pad: string, max: number) => {
    if (!APPS_PADEN.test(pad)) throw new GraphFout('overig', 'Buiten de leesgrens van Apps met toegang.');
    return c.alles<T>(pad, max);
  };
  try {
    const rollenToken = (await c.claims()).roles ?? [];
    teVeelRechten = rollenToken.filter((r) => !(APPS_RECHTEN as readonly string[]).includes(r)).sort();
    if (teVeelRechten.length) throw new GraphFout('geen_recht', `De app "Qbicle Apps met toegang" heeft meer rechten dan nodig (${teVeelRechten.join(', ')}). We lezen niets tot die rechten weg zijn.`);
    const sps = await lees<MsServicePrincipal>('/servicePrincipals?$select=id,appId,displayName,appOwnerOrganizationId,verifiedPublisher,servicePrincipalType&$top=999', 10_000);
    const rollen: { resource: MsServicePrincipal; toewijzingen: MsAppRol[] }[] = [];
    for (const appId of RESOURCE_APPS) {
      try {
        const [resource] = await lees<MsServicePrincipal>(`/servicePrincipals?$filter=${encodeURIComponent(`appId eq '${appId}'`)}&$select=id,appId,appRoles`, 1);
        if (!resource) continue; // Bijv. geen SharePoint in deze tenant.
        rollen.push({ resource, toewijzingen: await lees<MsAppRol>(`/servicePrincipals/${encodeURIComponent(resource.id)}/appRoleAssignedTo?$select=principalId,principalType,appRoleId,resourceId&$top=999`, 5_000) });
      } catch (e) {
        if (e instanceof GraphFout && e.soort === 'niet_gevonden') continue;
        throw e;
      }
    }
    let grants: MsGrant[] | null = null;
    try {
      grants = await lees<MsGrant>('/oauth2PermissionGrants?$select=clientId,consentType,principalId,resourceId,scope&$top=999', 20_000);
    } catch (e) {
      if (!(e instanceof GraphFout) || e.soort !== 'geen_recht') throw e;
      appsDeels = 'Apps die medewerkers zelf toelieten konden we niet lezen: Microsoft geeft die lijst alleen met het leesrecht Directory.Read.All.';
    }
    apps = appsUitM365(sps, grants, rollen, opties.eigenAppIds);
  } catch (e) {
    fouten.apps =
      e instanceof GraphFout && e.soort === 'token'
        ? 'Microsoft geeft de app "Qbicle Apps met toegang" geen toegang. Is de toestemming gegeven, en niet weer ingetrokken?'
        : e instanceof GraphFout && e.soort === 'geen_recht' && !teVeelRechten.length
          ? 'Geen leesrecht op de lijst met apps (Directory.Read.All).'
          : redenVanGraph(e);
  }
  const accounts: AccountRuw[] | null = m.gebruikers
    ? m.gebruikers.map((u) => ({
        id: u.id,
        adres: u.userPrincipalName,
        gast: u.userType === 'Guest',
        aan: u.accountEnabled !== false,
        gemaakt: u.createdDateTime ?? null,
        laatsteInlog: laatste(u.signInActivity),
        uitnodigingOpenSinds: u.externalUserState === 'PendingAcceptance' ? (u.externalUserStateChangeDateTime ?? u.createdDateTime ?? null) : null,
      }))
    : null;
  if (!accounts) fouten.accounts = m.fouten.accounts ?? 'Accounts niet gelezen.';
  if (m.fouten['laatste inlog']) fouten['laatste inlog'] = m.fouten['laatste inlog'];
  return { bron: 'microsoft365', apps, ...(appsDeels ? { appsDeels } : {}), accounts, laatsteInlogBekend: m.laatsteInlogBekend, fouten, teVeelRechten };
}

/**
 * Alleen de accounts, met de gewone M365-app (User.Read.All, AuditLog.Read.All voor de laatste inlog).
 * Voor "Opnieuw controleren" van Apps met toegang, zonder de hele M365-ronde.
 */
export async function leesM365Accounts(c: GraphClient): Promise<AccountsBron> {
  const fouten: Record<string, string> = {};
  const velden = 'id,userPrincipalName,userType,accountEnabled,createdDateTime,externalUserState,externalUserStateChangeDateTime';
  try {
    return { gebruikers: await c.alles<M365Gebruiker>(`/users?$select=${velden},signInActivity&$top=999`, 20_000), laatsteInlogBekend: true, fouten };
  } catch (e) {
    if (e instanceof GraphFout && (e.soort === 'licentie' || e.soort === 'geen_recht')) {
      fouten['laatste inlog'] = e.soort === 'licentie' ? 'Microsoft geeft de laatste inlog alleen vrij met Entra ID P1 (zit in Business Premium).' : 'Geen leesrecht op het inloglogboek (AuditLog.Read.All).';
      try {
        return { gebruikers: await c.alles<M365Gebruiker>(`/users?$select=${velden}&$top=999`, 20_000), laatsteInlogBekend: false, fouten };
      } catch (e2) {
        e = e2;
      }
    }
    fouten.accounts = redenVanGraph(e);
    return { gebruikers: null, laatsteInlogBekend: false, fouten };
  }
}

function laatste(s: { lastSignInDateTime?: string | null; lastNonInteractiveSignInDateTime?: string | null } | null | undefined): string | null {
  const a = s?.lastSignInDateTime ? Date.parse(s.lastSignInDateTime) : 0;
  const b = s?.lastNonInteractiveSignInDateTime ? Date.parse(s.lastNonInteractiveSignInDateTime) : 0;
  const m = Math.max(a, b);
  return m > 0 ? new Date(m).toISOString() : null;
}
