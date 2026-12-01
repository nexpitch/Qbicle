import { basisPakket, type BasisPakket } from './catalog.ts';
import type { Platform } from './context.ts';
import { one, type Queryable } from './db.ts';

/** Zelfde statussen als "heeft een abonnement" in de planner en planLimits. */
const LOPEND = "('proef', 'actief', 'achterstallig', 'opgezegd')";

/**
 * Gelden de grenzen van het gratis basisaccount voor deze organisatie? Alleen als ze als
 * basisaccount is begonnen (organization.basis_since) en er nu geen abonnement loopt.
 * Geeft dan het basispakket uit config/abonnementen.json, anders undefined.
 */
export async function basisGrens(p: Pick<Platform, 'catalog'>, q: Queryable, organizationId: string): Promise<BasisPakket | undefined> {
  const r = await one<{ basis: boolean }>(
    q,
    `SELECT o.basis_since IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM subscription s WHERE s.organization_id = o.id AND s.status IN ${LOPEND}) AS basis
       FROM organization o WHERE o.id = $1`,
    [organizationId],
  );
  return r?.basis ? basisPakket(p.catalog) : undefined;
}

export function meervoudDomein(n: number): string {
  return `${n} ${n === 1 ? 'domein' : 'domeinen'}`;
}
