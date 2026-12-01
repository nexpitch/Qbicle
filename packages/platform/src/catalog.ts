import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Prijzen en pakketten. De bron is config/abonnementen.json, zodat een prijs
 * wijzigen (bijv. de open keuze €49 of €39 voor MKB) één regel in één bestand is.
 * Bedragen in het bestand zijn euro's per maand excl. btw; hier rekenen we in centen.
 */

export const BILLING_INTERVALS = ['maand', 'jaar'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export type Product = 'mkb' | 'corporate' | 'audit';

export interface Limits {
  domeinen: number;
  gebruikers: number;
  itPartners: number;
}

export interface Plan {
  id: string;
  product: Exclude<Product, 'audit'>;
  naam: string;
  kort: string;
  voorWie: string;
  /** Prijs per maand excl. btw in centen, per betaalinterval. */
  maandprijsCenten: Record<BillingInterval, number>;
  limieten: Limits;
  functies: string[];
  aanbevolen: boolean;
}

export interface AuditPackage {
  id: string;
  product: 'audit';
  naam: string;
  kort: string;
  voorWie: string;
  prijsCenten: number;
  vanafPrijs: boolean;
  maxDomeinen: number;
  functies: string[];
  bestelbaar: boolean;
}

/** Het pakket "basis" bij registreren: gratis, geen abonnement, geen proef. */
export const BASIS_PAKKET = 'basis';

/**
 * Gratis basisaccount (Erik, 1-12-2026: "direct de optie om een account aan te maken, basis
 * gratis"). Wat erin zit is een prijskeuze voor Erik; daarom staat het in
 * config/abonnementen.json onder "basis" en niet in de code.
 */
export interface BasisPakket {
  naam: string;
  limieten: Limits;
  /** Volledige controle elke zoveel dagen (0 = alleen de eerste scan na bevestiging). */
  controleElkeDagen: number;
  /** Hercontroles ("Opnieuw controleren" na een oplossing) per 30 dagen per organisatie. */
  hercontrolesPerMaand: number;
  functies: string[];
  /**
   * Hoeveel gratis basisaccounts een IT-partner tegelijk mag hebben (Erik 1-12-2026: ja, max 5).
   * Telt alleen klanten die nu nog gratis zijn; wie een abonnement neemt, maakt een plek vrij.
   */
  maxPerPartner: number;
}

export const STANDAARD_BASIS: BasisPakket = {
  naam: 'Qbicle Basis',
  limieten: { domeinen: 1, gebruikers: 1, itPartners: 1 },
  controleElkeDagen: 30,
  hercontrolesPerMaand: 3,
  functies: ['Eén domein', 'Urgentiescore en actielijst', 'Elke maand een controle'],
  maxPerPartner: 5,
};

export function basisPakket(c: Pick<Catalog, 'basis'>): BasisPakket {
  return c.basis ?? STANDAARD_BASIS;
}

export interface Catalog {
  btwPercentage: number;
  proefDagen: number;
  /** Opzegtermijn in maanden (maand- en jaarabonnement). */
  opzegtermijnMaanden: number;
  /** Prijs per extra domein boven de pakketlimiet, in centen per maand excl. btw (Erik, 27-11: add-on). */
  extraDomeinCenten: number;
  plans: Plan[];
  auditPackages: AuditPackage[];
  /** Gratis basisaccount; ontbreekt het in het bestand, dan STANDAARD_BASIS. */
  basis?: BasisPakket;
  /** Commissie voor IT-partners (Erik 1-12-2026): de klant betaalt zelf, de partner krijgt commissie. */
  partnerCommissie: PartnerCommissieRegels;
}

export interface PartnerCommissieRegels {
  /** Percentage van wat betalende klanten betalen, excl. btw. Erik 1-12: 20%. */
  procent: number;
  /** Uitbetalen pas vanaf dit openstaande saldo (centen, excl. btw). Erik 1-12: €450. */
  uitbetaalDrempelCenten: number;
}

export const STANDAARD_COMMISSIE: PartnerCommissieRegels = { procent: 20, uitbetaalDrempelCenten: 45_000 };

const DEFAULT_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../../config/abonnementen.json');

function fail(msg: string): never {
  throw new Error(`config/abonnementen.json: ${msg}`);
}
function str(v: unknown, path: string): string {
  if (typeof v !== 'string' || !v.trim()) fail(`${path} moet tekst zijn`);
  return v;
}
function euros(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1_000_000) fail(`${path} moet een bedrag in euro's zijn`);
  return Math.round(v * 100);
}
function int(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) fail(`${path} moet een heel getal zijn`);
  return v;
}
function strings(v: unknown, path: string): string[] {
  if (!Array.isArray(v)) fail(`${path} moet een lijst zijn`);
  return v.map((x, i) => str(x, `${path}[${i}]`));
}

