import { audit, listAudit, type Actor, type AuditAction } from './audit.ts';
import { checkSignupChoice, getBilling, startSubscription } from './billing.ts';
import { inviteMember } from './members.ts';
import { createClientForPartner, telGratisBasisklanten } from './partners.ts';
import { BASIS_PAKKET, basisPakket, findPlan, type BillingInterval } from './catalog.ts';
import type { Platform } from './context.ts';
import { getDashboard } from './dashboard.ts';
import { many, one } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { mfaStand } from './mfa.ts';
import { resolveAccess } from './organizations.ts';
import { partnerportaalAan } from './partnerportaal-vlag.ts';
import { rank, type Role } from './roles.ts';
import type { Session } from './auth.ts';

/**
 * Partnerportaal: alle klanten van een IT-partner op één scherm, zwaarste eerst.
 *
 * Ontwerpregels: per klant één getal (urgentie), één zin (wat er deze week veranderde) en één
 * knop (Openen). Een klant zonder controle in de afgelopen 7 dagen heet "Niet gecontroleerd",
 * nooit "in orde".
 *
 * Scheiding: elke klantregel wordt opgehaald met de rechten van de ingelogde partnermedewerker
 * zelf (getDashboard/getBilling doen hun eigen authorize). Er is dus geen tweede rechtenpad:
 * zonder actieve partner_access zie je de klant niet, ook niet in de totalen.
 */

const DAG = 86_400_000;
const WEEK = 7 * DAG;
/** Bovengrens per scherm; daarboven komt zoeken en bladeren (zie docs/partnerportaal.md). */
export const MAX_KLANTEN_OP_SCHERM = 200;

export type KlantStand = 'urgent' | 'aandacht' | 'rustig' | 'niet_gecontroleerd' | 'geen_toegang';

/**
 * Stand per onderdeel (Erik 1-12-2026: per klant in één blik zien waar het rood, oranje of groen is).
 * 'leeg' = niets van dit onderdeel in beeld; 'onbekend' = niet gecontroleerd. Geen van beide is groen.
 */
export type OnderdeelStand = 'crit' | 'warn' | 'ok' | 'leeg' | 'onbekend';
export type OnderdeelKey = 'websites' | 'mail' | 'servers' | 'cloud' | 'netwerk';

export const PORTAAL_ONDERDELEN: { key: OnderdeelKey; label: string; groepen: string[] }[] = [
  { key: 'websites', label: 'Websites', groepen: ['domeinen', 'websites'] },
  { key: 'mail', label: 'E-mail', groepen: ['mail'] },
  { key: 'servers', label: 'Servers', groepen: ['servers'] },
  { key: 'cloud', label: 'Cloud', groepen: ['cloud'] },
  { key: 'netwerk', label: 'Netwerk', groepen: ['netwerk', 'apparaten'] },
];

export interface PortaalOnderdeel {
  key: OnderdeelKey;
  label: string;
  stand: OnderdeelStand;
  /** Assets in dit onderdeel, en hoeveel daarvan iets vragen. */
  aantal: number;
  metProblemen: number;
}

/** Puur: van de groepen van het dashboard naar vijf onderdelen voor het portaal. */
export function onderdelenVoor(
  groepen: { key: string; count: number; withIssues: number; level: string }[] | null,
  gecontroleerd: boolean,
): PortaalOnderdeel[] {
  return PORTAAL_ONDERDELEN.map((o) => {
    const gs = (groepen ?? []).filter((g) => o.groepen.includes(g.key));
    const aantal = gs.reduce((t, g) => t + g.count, 0);
    const metProblemen = gs.reduce((t, g) => t + g.withIssues, 0);
    let stand: OnderdeelStand;
    if (!groepen || !gecontroleerd) stand = 'onbekend';
    else if (aantal === 0) stand = 'leeg';
    else if (gs.some((g) => g.count && g.level === 'crit')) stand = 'crit';
    else if (gs.some((g) => g.count && g.level === 'warn')) stand = 'warn';
    else if (gs.some((g) => g.count && g.level === 'unk')) stand = 'onbekend';
    else stand = 'ok';
    return { key: o.key, label: o.label, stand, aantal, metProblemen };
  });
}

export type KlantSortering = 'urgentie' | 'naam' | 'controle' | 'acties' | 'soort';

