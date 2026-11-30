import { createHmac } from 'node:crypto';
import { GoogleClient, GoogleFout } from './client.ts';
import { leesCloud, type CloudRuw } from './cloud.ts';
import { leesWorkspace, type WorkspaceRuw, type WsDomein } from './workspace.ts';

/**
 * Eigendomscontrole vóór elke echte ronde (securityreview PR 45, "confused deputy").
 *
 * Qbicle heeft in productie één serviceaccount voor álle klanten. De klant typt zelf een
 * beheerdersadres (Workspace) of project-id (Cloud). Zonder controle kan klant A het adres
 * of project van klant B invullen en, als B Qbicle heeft toegelaten, B's gegevens zien.
 *
 * - Workspace: het hoofddomein van de Google-omgeving moet een geverifieerd domein van
 *   díe organisatie in Qbicle zijn. We lezen eerst alléén de domeinen; de rest pas daarna.
 * - Cloud: het project moet het label `qbicle=<code>` hebben, met een code die uniek is per
 *   organisatie (HMAC met een geheim van Qbicle). Alleen wie het project beheert kan het label zetten.
 *
 * De opdrachtregel (cli.ts) gebruikt deze controle niet: daar test je met je eigen
 * serviceaccount op je eigen omgeving. De klantomgeving moet altijd deze functies gebruiken.
 */

export class EigendomFout extends GoogleFout {
  constructor(message: string) {
    super('geen_recht', message, 403);
  }
}

const DIR = 'https://admin.googleapis.com/admin/directory/v1';
const CRM = 'https://cloudresourcemanager.googleapis.com/v1';

const norm = (d: string) => d.trim().toLowerCase().replace(/\.$/, '');

/** Controleert het hoofddomein van de Workspace-omgeving tegen de geverifieerde domeinen van de organisatie. */
export function controleerWorkspaceDomein(domeinen: WsDomein[], geverifieerd: string[]): string {
  const eigen = new Set(geverifieerd.map(norm));
  const hoofd = domeinen.find((d) => d.isPrimary);
  if (!hoofd) throw new EigendomFout('We konden het hoofddomein van deze Google Workspace niet vaststellen.');
  if (!eigen.has(norm(hoofd.domainName))) {
    throw new EigendomFout(
      `Deze Google Workspace hoort bij ${norm(hoofd.domainName)}, en dat domein is in Qbicle niet geverifieerd voor jullie organisatie. Verifieer eerst het domein onder Domeinen.`,
    );
  }
  return norm(hoofd.domainName);
}

/** Leest Workspace alleen als de omgeving aantoonbaar van deze organisatie is. */
export async function leesWorkspaceVoorOrganisatie(c: GoogleClient, geverifieerdeDomeinen: string[], nu: Date = new Date()): Promise<WorkspaceRuw & { hoofddomein: string }> {
  const domeinen = (await c.get<{ domains?: WsDomein[] }>(`${DIR}/customer/my_customer/domains`)).domains ?? [];
  const hoofddomein = controleerWorkspaceDomein(domeinen, geverifieerdeDomeinen);
  return { ...(await leesWorkspace(c, nu)), hoofddomein };
}

export const CLOUD_LABEL = 'qbicle';

/**
 * Uitdagingscode per organisatie: 20 tekens [a-z0-9], geldig als GCP-labelwaarde.
 * `geheim` komt in productie uit de kluis (QBICLE_KOPPEL_GEHEIM), nooit uit de repository.
 */
export function cloudUitdaging(organisatieId: string, geheim: string): string {
  if (geheim.length < 32) throw new Error('QBICLE_KOPPEL_GEHEIM is te kort (minimaal 32 tekens).');
  return 'q' + createHmac('sha256', geheim).update(`google-cloud:${organisatieId}`).digest('hex').slice(0, 19);
}

/**
 * Leest Google Cloud alleen voor projecten met label qbicle=<code van deze organisatie>.
 * Zonder project-id's: alle zichtbare projecten, gefilterd op het label.
 */
export async function leesCloudVoorOrganisatie(c: GoogleClient, projectIds: string[], code: string): Promise<CloudRuw & { geweigerd: string[] }> {
  const geweigerd: string[] = [];
  let ids: string[];
  if (projectIds.length) {
    ids = [];
    for (const id of projectIds) {
      const p = await c.get<{ projectId: string; labels?: Record<string, string> }>(`${CRM}/projects/${encodeURIComponent(id)}`).catch(() => null);
      if (p?.labels?.[CLOUD_LABEL] === code) ids.push(p.projectId);
      else geweigerd.push(id);
    }
  } else {
    const ps = await c.alles<{ projectId: string; labels?: Record<string, string> }>(
      `${CRM}/projects?filter=${encodeURIComponent(`lifecycleState:ACTIVE labels.${CLOUD_LABEL}:${code}`)}`,
      'projects',
      200,
    );
    ids = ps.filter((p) => p.labels?.[CLOUD_LABEL] === code).map((p) => p.projectId);
  }
  if (!ids.length) {
    throw new EigendomFout(`Geen project gevonden met het label ${CLOUD_LABEL}=${code}. Zet dit label op het project (IAM en beheer → Labels) en probeer opnieuw.`);
  }
  return { ...(await leesCloud(c, ids)), geweigerd };
}
