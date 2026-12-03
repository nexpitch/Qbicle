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

/**
 * Onderdelen die een pakket kan uitsluiten (config/abonnementen.json: "nietInbegrepen").
 * Qbicle Start (Erik, 1-12-2026: "duidelijk de functies beperken voor 29,- per maand") en het
 * gratis basisaccount sluiten deze uit; MKB en Business hebben alles. De code dwingt het af in
 * platform en API (zie pakketfuncties.ts), de teksten hieronder staan in de upgrade-melding.
 */
export const PAKKET_FUNCTIES = ['koppelingen', 'wordpress', 'assistent', 'meldkanalen', 'itPartner', 'servers', 'datalekDetails', 'datalekcheck'] as const;
export type PakketFunctie = (typeof PAKKET_FUNCTIES)[number];

/** Naam van het onderdeel in gewone taal, als onderwerp van een zin ("... zit niet in Qbicle Start"). */
export const FUNCTIE_NAAM: Record<PakketFunctie, string> = {
  koppelingen: 'Koppelen met Microsoft 365, Google of je cloud',
  wordpress: 'De WordPress-plug-in',
  assistent: 'Vraag Qbicle',
  meldkanalen: 'Meldingen in Teams, Slack of via een webhook',
  itPartner: 'Je IT-partner laten meekijken',
  servers: 'Servers en IP-adressen bewaken',
  datalekDetails: 'Zien welke mailadressen in een datalek staan',
  datalekcheck: 'De datalekcheck op je domeinen',
};

/** Korte naam voor opsommingen ("Niet in Qbicle Start: koppelingen, de WordPress-plug-in en ..."). */
export const FUNCTIE_KORT: Record<PakketFunctie, string> = {
  koppelingen: 'koppelingen met Microsoft 365, Google en je cloud',
  wordpress: 'de WordPress-plug-in',
  assistent: 'Vraag Qbicle',
  meldkanalen: 'meldingen in Teams en Slack',
  itPartner: 'meekijken door je IT-partner',
  servers: 'servers en IP-adressen',
  datalekDetails: 'welke mailadressen in een datalek staan',
  datalekcheck: 'de datalekcheck op je domeinen',
};

export interface Plan {
  id: string;
  product: Exclude<Product, 'audit'>;
  naam: string;
  kort: string;
  voorWie: string;
  /** Prijs per maand excl. btw in centen, per betaalinterval. Bij alleenJaar is 'maand' gelijk aan 'jaar' (wordt nooit gekozen). */
  maandprijsCenten: Record<BillingInterval, number>;
  /**
   * Alleen als jaarabonnement af te sluiten (Erik, 2-12-2026: Qbicle Start "is alleen als jaar abo af te sluiten").
   * Een keuze voor maandelijks bij dit pakket wordt jaarlijks (zie intervalVoorPakket).
   */
  alleenJaar: boolean;
  limieten: Limits;
  /** Mag je domeinen boven de limiet bijkopen (add-on)? Bij false is de limiet hard (Qbicle Start). */
  extraDomeinen: boolean;
  /** Onderdelen die niet in dit pakket zitten; leeg = alles. */
  nietInbegrepen: PakketFunctie[];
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
  /** Onderdelen die niet in het basisaccount zitten (zelfde sleutels als bij een pakket). */
  nietInbegrepen: PakketFunctie[];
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
  nietInbegrepen: [...PAKKET_FUNCTIES],
  functies: ['Eén domein', 'Urgentiescore en actielijst', 'Elke maand een controle'],
  maxPerPartner: 5,
};

export function basisPakket(c: Pick<Catalog, 'basis'>): BasisPakket {
  return c.basis ?? STANDAARD_BASIS;
}

export interface Catalog {
  btwPercentage: number;
  proefDagen: number;
  /**
   * Proef met betaalmethode vooraf (Erik, 1-12-2026): bij de start van de proef geeft de klant een
   * betaalmethode (iDEAL-machtiging of kaart), de eerste incasso volgt pas na de proef. false = de
   * oude proef zonder betaalgegevens.
   */
  proef: ProefRegels;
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
  /** Uitbetalen pas vanaf dit openstaande saldo (centen, excl. btw). Erik 1-12: €150 (eerst €450, verlaagd voor Qbicle Start). */
  uitbetaalDrempelCenten: number;
}

