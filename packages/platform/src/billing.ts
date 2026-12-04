import { audit, type Actor } from './audit.ts';
import { normalizeEmail, requestLoginLink, type PendingIdentity } from './auth.ts';
import { AKKOORD_NODIG, isAkkoord, PRIVACY_VERSIE, VOORWAARDEN_VERSIE, type AanmeldMethode } from './voorwaarden.ts';
import {
  BILLING_INTERVALS,
  findAuditPackage,
  findPlan,
  invoiceAllowed,
  invoicePlanName,
  periodAmountCents,
  type BillingInterval,
  type Limits,
  type Plan,
} from './catalog.ts';
import type { Platform, SupplierDetails } from './context.ts';
import { many, one, withTransaction, type Queryable } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, cleanName, createOrganization, isUuid } from './organizations.ts';
import { isNepProvider, isTestProvider, type ProviderStatus } from './payments.ts';
import { can } from './roles.ts';
import { normalizeDomain } from '@qbicle/scanner';
import { addDomain } from './domains.ts';
import { gratisCheckIdVoorRegistratie } from './gratischeck.ts';
import { BASIS_PAKKET, basisPakket, FUNCTIE_KORT, intervalVoorPakket } from './catalog.ts';
import { meervoudDomein } from './basis.ts';
import { checkVatNumber, normalizeVatNumber, refreshVatCheck, validateVatFormat, vatAmount, vatStatus, vatTreatment, type VatCode, type VatStatus, type VatTreatment } from './btw.ts';

/**
 * Abonnementen, betalingen en facturen.
 *
 * Levensloop van een abonnement:
 *   registreren → betaalmethode geven (iDEAL-machtiging of kaart, €0,01) → proef (7 dagen, catalog.proefDagen)
 *   → eerste incasso op de einddatum van de proef → actief
 *   → verlengen (volgende betaling) of opzeggen (loopt door tot het einde van de periode).
 *
 * Proef met betaalmethode vooraf (Erik, 1-12-2026; catalog.proef.betaalmethodeVooraf): tot de klant
 * een betaalmethode geeft, is de organisatie een gratis basisaccount met de pakketkeuze in
 * organization.trial_plan. Wie in de proef opzegt, valt terug op het basisaccount. Staat de vlag
 * uit, dan start de proef zoals vroeger meteen en zonder betaalgegevens.
 *
 * Wie een betaling start terwijl de proef nog loopt, verliest geen proefdagen:
 * de betaalde periode begint pas als de proef afloopt.
 *
 * Alleen de eigenaar betaalt, wijzigt of zegt op. Beheerders zien het abonnement en de facturen.
 */

type UserActor = Actor & { userId: string };

export type SubscriptionStatus = 'proef' | 'actief' | 'achterstallig' | 'opgezegd' | 'beeindigd';

/** Wat de klant nu mag: dit bepaalt wat het platform toont. */
export type AccessState = 'proef' | 'actief' | 'betaling_nodig' | 'geen_abonnement';

export interface Subscription {
  id: string;
  organizationId: string;
  plan: string;
  interval: BillingInterval;
  monthlyPriceCents: number;
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  /**
   * Opgezegd en de huidige periode is de laatste. Bij een opzegging binnen de
   * opzegtermijn volgt eerst nog een verlenging: dan is dit false en staat de
   * einddatum in endsAt.
   */
  cancelAtPeriodEnd: boolean;
  /** Einddatum na opzeggen (exclusief), rekening houdend met de opzegtermijn. */
  endsAt: Date | null;
  createdAt: Date;
  /** Wijziging die bij de volgende periode ingaat (downgrade of andere betaaltermijn). */
  pendingPlan: string | null;
  pendingInterval: BillingInterval | null;
  /** Wanneer de geplande wijziging ingaat; null = bij de volgende periode (currentPeriodEnd). */
  pendingFrom: Date | null;
  cancelReason: CancelReason | null;
  /** Proef gestart met een machtiging: na de proef volgt de eerste incasso vanzelf. */
  trialMandate: boolean;
}