/** Leest en controleert de catalogus. Een fout in het bestand stopt het opstarten met een duidelijke melding. */
export function parseCatalog(raw: unknown): Catalog {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object') fail('geen geldig JSON-object');
  const btw = r.btwPercentage;
  if (typeof btw !== 'number' || btw < 0 || btw > 50) fail('btwPercentage ontbreekt of is ongeldig');
  const ids = new Set<string>();
  const uniq = (id: string) => {
    if (!/^[a-z0-9-]{2,40}$/.test(id)) fail(`id "${id}" mag alleen kleine letters, cijfers en - bevatten`);
    if (ids.has(id)) fail(`id "${id}" komt twee keer voor`);
    ids.add(id);
    return id;
  };
  const plans = (Array.isArray(r.abonnementen) ? r.abonnementen : fail('abonnementen ontbreekt')).map((x: any, i: number): Plan => {
    const p = `abonnementen[${i}]`;
    if (x.product !== 'mkb' && x.product !== 'corporate') fail(`${p}.product moet mkb of corporate zijn`);
    const l = x.limieten ?? fail(`${p}.limieten ontbreekt`);
    return {
      id: uniq(str(x.id, `${p}.id`)),
      product: x.product,
      naam: str(x.naam, `${p}.naam`),
      kort: str(x.kort, `${p}.kort`),
      voorWie: str(x.voorWie, `${p}.voorWie`),
      maandprijsCenten: { jaar: euros(x.perMaandBijJaar, `${p}.perMaandBijJaar`), maand: euros(x.perMaandBijMaand, `${p}.perMaandBijMaand`) },
      limieten: { domeinen: int(l.domeinen, `${p}.limieten.domeinen`), gebruikers: int(l.gebruikers, `${p}.limieten.gebruikers`), itPartners: int(l.itPartners, `${p}.limieten.itPartners`) },
      functies: strings(x.functies, `${p}.functies`),
      aanbevolen: x.aanbevolen === true,
    };
  });
  const auditPackages = (Array.isArray(r.auditPakketten) ? r.auditPakketten : []).map((x: any, i: number): AuditPackage => {
    const p = `auditPakketten[${i}]`;
    return {
      id: uniq(str(x.id, `${p}.id`)),
      product: 'audit',
      naam: str(x.naam, `${p}.naam`),
      kort: str(x.kort, `${p}.kort`),
      voorWie: str(x.voorWie, `${p}.voorWie`),
      prijsCenten: euros(x.prijs, `${p}.prijs`),
      vanafPrijs: x.vanafPrijs === true,
      maxDomeinen: int(x.maxDomeinen, `${p}.maxDomeinen`),
      functies: strings(x.functies, `${p}.functies`),
      bestelbaar: x.bestelbaar === true,
    };
  });
  if (plans.length === 0) fail('geen abonnementen');
  if (ids.has(BASIS_PAKKET)) fail(`id "${BASIS_PAKKET}" is gereserveerd voor het gratis basisaccount`);
  const b = r.basis as Record<string, any> | undefined;
  const basis: BasisPakket | undefined = b
    ? {
        naam: str(b.naam, 'basis.naam'),
        limieten: {
          domeinen: int(b.limieten?.domeinen, 'basis.limieten.domeinen'),
          gebruikers: int(b.limieten?.gebruikers, 'basis.limieten.gebruikers'),
          itPartners: int(b.limieten?.itPartners, 'basis.limieten.itPartners'),
        },
        controleElkeDagen: int(b.controleElkeDagen, 'basis.controleElkeDagen'),
        hercontrolesPerMaand: int(b.hercontrolesPerMaand, 'basis.hercontrolesPerMaand'),
        functies: strings(b.functies, 'basis.functies'),
        maxPerPartner: b.maxPerPartner === undefined ? STANDAARD_BASIS.maxPerPartner : int(b.maxPerPartner, 'basis.maxPerPartner'),
      }
    : undefined;
  const extra = r.extraDomeinPerMaand ?? 5;
  if (typeof extra !== 'number' || extra < 0 || extra > 1000) fail('extraDomeinPerMaand is ongeldig');
  const pc = (r.partnerCommissie ?? {}) as Record<string, unknown>;
  const procent = pc.procent ?? STANDAARD_COMMISSIE.procent;
  if (typeof procent !== 'number' || procent < 0 || procent > 100) fail('partnerCommissie.procent moet tussen 0 en 100 liggen');
  const partnerCommissie: PartnerCommissieRegels = {
    procent,
    uitbetaalDrempelCenten: pc.uitbetalenVanaf === undefined ? STANDAARD_COMMISSIE.uitbetaalDrempelCenten : euros(pc.uitbetalenVanaf, 'partnerCommissie.uitbetalenVanaf'),
  };
  return { partnerCommissie, btwPercentage: btw, proefDagen: int(r.proefDagen ?? 14, 'proefDagen'), opzegtermijnMaanden: int(r.opzegtermijnMaanden ?? 1, 'opzegtermijnMaanden'), extraDomeinCenten: Math.round(extra * 100), plans, auditPackages, ...(basis ? { basis } : {}) };
}

