import { one, type Queryable } from '@qbicle/platform';
import type { ModelPrice, UsageConfig } from '@qbicle/ops';
import type { AssistentConfig } from './config.ts';

/**
 * Harde cap op het gebruik van de assistent per organisatie per kalendermaand.
 *
 * Werking: vóór elke modelaanroep rekenen we uit wat die aanroep in het slechtste
 * geval kost (alle invoer tegen de volle prijs, plus het maximum aan uitvoertokens).
 * Past dat niet meer binnen de cap, dan doen we de aanroep niet. Zo komt het
 * werkelijke verbruik nooit boven de cap uit, ook niet halverwege een vraag.
 */
export const ASSISTENT_FEATURES = ['assistent-vraag', 'assistent-uitleg'] as const;

export interface CapStatus {
  capDollar: number;
  gebruiktDollar: number;
  /** 0 tot 100 (afgerond naar beneden). */
  procent: number;
  status: 'ok' | 'bijna' | 'op';
}

/** Verbruik deze kalendermaand (Nederlandse tijd), in micro-euro's zoals ai_call het opslaat. */
export async function maandVerbruikMicroEuro(q: Queryable, organizationId: string, now = new Date()): Promise<number> {
  const r = await one<{ som: string }>(
    q,
    `SELECT COALESCE(SUM(cost_micros), 0)::text AS som FROM ai_call
      WHERE organization_id = $1 AND feature = ANY($2::text[])
        AND at >= (date_trunc('month', $3::timestamptz AT TIME ZONE 'Europe/Amsterdam') AT TIME ZONE 'Europe/Amsterdam')`,
    [organizationId, [...ASSISTENT_FEATURES], now],
  );
  return Number(r?.som ?? 0);
}

export function microEuroNaarDollar(usage: UsageConfig, microEuro: number): number {
  return microEuro / 1e6 / usage.kosten.dollarNaarEuro;
}

export function capStatus(cfg: AssistentConfig, gebruiktDollar: number): CapStatus {
  const procent = cfg.capDollarPerMaand > 0 ? Math.min(100, Math.floor((gebruiktDollar / cfg.capDollarPerMaand) * 100)) : 100;
  const status = gebruiktDollar >= cfg.capDollarPerMaand ? 'op' : procent >= cfg.waarschuwingProcent ? 'bijna' : 'ok';
  return { capDollar: cfg.capDollarPerMaand, gebruiktDollar: Math.round(gebruiktDollar * 10000) / 10000, procent, status };
}

function prijs(usage: UsageConfig, model: string): ModelPrice {
  const p = usage.kosten.aiModellen[model];
  if (p) return p;
  // Onbekend model: reken met het duurste, zodat de cap nooit te ruim uitvalt.
  return Object.values(usage.kosten.aiModellen).reduce((a, b) => (b.uitvoer > a.uitvoer ? b : a), { invoer: 25, uitvoer: 125, cacheLezen: 25, cacheSchrijven: 32 });
}

/** Ruwe, bewust te hoge schatting van het aantal invoertokens: 1 token per 3 tekens JSON. */
export function schatInvoerTokens(params: unknown): number {
  return Math.ceil(JSON.stringify(params).length / 3);
}

/** Kosten van één aanroep in het slechtste geval, in dollars. */
export function maxAanroepDollar(usage: UsageConfig, model: string, invoerTokens: number, maxUit: number): number {
  const p = prijs(usage, model);
  // Cache schrijven is het duurst per invoertoken; reken daarmee.
  const invoerPrijs = Math.max(p.invoer, p.cacheSchrijven);
  return (invoerTokens * invoerPrijs + maxUit * p.uitvoer) / 1e6;
}