export const CANCEL_REASONS = ['te_duur', 'niet_gebruikt', 'mist_functie', 'ander_product', 'tijdelijk', 'anders'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export interface Payment {
  id: string;
  description: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  amountExclCents: number;
  vatCents: number;
  amountInclCents: number;
  /** Btw-code en tarief waarmee gerekend is (los bewaard voor Mollie/boekhouding). */
  vatCode: VatCode;
  vatRate: number;
  status: ProviderStatus;
  provider: string;
  checkoutUrl: string | null;
  createdAt: Date;
  paidAt: Date | null;
  subscriptionId: string | null;
  auditOrderId: string | null;
  /** Bij een bijbetaling voor een upgrade: naar welk pakket. Bij een bevestiging: welke proef. */
  planChange: PlanChangeTarget | null;
  /** 'bevestiging' = de kleine eerste betaling waarmee de klant bij de start van de proef de machtiging geeft. */
  purpose: PaymentPurpose;
}

export type PaymentPurpose = 'periode' | 'bevestiging';

export interface PlanChangeTarget {
  plan: string;
  interval: BillingInterval;
  /** Andere betaaltermijn die pas bij de volgende periode ingaat. */
  pendingInterval?: BillingInterval;
  /** Wanneer die andere betaaltermijn ingaat (ISO), als dat na de volgende periode is. */
  pendingFrom?: string;
}

interface SubRow {
  id: string;
  organization_id: string;
  plan: string;
  billing_interval: BillingInterval;
  monthly_price_cents: number;
  status: SubscriptionStatus;
  trial_ends_at: Date | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  created_at: Date;
  pending_plan: string | null;
  pending_interval: BillingInterval | null;
  pending_from: Date | null;
  cancel_reason: CancelReason | null;
  ends_at: Date | null;
  trial_mandate: boolean;
}
const SUB_COLS = `id, organization_id, plan, billing_interval, monthly_price_cents, status, trial_ends_at,
  current_period_start, current_period_end, cancel_at_period_end, created_at, pending_plan, pending_interval, pending_from, cancel_reason, ends_at, trial_mandate`;
const toSub = (r: SubRow): Subscription => ({
  id: r.id,
  organizationId: r.organization_id,
  plan: r.plan,
  interval: r.billing_interval,
  monthlyPriceCents: r.monthly_price_cents,
  status: r.status,
  trialEndsAt: r.trial_ends_at,
  currentPeriodStart: r.current_period_start,
  currentPeriodEnd: r.current_period_end,
  cancelAtPeriodEnd: r.cancel_at_period_end,
  createdAt: r.created_at,
  pendingPlan: r.pending_plan,
  pendingInterval: r.pending_interval,
  pendingFrom: r.pending_from,
  cancelReason: r.cancel_reason,
  endsAt: r.ends_at,
  trialMandate: r.trial_mandate,
});

interface PayRow {
  id: string;
  organization_id: string;
  subscription_id: string | null;
  audit_order_id: string | null;
  description: string;
  period_start: Date | null;
  period_end: Date | null;
  amount_excl_cents: number;
  vat_cents: number;
  amount_incl_cents: number;
  status: ProviderStatus;
  provider: string;
  provider_payment_id: string | null;
  checkout_url: string | null;
  created_at: Date;
  paid_at: Date | null;
  plan_change: PlanChangeTarget | null;
  lines: InvoiceLine[] | null;
  vat_code: VatCode;
  vat_rate: string | null;
  vat_check_id: string | null;
  purpose: PaymentPurpose;
}
const PAY_COLS = `id, organization_id, subscription_id, audit_order_id, description, period_start, period_end,
  amount_excl_cents, vat_cents, amount_incl_cents, status, provider, provider_payment_id, checkout_url, created_at, paid_at, plan_change, lines,
  vat_code, vat_rate, vat_check_id, purpose`;
const toPay = (r: PayRow): Payment => ({
  id: r.id,
  description: r.description,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  amountExclCents: r.amount_excl_cents,
  vatCents: r.vat_cents,
  amountInclCents: r.amount_incl_cents,
  vatCode: r.vat_code,
  vatRate: r.vat_rate === null ? (r.vat_cents === 0 && r.amount_excl_cents > 0 ? 0 : Math.round((r.vat_cents * 100) / Math.max(1, r.amount_excl_cents))) : Number(r.vat_rate),
  status: r.status,
  provider: r.provider,
  checkoutUrl: r.status === 'open' ? r.checkout_url : null,
  createdAt: r.created_at,
  paidAt: r.paid_at,
  subscriptionId: r.subscription_id,
  auditOrderId: r.audit_order_id,
  planChange: r.plan_change,
  purpose: r.purpose,
});

export function parseInterval(x: unknown): BillingInterval {
  if (typeof x === 'string' && (BILLING_INTERVALS as readonly string[]).includes(x)) return x as BillingInterval;
  throw new PlatformError('ongeldige_invoer', 'Kies maandelijks of jaarlijks betalen.');
}

function planOrFail(p: Platform, id: string): Plan {
  const plan = findPlan(p.catalog, id);
  if (!plan) throw new PlatformError('ongeldige_invoer', 'Dit pakket bestaat niet.');
  return plan;
}

/** Dagen respijt na het einde van de betaalde periode als een verlenging mislukt. */
export const GRACE_DAYS = 3;

/**
 * Proef met machtiging: de eerste incasso loopt na de einddatum nog een paar werkdagen bij de
 * bank. Zolang houdt de klant alles; mislukt de incasso, dan volgt de gewone betaalherinnering.
 */
export const INCASSO_RESPIJT_DAGEN = 7;

export function accessState(sub: Subscription | undefined, now = new Date()): AccessState {
  if (!sub || sub.status === 'beeindigd') return 'geen_abonnement';
  // Opgezegd en de einddatum is voorbij: klaar.
  if (sub.status === 'opgezegd' && (sub.endsAt ?? sub.currentPeriodEnd) && (sub.endsAt ?? sub.currentPeriodEnd)! <= now) return 'geen_abonnement';
  if ((sub.status === 'actief' || sub.status === 'opgezegd') && sub.currentPeriodEnd && sub.currentPeriodEnd > now) return 'actief';
  // Mislukte verlenging, of de incasso voor de verlenging ligt nog bij de bank (status nog actief):
  // de betaalde periode loopt gewoon door, plus een paar dagen respijt. Zo ziet een klant met een
  // lopende incasso niet ineens "Betaling nodig" (controle betaalproces, 2-12-2026).
  if ((sub.status === 'achterstallig' || sub.status === 'actief') && sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() + GRACE_DAYS * 86_400_000 > now.getTime()) return 'actief';
  if (sub.status === 'proef' && sub.trialEndsAt && sub.trialEndsAt > now) return 'proef';
  if (sub.status === 'proef' && sub.trialMandate && sub.trialEndsAt && sub.trialEndsAt.getTime() + INCASSO_RESPIJT_DAGEN * 86_400_000 > now.getTime()) return 'proef';
  return 'betaling_nodig';
}

/** Eén betaaltermijn verder (zelfde rekenwijze als bij het aanmaken van een betaling). */
function addInterval(d: Date, interval: BillingInterval, n = 1): Date {
  const x = new Date(d);
  if (interval === 'jaar') x.setFullYear(x.getFullYear() + n);
  else x.setMonth(x.getMonth() + n);
  return x;
}

/**
 * Einddatum bij opzeggen nu: het einde van de eerste periode waarvoor de
 * opzegging minstens de opzegtermijn vóór het einde binnen is. Te laat
 * opgezegd? Dan volgt nog één verlenging (een maand of een jaar).
 */
export function contractEnd(sub: Pick<Subscription, 'currentPeriodEnd' | 'interval'>, noticeMonths: number, now = new Date()): Date {
  let end = sub.currentPeriodEnd ?? now;
  if (end < now) end = now;
  for (let i = 0; i < 100; i++) {
    const deadline = new Date(end);
    deadline.setMonth(deadline.getMonth() - noticeMonths);
    if (now <= deadline) return end;
    end = addInterval(end, sub.interval);
  }
  return end;
}

/** Uiterste opzegdatum (inclusief) om te voorkomen dat het contract op `end` verlengt. */
export function noticeDeadline(end: Date, noticeMonths: number): Date {
  const d = new Date(end);
  d.setMonth(d.getMonth() - noticeMonths);
  return d;
}

/**
 * Geldt de geplande wijziging (downgrade of andere termijn) voor de periode die op
 * `periodStart` begint? Standaard vanaf de volgende periode; bij een overstap van een
 * jaarcontract binnen de opzegtermijn pas een jaar later (pendingFrom, Erik 2-12-2026).
 */
export function pendingAppliesAt(sub: Pick<Subscription, 'pendingPlan' | 'pendingInterval' | 'pendingFrom' | 'currentPeriodEnd'>, periodStart: Date): boolean {
  if (!sub.pendingPlan || !sub.pendingInterval) return false;
  const from = sub.pendingFrom ?? sub.currentPeriodEnd;
  return !from || periodStart.getTime() >= from.getTime();
}

/**
 * Wanneer gaat een overstap in die pas na de betaalde periode mag (kleiner pakket of
 * andere betaaltermijn)? Maandabonnement: na de lopende maand. Jaarcontract (Erik
 * 2-12-2026): na het lopende jaar, mits uiterlijk de opzegtermijn vóór het einde gekozen;
 * anders verlengt het jaar nog één keer, net als bij opzeggen.
 */
export function overstapPer(sub: Pick<Subscription, 'currentPeriodEnd' | 'interval'>, noticeMonths: number, now = new Date()): Date {
  const end = sub.currentPeriodEnd ?? now;
  return sub.interval === 'jaar' ? contractEnd(sub, noticeMonths, now) : end;
}

/**
 * Moet er voor dit abonnement een volgende periode betaald worden? Gedeeld met
 * de incassobatch in de cockpit: na tijdig opzeggen niet, na een stilzwijgende
 * verlenging (opgezegd binnen de opzegtermijn) wel.
 */
export function needsRenewal(sub: Subscription, now = new Date()): boolean {
  if (!sub.currentPeriodEnd) return false;
  if (sub.status === 'actief' || sub.status === 'achterstallig') return !sub.cancelAtPeriodEnd;
  if (sub.status === 'opgezegd') return !sub.cancelAtPeriodEnd && !!sub.endsAt && sub.endsAt > sub.currentPeriodEnd && sub.endsAt > now;
  return false;
}

/**
 * Zelf vooruitbetalen van een lopend abonnement kan pas zoveel dagen vóór de verlenging. Daarvoor
 * zou de klant (bij een jaarcontract) een heel jaar te vroeg betalen, terwijl de incasso het op de
 * verlengdatum vanzelf doet (controle betaalproces, 2-12-2026; Erik beslist over het aantal dagen).
 */
export const VOORUITBETALEN_DAGEN = 30;

/** Kan de klant nu zelf (iDEAL, kaart) betalen, en zo niet: waarom niet en vanaf wanneer wel. */
export interface ZelfBetalen {
  kan: boolean;
  /** automatisch: de incasso doet het; te_vroeg: de betaalde periode loopt nog lang; opgezegd; geen_pakket. */
  reden: 'automatisch' | 'te_vroeg' | 'opgezegd' | 'geen_pakket' | null;
  /** Vanaf dit moment kan vooruitbetalen (alleen bij een lopende periode). */
  vanaf: Date | null;
}

/** Eén regel voor de afrekenpagina, de knoppen en de server (checkoutSubscription). */
export function zelfBetalenInfo(sub: Subscription | undefined, metIncasso: boolean, now = new Date()): ZelfBetalen {
  const state = accessState(sub, now);
  if (!sub || state === 'geen_abonnement') return { kan: false, reden: 'geen_pakket', vanaf: null };
  if (sub.status === 'opgezegd' && !needsRenewal(sub, now)) return { kan: false, reden: 'opgezegd', vanaf: null };
  // Proef met machtiging: de eerste incasso gaat op de einddatum vanzelf (Erik, 1-12-2026).
  if (state === 'proef') return sub.trialMandate ? { kan: false, reden: 'automatisch', vanaf: null } : { kan: true, reden: null, vanaf: null };
  // Lopende betaalde periode: alleen in de laatste dagen voor de verlenging.
  if (state === 'actief' && sub.currentPeriodEnd && sub.currentPeriodEnd > now) {
    const vanaf = new Date(sub.currentPeriodEnd.getTime() - VOORUITBETALEN_DAGEN * 86_400_000);
    if (now >= vanaf) return { kan: true, reden: null, vanaf };
    return { kan: false, reden: metIncasso ? 'automatisch' : 'te_vroeg', vanaf };
  }
  // Periode voorbij (respijt of betaling nodig): nu betalen.
  return { kan: true, reden: null, vanaf: null };
}

async function currentSubscription(q: Queryable, organizationId: string, lock = false): Promise<Subscription | undefined> {
  const r = await one<SubRow>(
    q,
    `SELECT ${SUB_COLS} FROM subscription
      WHERE organization_id = $1 AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd')
      ${lock ? 'FOR UPDATE' : ''}`,
    [organizationId],
  );
  return r ? toSub(r) : undefined;
}

/** Limieten van het huidige pakket (voor domeinen, gebruikers, partners). Zonder abonnement: de gratis check. */
export async function planLimits(p: Platform, organizationId: string): Promise<Limits & { plan: string | null }> {
  const sub = await currentSubscription(p.pool, organizationId);
  const plan = sub && accessState(sub) !== 'geen_abonnement' ? findPlan(p.catalog, sub.plan) : undefined;
  if (!plan) return { plan: null, ...basisPakket(p.catalog).limieten };
  return { plan: plan.id, ...plan.limieten };
}

// Registreren ----------------------------------------------------------------------

/**
 * Stap 1 van registreren, zonder account: we bewaren de keuze en sturen een
 * inloglink. Zelfde antwoord voor bekende en nieuwe adressen.
 */
export async function registerSignup(
  p: Platform,
  input: {
    email: string;
    organizationName: string;
    plan: string;
    interval?: string;
    country?: string | null;
    vatNumber?: string | null;
    /** Vinkje "akkoord met privacybeleid en algemene voorwaarden". Zonder vinkje geen registratie. */
    akkoord: unknown;
    methode?: AanmeldMethode;
    /** Aangevraagd via Microsoft/Google met een nog niet bevestigd adres: koppelen na de inloglink. */
    identity?: PendingIdentity;
    /** Token van een gratis check ("Bewaar je stand"): het domein komt dan meteen in het account. */
    check?: unknown;
    /** Al opgezochte gratis check (via Microsoft/Google). */
    gratisCheckId?: string | undefined;
  },
  actor: Actor,
): Promise<void> {
  if (!isAkkoord(input.akkoord)) throw new PlatformError('ongeldige_invoer', AKKOORD_NODIG);
  const email = normalizeEmail(input.email);
  const orgName = cleanName(input.organizationName);
  const { land, btw } = cleanCountryAndVat(input.country, input.vatNumber);
  const interval = checkSignupChoice(p, input.plan, input.interval);
  // Eerst de inloglink (met de limieten per adres en IP), daarna pas opslaan.
  await requestLoginLink(p, email, actor, { identity: input.identity });
  const gratisCheckId = input.gratisCheckId ?? (await gratisCheckIdVoorRegistratie(p, input.check));
  await insertSignup(p, { email, orgName, plan: input.plan, interval, land, btw, methode: input.methode ?? 'email', gratisCheckId }, actor);
}

/** Bewaart een registratie met het akkoord (versie + tijdstip). Het vinkje is dan al gecontroleerd. */
export async function insertSignup(
  p: Platform,
  s: {
    email: string;
    orgName: string;
    plan: string;
    interval: BillingInterval;
    land?: string | null;
    btw?: string | null;
    methode: AanmeldMethode;
    gratisCheckId?: string | undefined;
  },
  actor: Actor,
): Promise<void> {
  await p.pool.query(
    `INSERT INTO signup (email, org_name, plan, billing_interval, expires_at, country, vat_number,
                         terms_version, privacy_version, terms_accepted_at, signup_method, ip, gratis_check_id)
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5), $6, $7, $8, $9, now(), $10, $11, $12)`,
    [s.email, s.orgName, s.plan, s.interval, p.config.signupHours, s.land ?? null, s.btw ?? null, VOORWAARDEN_VERSIE, PRIVACY_VERSIE, s.methode, actor.ip ?? null, s.gratisCheckId ?? null],
  );
  await audit(p.pool, actor, {
    organizationId: null,
    action: 'registratie.aangevraagd',
    subject: s.email,
    detail: { pakket: s.plan, interval: s.interval, methode: s.methode, voorwaarden: VOORWAARDEN_VERSIE, privacy: PRIVACY_VERSIE },
  });
}

/** Controleert pakket en termijn van een registratie (ook voor Microsoft/Google, vóór het doorsturen). */
export function checkSignupChoice(p: Platform, plan: string, interval?: string): BillingInterval {
  // Gratis basisaccount (Erik, 1-12-2026): een organisatie zonder abonnement en zonder proef.
  if (plan === BASIS_PAKKET) return 'jaar';
  // Qbicle Audit is een apart product (Erik, 30-11-2026): niet te kiezen bij de gewone aanmelding.
  return intervalVoorPakket(planOrFail(p, plan), parseInterval(interval ?? 'jaar'));
}

/**
 * Stap 2, direct na het inloggen: een openstaande registratie voor dit adres
 * wordt een organisatie (met de gebruiker als eigenaar) en een proefabonnement.
 * Geeft de nieuwe organisatie terug, of undefined als er niets openstond.
 */
export async function completeSignup(
  p: Platform,
  actor: UserActor & { email: string },
): Promise<{ organizationId: string; plan: string; product: 'mkb' | 'corporate' | 'audit'; bestaand?: true; basis?: true; betaalmethodeNodig?: true } | undefined> {
  const s = await one<{
    id: string;
    org_name: string;
    plan: string;
    billing_interval: BillingInterval;
    country: string | null;
    vat_number: string | null;
    terms_version: string | null;
    privacy_version: string | null;
    terms_accepted_at: Date | null;
    signup_method: AanmeldMethode;
    ip: string | null;
    gratis_check_id: string | null;
  }>(
    p.pool,
    `UPDATE signup SET completed_at = now()
      WHERE id = (SELECT id FROM signup WHERE email = $1 AND completed_at IS NULL AND expires_at > now()
                   ORDER BY created_at DESC LIMIT 1)
      RETURNING id, org_name, plan, billing_interval, country, vat_number,
                terms_version, privacy_version, terms_accepted_at, signup_method, host(ip) AS ip, gratis_check_id`,
    [actor.email],
  );
  if (!s) return undefined;
  // Het akkoord van het registratieformulier hoort nu bij de gebruiker (met tijdstip en versie).
  if (s.terms_version && s.privacy_version && s.terms_accepted_at) {
    await p.pool.query(
      `INSERT INTO terms_acceptance (user_id, terms_version, privacy_version, accepted_at, method, signup_id, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actor.userId, s.terms_version, s.privacy_version, s.terms_accepted_at, s.signup_method, s.id, s.ip],
    );
    await audit(p.pool, actor, {
      organizationId: null,
      action: 'voorwaarden.geaccepteerd',
      subject: actor.userId,
      detail: { voorwaarden: s.terms_version, privacy: s.privacy_version, methode: s.signup_method, tijdstip: s.terms_accepted_at.toISOString() },
    });
  }
  // Wie zich meerdere keren aanmeldt, krijgt meerdere inloglinks. Alleen de nieuwste
  // registratie telt; oudere die nog openstaan sluiten we, anders wordt elke volgende
  // inlog een extra organisatie (Erik, 30-11-2026: "ik zie nexpitch nu 3 keer").
  await p.pool.query(`UPDATE signup SET completed_at = now() WHERE email = $1 AND completed_at IS NULL`, [actor.email]);
  const plan = findPlan(p.catalog, s.plan);
  // Gratis basisaccount: een gewone klantorganisatie, zonder abonnement en zonder proef.
  const basis = s.plan === BASIS_PAKKET;
  const product = plan ? plan.product : basis ? 'mkb' : 'audit';
  // Qbicle Audit (apart product): een organisatie van soort 'audit', zonder abonnement.
  const soort = plan || basis ? 'klant' : 'audit';
  const extra = basis ? { basis: true as const } : {};

  // Heeft deze gebruiker al een organisatie met dezelfde naam (hoofdletters en spaties
  // maken niet uit)? Dan geen tweede aanmaken, maar die gebruiken.
  const bestaand = await one<{ id: string; has_sub: boolean; ever_sub: boolean }>(
    p.pool,
    `SELECT o.id,
            EXISTS (SELECT 1 FROM subscription x WHERE x.organization_id = o.id AND x.status IN ('proef', 'actief', 'achterstallig', 'opgezegd')) AS has_sub,
            EXISTS (SELECT 1 FROM subscription x WHERE x.organization_id = o.id) AS ever_sub
       FROM membership m JOIN organization o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.role IN ('eigenaar', 'beheerder') AND o.kind = $3
        AND lower(regexp_replace(btrim(o.name), '\\s+', ' ', 'g')) = lower(regexp_replace(btrim($2), '\\s+', ' ', 'g'))
      ORDER BY (SELECT max(at) FROM org_laatst_gebruikt g WHERE g.organization_id = o.id AND g.user_id = $1) DESC NULLS LAST,
               (SELECT count(*) FROM domain d WHERE d.organization_id = o.id) DESC, o.created_at DESC
      LIMIT 1`,
    [actor.userId, s.org_name, soort],
  );
  if (bestaand) {
    await p.pool.query('UPDATE signup SET organization_id = $2 WHERE id = $1', [s.id, bestaand.id]);
    // Alleen een proef starten als deze organisatie nog nooit een abonnement had;
    // een lopend of eerder abonnement laten we zoals het is (wijzigen kan bij Abonnement).
    let wacht = false;
    if (plan && !bestaand.has_sub && !bestaand.ever_sub) {
      wacht = await startProefOfKeuze(p, actor, bestaand.id, plan, s.billing_interval);
    }
    if (basis && !bestaand.has_sub) await p.pool.query('UPDATE organization SET basis_since = coalesce(basis_since, now()) WHERE id = $1', [bestaand.id]);
    if (s.gratis_check_id) await bewaarGratisCheck(p, actor, bestaand.id, s.gratis_check_id);
    await audit(p.pool, actor, { organizationId: bestaand.id, action: 'registratie.bestaande_organisatie', subject: bestaand.id, detail: { pakket: s.plan } });
    return { organizationId: bestaand.id, plan: s.plan, product, bestaand: true, ...extra, ...(wacht ? { betaalmethodeNodig: true as const } : {}) };
  }

  const org = await createOrganization(p, actor, { name: s.org_name, kind: soort });
  await p.pool.query('UPDATE signup SET organization_id = $2 WHERE id = $1', [s.id, org.id]);
  if (s.country) {
    await p.pool.query('UPDATE organization SET billing_country = $2, vat_number = $3 WHERE id = $1', [org.id, s.country, s.vat_number]);
    // Btw-nummer uit een ander EU-land: meteen bij VIES controleren. Lukt dat niet, dan gewoon btw tot het wel lukt.
    if (s.vat_number) await checkVatNumber(p, org.id, 'registratie', actor);
  }
  const wacht = plan ? await startProefOfKeuze(p, actor, org.id, plan, s.billing_interval) : false;
  if (basis) await p.pool.query('UPDATE organization SET basis_since = now() WHERE id = $1', [org.id]);
  if (s.gratis_check_id) await bewaarGratisCheck(p, actor, org.id, s.gratis_check_id);
  await audit(p.pool, actor, { organizationId: org.id, action: 'registratie.afgerond', subject: org.id, detail: { pakket: s.plan } });
  return { organizationId: org.id, plan: s.plan, product, ...extra, ...(wacht ? { betaalmethodeNodig: true as const } : {}) };
}

/**
 * Na het aanmelden met een pakket. Met betaalmethode vooraf: de organisatie wordt een gratis
 * basisaccount met de pakketkeuze erbij, en de proef start pas als de betaalmethode er is
 * (startProefMetBetaalmethode). Zonder: de proef start meteen, zoals vroeger. Geeft true als de
 * keuze op een betaalmethode wacht.
 */
async function startProefOfKeuze(p: Platform, actor: UserActor, organizationId: string, plan: Plan, interval: BillingInterval): Promise<boolean> {
  if (!p.catalog.proef.betaalmethodeVooraf) {
    await startSubscription(p, actor, organizationId, { plan: plan.id, interval });
    return false;
  }
  await p.pool.query(
    `UPDATE organization SET trial_plan = $2, trial_interval = $3, trial_chosen_at = now(), basis_since = coalesce(basis_since, now()) WHERE id = $1`,
    [organizationId, plan.id, interval],
  );
  await audit(p.pool, actor, { organizationId, action: 'proef.pakket_gekozen', subject: organizationId, detail: { pakket: plan.id, interval } });
  return true;
}

/**
 * "Bewaar je stand": de gratis check hoort nu bij de organisatie en het domein staat
 * erin, nog niet bevestigd. Na bevestiging volgt de gewone scan met alle details.
 * Lukt het domein toevoegen niet (staat al ergens anders, limiet), dan blijft het account
 * gewoon bestaan; de klant voegt het dan zelf toe.
 */
async function bewaarGratisCheck(p: Platform, actor: UserActor, organizationId: string, checkId: string): Promise<void> {
  const r = await one<{ domain: string }>(
    p.pool,
    `UPDATE gratis_check SET organization_id = $2, claimed_at = now()
      WHERE id = $1 AND organization_id IS NULL AND expires_at > now() RETURNING domain::text`,
    [checkId, organizationId],
  );
  if (!r) return;
  const al = await one(p.pool, 'SELECT 1 FROM domain WHERE organization_id = $1 AND name = $2', [organizationId, r.domain]);
  if (!al) await addDomain(p, actor, organizationId, { name: r.domain }).catch(() => undefined);
  await audit(p.pool, actor, { organizationId, action: 'gratis_check.bewaard', subject: checkId, detail: { domein: r.domain } });
}

// Abonnement ------------------------------------------------------------------------

/**
 * Start een abonnement of wijzigt het pakket. De eerste keer krijgt een
 * organisatie een proefperiode; daarna niet opnieuw.
 */
export async function startSubscription(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { plan: string; interval: string },
): Promise<Subscription> {
  const access = await authorize(p.pool, actor.userId, organizationId, 'abonnement:wijzigen');
  const plan = planOrFail(p, input.plan);
  const interval = intervalVoorPakket(plan, parseInterval(input.interval));
  const price = plan.maandprijsCenten[interval];

  return withTransaction(p.pool, async (q) => {
    await q.query('SELECT 1 FROM organization WHERE id = $1 FOR UPDATE', [organizationId]);
    await assertPastInPakket(q, organizationId, plan);
    const cur = await currentSubscription(q, organizationId, true);
    if (cur && access.via === 'partner') {
      // Een partner wijzigt een lopend abonnement alleen via changePlan (naar rato, downgrade na de periode).
      throw new PlatformError('geen_toegang', 'Er loopt al een abonnement. Kies "Pakket wijzigen".');
    }
    if (cur) {
      // Pakket of interval wijzigen. De nieuwe prijs geldt vanaf de volgende betaling.
      const r = await one<SubRow>(
        q,
        `UPDATE subscription SET plan = $2, billing_interval = $3, monthly_price_cents = $4,
                cancel_at_period_end = false,
                status = CASE WHEN status = 'opgezegd' THEN 'actief' ELSE status END
          WHERE id = $1 RETURNING ${SUB_COLS}`,
        [cur.id, plan.id, interval, price],
      );
      await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [organizationId, plan.id]);
      await audit(q, actor, { organizationId, action: 'abonnement.gewijzigd', subject: cur.id, detail: { van: cur.plan, naar: plan.id, interval } });
      await enforceInvoiceRule(p, q, organizationId, { plan: cur.plan, interval: cur.interval }, { plan: plan.id, interval }, actor);
      return toSub(r!);
    }
    const hadBefore = await one(q, 'SELECT 1 FROM subscription WHERE organization_id = $1 LIMIT 1', [organizationId]);
    const trialDays = hadBefore ? 0 : p.catalog.proefDagen;
    const r = await one<SubRow>(
      q,
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status, trial_ends_at, created_by)
       VALUES ($1, $2, $3, $4, 'proef', now() + make_interval(days => $5), $6)
       RETURNING ${SUB_COLS}`,
      [organizationId, plan.id, interval, price, trialDays, actor.userId],
    );
    await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [organizationId, plan.id]);
    await audit(q, actor, { organizationId, action: 'abonnement.gestart', subject: r!.id, detail: { pakket: plan.id, interval, proefdagen: trialDays } });
    return toSub(r!);
  });
}