export function loadCatalog(file = process.env.QBICLE_ABONNEMENTEN_BESTAND || DEFAULT_FILE): Catalog {
  return parseCatalog(JSON.parse(readFileSync(file, 'utf8')));
}

export function findPlan(c: Catalog, id: string): Plan | undefined {
  return c.plans.find((p) => p.id === id);
}

/**
 * Betalen op factuur (Erik, 27-11-2026): standaard alleen bij het Corporate-pakket
 * met een jaarcontract. Maandelijks, en bij MKB (ook jaarlijks), is het altijd
 * automatische incasso. Een medewerker kan in de cockpit wel een uitzondering
 * (maatwerk) instellen.
 */
export function invoiceAllowed(plan: Pick<Plan, 'product'> | null | undefined, interval: BillingInterval | string | null | undefined): boolean {
  return !!plan && plan.product === 'corporate' && interval === 'jaar';
}

/** Naam van het pakket waarbij betalen op factuur kan (voor teksten). */
export function invoicePlanName(c: Catalog): string {
  return c.plans.find((p) => p.product === 'corporate')?.naam ?? 'Corporate';
}

export function findAuditPackage(c: Catalog, id: string): AuditPackage | undefined {
  return c.auditPackages.find((p) => p.id === id);
}

/** Bedrag per betaling (excl. btw): bij jaarbetaling 12 maanden vooruit. */
export function periodAmountCents(monthlyCents: number, interval: BillingInterval): number {
  return interval === 'jaar' ? monthlyCents * 12 : monthlyCents;
}

export function vatCents(c: Catalog, exclCents: number): number {
  return Math.round((exclCents * c.btwPercentage) / 100);
}

/** Voor de prijspagina: alles wat een bezoeker mag zien. Qbicle Audit staat hier bewust niet in: dat is een apart product met een eigen ingang. */
export function publicCatalog(c: Catalog) {
  return {
    btwPercentage: c.btwPercentage,
    proefDagen: c.proefDagen,
    opzegtermijnMaanden: c.opzegtermijnMaanden,
    extraDomeinPerMaand: c.extraDomeinCenten / 100,
    abonnementen: c.plans,
  };
}
