import { audit, SYSTEM_ACTOR } from './audit.ts';
import { syncPayment } from './billing.ts';
import type { Platform } from './context.ts';
import { one, withTransaction } from './db.ts';

/**
 * Webhook van de betaalprovider (Mollie stuurt alleen `id=tr_...`).
 *
 * Wij vertrouwen de melding nooit: we zoeken de betaling op in onze eigen tabel en halen de
 * actuele stand zelf op bij de provider (syncPayment). Zo kan iemand die het webhook-adres kent
 * niets "betaald" maken. Onbekende id's doen niets en kosten geen aanroep naar Mollie.
 *
 * Idempotent: Mollie stuurt soms dezelfde melding vaker; syncPayment verwerkt een betaling één
 * keer (één factuur), een terugboeking wordt ook één keer verwerkt (charged_back_at).
 */
export async function handlePaymentWebhook(p: Platform, providerPaymentId: string): Promise<'verwerkt' | 'onbekend'> {
  if (!/^tr_[A-Za-z0-9]{4,32}$/.test(providerPaymentId)) return 'onbekend';
  const r = await one<{ id: string }>(
    p.pool,
    'SELECT id FROM payment WHERE provider = $1 AND provider_payment_id = $2',
    [p.payments.name, providerPaymentId],
  );
  if (!r) return 'onbekend';
  const pay = await syncPayment(p, r.id, SYSTEM_ACTOR);
  if (pay.status === 'betaald' && p.payments.details) {
    const d = await p.payments.details(providerPaymentId);
    if (d.chargedBackCents > 0) await recordChargeback(p, r.id, d.chargedBackCents);
  }
  return 'verwerkt';
}

/**
 * Storno (terugboeking) na een geslaagde betaling. Het abonnement wordt achterstallig, de
 * partnercommissie over die factuur vervalt (commissie alleen over wat echt betaald is), en er
 * komt een notitie bij de klant in de cockpit zodat Qbicle een betaalverzoek kan sturen.
 */
export async function recordChargeback(p: Platform, paymentId: string, cents: number): Promise<boolean> {
  return withTransaction(p.pool, async (q) => {
    const pay = await one<{ organization_id: string; subscription_id: string | null; description: string }>(
      q,
      `UPDATE payment SET charged_back_at = now(), charged_back_cents = $2
        WHERE id = $1 AND status = 'betaald' AND charged_back_at IS NULL
        RETURNING organization_id, subscription_id, description`,
      [paymentId, cents],
    );
    if (!pay) return false;
    if (pay.subscription_id) {
      await q.query(`UPDATE subscription SET status = 'achterstallig' WHERE id = $1 AND status = 'actief'`, [pay.subscription_id]);
    }
    const vervallen = await q.query(
      `DELETE FROM partner_commissie c USING invoice i
        WHERE c.invoice_id = i.id AND i.payment_id = $1 AND c.uitbetaling_id IS NULL`,
      [paymentId],
    );
    const alUitbetaald = await one(
      q,
      `SELECT 1 FROM partner_commissie c JOIN invoice i ON i.id = c.invoice_id WHERE i.payment_id = $1`,
      [paymentId],
    );
    const euro = (cents / 100).toFixed(2).replace('.', ',');
    await q.query(`INSERT INTO org_note (organization_id, body, source) VALUES ($1, $2, 'systeem')`, [
      pay.organization_id,
      `Terugboeking (storno) van € ${euro} op betaling ${paymentId} (${pay.description}). Het abonnement staat op achterstallig. Stuur een betaalverzoek of neem contact op.` +
        (alUitbetaald ? ' Let op: de partnercommissie over deze factuur zit al in een uitbetaling; verreken dit met de partner.' : ''),
    ]);
    await audit(q, SYSTEM_ACTOR, {
      organizationId: pay.organization_id,
      action: 'betaling.teruggeboekt',
      subject: paymentId,
      detail: { centen: cents, commissieVervallen: vervallen.rowCount ?? 0 },
    });
    return true;
  });
}