/**
 * Opzeggen: een proef stopt direct. Een betaald abonnement loopt door tot het
 * einde van de eerste periode die minstens één opzegtermijn na nu eindigt
 * (Erik, 27-11-2026: 1 maand opzegtermijn, anders stilzwijgend verlengd).
 */
export async function cancelSubscription(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { reden?: string | null; toelichting?: string | null } = {},
): Promise<Subscription> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:wijzigen');
  const reason = input.reden && (CANCEL_REASONS as readonly string[]).includes(input.reden) ? input.reden : null;
  const feedback = input.toelichting?.replace(/\s+/g, ' ').trim().slice(0, 1000) || null;
  return withTransaction(p.pool, async (q) => {
    const cur = await currentSubscription(q, organizationId, true);
    if (!cur) throw new PlatformError('conflict', 'Er is geen lopend abonnement om op te zeggen.');
    if (cur.status === 'opgezegd') throw new PlatformError('conflict', 'Je abonnement is al opgezegd.');
    // Alleen een periode die echt nog loopt. In het respijt na de einddatum (incasso bij de bank, of
    // mislukt) stopt opzeggen direct; komt de incasso daarna binnen, dan is dat de laatste periode.
    const paidAndRunning = accessState(cur) === 'actief' && !!cur.currentPeriodEnd && cur.currentPeriodEnd > new Date();
    const endsAt = paidAndRunning ? contractEnd(cur, p.catalog.opzegtermijnMaanden) : null;
    const lastPeriod = endsAt !== null && cur.currentPeriodEnd !== null && endsAt.getTime() <= cur.currentPeriodEnd.getTime();
    const r = await one<SubRow>(
      q,
      paidAndRunning
        ? `UPDATE subscription SET status = 'opgezegd', cancel_at_period_end = $4, ends_at = $5, canceled_at = now(),
                  pending_plan = NULL, pending_interval = NULL, pending_from = NULL, cancel_reason = $2, cancel_feedback = $3 WHERE id = $1 RETURNING ${SUB_COLS}`
        : `UPDATE subscription SET status = 'beeindigd', canceled_at = now(),
                  pending_plan = NULL, pending_interval = NULL, pending_from = NULL, cancel_reason = $2, cancel_feedback = $3 WHERE id = $1 RETURNING ${SUB_COLS}`,
      paidAndRunning ? [cur.id, reason, feedback, lastPeriod, endsAt] : [cur.id, reason, feedback],
    );
    // Open betalingen vervallen alleen als er geen verlenging meer komt.
    // Een incasso die al bij de bank ligt, annuleert de klant hier niet; de uitkomst komt van de bank.
    if (!paidAndRunning || lastPeriod) {
      await q.query(
        `UPDATE payment SET status = 'geannuleerd' WHERE subscription_id = $1 AND status = 'open' AND NOT EXISTS (SELECT 1 FROM collection_item ci WHERE ci.payment_id = payment.id)`,
        [cur.id],
      );
    }
    // Proef opgezegd (of nooit betaald): terug naar het gratis basisaccount (Erik, 1-12-2026).
    if (!paidAndRunning) await q.query(`UPDATE organization SET plan = 'gratis', basis_since = coalesce(basis_since, now()) WHERE id = $1`, [organizationId]);
    await audit(q, actor, { organizationId, action: 'abonnement.opgezegd', subject: cur.id, detail: { directStoppen: !paidAndRunning, reden: reason, eindigtOp: endsAt?.toISOString() ?? null } });
    return toSub(r!);
  });
}

export interface BillingOverview {
  abonnement: (Subscription & { pakket: Plan | null }) | null;
  toegang: AccessState;
  /** Proefdagen of betaalde dagen die nog over zijn. */
  dagenOver: number | null;
  openBetaling: Payment | null;
  betalingen: Payment[];
  /** Betalen, betaalwijze en factuurgegevens (alleen de eigenaar). */
  magBeheren: boolean;
  /** Pakket kiezen, up-/downgraden en opzeggen: de eigenaar, of een IT-partner met toestemming. */
  magWijzigen: boolean;
  /** De gebruiker kijkt mee via een IT-partner. */
  viaPartner: boolean;
  /** Geplande wijziging bij de volgende periode. */
  gepland: { pakket: Plan | null; interval: BillingInterval; per: Date | null } | null;
  /** Eerstvolgende gewone betaling (verlenging), als die er komt. */
  volgendeBetaling: {
    datum: Date;
    exclCents: number;
    inclCents: number;
    pakket: Plan | null;
    interval: BillingInterval;
    /** Add-on: domeinen boven de limiet van het pakket, en wat die deze periode kosten. */
    extraDomeinen: number;
    extraDomeinenExclCents: number;
  } | null;
  betaalwijze: PaymentMethodInfo;
  gebruik: { gebruikers: number; domeinen: number };
  /** Lopend contract: verlengt stilzwijgend op `datum`, tenzij uiterlijk `opzeggenVoor` opgezegd. */
  verlenging: { datum: Date; interval: BillingInterval; opzeggenUiterlijk: Date } | null;
  /** Opgezegd: laatste dag van het abonnement is de dag vóór `eindigtOp`. */
  eindigtOp: Date | null;
  /** Wat er gebeurt als je nu opzegt. */
  opzeggen: { eindigtOp: Date; nogEenBetaling: boolean } | null;
  opzegtermijnMaanden: number;
  /** Btw voor deze klant: gewoon tarief, of verlegd (0%) na een geldige VIES-controle. */
  btw: { verlegd: boolean; percentage: number; uitleg: string };
  /** Kan de klant nu zelf betalen (afrekenpagina, knoppen)? Zelfde regel als checkoutSubscription. */
  zelfBetalen: ZelfBetalen;
}

