import type { MsAppRol, MsGrant, MsServicePrincipal } from './microsoft.ts';

/**
 * Voorbeeldapps voor de testmodus van Microsoft 365 (nagemaakte Graph en teststand).
 * Niets hiervan is echte data. Een mix zoals bij veel MKB: een paar gewone apps, één app die
 * namens iemand mail mag versturen en een back-uptool met toegang tot alle mailboxen.
 */

/** Client-ID van de nagemaakte app "Qbicle Apps met toegang" (alleen Directory.Read.All). */
export const APPS_TEST_CLIENT = '00000000-0000-4000-8000-0000000a9905';

const MS = 'f8cdef31-a31e-4b4a-93e4-5f571e91255a';
export const GRAPH_SP: MsServicePrincipal = {
  id: 'sp-graph',
  appId: '00000003-0000-0000-c000-000000000000',
  displayName: 'Microsoft Graph',
  appOwnerOrganizationId: MS,
  appRoles: [
    { id: 'rol-mail-read', value: 'Mail.Read' },
    { id: 'rol-files-read', value: 'Files.Read.All' },
    { id: 'rol-user-read', value: 'User.Read.All' },
  ],
};
export const EXCHANGE_SP: MsServicePrincipal = {
  id: 'sp-exchange',
  appId: '00000002-0000-0ff1-ce00-000000000000',
  displayName: 'Office 365 Exchange Online',
  appOwnerOrganizationId: MS,
  appRoles: [{ id: 'rol-full-access', value: 'full_access_as_app' }],
};

export function testAppsM365(alleenGoed = false): { sps: MsServicePrincipal[]; grants: MsGrant[]; rollen: { resource: MsServicePrincipal; toewijzingen: MsAppRol[] }[] } {
  const sps: MsServicePrincipal[] = [
    GRAPH_SP,
    EXCHANGE_SP,
    { id: 'sp-teams', appId: '1fec8e78-bce4-4aaf-ab1b-5451cc387264', displayName: 'Microsoft Teams', appOwnerOrganizationId: MS },
    { id: 'sp-qbicle', appId: '00000000-0000-4000-8000-000000000abc', displayName: 'Qbicle', appOwnerOrganizationId: '99999999-0000-4000-8000-000000000001', verifiedPublisher: { displayName: 'Nexpitch BV' } },
    { id: 'sp-qbicle-apps', appId: APPS_TEST_CLIENT, displayName: 'Qbicle Apps met toegang', appOwnerOrganizationId: '99999999-0000-4000-8000-000000000001', verifiedPublisher: { displayName: 'Nexpitch BV' } },
    { id: 'sp-zoom', appId: 'a1000000-0000-4000-8000-000000000001', displayName: 'Zoom', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000aa', verifiedPublisher: { displayName: 'Zoom Video Communications' } },
    { id: 'sp-exact', appId: 'a1000000-0000-4000-8000-000000000002', displayName: 'Exact Online', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000bb', verifiedPublisher: { displayName: 'Exact' } },
    { id: 'sp-handtekening', appId: 'a1000000-0000-4000-8000-000000000003', displayName: 'Handtekening Studio', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000cc', verifiedPublisher: null },
    { id: 'sp-pdf', appId: 'a1000000-0000-4000-8000-000000000004', displayName: 'PDF Ondertekenen', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000dd', verifiedPublisher: null },
    { id: 'sp-mailsync', appId: 'a1000000-0000-4000-8000-000000000005', displayName: 'MailSync Pro', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000ee', verifiedPublisher: null },
    { id: 'sp-backup', appId: 'a1000000-0000-4000-8000-000000000006', displayName: 'Back-up 365', appOwnerOrganizationId: 'a1000000-0000-4000-8000-0000000000ff', verifiedPublisher: { displayName: 'Back-up BV' } },
  ];
  const g = (clientId: string, scope: string, principalId: string | null): MsGrant => ({ clientId, consentType: principalId ? 'Principal' : 'AllPrincipals', principalId, resourceId: GRAPH_SP.id, scope });
  const grants: MsGrant[] = [
    g('sp-qbicle-apps', 'User.Read', null),
    g('sp-teams', 'User.Read Mail.ReadWrite', null),
    g('sp-zoom', 'User.Read Calendars.ReadWrite offline_access', 'u-sanne'),
    g('sp-zoom', 'User.Read Calendars.ReadWrite offline_access', 'u-joost'),
    g('sp-exact', 'openid profile User.Read', null),
    g('sp-handtekening', 'User.Read Mail.Read', null),
    g('sp-pdf', 'Files.Read.All User.Read', 'u-boekhouding'),
    g('sp-pdf', 'Files.Read.All User.Read', 'u-sanne'),
    g('sp-pdf', 'Files.Read.All User.Read', 'u-eigenaar'),
    ...(alleenGoed ? [] : [g('sp-mailsync', 'Mail.ReadWrite Mail.Send offline_access', 'u-joost')]),
  ];
  const rol = (principalId: string, appRoleId: string, resourceId: string): MsAppRol => ({ principalId, principalType: 'ServicePrincipal', appRoleId, resourceId });
  const rollen = [
    { resource: GRAPH_SP, toewijzingen: [rol('sp-qbicle', 'rol-user-read', GRAPH_SP.id), ...(alleenGoed ? [] : [rol('sp-backup', 'rol-mail-read', GRAPH_SP.id), rol('sp-backup', 'rol-files-read', GRAPH_SP.id)])] },
    { resource: EXCHANGE_SP, toewijzingen: alleenGoed ? [] : [rol('sp-backup', 'rol-full-access', EXCHANGE_SP.id)] },
  ];
  return { sps, grants, rollen };
}
