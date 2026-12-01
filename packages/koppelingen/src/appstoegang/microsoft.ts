import { GraphClient, GraphFout, redenVanGraph } from '../microsoft365/graph.ts';
import type { M365Ruw } from '../microsoft365/controles.ts';
import type { AccountRuw, AppRuw, AppsToegangRuw } from './beoordeel.ts';

/**
 * Microsoft 365: welke apps van andere partijen hebben toegang, en met welke rechten.
 *
 * Twee soorten toestemming:
 *   - Gedelegeerd (oauth2PermissionGrants): een medewerker of beheerder liet de app toe "namens mij".
 *     Microsoft geeft deze lijst aan een app alleen vrij met Directory.Read.All.
 *   - Applicatierecht (appRoleAssignedTo op Graph, Exchange en SharePoint): de app kan zonder
 *     ingelogde medewerker bij de gegevens van iedereen. Daarvoor is Application.Read.All genoeg.
 *
 * Extra recht bovenop de zes van de M365-koppeling: Directory.Read.All (alleen-lezen, geen mail of
 * bestanden). Keuze bij Erik; met alleen Application.Read.All werkt dit ook, maar dan zijn de
 * gedelegeerde toestemmingen "niet gecontroleerd". Zie docs/apps-met-toegang.md.
 */

export const APPS_RECHTEN = ['Directory.Read.All'] as const;
/** Ook goed: smaller, maar dan zien we alleen applicatierechten. */
export const APPS_RECHTEN_SMAL = ['Application.Read.All'] as const;

/** Tenants van Microsoft zelf: hun eigen apps (Teams, Outlook, enz.) tonen we niet. */
export const MICROSOFT_TENANTS = ['f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47'];

/** Bronnen van rechten: Microsoft Graph, Exchange Online, SharePoint Online. */
export const RESOURCE_APPS = ['00000003-0000-0000-c000-000000000000', '00000002-0000-0ff1-ce00-000000000000', '00000003-0000-0ff1-ce00-000000000000'];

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
export function appsUitM365(sps: MsServicePrincipal[], grants: MsGrant[] | null, rollen: { resource: MsServicePrincipal; toewijzingen: MsAppRol[] }[], eigenAppId?: string): AppRuw[] {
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
    if (eigenAppId && sp?.appId === eigenAppId) continue; // Qbicle zelf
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

/**
 * Leest de apps. `accounts` en de laatste inlog nemen we over uit de gewone M365-ronde
 * (leesM365), zodat we niets dubbel opvragen.
 */
export async function leesM365AppsToegang(c: GraphClient, m: Pick<M365Ruw, 'gebruikers' | 'laatsteInlogBekend' | 'fouten'>, opties: { eigenAppId?: string } = {}): Promise<AppsToegangRuw> {
  const fouten: Record<string, string> = {};
  let apps: AppRuw[] | null = null;
  let appsDeels: string | undefined;
  try {
    const sps = await c.alles<MsServicePrincipal>('/servicePrincipals?$select=id,appId,displayName,appOwnerOrganizationId,verifiedPublisher,servicePrincipalType&$top=999', 10_000);
    const rollen: { resource: MsServicePrincipal; toewijzingen: MsAppRol[] }[] = [];
    for (const appId of RESOURCE_APPS) {
      try {
        const r = await c.get<{ value?: MsServicePrincipal[] }>(`/servicePrincipals?$filter=${encodeURIComponent(`appId eq '${appId}'`)}&$select=id,appId,appRoles`);
        const resource = r.value?.[0];
        if (!resource) continue; // Bijv. geen SharePoint in deze tenant.
        rollen.push({ resource, toewijzingen: await c.alles<MsAppRol>(`/servicePrincipals/${encodeURIComponent(resource.id)}/appRoleAssignedTo?$top=999`, 5_000) });
      } catch (e) {
        if (e instanceof GraphFout && e.soort === 'niet_gevonden') continue;
        throw e;
      }
    }
    let grants: MsGrant[] | null = null;
    try {
      grants = await c.alles<MsGrant>('/oauth2PermissionGrants?$top=999', 20_000);
    } catch (e) {
      if (!(e instanceof GraphFout) || e.soort !== 'geen_recht') throw e;
      appsDeels = 'Apps die medewerkers zelf toelieten konden we niet lezen: Microsoft geeft die lijst alleen met het leesrecht Directory.Read.All.';
    }
    apps = appsUitM365(sps, grants, rollen, opties.eigenAppId);
  } catch (e) {
    fouten.apps = e instanceof GraphFout && e.soort === 'geen_recht' ? 'Geen leesrecht op de lijst met apps (Application.Read.All of Directory.Read.All).' : redenVanGraph(e);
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
  return { bron: 'microsoft365', apps, ...(appsDeels ? { appsDeels } : {}), accounts, laatsteInlogBekend: m.laatsteInlogBekend, fouten };
}

function laatste(s: { lastSignInDateTime?: string | null; lastNonInteractiveSignInDateTime?: string | null } | null | undefined): string | null {
  const a = s?.lastSignInDateTime ? Date.parse(s.lastSignInDateTime) : 0;
  const b = s?.lastNonInteractiveSignInDateTime ? Date.parse(s.lastNonInteractiveSignInDateTime) : 0;
  const m = Math.max(a, b);
  return m > 0 ? new Date(m).toISOString() : null;
}