export async function getBilling(p: Platform, userId: string, organizationId: string): Promise<BillingOverview> {
  const access = await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  const sub = await currentSubscription(p.pool, organizationId);
  const pays = await many<PayRow>(
    p.pool,
    `SELECT ${PAY_COLS} FROM payment WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [organizationId],
  );
  const state = accessState(sub);
  const until = state === 'proef' ? sub!.trialEndsAt : state === 'actief' ? sub!.currentPeriodEnd : null;
  const open = pays.find((x) => x.status === 'open' && x.subscription_id && x.subscription_id === sub?.id);
  const pendingPlan = sub?.pendingPlan ? findPlan(p.catalog, sub.pendingPlan) ?? null : null;
  const vt = await vatTreatment(p, p.pool, organizationId);
  const vs = await vatStatus(p, p.pool, organizationId);
  let volgende: BillingOverview['volgendeBetaling'] = null;
  // Ook bij "betaling nodig": dan toont de afrekenpagina precies wat checkoutSubscription afschrijft
  // (met extra domeinen en een geplande wijziging), niet een eigen schatting.
  const teBetalen = state === 'betaling_nodig' && (sub?.status !== 'opgezegd' || needsRenewal(sub));
  if (sub && (state === 'proef' || (state === 'actief' && needsRenewal(sub)) || teBetalen)) {
    const datum = state === 'proef' ? sub.trialEndsAt! : teBetalen ? new Date() : sub.currentPeriodEnd!;
    const gepland = pendingAppliesAt(sub, datum);
    const pk = gepland ? pendingPlan : findPlan(p.catalog, sub.plan) ?? null;
    const iv = gepland ? sub.pendingInterval! : sub.interval;
    const monthly = pk ? pk.maandprijsCenten[iv] : sub.monthlyPriceCents;
    const extra = pk ? extraDomainsFor(pk, (await usageCounts(p.pool, organizationId)).domeinen) : 0;
    const extraExcl = extra * p.catalog.extraDomeinCenten * (iv === 'jaar' ? 12 : 1);
    const excl = periodAmountCents(monthly, iv) + extraExcl;
    volgende = { datum, exclCents: excl, inclCents: excl + vatAmount(vt, excl), pakket: pk, interval: iv, extraDomeinen: extra, extraDomeinenExclCents: extraExcl };
  }
  const notice = p.catalog.opzegtermijnMaanden;
  const running = sub && state === 'actief' && sub.status !== 'opgezegd' && sub.currentPeriodEnd && sub.currentPeriodEnd > new Date() && !sub.cancelAtPeriodEnd;
  const verlenging = running
    ? { datum: sub!.currentPeriodEnd!, interval: pendingAppliesAt(sub!, sub!.currentPeriodEnd!) ? sub!.pendingInterval! : sub!.interval, opzeggenUiterlijk: noticeDeadline(sub!.currentPeriodEnd!, notice) }
    : null;
  let opzeggen: BillingOverview['opzeggen'] = null;
  if (running) {
    const eind = contractEnd(sub!, notice);
    opzeggen = { eindigtOp: eind, nogEenBetaling: eind > sub!.currentPeriodEnd! };
  }
  const eindigtOp = sub && sub.status === 'opgezegd' ? sub.endsAt ?? sub.currentPeriodEnd : null;
  const betaalwijze = await paymentMethodInfo(p, p.pool, organizationId);
  return {
    zelfBetalen: zelfBetalenInfo(sub, betaalwijze.methode === 'incasso' && betaalwijze.mandaat !== null),
    verlenging,
    eindigtOp,
    opzeggen,
    opzegtermijnMaanden: notice,
    btw: { verlegd: vt.reverseCharge, percentage: vt.rate, uitleg: vs.uitleg },
    gepland: sub?.pendingPlan && sub.pendingInterval ? { pakket: pendingPlan, interval: sub.pendingInterval, per: sub.pendingFrom ?? sub.currentPeriodEnd } : null,
    volgendeBetaling: volgende,
    betaalwijze,
    gebruik: await usageCounts(p.pool, organizationId),
    abonnement: sub ? { ...sub, pakket: findPlan(p.catalog, sub.plan) ?? null } : null,
    toegang: state,
    dagenOver: until ? Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86_400_000)) : null,
    openBetaling: open ? toPay(open) : null,
    betalingen: pays.map(toPay),
    magBeheren: can(access, 'abonnement:beheren'),
    magWijzigen: can(access, 'abonnement:wijzigen'),
    viaPartner: access.via === 'partner',
  };
}

// Proef met betaalmethode vooraf ----------------------------------------------------

/** Pakketkeuze die wacht op een betaalmethode (na aanmelden, vóór de proef). */
export interface ProefKeuze {
  pakket: Plan;
  interval: BillingInterval;
  proefDagen: number;
  /** Einde van de proef als de klant nu zijn betaalmethode geeft (exclusief: de proef loopt tot dit moment). */
  proefTot: Date;
  /** Eerste incasso na de proef (excl. en incl. btw), voor één maand of één jaar. */
  eersteBetaling: { exclCents: number; inclCents: number };
  /** Kleine bevestigingsbetaling (centen, incl.). */
  bevestigingCents: number;
  /** Er is al een geldige machtiging: de proef start zonder bevestigingsbetaling. */
  heeftMachtiging: boolean;
}

/** Vraagt een nieuwe proef in deze organisatie om een betaalmethode vooraf? */
async function proefVraagtBetaalmethode(p: Platform, q: Queryable, organizationId: string): Promise<boolean> {
  if (!p.catalog.proef.betaalmethodeVooraf) return false;
  const r = await one<{ ooit: boolean; factuur: boolean }>(
    q,
    `SELECT EXISTS (SELECT 1 FROM subscription s WHERE s.organization_id = o.id) AS ooit, o.payment_method = 'factuur' AS factuur
       FROM organization o WHERE o.id = $1`,
    [organizationId],
  );
  // Wie al eens een abonnement had, krijgt geen tweede proef (gewoon afrekenen). Factuurklanten (cockpit) geen machtiging.
  return !!r && !r.ooit && !r.factuur;
}

async function heeftMachtiging(p: Platform, q: Queryable, organizationId: string): Promise<boolean> {
  return !!(await one(q, `SELECT 1 FROM payment_mandate WHERE organization_id = $1 AND status = 'geldig' AND provider = $2`, [organizationId, p.payments.name]));
}

/**
 * Wat de klant ziet op "Start je proef": de pakketkeuze van het aanmelden (of een ander pakket via
 * `kies`), de einddatum en wat er na de proef wordt afgeschreven. Undefined als er geen proef met
 * betaalmethode te starten is (vlag uit, al eens een abonnement, factuurklant) of er niets gekozen is.
 */
export async function getProefKeuze(
  p: Platform,
  userId: string,
  organizationId: string,
  kies: { plan?: string | null; interval?: string | null } = {},
): Promise<ProefKeuze | undefined> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  if (!(await proefVraagtBetaalmethode(p, p.pool, organizationId))) return undefined;
  const o = await one<{ trial_plan: string | null; trial_interval: BillingInterval | null }>(
    p.pool,
    'SELECT trial_plan, trial_interval FROM organization WHERE id = $1',
    [organizationId],
  );
  const pakket = findPlan(p.catalog, kies.plan || o?.trial_plan || '');
  if (!pakket) return undefined;
  const interval = intervalVoorPakket(pakket, kies.interval === 'maand' || kies.interval === 'jaar' ? kies.interval : (o?.trial_interval ?? 'jaar'));
  const vt = await vatTreatment(p, p.pool, organizationId);
  const excl = periodAmountCents(pakket.maandprijsCenten[interval], interval);
  return {
    pakket,
    interval,
    proefDagen: p.catalog.proefDagen,
    proefTot: new Date(Date.now() + p.catalog.proefDagen * 86_400_000),
    eersteBetaling: { exclCents: excl, inclCents: excl + vatAmount(vt, excl) },
    bevestigingCents: p.catalog.proef.bevestigingCenten,
    heeftMachtiging: await heeftMachtiging(p, p.pool, organizationId),
  };
}

/** Moet een nieuw pakket in deze organisatie eerst een betaalmethode krijgen (proef met betaalmethode vooraf)? */
export async function proefMetBetaalmethodeNodig(p: Platform, organizationId: string): Promise<boolean> {
  return proefVraagtBetaalmethode(p, p.pool, organizationId);
}

/**
 * Start de proef met betaalmethode vooraf. Is er al een geldige machtiging, dan start de proef
 * meteen. Anders een bevestigingsbetaling van €0,01 (iDEAL of kaart, 'eerste' betaling bij de
 * provider): zodra die binnen is, ligt de machtiging vast en start de proef (syncPayment).
 * Zonder pakket in de invoer geldt de keuze van het aanmelden.
 */
export async function startProefMetBetaalmethode(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { plan?: string | null; interval?: string | null } = {},
): Promise<{ abonnement: Subscription | null; betaling?: Payment; betaalpagina?: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  if (!p.catalog.proef.betaalmethodeVooraf) throw new PlatformError('conflict', 'Kies je pakket bij Abonnement.');
  return withTransaction(p.pool, async (q) => {
    const o = await one<{ trial_plan: string | null; trial_interval: BillingInterval | null }>(
      q,
      'SELECT trial_plan, trial_interval FROM organization WHERE id = $1 FOR UPDATE',
      [organizationId],
    );
    if (!o) throw notFound('Deze organisatie');
    if (!(await proefVraagtBetaalmethode(p, q, organizationId))) {
      throw new PlatformError('conflict', 'Je hebt de gratis proef al gehad. Kies een pakket bij Abonnement om verder te gaan.');
    }
    const plan = planOrFail(p, input.plan || o.trial_plan || '');
    const interval = intervalVoorPakket(plan, parseInterval(input.interval || o.trial_interval || 'jaar'));
    await assertPastInPakket(q, organizationId, plan);
    await q.query('UPDATE organization SET trial_plan = $2, trial_interval = $3, trial_chosen_at = coalesce(trial_chosen_at, now()) WHERE id = $1', [organizationId, plan.id, interval]);

    if (await heeftMachtiging(p, q, organizationId)) {
      const sub = await insertProef(p, q, actor, organizationId, plan, interval, null);
      return { abonnement: sub };
    }

    // Eerdere, niet afgemaakte bevestiging vervalt.
    await q.query(`UPDATE payment SET status = 'geannuleerd' WHERE organization_id = $1 AND purpose = 'bevestiging' AND status = 'open'`, [organizationId]);
    const cents = p.catalog.proef.bevestigingCenten;
    const description = `Bevestiging betaalmethode voor ${plan.naam} (proef van ${p.catalog.proefDagen} dagen)`;
    const row = await one<{ id: string }>(
      q,
      `INSERT INTO payment (organization_id, subscription_id, description, amount_excl_cents, vat_cents, amount_incl_cents, status, provider,
                            created_by, plan_change, purpose, vat_code, vat_rate)
       VALUES ($1, NULL, $2, $3, 0, $3, 'open', $4, $5, $6, 'bevestiging', 'nl_standaard', 0) RETURNING id`,
      [organizationId, description.slice(0, 200), cents, p.payments.name, actor.userId, JSON.stringify({ plan: plan.id, interval })],
    );
    const r = await p.payments.createPayment({
      paymentId: row!.id,
      amountInclCents: cents,
      description,
      redirectUrl: `${p.config.appOrigin}/betaling/${row!.id}`,
      webhookUrl: `${p.config.appOrigin}/api/v1/betalingen/webhook`,
      organizationId,
      sequence: 'eerste',
    });
    await q.query('UPDATE payment SET provider_payment_id = $2, checkout_url = $3 WHERE id = $1', [row!.id, r.providerPaymentId, r.checkoutUrl]);
    await audit(q, actor, { organizationId, action: 'proef.betaalmethode_gevraagd', subject: row!.id, detail: { pakket: plan.id, interval } });
    const pay = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [row!.id]);
    return { abonnement: null, betaling: toPay(pay!), betaalpagina: r.checkoutUrl };
  });
}

/** Nieuwe proef met machtiging: loopt vanaf nu proefDagen, daarna de eerste incasso. */
async function insertProef(
  p: Platform,
  q: Queryable,
  actor: Actor,
  organizationId: string,
  plan: Plan,
  interval: BillingInterval,
  bevestigingId: string | null,
): Promise<Subscription> {
  const r = await one<SubRow>(
    q,
    `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status, trial_ends_at, trial_mandate, created_by)
     VALUES ($1, $2, $3, $4, 'proef', now() + make_interval(days => $5), $7, $6)
     RETURNING ${SUB_COLS}`,
    // Zonder vastgelegde machtiging (provider gaf er geen) loopt de proef gewoon, maar betaalt de klant daarna zelf.
    [organizationId, plan.id, interval, plan.maandprijsCenten[interval], p.catalog.proefDagen, actor.userId, await heeftMachtiging(p, q, organizationId)],
  );
  await q.query(`UPDATE organization SET plan = $2, trial_plan = NULL, trial_interval = NULL WHERE id = $1`, [organizationId, plan.id]);
  if (bevestigingId) await q.query('UPDATE payment SET subscription_id = $2 WHERE id = $1', [bevestigingId, r!.id]);
  await audit(q, actor, {
    organizationId,
    action: 'abonnement.gestart',
    subject: r!.id,
    detail: { pakket: plan.id, interval, proefdagen: p.catalog.proefDagen, metMachtiging: r!.trial_mandate },
  });
  return toSub(r!);
}

/** Na een geslaagde bevestigingsbetaling: de proef start (eenmalig; een tweede melding doet niets). */
async function startProefNaBevestiging(p: Platform, q: Queryable, pay: PayRow, actor: Actor): Promise<void> {
  await q.query('SELECT 1 FROM organization WHERE id = $1 FOR UPDATE', [pay.organization_id]);
  const al = await one(q, 'SELECT 1 FROM subscription WHERE organization_id = $1', [pay.organization_id]);
  const plan = pay.plan_change ? findPlan(p.catalog, pay.plan_change.plan) : undefined;
  if (al || !plan || !pay.plan_change) {
    await audit(q, actor, { organizationId: pay.organization_id, action: 'proef.bevestiging_zonder_proef', subject: pay.id, detail: { reden: al ? 'al_abonnement' : 'pakket_onbekend' } });
    return;
  }
  await insertProef(p, q, actor, pay.organization_id, plan, pay.plan_change.interval, pay.id);
}

// Betalen ------------------------------------------------------------------------

/**
 * Soort betaling bij de provider. Abonnementsbetaling van een klant die met incasso betaalt en nog
 * geen machtiging bij déze provider heeft: 'eerste', zodat de klant met iDEAL of kaart betaalt en
 * daarmee meteen de machtiging voor de volgende incasso's geeft. Audit en factuurklanten: eenmalig.
 */
export async function paymentSequenceFor(p: Platform, q: Queryable, paymentId: string): Promise<{ organizationId: string; sequence: 'eenmalig' | 'eerste' }> {
  const r = await one<{ organization_id: string; audit_order_id: string | null; payment_method: string; has_mandate: boolean }>(
    q,
    `SELECT pm.organization_id, pm.audit_order_id, o.payment_method,
            EXISTS (SELECT 1 FROM payment_mandate m WHERE m.organization_id = pm.organization_id AND m.status = 'geldig' AND m.provider = $2) AS has_mandate
       FROM payment pm JOIN organization o ON o.id = pm.organization_id WHERE pm.id = $1`,
    [paymentId, p.payments.name],
  );
  if (!r) throw notFound('Deze betaling');
  const eerste = !r.audit_order_id && r.payment_method === 'incasso' && !r.has_mandate;
  return { organizationId: r.organization_id, sequence: eerste ? 'eerste' : 'eenmalig' };
}

async function createProviderPayment(p: Platform, q: Queryable, paymentId: string, amountInclCents: number, description: string) {
  const r = await p.payments.createPayment({
    paymentId,
    amountInclCents,
    description,
    redirectUrl: `${p.config.appOrigin}/betaling/${paymentId}`,
    webhookUrl: `${p.config.appOrigin}/api/v1/betalingen/webhook`,
    ...(await paymentSequenceFor(p, q, paymentId)),
  });
  await q.query('UPDATE payment SET provider_payment_id = $2, checkout_url = $3 WHERE id = $1', [paymentId, r.providerPaymentId, r.checkoutUrl]);
  return r.checkoutUrl;
}

/** Kolommen vat_code, vat_rate, vat_check_id voor een nieuwe betaling. */
export function vatCols(vt: VatTreatment): [VatCode, number, string | null] {
  return [vt.code, vt.rate, vt.checkId];
}

function nlDate(d: Date): string {
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
}

/**
 * Maakt een betaling voor de volgende periode van het abonnement en geeft de
 * betaalpagina terug. Een eerdere open betaling vervalt.
 */
export async function checkoutSubscription(
  p: Platform,
  actor: UserActor,
  organizationId: string,
): Promise<{ payment: Payment; checkoutUrl: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  // Btw verleggen alleen op een recente VIES-controle; zo nodig eerst opnieuw vragen (buiten de transactie).
  await refreshVatCheck(p, organizationId, 'betaling', actor);
  return withTransaction(p.pool, async (q) => {
    const sub = await currentSubscription(q, organizationId, true);
    if (!sub) throw new PlatformError('conflict', 'Kies eerst een pakket.');
    if (sub.status === 'opgezegd' && !needsRenewal(sub)) {
      const eind = sub.endsAt ?? sub.currentPeriodEnd;
      if (eind && eind > new Date()) throw new PlatformError('conflict', `Je abonnement is opgezegd en eindigt op ${nlDate(eind)}. Zet het eerst weer aan als je wilt blijven.`);
      throw new PlatformError('conflict', 'Je abonnement is gestopt. Kies opnieuw een pakket om verder te gaan.');
    }
    // Loopt er al een automatische incasso voor dit abonnement, dan niet nog een keer laten betalen.
    const running = await one(
      q,
      `SELECT 1 FROM payment pm JOIN collection_item ci ON ci.payment_id = pm.id WHERE pm.subscription_id = $1 AND pm.status = 'open'`,
      [sub.id],
    );
    if (running) throw new PlatformError('conflict', 'De automatische incasso voor je abonnement loopt nog. Wacht de uitkomst van de bank af; je krijgt bericht als het niet lukt.');
    // Niet een jaar (of maand) te vroeg laten betalen, en niet als de incasso het vanzelf doet.
    const zb = zelfBetalenInfo(sub, !!(await one(q, `SELECT 1 FROM organization o WHERE o.id = $1 AND o.payment_method = 'incasso' AND EXISTS (SELECT 1 FROM payment_mandate m WHERE m.organization_id = o.id AND m.status = 'geldig')`, [organizationId])));
    if (!zb.kan) {
      if (sub.status === 'proef') throw new PlatformError('conflict', `Je hoeft nu niets te betalen. Na je proef schrijven we het bedrag automatisch af op ${nlDate(sub.trialEndsAt!)}.`);
      const tot = nlDate(new Date(sub.currentPeriodEnd!.getTime() - 86_400_000));
      throw new PlatformError(
        'conflict',
        zb.reden === 'automatisch'
          ? `Je hoeft nu niets te betalen. Je betaalde periode loopt tot en met ${tot}; de verlenging schrijven we op ${nlDate(sub.currentPeriodEnd!)} automatisch af.`
          : `Je betaalde periode loopt tot en met ${tot}. Vooruitbetalen kan vanaf ${nlDate(zb.vanaf!)}.`,
      );
    }

    const now = new Date();
    const starts = [now, sub.trialEndsAt, sub.status !== 'proef' ? sub.currentPeriodEnd : null].filter((d): d is Date => !!d && d >= now);
    const start = new Date(Math.max(...starts.map((d) => d.getTime())));
    // Een geplande downgrade of termijnwissel hoort bij de periode die nu betaald wordt: reken met het
    // nieuwe pakket, maar wijzig het abonnement nog niet. Dat gebeurt pas als de betaling binnen is
    // (syncPayment), net als bij de incassobatch. Wie de betaalpagina sluit, houdt zo zijn lopende
    // periode en kan de wissel nog terugdraaien (controle betaalproces, 2-12-2026).
    const gepland = pendingAppliesAt(sub, start);
    const planId = gepland ? sub.pendingPlan! : sub.plan;
    const interval: BillingInterval = gepland ? sub.pendingInterval! : sub.interval;
    const plan = findPlan(p.catalog, planId);
    if (!plan) throw new PlatformError('conflict', 'Dit pakket wordt niet meer aangeboden. Kies een ander pakket.');
    // Nieuwe prijs uit de catalogus bij elke nieuwe betaling (prijswijzigingen gaan zo in bij verlenging).
    const monthly = plan.maandprijsCenten[interval];
    if (!gepland) await q.query('UPDATE subscription SET monthly_price_cents = $2 WHERE id = $1', [sub.id, monthly]);
    const end = addInterval(start, interval);

    const description = `${plan.naam}, ${interval === 'jaar' ? 'jaar' : 'maand'} ${nlDate(start)} t/m ${nlDate(new Date(end.getTime() - 86_400_000))}`;
    const lines = await periodLines(p, q, organizationId, plan, interval, monthly, description);
    const excl = lines.reduce((t, l) => t + l.totaalExclCenten, 0);
    const vt = await vatTreatment(p, q, organizationId);
    const vat = vatAmount(vt, excl);

    await q.query(`UPDATE payment SET status = 'geannuleerd' WHERE subscription_id = $1 AND status = 'open' AND plan_change IS NULL AND NOT EXISTS (SELECT 1 FROM collection_item ci WHERE ci.payment_id = payment.id)`, [sub.id]);
    const row = await one<{ id: string }>(
      q,
      `INSERT INTO payment (organization_id, subscription_id, description, period_start, period_end,
                            amount_excl_cents, vat_cents, amount_incl_cents, status, provider, created_by, lines, vat_code, vat_rate, vat_check_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9, $10, $11, $12, $13, $14) RETURNING id`,
      [organizationId, sub.id, description.slice(0, 200), start, end, excl, vat, excl + vat, p.payments.name, actor.userId, lines.length > 1 ? JSON.stringify(lines) : null, ...vatCols(vt)],
    );
    const checkoutUrl = await createProviderPayment(p, q, row!.id, excl + vat, description);
    await audit(q, actor, { organizationId, action: 'betaling.aangemaakt', subject: row!.id, detail: { bedrag: excl + vat, abonnement: sub.id } });
    const pay = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [row!.id]);
    return { payment: toPay(pay!), checkoutUrl };
  });
}

/** Qbicle Audit: een eenmalige opdracht voor een doelonderneming, direct betalen. */
export async function createAuditOrder(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { package: string; targetName: string; domains: string[] },
  /** Binnen dezelfde transactie, na het aanmaken van de opdracht (Qbicle Audit: de deal aanmaken). */
  naOpdracht?: (q: Queryable, orderId: string, domains: string[]) => Promise<void>,
): Promise<{ orderId: string; payment: Payment; checkoutUrl: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const pkg = findAuditPackage(p.catalog, input.package);
  if (!pkg) throw new PlatformError('ongeldige_invoer', 'Dit Audit-pakket bestaat niet.');
  if (!pkg.bestelbaar) throw new PlatformError('conflict', 'Dit pakket kun je nog niet online bestellen. Neem contact met ons op.');
  const target = cleanName(input.targetName);
  const domains = [...new Set(input.domains.map((d) => {
    try {
      return normalizeDomain(d);
    } catch {
      throw new PlatformError('ongeldige_invoer', `"${String(d).slice(0, 80)}" is geen geldige domeinnaam.`);
    }
  }))];
  if (domains.length === 0) throw new PlatformError('ongeldige_invoer', 'Geef minstens één domein van de doelonderneming.');
  if (domains.length > pkg.maxDomeinen) throw new PlatformError('ongeldige_invoer', `${pkg.naam} gaat over maximaal ${pkg.maxDomeinen} domeinen.`);
  await refreshVatCheck(p, organizationId, 'betaling', actor);

  return withTransaction(p.pool, async (q) => {
    const order = await one<{ id: string }>(
      q,
      `INSERT INTO audit_order (organization_id, package, price_cents, target_name, target_domains, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'wacht_op_betaling', $6) RETURNING id`,
      [organizationId, pkg.id, pkg.prijsCenten, target, domains, actor.userId],
    );
    if (naOpdracht) await naOpdracht(q, order!.id, domains);
    const excl = pkg.prijsCenten;
    const vt = await vatTreatment(p, q, organizationId);
    const vat = vatAmount(vt, excl);
    const description = `${pkg.naam}: ${target}`.slice(0, 200);
    const row = await one<{ id: string }>(
      q,
      `INSERT INTO payment (organization_id, audit_order_id, description, amount_excl_cents, vat_cents, amount_incl_cents, status, provider, created_by,
                            vat_code, vat_rate, vat_check_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8, $9, $10, $11) RETURNING id`,
      [organizationId, order!.id, description, excl, vat, excl + vat, p.payments.name, actor.userId, ...vatCols(vt)],
    );
    const checkoutUrl = await createProviderPayment(p, q, row!.id, excl + vat, description);
    await audit(q, actor, { organizationId, action: 'audit_opdracht.aangemaakt', subject: order!.id, detail: { pakket: pkg.id, domeinen: domains.length } });
    const pay = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [row!.id]);
    return { orderId: order!.id, payment: toPay(pay!), checkoutUrl };
  });
}

/** Eén betaling bekijken (voor de pagina na het betalen). */
export async function getPayment(p: Platform, userId: string, paymentId: string): Promise<Payment & { organizationId: string }> {
  if (!isUuid(paymentId)) throw notFound('Deze betaling');
  const r = await one<PayRow>(p.pool, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [paymentId]);
  if (!r) throw notFound('Deze betaling');
  await authorize(p.pool, userId, r.organization_id, 'abonnement:lezen').catch(() => {
    throw notFound('Deze betaling');
  });
  return { ...toPay(r), organizationId: r.organization_id };
}

/**
 * Haalt de status op bij de provider en verwerkt die: bij "betaald" wordt het
 * abonnement actief (of de Audit-opdracht betaald) en komt er een factuur.
 * Idempotent: twee keer aanroepen (webhook én redirect) geeft één factuur.
 */
export async function syncPayment(p: Platform, paymentId: string, actor: Actor = { userId: null }): Promise<Payment> {
  return withTransaction(p.pool, async (q) => {
    const r = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1 FOR UPDATE`, [paymentId]);
    if (!r) throw notFound('Deze betaling');
    if (r.status !== 'open' || !r.provider_payment_id || r.provider !== p.payments.name) return toPay(r);
    const status = await p.payments.getStatus(r.provider_payment_id);
    if (status === 'open') return toPay(r);

    await q.query(`UPDATE payment SET status = $2, paid_at = CASE WHEN $2 = 'betaald' THEN now() END WHERE id = $1`, [paymentId, status]);
    await audit(q, actor, { organizationId: r.organization_id, action: 'betaling.status', subject: paymentId, detail: { status } });

    if (status === 'betaald' && r.purpose === 'bevestiging') {
      // Bevestiging van de betaalmethode: machtiging vastleggen en de proef starten. Geen factuur.
      await recordMandate(p, q, r, actor);
      await startProefNaBevestiging(p, q, r, actor);
    } else if (status === 'betaald') {
      if (r.subscription_id && r.plan_change) {
        // Bijbetaling voor een upgrade: het nieuwe pakket geldt nu, de periode blijft.
        const t = r.plan_change;
        const plan = findPlan(p.catalog, t.plan);
        if (plan) {
          const was = await one<{ plan: string; billing_interval: BillingInterval }>(q, 'SELECT plan, billing_interval FROM subscription WHERE id = $1', [r.subscription_id]);
          await q.query(
            `UPDATE subscription SET plan = $2, billing_interval = $3, monthly_price_cents = $4,
                    pending_plan = $5, pending_interval = $6, pending_from = $7,
                    cancel_at_period_end = false, ends_at = NULL, canceled_at = NULL,
                    status = CASE WHEN status = 'opgezegd' THEN 'actief' ELSE status END
              WHERE id = $1`,
            [r.subscription_id, plan.id, t.interval, plan.maandprijsCenten[t.interval], t.pendingInterval ? plan.id : null, t.pendingInterval ?? null, t.pendingInterval && t.pendingFrom ? new Date(t.pendingFrom) : null],
          );
          await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [r.organization_id, plan.id]);
          await audit(q, actor, { organizationId: r.organization_id, action: 'abonnement.gewijzigd', subject: r.subscription_id, detail: { naar: plan.id, upgradeBetaald: true } });
          if (was) await enforceInvoiceRule(p, q, r.organization_id, { plan: was.plan, interval: was.billing_interval }, { plan: plan.id, interval: t.interval }, actor);
        }
      } else if (r.subscription_id) {
        // Geplande downgrade of termijnwissel gaat pas in nu de nieuwe periode betaald is.
        if (r.period_start) await applyScheduledChange(p, q, r.subscription_id, r.period_start);
        // Een incasso die al bij de bank lag toen de klant opzegde, maakt de opzegging niet ongedaan:
        // de betaalde periode loopt, daarna stopt het abonnement.
        const viaIncasso = !!(await one(q, 'SELECT 1 FROM collection_item WHERE payment_id = $1', [paymentId]));
        // Beëindigd en intussen een nieuw abonnement afgesloten: het oude niet terugzetten (dat botst),
        // maar de betaling laten beoordelen door een medewerker.
        const replaced = await one(
          q,
          `SELECT 1 FROM subscription s JOIN subscription old ON old.id = $1
            WHERE s.organization_id = old.organization_id AND s.id <> old.id AND old.status = 'beeindigd'
              AND s.status IN ('proef', 'actief', 'achterstallig', 'opgezegd')`,
          [r.subscription_id],
        );
        if (replaced) {
          await q.query(
            `INSERT INTO org_note (organization_id, body, source) VALUES ($1, $2, 'systeem')`,
            [r.organization_id, `Betaling ${paymentId} (${r.description}) is binnengekomen voor een beëindigd abonnement, terwijl er al een nieuw abonnement loopt. Beoordeel of terugbetalen of verrekenen nodig is.`],
          );
        } else await q.query(
          `UPDATE subscription
              SET status = CASE WHEN status = 'opgezegd' OR ($4 AND status = 'beeindigd') THEN 'opgezegd' ELSE 'actief' END,
                  -- Opgezegd binnen de opzegtermijn: deze verlenging is de laatste als hij tot ends_at loopt.
                  cancel_at_period_end = CASE WHEN status = 'opgezegd' THEN (ends_at IS NULL OR date_trunc('milliseconds', ends_at) <= $3)
                                              WHEN $4 AND status = 'beeindigd' THEN true ELSE false END,
                  -- Verlenging: de lopende periode schuift door. Anders begint hij bij de betaalde periode
                  -- (bij betalen tijdens de proef is dat het einde van de proef).
                  current_period_start = CASE WHEN current_period_start IS NOT NULL AND current_period_end >= $2
                                              THEN current_period_start ELSE $2 END,
                  current_period_end = $3
            WHERE id = $1`,
          [r.subscription_id, r.period_start, r.period_end, viaIncasso],
        );
        if (!replaced) {
          const sub = await one<{ plan: string }>(q, 'SELECT plan FROM subscription WHERE id = $1', [r.subscription_id]);
          await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [r.organization_id, sub!.plan]);
          await audit(q, actor, { organizationId: r.organization_id, action: 'abonnement.geactiveerd', subject: r.subscription_id });
        }
      }
      if (r.audit_order_id) {
        await q.query(`UPDATE audit_order SET status = 'betaald' WHERE id = $1 AND status = 'wacht_op_betaling'`, [r.audit_order_id]);
        // Qbicle Audit: na betaling start de buitenkant-scan van de deal.
        const deal = await one<{ id: string; target_domains: string[] }>(
          q,
          `UPDATE deal SET status = 'scan_bezig' WHERE audit_order_id = $1 AND status = 'wacht_op_betaling' RETURNING id, target_domains`,
          [r.audit_order_id],
        );
        if (deal) {
          await q.query(`INSERT INTO deal_scan (deal_id, domain) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`, [deal.id, deal.target_domains]);
          await q.query(`UPDATE audit_order SET status = 'in_behandeling' WHERE id = $1`, [r.audit_order_id]);
        }
      }
      await issueInvoice(p, q, r, actor);
      await recordMandate(p, q, r, actor);
    }
    const after = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [paymentId]);
    return toPay(after!);
  });
}

