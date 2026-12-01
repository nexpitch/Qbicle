import { randomBytes } from 'node:crypto';
import type { Queryable } from './db.ts';
import { MollieProvider, mollieOptionsFromEnv } from './mollie.ts';

/**
 * Betaalprovider-laag. De rest van Qbicle praat alleen met deze interface, zodat
 * de testbetaling (NepBetaalprovider) later één-op-één door Mollie vervangen kan
 * worden zodra de BV er is. De provider is nooit de bron van waarheid over wat er
 * gekocht is; dat staat in onze eigen tabel `payment`. De provider zegt alleen of
 * er betaald is.
 */

export type ProviderStatus = 'open' | 'betaald' | 'mislukt' | 'verlopen' | 'geannuleerd';

/**
 * 'nep' = testbetaalpagina in onze eigen app. 'mollie_test' = Mollie met een test_-sleutel (er gaat
 * geen geld over, maar wel de echte Mollie-schermen). 'mollie' = live; staat nog uit.
 */
export type ProviderName = 'nep' | 'mollie' | 'mollie_test';

/** Testbetalingen krijgen een TEST-factuur en een label "test", nooit de echte reeks. */
export function isTestProvider(name: string): boolean {
  return name === 'nep' || name === 'mollie_test';
}

/**
 * Soort betaling:
 * - eenmalig: gewone betaling (bijv. Audit), geen machtiging.
 * - eerste: de klant betaalt zelf (iDEAL of kaart) en geeft daarmee toestemming voor automatische incasso.
 * - terugkerend: incasso op een bestaande machtiging, zonder dat de klant iets hoeft te doen.
 */
export type PaymentSequence = 'eenmalig' | 'eerste' | 'terugkerend';

/** Waarom een betaling of incasso mislukte, voor zover de bank dat zegt. */
export type ProviderFailure = 'storno' | 'geen_dekking' | 'mandaat_ingetrokken' | 'rekening_opgeheven' | 'onbekend';

export interface ProviderDetails {
  status: ProviderStatus;
  failure: ProviderFailure | null;
  /** Teruggeboekt bedrag (storno) in centen; 0 als er niets is teruggeboekt. */
  chargedBackCents: number;
}

export interface CreatePaymentInput {
  /** Onze eigen betaling-id (komt terug in metadata en in de redirect). */
  paymentId: string;
  amountInclCents: number;
  description: string;
  /** Waar de klant na het betalen naartoe gaat. */
  redirectUrl: string;
  /** Waar de provider statuswijzigingen meldt (Mollie). */
  webhookUrl: string;
  /** Voor wie (nodig bij 'eerste' en 'terugkerend': de klant bij de provider). */
  organizationId?: string;
  /** Standaard 'eenmalig'. */
  sequence?: PaymentSequence;
  /** Bij 'terugkerend': de machtiging bij de provider (Mollie: mdt_...). */
  mandateId?: string;
}

export interface PaymentProvider {
  readonly name: ProviderName;
  /** true = er gaat geen echt geld over (testbetaalpagina of Mollie-testsleutel). */
  readonly testmodus: boolean;
  /**
   * Maakt de betaling aan bij de provider. Idempotent op `paymentId`: dezelfde aanroep nog eens
   * (bijv. na een time-out) geeft dezelfde betaling terug en nooit een tweede afschrijving.
   * Bij 'terugkerend' is er geen betaalpagina: checkoutUrl is dan leeg.
   */
  createPayment(input: CreatePaymentInput): Promise<{ providerPaymentId: string; checkoutUrl: string }>;
  /** Vraagt de actuele status op bij de provider. Wij vertrouwen nooit op wat de browser zegt. */
  getStatus(providerPaymentId: string): Promise<ProviderStatus>;
  /**
   * Het incassomandaat dat bij een geslaagde (eerste) betaling is ontstaan, als de
   * provider dat ondersteunt. Bij Mollie: de mandate van de customer.
   */
  mandateFor?(providerPaymentId: string): Promise<ProviderMandate | null>;
  /** Status plus reden van mislukken en eventuele terugboeking (storno). */
  details?(providerPaymentId: string): Promise<ProviderDetails>;
}

export interface ProviderMandate {
  providerMandateId: string;
  method: 'sepa' | 'creditcard';
  accountHolder: string | null;
  /** Laatste vier tekens van het rekeningnummer. */
  accountLast4: string | null;
}

