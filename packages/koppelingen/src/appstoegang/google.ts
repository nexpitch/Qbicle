import type { WorkspaceRuw } from '../google/workspace.ts';
import type { AppsToegangRuw } from './beoordeel.ts';

/**
 * Google Workspace: alles komt al mee in de gewone Workspace-ronde (leesWorkspace), zonder extra
 * scope. De apps uit het logboek met toestemmingen (admin.reports.audit.readonly, laatste 180
 * dagen, ingetrokken toestemmingen tellen niet), de accounts uit de Directory met laatste inlog.
 */
export function appsToegangUitWorkspace(w: Pick<WorkspaceRuw, 'apps' | 'gebruikers' | 'fouten'>): AppsToegangRuw {
  const fouten: Record<string, string> = {};
  if (!w.apps) fouten.apps = w.fouten.apps ?? 'Apps niet gelezen.';
  if (!w.gebruikers) fouten.accounts = w.fouten.accounts ?? 'Accounts niet gelezen.';
  return {
    bron: 'google-workspace',
    apps: w.apps?.map((a) => ({ id: a.clientId, naam: a.naam, uitgever: null, rechten: a.scopes, heleOrganisatie: false, zonderGebruiker: false, gebruikers: a.gebruikers })) ?? null,
    accounts:
      w.gebruikers?.map((u) => ({
        adres: u.primaryEmail,
        gast: false,
        aan: !u.suspended && !u.archived,
        gemaakt: u.creationTime ?? null,
        laatsteInlog: u.lastLoginTime ?? null,
      })) ?? null,
    laatsteInlogBekend: true,
    fouten,
  };
}