/** Alleen bij testbetalingen: de knop op de testbetaalpagina. */
export async function settleTestPayment(
  p: Platform,
  actor: UserActor,
  paymentId: string,
  outcome: 'betaald' | 'mislukt' | 'geannuleerd',
): Promise<Payment> {
  const provider = p.payments;
  if (!isNepProvider(provider)) throw notFound('Deze betaling');
  const pay = await getPayment(p, actor.userId, paymentId);
  await authorize(p.pool, actor.userId, pay.organizationId, 'abonnement:beheren');
  const r = await one<{ provider_payment_id: string | null }>(p.pool, 'SELECT provider_payment_id FROM payment WHERE id = $1', [paymentId]);
  if (r?.provider_payment_id) await provider.settle(r.provider_payment_id, outcome);
  return syncPayment(p, paymentId, actor);
}

// Facturen ------------------------------------------------------------------------

export interface InvoiceLine {
  omschrijving: string;
  aantal: number;
  prijsExclCenten: number;
  totaalExclCenten: number;
}

export interface Invoice {
  id: string;
  number: string;
  issuedAt: Date;
  customer: BillingDetails & { organisatie: string };
  lines: InvoiceLine[];
  amountExclCents: number;
  vatRate: number;
  vatCents: number;
  amountInclCents: number;
  paymentId: string;
  vatCode: VatCode;
  /** Btw verlegd naar de klant (EU buiten NL, geldig btw-nummer volgens VIES). */
  reverseCharge: boolean;
  customerVatNumber: string | null;
  supplierVatNumber: string | null;
  /** Momentopname van de leverancier (Nexpitch BV, handelsnaam Qbicle) bij uitgifte. */
  supplier: SupplierDetails | null;
}