/** Soort klant uit het abonnement: Gratis, Start, MKB, Business/Corporate, Geen abonnement of Onbekend. */
export function soortKlant(k: Pick<PortaalKlant, 'gratisBasis' | 'abonnementZichtbaar' | 'pakket' | 'abonnementStatus'>): { soort: string; soortNaam: string } {
  if (k.gratisBasis) return { soort: 'gratis', soortNaam: 'Gratis' };
  if (!k.abonnementZichtbaar) return { soort: 'onbekend', soortNaam: 'Onbekend' };
  if (!k.pakket || !k.abonnementStatus || k.abonnementStatus === 'beeindigd') return { soort: 'geen', soortNaam: 'Geen abonnement' };
  return { soort: k.pakket.id, soortNaam: k.pakket.naam.replace(/^Qbicle /, '') };
}
const SOORT_VOLGORDE = ['gratis', 'start', 'mkb', 'business', 'corporate'];
const soortRang = (s: string) => (SOORT_VOLGORDE.includes(s) ? SOORT_VOLGORDE.indexOf(s) : s === 'geen' ? 90 : s === 'onbekend' ? 99 : 50);
export type KlantFilter = 'alle' | 'urgent' | 'aandacht' | 'niet_gecontroleerd' | 'rustig' | 'onbevestigd' | 'gratis';

export function isKlantSortering(x: unknown): x is KlantSortering {
  return x === 'urgentie' || x === 'naam' || x === 'controle' || x === 'acties' || x === 'soort';
}
export function isKlantFilter(x: unknown): x is KlantFilter {
  return ['alle', 'urgent', 'aandacht', 'niet_gecontroleerd', 'rustig', 'onbevestigd', 'gratis'].includes(String(x));
}

// Tabblad Abonnementen (Erik 1-12-2026: 'ook hier sortering en filtering'). Zelfde bediening als de klantenlijst.
export type AboStatusFilter = 'alle' | 'proef' | 'betaald' | 'gratis' | 'geen' | 'zelf';
export type AboSortering = 'naam' | 'pakket' | 'bedrag' | 'commissie';
export type AboBetaalwijze = 'alle' | 'maand' | 'jaar';
export function isAboStatusFilter(x: unknown): x is AboStatusFilter {
  return ['alle', 'proef', 'betaald', 'gratis', 'geen', 'zelf'].includes(String(x));
}
export function isAboSortering(x: unknown): x is AboSortering {
  return x === 'naam' || x === 'pakket' || x === 'bedrag' || x === 'commissie';
}
export function isAboBetaalwijze(x: unknown): x is AboBetaalwijze {
  return x === 'alle' || x === 'maand' || x === 'jaar';
}
/** Betaald = een lopend abonnement na de proef (ook opgezegd of met betaling nodig: daar loopt nog geld). */
const PAKKET_RANG: Record<string, number> = { corporate: 0, business: 1, mkb: 2, start: 3, gratis: 5, geen: 6, onbekend: 7 };
const pakketRang = (s: string) => PAKKET_RANG[s] ?? 4;
function aboBetaald(k: PortaalKlant): boolean {
  return !k.gratisBasis && k.abonnementZichtbaar && (k.abonnementStatus === 'actief' || k.abonnementStatus === 'opgezegd' || k.abonnementStatus === 'achterstallig');
}
export function zoekAbonnementen(
  klanten: PortaalKlant[],
  opts: { zoek?: string; pakket?: string; status?: AboStatusFilter; betaalwijze?: AboBetaalwijze; sortering?: AboSortering },
): PortaalKlant[] {
  const z = (opts.zoek ?? '').trim().toLocaleLowerCase('nl');
  const st = opts.status ?? 'alle';
  const lijst = klanten.filter((k) => {
    if (z && !k.naam.toLocaleLowerCase('nl').includes(z)) return false;
    if (opts.pakket && opts.pakket !== 'alle' && k.soort !== opts.pakket) return false;
    if (opts.betaalwijze && opts.betaalwijze !== 'alle' && k.betaalwijze !== opts.betaalwijze) return false;
    if (st === 'proef') return !k.gratisBasis && k.abonnementStatus === 'proef';
    if (st === 'betaald') return aboBetaald(k);
    if (st === 'gratis') return k.gratisBasis;
    if (st === 'geen') return k.soort === 'geen';
    if (st === 'zelf') return !k.abonnementBeheren;
    return true;
  });
  const naam = (a: PortaalKlant, b: PortaalKlant) => a.naam.localeCompare(b.naam, 'nl');
  switch (opts.sortering ?? 'naam') {
    case 'pakket':
      // Duurste pakket eerst, dan gratis, dan zonder abonnement.
      return [...lijst].sort((a, b) => pakketRang(a.soort) - pakketRang(b.soort) || naam(a, b));
    case 'bedrag':
    case 'commissie':
      // Commissie is een vast percentage van het bedrag, dus dezelfde volgorde: hoogste eerst.
      return [...lijst].sort((a, b) => (b.maandprijsCenten ?? -1) - (a.maandprijsCenten ?? -1) || naam(a, b));
    default:
      return [...lijst].sort(naam);
  }
}

