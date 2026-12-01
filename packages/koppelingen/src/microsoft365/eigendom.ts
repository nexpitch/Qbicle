import { GraphClient, GraphFout } from './graph.ts';
import { beoordeelM365, leesM365, leesOrganisatie, type M365Ruw, type M365Uitkomst } from './controles.ts';

/**
 * Tenantverificatie vóór elke echte ronde ("confused deputy", zelfde les als bij Google, PR 45).
 *
 * Qbicle heeft in productie één app voor álle klanten. Twee dingen moeten kloppen:
 *
 * 1. De tenant hoort bij deze organisatie in Qbicle. De tenant-ID komt alleen binnen via de
 *    terugkeer van Microsoft na de toestemming, met een `state` die met een geheim van Qbicle
 *    aan de organisatie is gebonden (zie de route /koppelingen/microsoft365/terug). Een klant kan
 *    dus geen tenant-ID intypen.
 * 2. De tenant is van hetzelfde bedrijf: minstens één geverifieerd eigen domein van de tenant (niet
 *    *.onmicrosoft.com) moet ook in Qbicle geverifieerd zijn voor deze organisatie. Beide
 *    verificaties vragen controle over de DNS van dat domein. Zo kan een beheerder van bedrijf B
 *    niet per ongeluk (of expres) zijn tenant aan de Qbicle-organisatie van bedrijf A hangen.
 *
 * We lezen eerst alléén de organisatie (naam en domeinen); de rest pas als dit klopt.
 */

export class TenantFout extends GraphFout {
  constructor(message: string) {
    super('geen_recht', message, 403);
  }
}

const norm = (d: string) => d.trim().toLowerCase().replace(/\.$/, '');

/** Geeft de domeinen terug die in beide lijsten staan. Gooit TenantFout als er geen enkele is. */
export function controleerTenantDomeinen(tenantDomeinen: { name: string; isInitial?: boolean }[], geverifieerd: string[]): string[] {
  const eigen = new Set(geverifieerd.map(norm));
  const kandidaten = tenantDomeinen.filter((d) => !d.isInitial && !norm(d.name).endsWith('.onmicrosoft.com')).map((d) => norm(d.name));
  const gedeeld = kandidaten.filter((d) => eigen.has(d));
  if (!gedeeld.length) {
    const voorbeeld = kandidaten.slice(0, 3).join(', ');
    throw new TenantFout(
      kandidaten.length
        ? `Deze Microsoft 365-omgeving hoort bij ${voorbeeld}, en geen van die domeinen is in Qbicle geverifieerd voor jullie organisatie. Verifieer eerst het domein onder Domeinen.`
        : 'Deze Microsoft 365-omgeving heeft geen eigen domein (alleen .onmicrosoft.com). Voeg jullie domein toe in Microsoft 365 en verifieer het ook in Qbicle.',
    );
  }
  return gedeeld;
}

/** Leest en beoordeelt Microsoft 365 alleen als de tenant aantoonbaar van deze organisatie is. */
export async function leesM365VoorOrganisatie(c: GraphClient, geverifieerdeDomeinen: string[], nu: Date = new Date()): Promise<{ ruw: M365Ruw; uitkomst: M365Uitkomst; gedeeldeDomeinen: string[]; tenantNaam: string }> {
  const organisatie = await leesOrganisatie(c);
  const gedeeldeDomeinen = controleerTenantDomeinen(organisatie.domeinen, geverifieerdeDomeinen);
  const ruw = await leesM365(c, nu, { organisatie });
  return { ruw, uitkomst: beoordeelM365(ruw, nu), gedeeldeDomeinen, tenantNaam: organisatie.naam };
}