async function issueInvoice(p: Platform, q: Queryable, pay: PayRow, actor: Actor): Promise<void> {
  const exists = await one(q, 'SELECT 1 FROM invoice WHERE payment_id = $1', [pay.id]);
  if (exists) return;
  const details = await billingDetailsRow(q, pay.organization_id);
  const year = new Date().getFullYear();
  // Testbetalingen krijgen een eigen reeks (TEST-), zodat de echte reeks QB- schoon blijft.
  const test = isTestProvider(pay.provider);
  const seq = await one<{ n: string }>(q, `SELECT nextval('${test ? 'test_invoice_number_seq' : 'invoice_number_seq'}')::text AS n`);
  const number = `${test ? 'TEST' : 'QB'}-${year}-${seq!.n.padStart(6, '0')}`;
  const lines: InvoiceLine[] = pay.lines?.length
    ? pay.lines
    : [{ omschrijving: pay.description, aantal: 1, prijsExclCenten: pay.amount_excl_cents, totaalExclCenten: pay.amount_excl_cents }];
  // De btw komt van de betaling (wat de klant betaald heeft), nooit opnieuw berekend.
  const reverse = pay.vat_code === 'eu_verlegd';
  const rate = pay.vat_rate !== null ? Number(pay.vat_rate) : p.catalog.btwPercentage;
  await q.query(
    `INSERT INTO invoice (organization_id, payment_id, number, customer, lines, amount_excl_cents, vat_rate, vat_cents, amount_incl_cents, test,
                          vat_code, reverse_charge, customer_vat_number, supplier_vat_number, vat_check_id, supplier)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [
      pay.organization_id, pay.id, number, JSON.stringify(details), JSON.stringify(lines), pay.amount_excl_cents, rate, pay.vat_cents, pay.amount_incl_cents, test,
      pay.vat_code, reverse, details.btwNummer, p.config.supplier.btwNummer, reverse ? pay.vat_check_id : null, JSON.stringify(p.config.supplier),
    ],
  );
  await audit(q, actor, { organizationId: pay.organization_id, action: 'factuur.uitgegeven', subject: number });
}

/** Regels over de leverancier op een factuur (scherm en pdf). */
export function supplierLines(s: SupplierDetails): { regels: string[]; ontbreekt: string[] } {
  const regels = [
    s.handelsnaam && s.handelsnaam !== s.naam ? `${s.handelsnaam} is een handelsnaam van ${s.naam}` : s.naam,
    s.adres ?? '',
    s.postcodePlaats ?? '',
    s.kvk ? `KvK ${s.kvk}` : '',
    s.btwNummer ? `Btw ${s.btwNummer}` : '',
  ].filter(Boolean);
  const ontbreekt = [!s.adres ? 'adres' : '', !s.kvk ? 'KvK-nummer' : '', !s.btwNummer ? 'btw-nummer' : ''].filter(Boolean);
  return { regels, ontbreekt };
}

interface InvRow {
  id: string;
  number: string;
  issued_at: Date;
  customer: Invoice['customer'];
  lines: InvoiceLine[];
  amount_excl_cents: number;
  vat_rate: string;
  vat_cents: number;
  amount_incl_cents: number;
  payment_id: string;
  vat_code: VatCode;
  reverse_charge: boolean;
  customer_vat_number: string | null;
  supplier_vat_number: string | null;
  supplier: SupplierDetails | null;
}
const toInv = (r: InvRow): Invoice => ({
  id: r.id,
  number: r.number,
  issuedAt: r.issued_at,
  customer: r.customer,
  lines: r.lines,
  amountExclCents: r.amount_excl_cents,
  vatRate: Number(r.vat_rate),
  vatCents: r.vat_cents,
  amountInclCents: r.amount_incl_cents,
  paymentId: r.payment_id,
  vatCode: r.vat_code,
  reverseCharge: r.reverse_charge,
  customerVatNumber: r.customer_vat_number,
  supplierVatNumber: r.supplier_vat_number,
  supplier: r.supplier,
});
const INV_COLS = `id, number, issued_at, customer, lines, amount_excl_cents, vat_rate, vat_cents, amount_incl_cents, payment_id,
  vat_code, reverse_charge, customer_vat_number, supplier_vat_number, supplier`;

export async function listInvoices(p: Platform, userId: string, organizationId: string): Promise<Invoice[]> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  const rows = await many<InvRow>(p.pool, `SELECT ${INV_COLS} FROM invoice WHERE organization_id = $1 ORDER BY issued_at DESC`, [organizationId]);
  return rows.map(toInv);
}

export async function getInvoice(p: Platform, userId: string, organizationId: string, invoiceId: string): Promise<Invoice> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  if (!isUuid(invoiceId)) throw notFound('Deze factuur');
  const r = await one<InvRow>(p.pool, `SELECT ${INV_COLS} FROM invoice WHERE id = $1 AND organization_id = $2`, [invoiceId, organizationId]);
  if (!r) throw notFound('Deze factuur');
  return toInv(r);
}

// Factuurgegevens --------------------------------------------------------------------

export interface BillingDetails {
  naam: string | null;
  email: string | null;
  adres: string | null;
  postcode: string | null;
  plaats: string | null;
  land: string;
  kvk: string | null;
  btwNummer: string | null;
  /** Kenmerk of inkoopordernummer dat op elke factuur komt. */
  referentie: string | null;
}

async function billingDetailsRow(q: Queryable, organizationId: string): Promise<BillingDetails & { organisatie: string }> {
  const r = await one<{
    name: string;
    billing_name: string | null;
    billing_email: string | null;
    billing_address: string | null;
    billing_postcode: string | null;
    billing_city: string | null;
    billing_country: string;
    kvk_number: string | null;
    vat_number: string | null;
    billing_reference: string | null;
  }>(
    q,
    `SELECT name, billing_name, billing_email::text, billing_address, billing_postcode, billing_city, billing_country, kvk_number, vat_number,
            billing_reference
       FROM organization WHERE id = $1`,
    [organizationId],
  );
  if (!r) throw notFound('Deze organisatie');
  return {
    organisatie: r.name,
    naam: r.billing_name,
    email: r.billing_email,
    adres: r.billing_address,
    postcode: r.billing_postcode,
    plaats: r.billing_city,
    land: r.billing_country,
    kvk: r.kvk_number,
    btwNummer: r.vat_number,
    referentie: r.billing_reference,
  };
}

export type BillingDetailsView = BillingDetails & { organisatie: string; btw: VatStatus };

export async function getBillingDetails(p: Platform, userId: string, organizationId: string): Promise<BillingDetailsView> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  return { ...(await billingDetailsRow(p.pool, organizationId)), btw: await vatStatus(p, p.pool, organizationId) };
}

/** Btw-nummer nu (opnieuw) laten controleren bij VIES, bijvoorbeeld na een storing. */
export async function recheckVatNumber(p: Platform, actor: UserActor, organizationId: string): Promise<VatStatus> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const d = await billingDetailsRow(p.pool, organizationId);
  if (!d.btwNummer) throw new PlatformError('ongeldige_invoer', 'Vul eerst je btw-nummer in.');
  const recent = await one(p.pool, `SELECT 1 FROM vat_check WHERE organization_id = $1 AND checked_at > now() - interval '1 minute'`, [organizationId]);
  if (recent) throw new PlatformError('conflict', 'We hebben je btw-nummer net gecontroleerd. Probeer het over een minuut opnieuw.');
  await checkVatNumber(p, organizationId, 'klant', actor);
  return vatStatus(p, p.pool, organizationId);
}

/** Land en btw-nummer controleren en netjes maken (ook bij registreren). */
export function cleanCountryAndVat(landIn: string | null | undefined, btwIn: string | null | undefined): { land: string; btw: string | null } {
  const land = (opt(landIn, 2, 'Land') ?? 'NL').toUpperCase();
  if (!/^[A-Z]{2}$/.test(land)) throw new PlatformError('ongeldige_invoer', 'Geef het land als landcode, bijvoorbeeld NL of BE.');
  const raw = opt(btwIn, 30, 'Btw-nummer');
  const btw = raw ? normalizeVatNumber(raw) : null;
  if (btw) {
    if (btw.length > 20) throw new PlatformError('ongeldige_invoer', 'Dit btw-nummer is te lang.');
    validateVatFormat(land, btw);
  }
  return { land, btw };
}

const opt = (v: string | null | undefined, max: number, label: string): string | null => {
  if (v === undefined || v === null) return null;
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length > max) throw new PlatformError('ongeldige_invoer', `${label} is te lang.`);
  return t;
};

export async function updateBillingDetails(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: Partial<BillingDetails>,
): Promise<BillingDetailsView> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const email = input.email ? normalizeEmail(input.email) : null;
  const kvk = opt(input.kvk, 20, 'KvK-nummer')?.replace(/\D/g, '') ?? null;
  if (kvk && !/^\d{8}$/.test(kvk)) throw new PlatformError('ongeldige_invoer', 'Een KvK-nummer heeft 8 cijfers.');
  const { land, btw } = cleanCountryAndVat(input.land, input.btwNummer);
  const before = await billingDetailsRow(p.pool, organizationId);
  await p.pool.query(
    `UPDATE organization SET billing_name = $2, billing_email = $3, billing_address = $4, billing_postcode = $5,
            billing_city = $6, billing_country = $7, kvk_number = $8, vat_number = $9, billing_reference = $10
      WHERE id = $1`,
    [
      organizationId,
      opt(input.naam, 200, 'Naam'),
      email,
      opt(input.adres, 400, 'Adres'),
      opt(input.postcode, 16, 'Postcode'),
      opt(input.plaats, 100, 'Plaats'),
      land,
      kvk,
      btw,
      opt(input.referentie, 100, 'Referentie'),
    ],
  );
  await audit(p.pool, actor, { organizationId, action: 'factuurgegevens.gewijzigd', subject: organizationId });
  // Nieuw of ander btw-nummer of land: meteen bij VIES controleren (alleen EU buiten NL).
  if (btw && (btw !== before.btwNummer || land !== before.land)) await checkVatNumber(p, organizationId, 'klant', actor);
  return getBillingDetails(p, actor.userId, organizationId);
}

/**
 * Alleen land van vestiging en btw-nummer, bij het afrekenen (niet meer bij registreren).
 * Overige factuurgegevens blijven staan. Geeft terug of het btw-tarief daardoor verandert,
 * zodat de klant het nieuwe bedrag eerst ziet voordat hij betaalt. Facturen die al bestaan
 * veranderen nooit: die hebben hun eigen btw vastgelegd.
 */
export async function setVatDetails(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { land?: string | null; btwNummer?: string | null },
): Promise<{ gewijzigd: boolean; tariefGewijzigd: boolean; btw: VatStatus }> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const { land, btw } = cleanCountryAndVat(input.land, input.btwNummer);
  const before = await billingDetailsRow(p.pool, organizationId);
  const rateBefore = (await vatTreatment(p, p.pool, organizationId)).rate;
  const gewijzigd = land !== before.land || btw !== before.btwNummer;
  if (gewijzigd) {
    await p.pool.query('UPDATE organization SET billing_country = $2, vat_number = $3 WHERE id = $1', [organizationId, land, btw]);
    await audit(p.pool, actor, { organizationId, action: 'factuurgegevens.gewijzigd', subject: organizationId, detail: { land, btwNummer: Boolean(btw), bij: 'afrekenen' } });
    // Btw-nummer uit een ander EU-land: meteen bij VIES controleren. Lukt dat niet, dan gewoon btw tot het wel lukt.
    if (btw) await checkVatNumber(p, organizationId, 'klant', actor);
  }
  const rateAfter = (await vatTreatment(p, p.pool, organizationId)).rate;
  return { gewijzigd, tariefGewijzigd: rateAfter !== rateBefore, btw: await vatStatus(p, p.pool, organizationId) };
}

// Pakket wijzigen -----------------------------------------------------------------------
//
// Afspraak (Erik, 27-11-2026):
// * Tijdens de proef of zonder betaalde periode: het nieuwe pakket geldt meteen.
// * Upgrade tijdens een betaalde periode: meteen, na een bijbetaling naar rato voor
//   de resterende dagen. Pas als die betaald is, verandert het abonnement.
// * Downgrade of andere betaaltermijn tijdens een betaalde periode: gaat in bij de
//   volgende periode. Tot die tijd houdt de klant wat hij betaald heeft.

export type ChangeKind = 'nieuw' | 'gelijk' | 'direct' | 'upgrade' | 'downgrade' | 'termijn';

export interface PlanChangePreview {
  soort: ChangeKind;
  van: { plan: Plan | null; interval: BillingInterval; maandprijsCenten: number } | null;
  naar: { plan: Plan; interval: BillingInterval; maandprijsCenten: number };
  /** Wanneer het nieuwe pakket ingaat. */
  ingang: 'direct' | 'na_bijbetaling' | 'volgende_periode';
  ingangsdatum: Date | null;
  /** Bijbetaling naar rato bij een upgrade (anders 0). */
  bijbetalingExclCents: number;
  bijbetalingInclCents: number;
  restDagen: number;
  /** Eerstvolgende gewone betaling met het nieuwe pakket. */
  volgendeBetaling: { datum: Date | null; interval: BillingInterval; exclCents: number; inclCents: number };
  /** Bijvoorbeeld: meer gebruikers dan het nieuwe pakket toestaat. */
  waarschuwingen: string[];
  /** Btw-tarief in de bedragen incl. btw (0 bij btw verlegd). */
  btwPercentage: number;
  /**
   * Jaarcontract en de overstap komt later dan de opzegtermijn vóór het einde: het jaar
   * verlengt eerst nog één keer met het huidige pakket en de huidige termijn (Erik 2-12-2026).
   */
  tussendoor: { datum: Date; interval: BillingInterval; exclCents: number; inclCents: number } | null;
  /** Bij een upgrade met een andere betaaltermijn: wanneer die termijn ingaat. */
  termijnPer: Date | null;
  /** Opzegtermijn in maanden (voor de uitleg). */
  opzegtermijnMaanden: number;
}

const DAY = 86_400_000;

function planRank(p: Plan): number {
  return p.maandprijsCenten.jaar;
}

async function usageCounts(q: Queryable, organizationId: string): Promise<{ gebruikers: number; domeinen: number }> {
  const r = await one<{ g: number; d: number }>(
    q,
    `SELECT (SELECT count(*)::int FROM membership WHERE organization_id = $1) AS g,
            (SELECT count(*)::int FROM domain WHERE organization_id = $1 AND verified_at IS NOT NULL) AS d`,
    [organizationId],
  );
  return { gebruikers: r?.g ?? 0, domeinen: r?.d ?? 0 };
}

/** "a, b en c" */
function opsomming(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} en ${xs[xs.length - 1]}`;
}

/** Wat je kwijtraakt bij de overstap naar een pakket met minder onderdelen (bijv. naar Qbicle Start). */
export function vervallendeFuncties(van: Plan | null | undefined, naar: Plan): string[] {
  return naar.nietInbegrepen.filter((f) => !(van?.nietInbegrepen ?? []).includes(f)).map((f) => FUNCTIE_KORT[f]);
}

/**
 * Past de organisatie in het nieuwe pakket? Alleen waar het pakket een harde grens heeft:
 * Qbicle Start (Erik 1-12-2026) heeft geen extra domeinen en kan IT-partners uitsluiten.
 * Liever eerst zelf opruimen dan stil iets weggooien.
 */
async function assertPastInPakket(q: Queryable, organizationId: string, plan: Plan): Promise<void> {
  if (!plan.extraDomeinen) {
    const n = (await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM domain WHERE organization_id = $1', [organizationId]))?.n ?? 0;
    if (n > plan.limieten.domeinen) {
      throw new PlatformError(
        'conflict',
        `In ${plan.naam} zit ${meervoudDomein(plan.limieten.domeinen)} en je hebt er nu ${n}. Verwijder eerst ${meervoudDomein(n - plan.limieten.domeinen)} of kies een groter pakket.`,
      );
    }
  }
  const partnerGrens = plan.nietInbegrepen.includes('itPartner') ? 0 : plan.limieten.itPartners;
  const partners = (await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM partner_access WHERE client_org_id = $1 AND revoked_at IS NULL', [organizationId]))?.n ?? 0;
  if (partners > partnerGrens) {
    throw new PlatformError(
      'conflict',
      partnerGrens === 0
        ? `In ${plan.naam} kijkt geen IT-partner mee. Haal eerst de toegang van je IT-partner weg of kies een groter pakket.`
        : `In ${plan.naam} ${partnerGrens === 1 ? 'kijkt één IT-partner' : `kijken hooguit ${partnerGrens} IT-partners`} mee en nu zijn het er ${partners}. Haal eerst een partner weg of kies een groter pakket.`,
    );
  }
}

function computeChange(
  p: Platform,
  sub: Subscription | undefined,
  plan: Plan,
  interval: BillingInterval,
  usage: { gebruikers: number; domeinen: number },
  vt: Pick<VatTreatment, 'rate'>,
  now = new Date(),
): PlanChangePreview {
  const naar = { plan, interval, maandprijsCenten: plan.maandprijsCenten[interval] };
  const waarschuwingen: string[] = [];
  if (usage.gebruikers > plan.limieten.gebruikers) {
    waarschuwingen.push(`Je hebt nu ${usage.gebruikers} gebruikers. ${plan.naam} heeft ruimte voor ${plan.limieten.gebruikers}. Bestaande gebruikers blijven, maar je kunt niemand meer uitnodigen.`);
  }
  const extra = plan.extraDomeinen ? extraDomainsFor(plan, usage.domeinen) : 0;
  if (!plan.extraDomeinen && usage.domeinen > plan.limieten.domeinen) {
    waarschuwingen.push(`Je hebt nu ${usage.domeinen} domeinen; in ${plan.naam} zit er ${plan.limieten.domeinen} en je kunt er geen bijkopen. Verwijder eerst domeinen of kies een groter pakket.`);
  }
  const weg = vervallendeFuncties(sub ? findPlan(p.catalog, sub.plan) : null, plan);
  if (sub && weg.length) {
    waarschuwingen.push(`Niet in ${plan.naam}: ${opsomming(weg)}.`);
  }
  if (extra > 0) {
    waarschuwingen.push(
      `Je hebt nu ${usage.domeinen} domeinen; in ${plan.naam} zitten er ${plan.limieten.domeinen}. De ${extra} extra ${extra === 1 ? 'domein kost' : 'domeinen kosten'} elk ${euroText(p.catalog.extraDomeinCenten)} per maand, en dat staat in de bedragen hieronder.`,
    );
  }
  const amount = (monthly: number, iv: BillingInterval) => {
    const excl = periodAmountCents(monthly, iv) + extra * p.catalog.extraDomeinCenten * (iv === 'jaar' ? 12 : 1);
    return { exclCents: excl, inclCents: excl + vatAmount(vt, excl) };
  };
  const state = accessState(sub, now);
  const notice = p.catalog.opzegtermijnMaanden;
  const base = {
    naar,
    waarschuwingen,
    bijbetalingExclCents: 0,
    bijbetalingInclCents: 0,
    restDagen: 0,
    btwPercentage: vt.rate,
    tussendoor: null,
    termijnPer: null,
    opzegtermijnMaanden: notice,
  };

  if (!sub || state === 'geen_abonnement') {
    return { ...base, soort: 'nieuw', van: null, ingang: 'direct', ingangsdatum: now, volgendeBetaling: { datum: now, interval, ...amount(naar.maandprijsCenten, interval) } };
  }
  const van = { plan: findPlan(p.catalog, sub.plan) ?? null, interval: sub.interval, maandprijsCenten: sub.monthlyPriceCents };
  // In het respijt na de einddatum loopt er geen betaalde periode meer om naar rato over te rekenen.
  const paidRunning = state === 'actief' && sub.currentPeriodEnd !== null && sub.currentPeriodEnd > now;
  const nextDate = paidRunning ? sub.currentPeriodEnd : state === 'proef' ? sub.trialEndsAt : now;

  if (sub.plan === plan.id && sub.interval === interval) {
    return { ...base, soort: 'gelijk', van, ingang: 'direct', ingangsdatum: now, volgendeBetaling: { datum: nextDate, interval, ...amount(naar.maandprijsCenten, interval) } };
  }
  if (!paidRunning) {
    return { ...base, soort: 'direct', van, ingang: 'direct', ingangsdatum: now, volgendeBetaling: { datum: nextDate, interval, ...amount(naar.maandprijsCenten, interval) } };
  }
  const end = sub.currentPeriodEnd!;
  const oldPlan = van.plan;
  // Een jaar verlaten (andere termijn of kleiner pakket) mag pas na het jaar, en wie later dan
  // de opzegtermijn kiest, krijgt nog één verlenging (Erik 2-12-2026).
  const per = overstapPer(sub, notice, now);
  const oudeVerlenging = (pl: Plan | null, monthly: number) => {
    const ex = pl?.extraDomeinen ? extraDomainsFor(pl, usage.domeinen) : 0;
    const excl = periodAmountCents(monthly, sub.interval) + ex * p.catalog.extraDomeinCenten * (sub.interval === 'jaar' ? 12 : 1);
    return { datum: end, interval: sub.interval, exclCents: excl, inclCents: excl + vatAmount(vt, excl) };
  };
  const isUpgrade = sub.plan !== plan.id && (!oldPlan || planRank(plan) > planRank(oldPlan));
  if (isUpgrade) {
    // Naar rato over de resterende betaalde tijd, in de huidige betaaltermijn. Het prijsverschil geldt
    // per periode (een maand of een jaar): reken met de lengte van één periode, niet met
    // current_period_start, want die blijft na een verlenging op de eerste startdatum staan
    // (dan werd de bijbetaling in jaar 2 de helft, in jaar 3 een derde; controle 2-12-2026).
    const start = sub.currentPeriodStart ?? now;
    const periodeLengte = Math.max(DAY, end.getTime() - addInterval(end, sub.interval, -1).getTime());
    const rest = Math.max(0, end.getTime() - Math.max(now.getTime(), start.getTime()));
    const diff = periodAmountCents(plan.maandprijsCenten[sub.interval], sub.interval) - periodAmountCents(sub.monthlyPriceCents, sub.interval);
    const excl = Math.max(0, Math.round((diff * rest) / periodeLengte));
    return {
      ...base,
      soort: 'upgrade',
      van,
      ingang: excl > 0 ? 'na_bijbetaling' : 'direct',
      ingangsdatum: now,
      bijbetalingExclCents: excl,
      bijbetalingInclCents: excl + vatAmount(vt, excl),
      restDagen: Math.ceil(rest / DAY),
      ...(interval !== sub.interval && per > end
        ? {
            // Eerst nog een jaar met het nieuwe pakket in de huidige termijn, daarna de nieuwe termijn.
            termijnPer: per,
            tussendoor: oudeVerlenging(plan, plan.maandprijsCenten[sub.interval]),
            volgendeBetaling: { datum: per, interval, ...amount(naar.maandprijsCenten, interval) },
          }
        : { termijnPer: interval !== sub.interval ? end : null, volgendeBetaling: { datum: end, interval, ...amount(naar.maandprijsCenten, interval) } }),
    };
  }
  return {
    ...base,
    soort: sub.plan === plan.id ? 'termijn' : 'downgrade',
    van,
    ingang: 'volgende_periode',
    ingangsdatum: per,
    tussendoor: per > end ? oudeVerlenging(oldPlan, oldPlan?.maandprijsCenten[sub.interval] ?? sub.monthlyPriceCents) : null,
    volgendeBetaling: { datum: per, interval, ...amount(naar.maandprijsCenten, interval) },
  };
}

/** Wat kost een wissel en wanneer gaat hij in? Voor de bevestigingspagina, verandert niets. */
export async function previewPlanChange(
  p: Platform,
  userId: string,
  organizationId: string,
  input: { plan: string; interval: string },
): Promise<PlanChangePreview> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  const plan = planOrFail(p, input.plan);
  const interval = intervalVoorPakket(plan, parseInterval(input.interval));
  const sub = await currentSubscription(p.pool, organizationId);
  const preview = computeChange(p, sub, plan, interval, await usageCounts(p.pool, organizationId), await vatTreatment(p, p.pool, organizationId));
  await addInvoiceWarning(p, p.pool, organizationId, sub, preview);
  return preview;
}

/**
 * Voert een pakketwissel uit volgens de afspraak hierboven. Bij een upgrade met
 * bijbetaling komt er een betaling en een betaalpagina; het pakket verandert pas
 * als die betaald is.
 */
export async function changePlan(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  input: { plan: string; interval: string },
): Promise<{ preview: PlanChangePreview; subscription: Subscription | null; payment?: Payment; checkoutUrl?: string }> {
  const access = await authorize(p.pool, actor.userId, organizationId, 'abonnement:wijzigen');
  const plan = planOrFail(p, input.plan);
  const interval = intervalVoorPakket(plan, parseInterval(input.interval));
  const first = await currentSubscription(p.pool, organizationId);
  if (!first || accessState(first) === 'geen_abonnement') {
    const preview = computeChange(p, undefined, plan, interval, await usageCounts(p.pool, organizationId), await vatTreatment(p, p.pool, organizationId));
    // Eerste pakket vanuit het basisaccount: met betaalmethode vooraf eerst de machtiging.
    if (access.via !== 'partner' && (await proefVraagtBetaalmethode(p, p.pool, organizationId))) {
      await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
      const r = await startProefMetBetaalmethode(p, actor, organizationId, { plan: plan.id, interval });
      return { preview, subscription: r.abonnement, ...(r.betaling ? { payment: r.betaling } : {}), ...(r.betaalpagina ? { checkoutUrl: r.betaalpagina } : {}) };
    }
    const subscription = await startSubscription(p, actor, organizationId, { plan: plan.id, interval });
    return { preview, subscription };
  }
  // Een upgrade kan een bijbetaling worden: btw-nummer zo nodig eerst opnieuw bij VIES controleren.
  await refreshVatCheck(p, organizationId, 'betaling', actor);

  return withTransaction(p.pool, async (q) => {
    await q.query('SELECT 1 FROM organization WHERE id = $1 FOR UPDATE', [organizationId]);
    const sub = (await currentSubscription(q, organizationId, true))!;
    if (sub.plan !== plan.id) await assertPastInPakket(q, organizationId, plan);
    const vt = await vatTreatment(p, q, organizationId);
    const preview = computeChange(p, sub, plan, interval, await usageCounts(q, organizationId), vt);
    await addInvoiceWarning(p, q, organizationId, sub, preview);
    const reactivate = `cancel_at_period_end = false, ends_at = NULL, canceled_at = NULL, cancel_reason = NULL, cancel_feedback = NULL,
                        status = CASE WHEN status = 'opgezegd' THEN 'actief' ELSE status END`;

    if (preview.soort === 'gelijk') {
      // Zelfde pakket kiezen: een geplande wijziging vervalt en een opzegging wordt ingetrokken.
      const r = await one<SubRow>(q, `UPDATE subscription SET pending_plan = NULL, pending_interval = NULL, pending_from = NULL, ${reactivate} WHERE id = $1 RETURNING ${SUB_COLS}`, [sub.id]);
      if (sub.pendingPlan || sub.cancelAtPeriodEnd) {
        await audit(q, actor, { organizationId, action: 'abonnement.gewijzigd', subject: sub.id, detail: { geplandeWijzigingVervallen: true } });
      }
      return { preview, subscription: toSub(r!) };
    }

    if (preview.soort === 'direct' || (preview.soort === 'upgrade' && preview.bijbetalingExclCents === 0)) {
      const keepInterval = preview.soort === 'upgrade' ? sub.interval : interval;
      const pendingIv = preview.soort === 'upgrade' && interval !== sub.interval ? interval : null;
      const r = await one<SubRow>(
        q,
        `UPDATE subscription SET plan = $2, billing_interval = $3, monthly_price_cents = $4,
                pending_plan = $5, pending_interval = $6, pending_from = $7, ${reactivate}
          WHERE id = $1 RETURNING ${SUB_COLS}`,
        [sub.id, plan.id, keepInterval, plan.maandprijsCenten[keepInterval], pendingIv ? plan.id : null, pendingIv, pendingIv ? preview.termijnPer : null],
      );
      await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [organizationId, plan.id]);
      await audit(q, actor, { organizationId, action: 'abonnement.gewijzigd', subject: sub.id, detail: { van: sub.plan, naar: plan.id, interval, soort: preview.soort } });
      await enforceInvoiceRule(p, q, organizationId, { plan: sub.plan, interval: sub.interval }, { plan: plan.id, interval: keepInterval }, actor);
      return { preview, subscription: toSub(r!) };
    }

    if (preview.soort === 'upgrade' && access.via === 'partner') {
      // De klant betaalt zelf, de partner krijgt commissie (Erik, 1-12-2026). Een bijbetaling
      // rondt dus de eigenaar van de klant af; een partner betaalt nooit namens de klant.
      throw new PlatformError(
        'geen_toegang',
        `Deze upgrade vraagt nu een bijbetaling van ${(preview.bijbetalingExclCents / 100).toFixed(2).replace('.', ',')} euro excl. btw. Die rondt de eigenaar van de klant af.`,
      );
    }

    if (preview.soort === 'upgrade') {
      const target: PlanChangeTarget = {
        plan: plan.id,
        interval: sub.interval,
        ...(interval !== sub.interval ? { pendingInterval: interval, ...(preview.termijnPer ? { pendingFrom: preview.termijnPer.toISOString() } : {}) } : {}),
      };
      const excl = preview.bijbetalingExclCents;
      const vat = vatAmount(vt, excl);
      const lastDay = new Date(sub.currentPeriodEnd!.getTime() - DAY);
      const description = `Upgrade naar ${plan.naam}, naar rato t/m ${nlDate(lastDay)}`.slice(0, 200);
      await q.query(`UPDATE payment SET status = 'geannuleerd' WHERE subscription_id = $1 AND status = 'open' AND plan_change IS NOT NULL`, [sub.id]);
      const row = await one<{ id: string }>(
        q,
        `INSERT INTO payment (organization_id, subscription_id, description, period_start, period_end,
                              amount_excl_cents, vat_cents, amount_incl_cents, status, provider, created_by, plan_change, vat_code, vat_rate, vat_check_id)
         VALUES ($1, $2, $3, now(), $4, $5, $6, $7, 'open', $8, $9, $10, $11, $12, $13) RETURNING id`,
        [organizationId, sub.id, description, sub.currentPeriodEnd, excl, vat, excl + vat, p.payments.name, actor.userId, JSON.stringify(target), ...vatCols(vt)],
      );
      const checkoutUrl = await createProviderPayment(p, q, row!.id, excl + vat, description);
      await audit(q, actor, { organizationId, action: 'betaling.aangemaakt', subject: row!.id, detail: { bedrag: excl + vat, upgrade: plan.id } });
      const pay = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [row!.id]);
      return { preview, subscription: sub, payment: toPay(pay!), checkoutUrl };
    }

    // Downgrade of andere termijn: bij de volgende periode.
    const r = await one<SubRow>(
      q,
      `UPDATE subscription SET pending_plan = $2, pending_interval = $3, pending_from = $4, ${reactivate} WHERE id = $1 RETURNING ${SUB_COLS}`,
      [sub.id, plan.id, interval, sub.currentPeriodEnd && preview.ingangsdatum && preview.ingangsdatum > sub.currentPeriodEnd ? preview.ingangsdatum : null],
    );
    await audit(q, actor, {
      organizationId,
      action: 'abonnement.gewijzigd',
      subject: sub.id,
      detail: { van: sub.plan, naar: plan.id, interval, soort: preview.soort, ingang: preview.ingangsdatum?.toISOString() ?? null },
    });
    // De volgende betaling hoort al bij het nieuwe pakket: staat dat geen factuur toe, dan nu terug naar incasso.
    await enforceInvoiceRule(p, q, organizationId, { plan: sub.plan, interval: sub.interval }, { plan: plan.id, interval }, actor);
    return { preview, subscription: toSub(r!) };
  });
}