/** Zoeken (naam), filteren en sorteren. Puur, zodat het ook bij 200 klanten zonder database-rondjes kan. */
export function zoekKlanten(klanten: PortaalKlant[], opts: { zoek?: string; filter?: KlantFilter; soort?: string; sortering?: KlantSortering }): PortaalKlant[] {
  const z = (opts.zoek ?? '').trim().toLocaleLowerCase('nl');
  const f = opts.filter ?? 'alle';
  const lijst = klanten.filter((k) => {
    if (z && !k.naam.toLocaleLowerCase('nl').includes(z)) return false;
    if (opts.soort && opts.soort !== 'alle' && k.soort !== opts.soort) return false;
    if (f === 'alle') return true;
    if (f === 'onbevestigd') return !k.bevestigd;
    if (f === 'gratis') return k.gratisBasis;
    if (f === 'niet_gecontroleerd') return k.stand === 'niet_gecontroleerd' || k.stand === 'geen_toegang';
    return k.stand === f;
  });
  switch (opts.sortering ?? 'urgentie') {
    case 'naam':
      return [...lijst].sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
    case 'controle':
      // Langst niet gecontroleerd eerst: daar moet je het eerst naar kijken.
      return [...lijst].sort((a, b) => (a.laatsteControle?.getTime() ?? 0) - (b.laatsteControle?.getTime() ?? 0) || a.naam.localeCompare(b.naam, 'nl'));
    case 'soort':
      return [...lijst].sort((a, b) => soortRang(a.soort) - soortRang(b.soort) || VOLGORDE[a.stand] - VOLGORDE[b.stand] || a.naam.localeCompare(b.naam, 'nl'));
    case 'acties':
      return [...lijst].sort((a, b) => b.openActies - a.openActies || a.naam.localeCompare(b.naam, 'nl'));
    default:
      return sorteerKlanten(lijst);
  }
}

export interface PortaalKlant {
  id: string;
  naam: string;
  toegang: 'beheerder' | 'lezer';
  /** De klant laat de partner het abonnement beheren én het portaal staat aan. */
  abonnementBeheren: boolean;
  urgentie: number | null;
  band: string | null;
  stand: KlantStand;
  /** Open acties die iets vragen (niveau urgent of aandacht, niet alleen ter info). */
  openActies: number;
  laatsteControle: Date | null;
  /** Eén zin over deze week. */
  dezeWeek: string;
  nieuwDezeWeek: number;
  opgelostDezeWeek: number;
  pakket: { id: string; naam: string } | null;
  /** Gratis basisaccount zonder lopend abonnement (telt mee voor de grens per partner). */
  gratisBasis: boolean;
  /** De eigenaar van de klant heeft bevestigd dat dit zijn IT-partner is. */
  bevestigd: boolean;
  /** Stand per onderdeel (websites, e-mail, servers, cloud, netwerk). */
  onderdelen: PortaalOnderdeel[];
  /** Soort klant voor label en filter (Erik 1-12-2026): 'gratis', een pakket-id, 'geen' of 'onbekend'. */
  soort: string;
  soortNaam: string;
  /** Mag deze medewerker het abonnement zien? (Een meekijkende partner niet.) */
  abonnementZichtbaar: boolean;
  abonnementStatus: string | null;
  proefTot: Date | null;
  /** Lijstprijs per maand in centen (excl. btw); null zonder abonnement. */
  maandprijsCenten: number | null;
  /** De zwaarste open actie (urgent of aandacht), voor de slimme hulp; null als er niets openstaat. */
  eersteActie: { key: string; title: string } | null;
  /** Maand- of jaarbetaling; null zonder (zichtbaar) abonnement. */
  betaalwijze: BillingInterval | null;
}