/**
 * Testbetaling: er gaat geen geld over. De "betaalpagina" is een pagina in onze
 * eigen web-app (/betalen/test/<id>) met de knoppen Betaald en Mislukt.
 * Staat in productie uit, tenzij QBICLE_NEPBETALING=aan (voor de gesloten bèta).
 *
 * Met een database (`db`) staat de status in de tabel test_betaling. Dan zien
 * cockpit, web-app en API dezelfde testbetalingen en raakt een herstart niets
 * kwijt. Zonder database (alleen losse unittests) blijft het in het werkgeheugen.
 */
export class NepBetaalprovider implements PaymentProvider {
  readonly name = 'nep' as const;
  readonly testmodus = true;
  private readonly status = new Map<string, ProviderStatus>();

  constructor(
    private readonly appOrigin: string,
    private readonly db?: Queryable,
  ) {}

  async createPayment(input: CreatePaymentInput): Promise<{ providerPaymentId: string; checkoutUrl: string }> {
    const providerPaymentId = 'nep_' + randomBytes(12).toString('base64url');
    if (this.db) {
      await this.db.query('INSERT INTO test_betaling (provider_payment_id, payment_id) VALUES ($1, $2)', [providerPaymentId, input.paymentId]);
    } else {
      this.status.set(providerPaymentId, 'open');
    }
    return { providerPaymentId, checkoutUrl: `${this.appOrigin}/betalen/test/${input.paymentId}` };
  }

  async getStatus(providerPaymentId: string): Promise<ProviderStatus> {
    if (this.db) {
      const r = await this.db.query<{ status: ProviderStatus }>('SELECT status FROM test_betaling WHERE provider_payment_id = $1', [providerPaymentId]);
      return r.rows[0]?.status ?? 'verlopen';
    }
    return this.status.get(providerPaymentId) ?? 'verlopen';
  }

  async mandateFor(providerPaymentId: string): Promise<ProviderMandate | null> {
    if ((await this.getStatus(providerPaymentId)) !== 'betaald') return null;
    return { providerMandateId: 'nep_mdt_' + providerPaymentId.slice(4, 16), method: 'sepa', accountHolder: 'Testrekening', accountLast4: '0000' };
  }

  /** Alleen voor de testbetaalpagina en tests: zet de uitkomst (eenmalig, vanuit open). */
  async settle(providerPaymentId: string, outcome: 'betaald' | 'mislukt' | 'geannuleerd'): Promise<void> {
    if (this.db) {
      await this.db.query(
        `UPDATE test_betaling SET status = $2, settled_at = now() WHERE provider_payment_id = $1 AND status = 'open'`,
        [providerPaymentId, outcome],
      );
      return;
    }
    if (this.status.get(providerPaymentId) !== 'open') return;
    this.status.set(providerPaymentId, outcome);
  }
}

export function isNepProvider(p: PaymentProvider): p is NepBetaalprovider {
  return p instanceof NepBetaalprovider;
}

/**
 * Kiest de provider uit de omgeving.
 * - QBICLE_MOLLIE=test + MOLLIE_API_KEY=test_... : Mollie in testmodus (geen echt geld).
 * - QBICLE_MOLLIE=live: staat nog uit (pas na jurist, pentest en een akkoord van Erik).
 * - anders QBICLE_BETAALPROVIDER=nep (standaard): de testbetaalpagina in onze eigen app.
 */
export function paymentProviderFromEnv(appOrigin: string, env = process.env, db?: Queryable): PaymentProvider {
  const mollie = mollieOptionsFromEnv(env);
  if (mollie) return new MollieProvider({ ...mollie, appOrigin, db });
  const choice = env.QBICLE_BETAALPROVIDER || 'nep';
  if (choice === 'mollie') {
    throw new Error('Mollie zet je aan met QBICLE_MOLLIE=test en je testsleutel in MOLLIE_API_KEY (zie docs/betalingen.md).');
  }
  if (choice !== 'nep') throw new Error(`Onbekende betaalprovider "${choice}"`);
  if (env.NODE_ENV === 'production' && env.QBICLE_NEPBETALING !== 'aan') {
    throw new Error('Testbetalingen staan in productie uit. Zet QBICLE_NEPBETALING=aan alleen voor de gesloten bèta.');
  }
  return new NepBetaalprovider(appOrigin, db);
}