/** Een geplande wijziging (downgrade of andere termijn) weer laten vallen. */
export async function cancelScheduledChange(p: Platform, actor: UserActor, organizationId: string): Promise<Subscription> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:wijzigen');
  const r = await one<SubRow>(
    p.pool,
    `UPDATE subscription SET pending_plan = NULL, pending_interval = NULL, pending_from = NULL
      WHERE organization_id = $1 AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd') AND pending_plan IS NOT NULL
      RETURNING ${SUB_COLS}`,
    [organizationId],
  );
  if (!r) throw new PlatformError('conflict', 'Er staat geen wijziging gepland.');
  await audit(p.pool, actor, { organizationId, action: 'abonnement.gewijzigd', subject: r.id, detail: { geplandeWijzigingVervallen: true } });
  return toSub(r);
}

/**
 * Past een geplande wijziging toe als de periode waarvoor betaald gaat worden op of
 * na het einde van de huidige periode begint. Roep dit aan vóór je een verlenging
 * klaarzet (klant die zelf betaalt, of de incassobatch in de cockpit).
 */
export async function applyScheduledChange(p: Platform, q: Queryable, subscriptionId: string, periodStart: Date): Promise<Subscription | undefined> {
  const s = await one<SubRow>(q, `SELECT ${SUB_COLS} FROM subscription WHERE id = $1 FOR UPDATE`, [subscriptionId]);
  if (!s) return undefined;
  const sub = toSub(s);
  if (!sub.pendingPlan || !sub.pendingInterval) return sub;
  if (!pendingAppliesAt(sub, periodStart)) return sub;
  const plan = findPlan(p.catalog, sub.pendingPlan);
  if (!plan) {
    const r = await one<SubRow>(q, `UPDATE subscription SET pending_plan = NULL, pending_interval = NULL, pending_from = NULL WHERE id = $1 RETURNING ${SUB_COLS}`, [sub.id]);
    return toSub(r!);
  }
  const r = await one<SubRow>(
    q,
    `UPDATE subscription SET plan = $2, billing_interval = $3, monthly_price_cents = $4, pending_plan = NULL, pending_interval = NULL, pending_from = NULL
      WHERE id = $1 RETURNING ${SUB_COLS}`,
    [sub.id, plan.id, sub.pendingInterval, plan.maandprijsCenten[sub.pendingInterval]],
  );
  await q.query('UPDATE organization SET plan = $2 WHERE id = $1', [sub.organizationId, plan.id]);
  await audit(q, { userId: null }, { organizationId: sub.organizationId, action: 'abonnement.gewijzigd', subject: sub.id, detail: { van: sub.plan, naar: plan.id, interval: sub.pendingInterval, gepland: true } });
  await enforceInvoiceRule(p, q, sub.organizationId, { plan: sub.plan, interval: sub.interval }, { plan: plan.id, interval: sub.pendingInterval }, { userId: null });
  return toSub(r!);
}

/** Opzegging intrekken zolang de betaalde periode nog loopt. */
export async function resumeSubscription(p: Platform, actor: UserActor, organizationId: string): Promise<Subscription> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:wijzigen');
  const r = await one<SubRow>(
    p.pool,
    `UPDATE subscription SET status = 'actief', cancel_at_period_end = false, ends_at = NULL, canceled_at = NULL, cancel_reason = NULL, cancel_feedback = NULL
      WHERE organization_id = $1 AND status = 'opgezegd' AND coalesce(ends_at, current_period_end) > now()
      RETURNING ${SUB_COLS}`,
    [organizationId],
  );
  if (!r) throw new PlatformError('conflict', 'Er is geen opzegging om in te trekken.');
  await audit(p.pool, actor, { organizationId, action: 'abonnement.gewijzigd', subject: r.id, detail: { opzeggingIngetrokken: true } });
  return toSub(r);
}

// Betaalwijze en mandaat ------------------------------------------------------------------

export interface Mandate {
  id: string;
  method: 'sepa' | 'creditcard';
  accountHolder: string | null;
  accountLast4: string | null;
  createdAt: Date;
}

export interface PaymentMethodInfo {
  /** Ingesteld door Qbicle (cockpit): standaard incasso, factuur alleen op afspraak. */
  methode: 'incasso' | 'factuur';
  betaaltermijnDagen: number;
  mandaat: Mandate | null;
  /** Wanneer de klant voor het laatst om betalen op factuur vroeg (binnen 30 dagen). */
  factuurAangevraagdOp: Date | null;
  /** Mag de klant om factuur vragen? Alleen bij het Corporate-pakket met jaarcontract. */
  factuurMogelijk: boolean;
  /** Naam van het pakket waarbij factuur kan, voor de uitleg. */
  factuurPakket: string;
  /** Betaalt op factuur buiten de standaardregel: afgesproken maatwerk. */
  uitzondering: boolean;
  /** Wanneer factuur automatisch is teruggezet naar incasso na een pakket- of termijnwissel (binnen 60 dagen). */
  teruggezetNaarIncassoOp: Date | null;
}

/** Pakket en termijn die bepalen of factuur kan: de geplande wijziging als die er is, anders de huidige. */
function invoiceBasis(p: Platform, sub: Subscription | undefined): { plan: Plan | undefined; interval: BillingInterval | null } {
  if (!sub) return { plan: undefined, interval: null };
  if (sub.pendingPlan && sub.pendingInterval) return { plan: findPlan(p.catalog, sub.pendingPlan), interval: sub.pendingInterval };
  return { plan: findPlan(p.catalog, sub.plan), interval: sub.interval };
}

async function paymentMethodInfo(p: Platform, q: Queryable, organizationId: string): Promise<PaymentMethodInfo> {
  const o = await one<{ payment_method: 'incasso' | 'factuur'; payment_terms_days: number }>(
    q,
    'SELECT payment_method, payment_terms_days FROM organization WHERE id = $1',
    [organizationId],
  );
  const sub = await currentSubscription(q, organizationId);
  const basis = invoiceBasis(p, sub);
  const mogelijk = invoiceAllowed(basis.plan, basis.interval);
  const back = await one<{ at: Date }>(
    q,
    `SELECT max(at) AS at FROM audit_log WHERE organization_id = $1 AND action = 'betaalwijze.terug_naar_incasso' AND at > now() - interval '60 days'`,
    [organizationId],
  );
  const m = await one<{ id: string; method: 'sepa' | 'creditcard'; account_holder: string | null; account_last4: string | null; created_at: Date }>(
    q,
    `SELECT id, method, account_holder, account_last4, created_at FROM payment_mandate WHERE organization_id = $1 AND status = 'geldig'`,
    [organizationId],
  );
  const req = await one<{ at: Date }>(
    q,
    `SELECT max(at) AS at FROM audit_log WHERE organization_id = $1 AND action = 'betaalwijze.factuur_aangevraagd' AND at > now() - interval '30 days'`,
    [organizationId],
  );
  return {
    methode: o?.payment_method ?? 'incasso',
    betaaltermijnDagen: o?.payment_terms_days ?? 14,
    mandaat: m ? { id: m.id, method: m.method, accountHolder: m.account_holder, accountLast4: m.account_last4, createdAt: m.created_at } : null,
    factuurAangevraagdOp: req?.at ?? null,
    factuurMogelijk: mogelijk,
    factuurPakket: invoicePlanName(p.catalog),
    uitzondering: o?.payment_method === 'factuur' && !invoiceAllowed(sub ? findPlan(p.catalog, sub.plan) : undefined, sub?.interval),
    teruggezetNaarIncassoOp: o?.payment_method === 'incasso' ? back?.at ?? null : null,
  };
}

/**
 * Na een pakket- of termijnwissel: betaalde de klant op factuur omdat het pakket
 * dat toestond (Corporate, jaar), en staat de nieuwe combinatie dat niet toe, dan
 * gaat de betaalwijze terug naar automatische incasso. De klant ziet dat bij
 * Betaalwijze, en vooraf als waarschuwing bij het wijzigen. Een uitzondering die
 * een medewerker al buiten de regel had ingesteld (maatwerk) blijft staan.
 */
async function enforceInvoiceRule(
  p: Platform,
  q: Queryable,
  organizationId: string,
  before: { plan: string; interval: BillingInterval },
  after: { plan: string; interval: BillingInterval },
  actor: Actor,
): Promise<boolean> {
  if (!invoiceAllowed(findPlan(p.catalog, before.plan), before.interval)) return false;
  const nextPlan = findPlan(p.catalog, after.plan);
  if (invoiceAllowed(nextPlan, after.interval)) return false;
  const r = await q.query(`UPDATE organization SET payment_method = 'incasso' WHERE id = $1 AND payment_method = 'factuur'`, [organizationId]);
  if (!r.rowCount) return false;
  const wat = `${nextPlan?.naam ?? after.plan}, per ${after.interval}`;
  await q.query(
    `INSERT INTO org_note (organization_id, body, source) VALUES ($1, $2, 'systeem')`,
    [organizationId, `Betaalwijze automatisch teruggezet van factuur naar incasso: het abonnement is nu ${wat}. Factuur kan standaard alleen bij ${invoicePlanName(p.catalog)} met jaarcontract. Is dit maatwerk, zet dan factuur handmatig terug.`],
  );
  await audit(q, actor, { organizationId, action: 'betaalwijze.terug_naar_incasso', subject: organizationId, detail: { pakket: after.plan, interval: after.interval } });
  return true;
}