export interface ProefRegels {
  betaalmethodeVooraf: boolean;
  /** Bevestigingsbetaling waarmee de klant de machtiging geeft (centen, incl.). iDEAL vraagt minstens €0,01. */
  bevestigingCenten: number;
  /** Zoveel dagen voor het einde van de proef krijgt de eigenaar een herinneringsmail. */
  herinneringDagenVoorEinde: number;
}

export const STANDAARD_PROEF: ProefRegels = { betaalmethodeVooraf: true, bevestigingCenten: 1, herinneringDagenVoorEinde: 3 };

export const STANDAARD_COMMISSIE: PartnerCommissieRegels = { procent: 20, uitbetaalDrempelCenten: 15_000 };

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
function functies(v: unknown, path: string): PakketFunctie[] {
  if (v === undefined) return [];
  const lijst = strings(v, path);
  for (const f of lijst) if (!(PAKKET_FUNCTIES as readonly string[]).includes(f)) fail(`${path}: onbekend onderdeel "${f}" (kies uit ${PAKKET_FUNCTIES.join(', ')})`);
  return [...new Set(lijst)] as PakketFunctie[];
}

function maandprijzen(x: any, p: string): Record<BillingInterval, number> {
  const jaar = euros(x.perMaandBijJaar, `${p}.perMaandBijJaar`);
  if (x.alleenJaar === true) {
    if (x.perMaandBijMaand !== undefined) fail(`${p}: een pakket met alleenJaar heeft geen perMaandBijMaand`);
    return { jaar, maand: jaar };
  }
  return { jaar, maand: euros(x.perMaandBijMaand, `${p}.perMaandBijMaand`) };
}

/**
 * Betaaltermijn die bij een pakket hoort: een pakket dat alleen per jaar kan (Qbicle Start) wordt
 * altijd 'jaar', ook als de klant op de aanmeldpagina "Per maand" aan had staan.
 */
export function intervalVoorPakket(plan: Pick<Plan, 'alleenJaar'>, interval: BillingInterval): BillingInterval {
  return plan.alleenJaar ? 'jaar' : interval;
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
      maandprijsCenten: maandprijzen(x, p),
      alleenJaar: x.alleenJaar === true,
      limieten: { domeinen: int(l.domeinen, `${p}.limieten.domeinen`), gebruikers: int(l.gebruikers, `${p}.limieten.gebruikers`), itPartners: int(l.itPartners, `${p}.limieten.itPartners`) },
      extraDomeinen: x.extraDomeinen !== false,
      nietInbegrepen: functies(x.nietInbegrepen, `${p}.nietInbegrepen`),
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
        nietInbegrepen: functies(b.nietInbegrepen, 'basis.nietInbegrepen'),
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
  const pr = (r.proef ?? {}) as Record<string, unknown>;
  const proefDagen = int(r.proefDagen ?? 14, 'proefDagen');
  const proef: ProefRegels = {
    betaalmethodeVooraf: pr.betaalmethodeVooraf === undefined ? STANDAARD_PROEF.betaalmethodeVooraf : pr.betaalmethodeVooraf === true,
    bevestigingCenten: pr.bevestigingsbedrag === undefined ? STANDAARD_PROEF.bevestigingCenten : euros(pr.bevestigingsbedrag, 'proef.bevestigingsbedrag'),
    herinneringDagenVoorEinde: int(pr.herinneringDagenVoorEinde ?? STANDAARD_PROEF.herinneringDagenVoorEinde, 'proef.herinneringDagenVoorEinde'),
  };
  if (proef.bevestigingCenten < 1 || proef.bevestigingCenten > 100) fail('proef.bevestigingsbedrag moet tussen 0,01 en 1 euro liggen');
  if (proef.herinneringDagenVoorEinde >= proefDagen) fail('proef.herinneringDagenVoorEinde moet kleiner zijn dan proefDagen');
  return { proef, partnerCommissie, btwPercentage: btw, proefDagen, opzegtermijnMaanden: int(r.opzegtermijnMaanden ?? 1, 'opzegtermijnMaanden'), extraDomeinCenten: Math.round(extra * 100), plans, auditPackages, ...(basis ? { basis } : {}) };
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
    proefMetBetaalmethode: c.proef.betaalmethodeVooraf,
    opzegtermijnMaanden: c.opzegtermijnMaanden,
    extraDomeinPerMaand: c.extraDomeinCenten / 100,
    abonnementen: c.plans,
  };
}