export interface PartnerPortaal {
  partner: { id: string; naam: string };
  rol: Role;
  magKlantenToevoegen: boolean;
  /** Bedragen (lijstprijzen, totalen, commissie) alleen voor de eigenaar van de partner. */
  geldZichtbaar: boolean;
  totalen: {
    klanten: number;
    /** Klanten met stand urgent (zelfde regel als het label in de lijst). */
    urgent: number;
    openActies: number;
    nietGecontroleerd: number;
    /** Som van de lijstprijzen per maand (excl. btw). Voorbeeld: partnerprijzen zijn nog niet gekozen. */
    maandprijsCenten: number;
    metAbonnement: number;
  };
  /** Gratis basisaccounts die deze partner nu heeft, en hoeveel er tegelijk mogen. */
  gratisBasis: { gebruikt: number; max: number };
  /** Commissiepercentage voor de eigenaar; null voor wie geen bedragen ziet. */
  commissieProcent: number | null;
  klanten: PortaalKlant[];
  meerDanScherm: boolean;
  logboek: { at: Date; actie: string; door: string | null; klant: string | null }[];
}

/** Toegang tot het portaal zelf: direct lid van een IT-partner of adviseur, vlag aan, sterke sessie. */
export async function portaalToegang(
  p: Platform,
  session: Pick<Session, 'id' | 'user'>,
  partnerOrgId: string,
): Promise<{ partner: { id: string; naam: string }; rol: Role; mfa: { ingesteld: boolean; sessieSterk: boolean } }> {
  const access = await resolveAccess(p.pool, session.user.id, partnerOrgId);
  if (!access || access.via !== 'lid') throw notFound('Dit partnerportaal');
  const org = await one<{ name: string; kind: string }>(p.pool, 'SELECT name, kind FROM organization WHERE id = $1', [partnerOrgId]);
  if (!org || (org.kind !== 'it-partner' && org.kind !== 'adviseur') || !partnerportaalAan(partnerOrgId)) throw notFound('Dit partnerportaal');
  return { partner: { id: partnerOrgId, naam: org.name }, rol: access.role, mfa: await mfaStand(p, session) };
}

/** Gooit als de sessie nog geen tweede stap deed: iedereen bij een partner kan bij veel klanten. */
export function eisSterkeSessie(t: { mfa: { sessieSterk: boolean } }): void {
  if (!t.mfa.sessieSterk) throw new PlatformError('geen_toegang', 'Bevestig eerst met de code uit je authenticator-app.');
}

/**
 * Moet deze toegang tot een klant eerst een sterke sessie hebben? Ja bij toegang via een
 * IT-partner met het partnerportaal aan. (Uit: alles zoals voorheen.)
 */
export async function partnerSessieNodig(p: Platform, session: Pick<Session, 'id' | 'user'>, organizationId: string): Promise<string | null> {
  const access = await resolveAccess(p.pool, session.user.id, organizationId);
  if (!access || access.via !== 'partner' || !access.partnerOrgId || !partnerportaalAan(access.partnerOrgId)) return null;
  const stand = await mfaStand(p, session);
  return stand.sessieSterk ? null : access.partnerOrgId;
}

async function inPartijen<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]!);
      }
    }),
  );
  return out;
}

export function zinDezeWeek(k: Pick<PortaalKlant, 'stand' | 'nieuwDezeWeek' | 'opgelostDezeWeek' | 'laatsteControle'>): string {
  if (k.stand === 'geen_toegang') return 'Je kijkt alleen mee; de stand is niet zichtbaar.';
  if (k.stand === 'niet_gecontroleerd') return k.laatsteControle ? 'Deze week niet gecontroleerd.' : 'Nog nooit gecontroleerd.';
  const delen: string[] = [];
  if (k.nieuwDezeWeek) delen.push(`${k.nieuwDezeWeek} ${k.nieuwDezeWeek === 1 ? 'nieuw punt' : 'nieuwe punten'}`);
  if (k.opgelostDezeWeek) delen.push(`${k.opgelostDezeWeek} opgelost`);
  if (!delen.length) return 'Niets veranderd deze week.';
  return `${delen.join(', ')} deze week.`.replace(/^./, (c) => c.toUpperCase());
}