/** Waarschuwing vooraf als een wissel betalen op factuur beëindigt. */
async function addInvoiceWarning(p: Platform, q: Queryable, organizationId: string, sub: Subscription | undefined, preview: PlanChangePreview): Promise<void> {
  if (!sub) return;
  const o = await one<{ payment_method: string }>(q, 'SELECT payment_method FROM organization WHERE id = $1', [organizationId]);
  if (o?.payment_method !== 'factuur') return;
  if (!invoiceAllowed(findPlan(p.catalog, sub.plan), sub.interval)) return;
  if (invoiceAllowed(preview.naar.plan, preview.naar.interval)) return;
  preview.waarschuwingen.push(
    `Je betaalt nu op factuur. Dat kan alleen bij ${invoicePlanName(p.catalog)} met een jaarcontract. Na deze wijziging betaal je met automatische incasso: je eerstvolgende betaling doe je één keer zelf (iDEAL, kaart of SEPA) en daarmee geef je toestemming voor de volgende. Gaat het om maatwerk? Neem dan eerst contact met ons op.`,
  );
}

async function recordMandate(p: Platform, q: Queryable, pay: PayRow, actor: Actor): Promise<void> {
  if (!pay.provider_payment_id || !p.payments.mandateFor) return;
  const o = await one<{ payment_method: string }>(q, 'SELECT payment_method FROM organization WHERE id = $1', [pay.organization_id]);
  if (o?.payment_method !== 'incasso') return;
  const has = await one<{ id: string; provider: string }>(q, `SELECT id, provider FROM payment_mandate WHERE organization_id = $1 AND status = 'geldig'`, [pay.organization_id]);
  if (has && has.provider === pay.provider) return;
  const m = await p.payments.mandateFor(pay.provider_payment_id);
  if (!m) return;
  if (has) {
    // Machtiging van een andere provider (bijv. de testbetaalpagina) telt niet bij Mollie (review I7):
    // de nieuwe vervangt hem.
    await q.query(`UPDATE payment_mandate SET status = 'ingetrokken', revoked_at = now() WHERE id = $1`, [has.id]);
    await audit(q, actor, { organizationId: pay.organization_id, action: 'mandaat.vervangen', subject: has.id, detail: { was: has.provider, nu: pay.provider } });
  }
  const last4 = m.accountLast4 && /^[0-9A-Z]{4}$/.test(m.accountLast4) ? m.accountLast4 : null;
  await q.query(
    `INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method, account_holder, account_last4, source_payment_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
    [pay.organization_id, pay.provider, m.providerMandateId, m.method, m.accountHolder?.slice(0, 200) ?? null, last4, pay.id],
  );
  await audit(q, actor, { organizationId: pay.organization_id, action: 'mandaat.afgegeven', subject: pay.id });
}

/** Toestemming voor automatische incasso intrekken. Volgende betalingen doet de klant dan zelf. */
export async function revokeMandate(p: Platform, actor: UserActor, organizationId: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const r = await p.pool.query(
    `UPDATE payment_mandate SET status = 'ingetrokken', revoked_at = now(), revoked_by = $2
      WHERE organization_id = $1 AND status = 'geldig'`,
    [organizationId, actor.userId],
  );
  if (!r.rowCount) throw new PlatformError('conflict', 'Er is geen machtiging om in te trekken.');
  await audit(p.pool, actor, { organizationId, action: 'mandaat.ingetrokken', subject: organizationId });
}

/**
 * Betalen op factuur kan alleen op afspraak (Qbicle stelt het in via de cockpit),
 * en standaard alleen bij het Corporate-pakket met jaarcontract. De klant vraagt het hier aan; het verzoek komt als notitie bij de klant in de cockpit.
 */
export async function requestInvoicePayment(p: Platform, actor: UserActor, organizationId: string, reason: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  const text = reason.replace(/\s+/g, ' ').trim();
  if (text.length < 5) throw new PlatformError('ongeldige_invoer', 'Vertel kort waarom je op factuur wilt betalen, bijvoorbeeld: inkoopordernummer verplicht.');
  if (text.length > 600) throw new PlatformError('ongeldige_invoer', 'Houd de toelichting korter dan 600 tekens.');
  const info = await paymentMethodInfo(p, p.pool, organizationId);
  if (info.methode === 'factuur') throw new PlatformError('conflict', 'Je betaalt al op factuur.');
  if (!info.factuurMogelijk) {
    throw new PlatformError(
      'conflict',
      `Betalen op factuur kan alleen bij ${info.factuurPakket} met een jaarcontract. Bij andere pakketten en bij maandelijks betalen gaat het via automatische incasso. Heb je maatwerk nodig? Neem contact met ons op.`,
    );
  }
  if (info.factuurAangevraagdOp) throw new PlatformError('conflict', 'Je aanvraag is binnen. We nemen binnen twee werkdagen contact op.');
  await p.pool.query(
    `INSERT INTO org_note (organization_id, author_id, body, source) VALUES ($1, $2, $3, 'systeem')`,
    [organizationId, actor.userId, `Klant vraagt om betalen op factuur (via ${actor.email ?? 'klantomgeving'}). Toelichting: ${text}`.slice(0, 4000)],
  );
  await audit(p.pool, actor, { organizationId, action: 'betaalwijze.factuur_aangevraagd', subject: organizationId });
}

// Facturen en betalingen (klantkant) -----------------------------------------------------

export const HISTORY_FILTERS = ['alle', 'betaald', 'open', 'mislukt', 'terugbetaald'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export interface HistoryRow {
  payment: Payment;
  invoiceId: string | null;
  invoiceNumber: string | null;
  refundedCents: number;
  /** Klantvriendelijke status. */
  status: 'betaald' | 'deels_terugbetaald' | 'terugbetaald' | 'open' | 'mislukt' | 'niet_betaald' | 'geannuleerd';
  /** Mislukt of verlopen en nog niet opnieuw betaald: de klant kan het opnieuw proberen. */
  opnieuwBetalen: boolean;
}

export interface BillingHistory {
  rows: HistoryRow[];
  jaren: number[];
  /** Totaal van betaalde facturen in het gekozen jaar (of alles). */
  totaal: { exclCents: number; vatCents: number; inclCents: number; aantal: number };
  /** Betalingen die aandacht nodig hebben (mislukt, nog niet opnieuw betaald). */
  actieNodig: HistoryRow[];
}

export async function getBillingHistory(
  p: Platform,
  userId: string,
  organizationId: string,
  opts: { zoek?: string; status?: string; jaar?: string | number } = {},
): Promise<BillingHistory> {
  await authorize(p.pool, userId, organizationId, 'abonnement:lezen');
  const rows = await many<PayRow & { refunded_cents: number; invoice_id: string | null; invoice_number: string | null; superseded: boolean }>(
    p.pool,
    `SELECT ${PAY_COLS.split(',').map((c) => 'p.' + c.trim()).join(', ')}, p.refunded_cents, i.id AS invoice_id, i.number AS invoice_number,
            EXISTS (SELECT 1 FROM payment q
                     WHERE q.organization_id = p.organization_id AND q.id <> p.id AND q.created_at > p.created_at
                       AND q.status IN ('open', 'betaald')
                       AND ((p.audit_order_id IS NOT NULL AND q.audit_order_id = p.audit_order_id)
                         OR (p.subscription_id IS NOT NULL AND q.subscription_id = p.subscription_id
                             AND (q.plan_change IS NULL) = (p.plan_change IS NULL)
                             AND (p.plan_change IS NOT NULL OR q.period_end >= p.period_end)))) AS superseded
       FROM payment p LEFT JOIN invoice i ON i.payment_id = p.id
      WHERE p.organization_id = $1
      ORDER BY p.created_at DESC
      LIMIT 500`,
    [organizationId],
  );
  const all: HistoryRow[] = rows.map((r) => {
    const refunded = r.refunded_cents ?? 0;
    const status: HistoryRow['status'] =
      r.status === 'betaald'
        ? refunded >= r.amount_incl_cents && refunded > 0
          ? 'terugbetaald'
          : refunded > 0
            ? 'deels_terugbetaald'
            : 'betaald'
        : r.status === 'verlopen'
          ? 'niet_betaald'
          : r.status;
    return {
      payment: toPay(r),
      invoiceId: r.invoice_id,
      invoiceNumber: r.invoice_number,
      refundedCents: refunded,
      status,
      opnieuwBetalen: (r.status === 'mislukt' || r.status === 'verlopen') && !r.superseded,
    };
  });
  const jaren = [...new Set(all.map((r) => new Date(r.payment.createdAt).getFullYear()))].sort((a, b) => b - a);
  const filter = (HISTORY_FILTERS as readonly string[]).includes(opts.status ?? '') ? (opts.status as HistoryFilter) : 'alle';
  const jaar = opts.jaar ? Number(opts.jaar) : null;
  const zoek = (opts.zoek ?? '').trim().toLowerCase().slice(0, 100);
  const shown = all.filter((r) => {
    if (jaar && new Date(r.payment.createdAt).getFullYear() !== jaar) return false;
    if (filter === 'betaald' && r.status !== 'betaald' && r.status !== 'deels_terugbetaald') return false;
    if (filter === 'open' && r.status !== 'open') return false;
    if (filter === 'mislukt' && r.status !== 'mislukt' && r.status !== 'niet_betaald') return false;
    if (filter === 'terugbetaald' && r.refundedCents === 0) return false;
    if (zoek && !`${r.invoiceNumber ?? ''} ${r.payment.description}`.toLowerCase().includes(zoek)) return false;
    return true;
  });
  const paid = all.filter((r) => r.invoiceId && (!jaar || new Date(r.payment.createdAt).getFullYear() === jaar));
  return {
    rows: shown,
    jaren,
    totaal: {
      exclCents: paid.reduce((s, r) => s + r.payment.amountExclCents, 0),
      vatCents: paid.reduce((s, r) => s + r.payment.vatCents, 0),
      inclCents: paid.reduce((s, r) => s + r.payment.amountInclCents, 0),
      aantal: paid.length,
    },
    actieNodig: all.filter((r) => r.opnieuwBetalen),
  };
}

/**
 * Een mislukte of verlopen betaling opnieuw proberen: een nieuwe betaling voor
 * precies hetzelfde (periode, bedrag, upgrade of Audit), met een nieuwe betaalpagina.
 */
export async function retryPayment(p: Platform, actor: UserActor, organizationId: string, paymentId: string): Promise<{ payment: Payment; checkoutUrl: string }> {
  await authorize(p.pool, actor.userId, organizationId, 'abonnement:beheren');
  if (!isUuid(paymentId)) throw notFound('Deze betaling');
  const history = await getBillingHistory(p, actor.userId, organizationId);
  const row = history.actieNodig.find((r) => r.payment.id === paymentId);
  if (!row) throw new PlatformError('conflict', 'Deze betaling kun je niet opnieuw doen. Hij is al betaald of vervangen.');
  await refreshVatCheck(p, organizationId, 'betaling', actor);
  return withTransaction(p.pool, async (q) => {
    const old = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1 AND organization_id = $2 FOR UPDATE`, [paymentId, organizationId]);
    if (!old) throw notFound('Deze betaling');
    if (old.subscription_id) {
      const sub = await one<{ status: string }>(q, 'SELECT status FROM subscription WHERE id = $1', [old.subscription_id]);
      if (!sub || sub.status === 'beeindigd') throw new PlatformError('conflict', 'Dit abonnement is beëindigd. Kies opnieuw een pakket.');
    }
    // Zelfde bedrag excl. btw; de btw volgt de huidige VIES-stand (verlegd kan intussen gestopt of begonnen zijn).
    const vt = await vatTreatment(p, q, organizationId);
    const vat = vatAmount(vt, old.amount_excl_cents);
    const row2 = await one<{ id: string }>(
      q,
      `INSERT INTO payment (organization_id, subscription_id, audit_order_id, description, period_start, period_end,
                            amount_excl_cents, vat_cents, amount_incl_cents, status, provider, created_by, plan_change, lines,
                            vat_code, vat_rate, vat_check_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [
        organizationId,
        old.subscription_id,
        old.audit_order_id,
        old.description,
        old.period_start,
        old.period_end,
        old.amount_excl_cents,
        vat,
        old.amount_excl_cents + vat,
        p.payments.name,
        actor.userId,
        old.plan_change ? JSON.stringify(old.plan_change) : null,
        old.lines ? JSON.stringify(old.lines) : null,
        ...vatCols(vt),
      ],
    );
    const checkoutUrl = await createProviderPayment(p, q, row2!.id, old.amount_excl_cents + vat, old.description);
    await audit(q, actor, { organizationId, action: 'betaling.aangemaakt', subject: row2!.id, detail: { bedrag: old.amount_excl_cents + vat, opnieuwVoor: paymentId } });
    const pay = await one<PayRow>(q, `SELECT ${PAY_COLS} FROM payment WHERE id = $1`, [row2!.id]);
    return { payment: toPay(pay!), checkoutUrl };
  });
}

// Add-on extra domeinen ------------------------------------------------------------------

/** Domeinen boven de limiet van het pakket (add-on, keuze Erik 27-11-2026). */
export function extraDomainsFor(plan: Pick<Plan, 'limieten'> & { extraDomeinen?: boolean }, domains: number): number {
  // Qbicle Start: geen add-on, dus ook nooit een factuurregel voor extra domeinen.
  if (plan.extraDomeinen === false) return 0;
  return Math.max(0, domains - plan.limieten.domeinen);
}

function euroText(cents: number): string {
  return new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100).replace(/\u00a0/g, ' ');
}

/**
 * Factuurregels voor een periode: het pakket, plus extra domeinen boven de limiet.
 * Het aantal extra domeinen telt op het moment dat de betaling klaargezet wordt;
 * halverwege een periode bijtellen doen we niet.
 */
export async function periodLines(
  p: Platform,
  q: Queryable,
  organizationId: string,
  plan: Plan,
  interval: BillingInterval,
  monthlyCents: number,
  description: string,
): Promise<InvoiceLine[]> {
  const base = periodAmountCents(monthlyCents, interval);
  const lines: InvoiceLine[] = [{ omschrijving: description.slice(0, 200), aantal: 1, prijsExclCenten: base, totaalExclCenten: base }];
  const extra = extraDomainsFor(plan, (await usageCounts(q, organizationId)).domeinen);
  if (extra > 0 && p.catalog.extraDomeinCenten > 0) {
    const months = interval === 'jaar' ? 12 : 1;
    const each = p.catalog.extraDomeinCenten * months;
    lines.push({
      omschrijving: `Extra domeinen boven ${plan.limieten.domeinen} (${euroText(p.catalog.extraDomeinCenten)} p/m, ${months} mnd)`,
      aantal: extra,
      prijsExclCenten: each,
      totaalExclCenten: extra * each,
    });
  }
  return lines;
}

/** Wat de add-on nu kost, voor de abonnements- en domeinenpagina. */
export async function extraDomainCharge(
  p: Platform,
  userId: string,
  organizationId: string,
): Promise<{ extra: number; perMaandCenten: number; limiet: number | null }> {
  await authorize(p.pool, userId, organizationId, 'org:lezen');
  const sub = await currentSubscription(p.pool, organizationId);
  const plan = sub && accessState(sub) !== 'geen_abonnement' ? findPlan(p.catalog, sub.plan) : undefined;
  if (!plan) return { extra: 0, perMaandCenten: 0, limiet: null };
  const extra = extraDomainsFor(plan, (await usageCounts(p.pool, organizationId)).domeinen);
  return { extra, perMaandCenten: extra * p.catalog.extraDomeinCenten, limiet: plan.limieten.domeinen };
}
