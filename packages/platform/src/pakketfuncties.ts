import { basisPakket, FUNCTIE_NAAM, type BasisPakket, type Catalog, type PakketFunctie, type Plan } from './catalog.ts';
import type { Platform } from './context.ts';
import { one, type Queryable } from './db.ts';
import { PlatformError, type Upgrade } from './errors.ts';

/**
 * Welke onderdelen zitten in het pakket van een organisatie?
 *
 * Qbicle Start (€29, Erik 1-12-2026) en het gratis basisaccount sluiten onderdelen uit via
 * "nietInbegrepen" in config/abonnementen.json. Hier staat de ene plek die dat afdwingt, met
 * de melding die de klant dan ziet: één zin, één knop (ontwerpregel), bijv.
 * "Vraag Qbicle zit niet in Qbicle Start, wel in Qbicle MKB." [Overstappen naar Qbicle MKB]
 *
 * Een organisatie zonder lopend abonnement en zonder basisaccount (bijv. net aangemaakt door een
 * IT-partner) valt hier buiten: daar geldt wat er al was, dit bestand beperkt alleen.
 */

/** Zelfde statussen als "heeft een abonnement" in de planner, planLimits en basisGrens. */
const LOPEND = "('proef', 'actief', 'achterstallig', 'opgezegd')";

export type GeldendPakket = { soort: 'pakket'; naam: string; plan: Plan } | { soort: 'basis'; naam: string; basis: BasisPakket } | { soort: 'geen'; naam: null };

export async function geldendPakket(p: Pick<Platform, 'catalog'>, q: Queryable, organizationId: string): Promise<GeldendPakket> {
  const r = await one<{ plan: string | null; basis: boolean }>(
    q,
    `SELECT (SELECT s.plan FROM subscription s WHERE s.organization_id = o.id AND s.status IN ${LOPEND} LIMIT 1) AS plan,
            o.basis_since IS NOT NULL AS basis
       FROM organization o WHERE o.id = $1`,
    [organizationId],
  );
  const plan = r?.plan ? p.catalog.plans.find((x) => x.id === r.plan) : undefined;
  if (plan) return { soort: 'pakket', naam: plan.naam, plan };
  if (r?.basis && !r.plan) {
    const basis = basisPakket(p.catalog);
    return { soort: 'basis', naam: basis.naam, basis };
  }
  return { soort: 'geen', naam: null };
}

export function ontbrekend(g: GeldendPakket): PakketFunctie[] {
  if (g.soort === 'pakket') return g.plan.nietInbegrepen;
  if (g.soort === 'basis') return g.basis.nietInbegrepen;
  return [];
}

export function pakketHeeft(g: GeldendPakket, f: PakketFunctie): boolean {
  return !ontbrekend(g).includes(f);
}

/** Het goedkoopste pakket waarin het onderdeel wel zit (en dat duurder is dan het huidige). */
export function upgradeNaar(c: Pick<Catalog, 'plans'>, f: PakketFunctie, huidig?: Plan): Plan | undefined {
  const vanaf = huidig?.maandprijsCenten.jaar ?? -1;
  return [...c.plans]
    .filter((x) => !x.nietInbegrepen.includes(f) && x.maandprijsCenten.jaar > vanaf)
    .sort((a, b) => a.maandprijsCenten.jaar - b.maandprijsCenten.jaar)[0];
}

export function upgradeKnop(organizationId: string, naar: Plan): Upgrade {
  return { pakket: naar.id, naam: naar.naam, knop: `Overstappen naar ${naar.naam}`, url: `/o/${organizationId}/abonnement#wijzigen` };
}

/** De melding in één zin, bijv. "Vraag Qbicle zit niet in Qbicle Start, wel in Qbicle MKB." */
export function nietInPakketZin(f: PakketFunctie, pakketNaam: string, naar?: Plan): string {
  return `${FUNCTIE_NAAM[f]} zit niet in ${pakketNaam}${naar ? `, wel in ${naar.naam}` : ''}.`;
}

export function nietInPakketFout(p: Pick<Platform, 'catalog'>, organizationId: string, g: GeldendPakket, f: PakketFunctie): PlatformError {
  const naar = upgradeNaar(p.catalog, f, g.soort === 'pakket' ? g.plan : undefined);
  return new PlatformError('niet_in_pakket', nietInPakketZin(f, g.naam ?? 'je pakket', naar), naar ? upgradeKnop(organizationId, naar) : undefined);
}

/** Gooit 'niet_in_pakket' (met upgradeknop) als het onderdeel niet in het pakket zit. */
export async function eisFunctie(p: Pick<Platform, 'catalog' | 'pool'>, organizationId: string, f: PakketFunctie, q: Queryable = p.pool): Promise<void> {
  const g = await geldendPakket(p, q, organizationId);
  if (!pakketHeeft(g, f)) throw nietInPakketFout(p, organizationId, g, f);
}

export async function heeftFunctie(p: Pick<Platform, 'catalog' | 'pool'>, organizationId: string, f: PakketFunctie): Promise<boolean> {
  return pakketHeeft(await geldendPakket(p, p.pool, organizationId), f);
}

/** Voor schermen: wat ontbreekt er, en welke zin en knop horen daarbij. */
export interface Pakketgrens {
  functie: PakketFunctie;
  zin: string;
  upgrade?: Upgrade;
}

export async function pakketgrens(p: Pick<Platform, 'catalog' | 'pool'>, organizationId: string, f: PakketFunctie): Promise<Pakketgrens | null> {
  const g = await geldendPakket(p, p.pool, organizationId);
  if (pakketHeeft(g, f)) return null;
  const e = nietInPakketFout(p, organizationId, g, f);
  return { functie: f, zin: e.message, ...(e.upgrade ? { upgrade: e.upgrade } : {}) };
}