/** Volgorde: niet gecontroleerd en urgent bovenaan, daarna hoogste urgentie. */
const VOLGORDE: Record<KlantStand, number> = { urgent: 0, niet_gecontroleerd: 1, aandacht: 2, rustig: 3, geen_toegang: 4 };

export function sorteerKlanten(klanten: PortaalKlant[]): PortaalKlant[] {
  return [...klanten].sort(
    (a, b) => VOLGORDE[a.stand] - VOLGORDE[b.stand] || (b.urgentie ?? -1) - (a.urgentie ?? -1) || b.openActies - a.openActies || a.naam.localeCompare(b.naam, 'nl'),
  );
}

export async function getPartnerPortaal(p: Platform, session: Pick<Session, 'id' | 'user'>, partnerOrgId: string, now = new Date()): Promise<PartnerPortaal> {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  const userId = session.user.id;
  const links = await many<{ client_org_id: string; name: string; access: 'beheerder' | 'lezer'; abonnement_beheren: boolean; basis: boolean; bevestigd: boolean }>(
    p.pool,
    `SELECT pa.client_org_id, co.name, pa.access, pa.abonnement_beheren, pa.bevestigd_at IS NOT NULL AS bevestigd, co.basis_since IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM subscription s WHERE s.organization_id = co.id AND s.status IN ('proef', 'actief', 'achterstallig', 'opgezegd')) AS basis
       FROM partner_access pa JOIN organization co ON co.id = pa.client_org_id
      WHERE pa.partner_org_id = $1 AND pa.revoked_at IS NULL AND co.kind = 'klant'
      ORDER BY co.name LIMIT $2`,
    [partnerOrgId, MAX_KLANTEN_OP_SCHERM + 1],
  );
  const meerDanScherm = links.length > MAX_KLANTEN_OP_SCHERM;
  const geldZichtbaar = t.rol === 'eigenaar';
  const weekGeleden = new Date(now.getTime() - WEEK);

  const klanten = await inPartijen(links.slice(0, MAX_KLANTEN_OP_SCHERM), 4, async (l): Promise<PortaalKlant> => {
    const [d, b] = await Promise.all([
      getDashboard(p, userId, l.client_org_id, now, { metDmarcKaart: false }).catch(() => null),
      getBilling(p, userId, l.client_org_id).catch(() => null),
    ]);
    const sub = b?.abonnement ?? null;
    const plan = sub ? findPlan(p.catalog, sub.plan) : undefined;
    const basis0 = {
      id: l.client_org_id,
      naam: l.name,
      toegang: l.access,
      abonnementBeheren: Boolean(b?.magWijzigen),
      abonnementZichtbaar: b !== null,
      pakket: plan ? { id: plan.id, naam: plan.naam } : sub ? { id: sub.plan, naam: sub.plan } : null,
      gratisBasis: l.basis,
      bevestigd: l.bevestigd,
      abonnementStatus: sub?.status ?? null,
      proefTot: sub?.status === 'proef' ? sub.trialEndsAt : null,
      maandprijsCenten: geldZichtbaar && sub && sub.status !== 'beeindigd' ? sub.monthlyPriceCents : null,
      betaalwijze: sub && sub.status !== 'beeindigd' && !l.basis ? sub.interval : null,
    };
    const basis = { ...basis0, ...soortKlant(basis0) };
    if (!d) {
      const k = { ...basis, onderdelen: onderdelenVoor(null, false), urgentie: null, band: null, stand: 'geen_toegang' as const, openActies: 0, eersteActie: null, laatsteControle: null, nieuwDezeWeek: 0, opgelostDezeWeek: 0 };
      return { ...k, dezeWeek: zinDezeWeek(k) };
    }
    const gecontroleerd = d.lastScanAt !== null && d.lastScanAt > weekGeleden;
    const open = d.actions.filter((a) => a.level === 'crit' || a.level === 'warn');
    const openActies = open.length;
    const zwaarste = open.find((a) => a.level === 'crit') ?? open[0];
    const stand: KlantStand = !gecontroleerd ? 'niet_gecontroleerd' : d.level === 'crit' ? 'urgent' : openActies > 0 ? 'aandacht' : 'rustig';
    const k = {
      ...basis,
      onderdelen: onderdelenVoor(d.groups, gecontroleerd && d.hasData),
      urgentie: d.hasData ? d.urgency : null,
      band: d.hasData ? d.band.label : null,
      stand,
      openActies,
      eersteActie: zwaarste ? { key: zwaarste.key, title: zwaarste.title } : null,
      laatsteControle: d.lastScanAt,
      nieuwDezeWeek: d.added.filter((x) => x.at > weekGeleden).length,
      opgelostDezeWeek: d.resolved.filter((x) => x.at > weekGeleden).length,
    };
    return { ...k, dezeWeek: zinDezeWeek(k) };
  });

  const gesorteerd = sorteerKlanten(klanten);
  const audit = await listAudit(p.pool, partnerOrgId, { limit: 6 });
  const namen = new Map(links.map((l) => [l.client_org_id, l.name]));
  return {
    partner: t.partner,
    rol: t.rol,
    magKlantenToevoegen: rank(t.rol) >= rank('beheerder'),
    geldZichtbaar,
    totalen: {
      klanten: gesorteerd.length,
      urgent: gesorteerd.filter((k) => k.stand === 'urgent').length,
      openActies: gesorteerd.reduce((s, k) => s + k.openActies, 0),
      nietGecontroleerd: gesorteerd.filter((k) => k.stand === 'niet_gecontroleerd').length,
      maandprijsCenten: gesorteerd.reduce((s, k) => s + (k.maandprijsCenten ?? 0), 0),
      metAbonnement: gesorteerd.filter((k) => k.abonnementStatus !== null && k.abonnementStatus !== 'beeindigd').length,
    },
    gratisBasis: { gebruikt: await telGratisBasisklanten(p.pool, partnerOrgId), max: basisPakket(p.catalog).maxPerPartner },
    commissieProcent: geldZichtbaar ? p.catalog.partnerCommissie.procent : null,
    klanten: gesorteerd,
    meerDanScherm,
    logboek: audit.map((a) => ({ at: a.at, actie: a.action, door: a.actor_email, klant: a.subject ? (namen.get(a.subject) ?? null) : null })),
  };
}

