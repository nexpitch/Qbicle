import type { Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import type {
  CreatePaymentInput,
  PaymentProvider,
  ProviderDetails,
  ProviderFailure,
  ProviderMandate,
  ProviderStatus,
} from './payments.ts';

/**
 * Mollie-koppeling (https://docs.mollie.com, API v2). Voor nu ALLEEN testmodus: de sleutel moet met
 * test_ beginnen, anders start Qbicle niet. Live gaat pas aan na jurist, pentest en Eriks akkoord.
 *
 * Werking:
 * - Eerste betaling (iDEAL of kaart) met sequenceType "first": de klant betaalt zelf en geeft daarmee
 *   een machtiging (iDEAL wordt een SEPA-incassomachtiging, een kaart een kaartmachtiging).
 * - Daarna incasso per maand of jaar met sequenceType "recurring" op die machtiging.
 * - Mollie meldt elke wijziging via de webhook met alleen het betaling-id. Wij vertrouwen de melding
 *   niet, maar halen de betaling zelf op bij Mollie (getStatus/details).
 * - Elke betaling gaat met een Idempotency-Key (onze eigen betaling-id): nog eens versturen na een
 *   time-out geeft dezelfde betaling terug, geen tweede afschrijving.
 *
 * De sleutel staat alleen in .env (MOLLIE_API_KEY) en komt nooit in logs, foutmeldingen of de database.
 */

export interface MollieOptions {
  apiKey: string;
  /** Adres van onze app; standaard voor de webhook. */
  appOrigin?: string;
  /**
   * Publiek adres waarop Mollie de webhook kan bereiken (bijv. een tunnel tijdens het testen).
   * Leeg: appOrigin, maar alleen als dat publiek is. Mollie kan localhost niet bereiken.
   */
  webhookOrigin?: string | null;
  /** Betaalmethoden voor de betaalpagina. Standaard iDEAL en kaart. */
  methods?: string[];
  db?: Queryable;
  /** Alleen voor tests. */
  fetch?: typeof fetch;
  baseUrl?: string;
}

const DEFAULT_METHODS = ['ideal', 'creditcard'];

interface MolliePayment {
  id: string;
  status: 'open' | 'pending' | 'authorized' | 'paid' | 'failed' | 'expired' | 'canceled';
  customerId?: string;
  mandateId?: string;
  method?: string | null;
  amountChargedBack?: { value: string; currency: string };
  details?: { bankReasonCode?: string; failureReason?: string } | null;
  _links?: { checkout?: { href: string } };
}

interface MollieMandate {
  id: string;
  status: 'valid' | 'pending' | 'invalid';
  method: 'directdebit' | 'creditcard' | 'paypal';
  details?: { consumerName?: string | null; consumerAccount?: string | null; cardHolder?: string | null; cardNumber?: string | null };
}

export class MollieProvider implements PaymentProvider {
  readonly name = 'mollie_test' as const;
  readonly testmodus = true;
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;
  private readonly methods: string[];
  /** Kort onthouden, zodat één webhook niet drie keer dezelfde betaling ophaalt. */
  private readonly cache = new Map<string, { at: number; pay: MolliePayment }>();

  constructor(private readonly opts: MollieOptions) {
    if (!/^test_[A-Za-z0-9]{20,}$/.test(opts.apiKey)) {
      throw new Error('MOLLIE_API_KEY moet een testsleutel zijn (begint met test_). Live betalen staat nog uit.');
    }
    this.fetcher = opts.fetch ?? fetch;
    this.baseUrl = opts.baseUrl ?? 'https://api.mollie.com/v2';
    this.methods = opts.methods?.length ? opts.methods : DEFAULT_METHODS;
  }

  async createPayment(input: CreatePaymentInput): Promise<{ providerPaymentId: string; checkoutUrl: string }> {
    const sequence = input.sequence ?? 'eenmalig';
    const body: Record<string, unknown> = {
      amount: { currency: 'EUR', value: centsToValue(input.amountInclCents) },
      description: input.description.slice(0, 255),
      metadata: { paymentId: input.paymentId },
    };
    const webhookUrl = this.webhookUrl(input.webhookUrl);
    if (webhookUrl) body.webhookUrl = webhookUrl;
    if (sequence === 'terugkerend') {
      if (!input.organizationId || !input.mandateId) throw new Error('Incasso zonder klant of machtiging');
      const customerId = await this.existingCustomer(input.organizationId);
      if (!customerId) throw new PlatformError('conflict', 'Deze klant heeft nog geen machtiging bij Mollie.');
      body.sequenceType = 'recurring';
      body.customerId = customerId;
      body.mandateId = input.mandateId;
    } else {
      body.redirectUrl = input.redirectUrl;
      body.method = this.methods;
      if (sequence === 'eerste') {
        if (!input.organizationId) throw new Error('Eerste betaling zonder organisatie');
        body.sequenceType = 'first';
        body.customerId = await this.customer(input.organizationId);
      }
    }
    const pay = await this.call<MolliePayment>('POST', '/payments', body, input.paymentId);
    return { providerPaymentId: pay.id, checkoutUrl: pay._links?.checkout?.href ?? '' };
  }

  async getStatus(providerPaymentId: string): Promise<ProviderStatus> {
    return (await this.details(providerPaymentId)).status;
  }

  async details(providerPaymentId: string): Promise<ProviderDetails> {
    const pay = await this.payment(providerPaymentId);
    const status = mapStatus(pay.status);
    return {
      status,
      failure: status === 'mislukt' ? mapFailure(pay) : null,
      chargedBackCents: pay.amountChargedBack ? valueToCents(pay.amountChargedBack.value) : 0,
    };
  }

  async mandateFor(providerPaymentId: string): Promise<ProviderMandate | null> {
    const pay = await this.payment(providerPaymentId);
    if (mapStatus(pay.status) !== 'betaald' || !pay.mandateId || !pay.customerId) return null;
    const m = await this.call<MollieMandate>('GET', `/customers/${enc(pay.customerId)}/mandates/${enc(pay.mandateId)}`);
    if (m.status === 'invalid' || (m.method !== 'directdebit' && m.method !== 'creditcard')) return null;
    const d = m.details ?? {};
    const account = (m.method === 'directdebit' ? d.consumerAccount : d.cardNumber)?.replace(/\s/g, '').toUpperCase() ?? null;
    return {
      providerMandateId: m.id,
      method: m.method === 'directdebit' ? 'sepa' : 'creditcard',
      accountHolder: (m.method === 'directdebit' ? d.consumerName : d.cardHolder) ?? null,
      accountLast4: account && account.length >= 4 ? account.slice(-4) : null,
    };
  }

  /** Waar Mollie de statuswijzigingen heen stuurt, of null als dat adres voor Mollie onbereikbaar is. */
  webhookUrl(fallback: string): string | null {
    let url: URL;
    try {
      url = new URL(fallback);
      if (this.opts.webhookOrigin) {
        const o = new URL(this.opts.webhookOrigin);
        url = new URL(url.pathname, o.origin);
      }
    } catch {
      return null;
    }
    return isPublicHost(url.hostname) ? url.toString() : null;
  }

  private async payment(id: string): Promise<MolliePayment> {
    if (!/^tr_[A-Za-z0-9]{4,32}$/.test(id)) throw new PlatformError('niet_gevonden', 'Deze betaling bestaat niet.');
    const hit = this.cache.get(id);
    if (hit && Date.now() - hit.at < 3000) return hit.pay;
    const pay = await this.call<MolliePayment>('GET', `/payments/${enc(id)}`);
    this.cache.set(id, { at: Date.now(), pay });
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    return pay;
  }

  private async existingCustomer(organizationId: string): Promise<string | null> {
    if (!this.opts.db) return null;
    const r = await this.opts.db.query<{ provider_customer_id: string }>(
      'SELECT provider_customer_id FROM payment_customer WHERE organization_id = $1 AND provider = $2',
      [organizationId, this.name],
    );
    return r.rows[0]?.provider_customer_id ?? null;
  }

  /** Klant bij Mollie (cst_...), één per organisatie. We sturen alleen de bedrijfsnaam mee. */
  private async customer(organizationId: string): Promise<string> {
    const db = this.opts.db;
    if (!db) throw new Error('Mollie heeft een database nodig voor klanten');
    const known = await this.existingCustomer(organizationId);
    if (known) return known;
    const org = await db.query<{ name: string }>('SELECT name FROM organization WHERE id = $1', [organizationId]);
    const c = await this.call<{ id: string }>(
      'POST',
      '/customers',
      { name: (org.rows[0]?.name ?? 'Qbicle-klant').slice(0, 255), metadata: { organizationId } },
      `klant-${organizationId}`,
    );
    await db.query(
      `INSERT INTO payment_customer (organization_id, provider, provider_customer_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [organizationId, this.name, c.id],
    );
    return (await this.existingCustomer(organizationId)) ?? c.id;
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.opts.apiKey}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let res: Response;
    try {
      res = await this.fetcher(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new PlatformError('betaaldienst', 'De betaaldienst is even niet bereikbaar. Probeer het over een paar minuten opnieuw.');
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      // Zonder sleutel in de log: alleen status en Mollie's eigen uitleg.
      const d = (data ?? {}) as { title?: string; detail?: string; field?: string };
      console.error(`Mollie ${method} ${path.split('/')[1]}: ${res.status} ${d.title ?? ''} ${d.detail ?? ''}${d.field ? ` (veld ${d.field})` : ''}`.trim());
      if (res.status === 404) throw new PlatformError('niet_gevonden', 'Deze betaling bestaat niet bij de betaaldienst.');
      if (res.status === 401) throw new PlatformError('betaaldienst', 'De betaaldienst weigert onze sleutel. Controleer MOLLIE_API_KEY in .env.');
      throw new PlatformError('betaaldienst', 'De betaaldienst kon dit nu niet verwerken. Probeer het over een paar minuten opnieuw.');
    }
    return data as T;
  }
}

/** Instellingen uit de omgeving, of null als Mollie uit staat. */
export function mollieOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): MollieOptions | null {
  const mode = (env.QBICLE_MOLLIE ?? '').trim().toLowerCase();
  if (!mode || mode === 'uit') return null;
  if (mode === 'live') {
    throw new Error('Live betalen via Mollie staat nog uit (eerst jurist, pentest en akkoord). Gebruik QBICLE_MOLLIE=test.');
  }
  if (mode !== 'test') throw new Error(`Onbekende waarde QBICLE_MOLLIE="${mode}". Kies test of laat leeg.`);
  if (env.NODE_ENV === 'production' && env.QBICLE_NEPBETALING !== 'aan') {
    throw new Error('Mollie-testmodus staat in productie uit. Zet QBICLE_NEPBETALING=aan alleen voor de gesloten bèta.');
  }
  const apiKey = env.MOLLIE_API_KEY?.trim() ?? '';
  if (!apiKey) throw new Error('QBICLE_MOLLIE=test staat aan, maar MOLLIE_API_KEY is leeg. Zet je testsleutel in .env (zie docs/betalingen.md).');
  if (!apiKey.startsWith('test_')) {
    throw new Error('MOLLIE_API_KEY is geen testsleutel (moet met test_ beginnen). Live betalen staat nog uit.');
  }
  const methods = env.QBICLE_MOLLIE_METHODEN?.split(',').map((m) => m.trim()).filter((m) => /^[a-z]+$/.test(m));
  return { apiKey, webhookOrigin: env.QBICLE_MOLLIE_WEBHOOK_ORIGIN?.trim() || null, methods };
}

export function centsToValue(cents: number): string {
  if (!Number.isInteger(cents) || cents <= 0) throw new Error('Bedrag moet een positief aantal centen zijn');
  return (cents / 100).toFixed(2);
}

function valueToCents(v: string): number {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function mapStatus(s: MolliePayment['status']): ProviderStatus {
  switch (s) {
    case 'paid':
      return 'betaald';
    case 'failed':
      return 'mislukt';
    case 'expired':
      return 'verlopen';
    case 'canceled':
      return 'geannuleerd';
    default:
      // open, pending, authorized: nog geen uitkomst.
      return 'open';
  }
}

/**
 * SEPA-redencodes van de bank (ISO 20022) naar onze redenen. De code komt van Mollie bij een
 * mislukte incasso (details.bankReasonCode). Onbekend blijft onbekend; we gokken niet.
 */
const BANK_REASONS: Record<string, ProviderFailure> = {
  AM04: 'geen_dekking',
  MS03: 'onbekend',
  AC01: 'rekening_opgeheven',
  AC04: 'rekening_opgeheven',
  AC06: 'rekening_opgeheven',
  AC13: 'onbekend',
  MD01: 'mandaat_ingetrokken',
  MD07: 'rekening_opgeheven',
  MD06: 'storno',
  MS02: 'storno',
  SL01: 'mandaat_ingetrokken',
};

export function mapFailure(pay: Pick<MolliePayment, 'details'>): ProviderFailure {
  const code = pay.details?.bankReasonCode?.toUpperCase();
  if (code && BANK_REASONS[code]) return BANK_REASONS[code];
  if (pay.details?.failureReason === 'insufficient_funds') return 'geen_dekking';
  return 'onbekend';
}

/** Mollie kan localhost, interne adressen en .local/.test niet bereiken. */
export function isPublicHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.test') || h.endsWith('.internal')) return false;
  // IPv6-adressen als webhook gebruiken we niet (lokaal of intern is niet te onderscheiden zonder lijst).
  if (h.includes(':')) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  if (!h.includes('.')) return false;
  return true;
}

function enc(s: string): string {
  return encodeURIComponent(s);
}