/**
 * Klant toevoegen vanuit het portaal: klant aanmaken (partner wordt beheerder en mag het
 * abonnement beheren), optioneel een proef op het gekozen pakket starten en de eerste eigenaar
 * uitnodigen. Elke stap gaat via de gewone platformfuncties met hun eigen rechtencheck.
 */
export async function klantToevoegen(
  p: Platform,
  actor: Actor & { userId: string },
  session: Pick<Session, 'id' | 'user'>,
  partnerOrgId: string,
  input: { naam: string; pakket?: string | null; interval?: string | null; eigenaarEmail?: string | null },
): Promise<{ klantId: string; proef: boolean; uitgenodigd: boolean; gratisBasis: boolean }> {
  const t = await portaalToegang(p, session, partnerOrgId);
  eisSterkeSessie(t);
  // Gratis basisaccount (Erik 1-12-2026): geen abonnement en geen proef, wel een grens per partner.
  const gratisBasis = input.pakket === BASIS_PAKKET;
  if (input.pakket && !gratisBasis) checkSignupChoice(p, input.pakket, input.interval ?? 'jaar');
  const klant = await createClientForPartner(p, actor, partnerOrgId, {
    name: input.naam,
    ...(gratisBasis ? { basis: { max: basisPakket(p.catalog).maxPerPartner } } : {}),
  });
  let proef = false;
  if (input.pakket && !gratisBasis) {
    await startSubscription(p, actor, klant.id, { plan: input.pakket, interval: input.interval ?? 'jaar' });
    proef = true;
  }
  let uitgenodigd = false;
  if (input.eigenaarEmail?.trim()) {
    await inviteMember(p, actor, klant.id, { email: input.eigenaarEmail, role: 'eigenaar' });
    uitgenodigd = true;
  }
  return { klantId: klant.id, proef, uitgenodigd, gratisBasis };
}

/**
 * Een abonnementswijziging die via een IT-partner liep, ook in het logboek van de partner zetten
 * (de klant ziet hem al in zijn eigen logboek). Zo ziet de partner wie van zijn mensen wat deed.
 */
export async function auditViaPartner(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  action: AuditAction,
  detail: Record<string, unknown> = {},
): Promise<void> {
  const access = await resolveAccess(p.pool, actor.userId, organizationId);
  if (!access || access.via !== 'partner' || !access.partnerOrgId) return;
  await audit(p.pool, actor, { organizationId: access.partnerOrgId, action, subject: organizationId, detail: { ...detail, klant: organizationId, viaPartner: true } });
}
