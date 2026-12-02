import { audit, SYSTEM_ACTOR } from './audit.ts';
import { findPlan, periodAmountCents, type BillingInterval, type Catalog } from './catalog.ts';
import type { Platform } from './context.ts';
import { many } from './db.ts';

/**
 * Herinneringsmail vóór het einde van een proef met machtiging (Erik, 1-12-2026).
 *
 * Een paar dagen voor de eerste incasso krijgt de eigenaar één mail met de datum, het bedrag en
 * een knop om op te zeggen. Zo wordt niemand verrast door een afschrijving; dat is wat de
 * consumentenregels voor proeven met automatische verlenging vragen, en voor zakelijke klanten
 * gewoon netjes. De mail gaat één keer per proef (subscription.trial_reminder_sent_at).
 */

export type ProefHerinneringPlatform = Pick<Platform, 'pool' | 'mailer' | 'config'> & { catalog: Pick<Catalog, 'plans' | 'proef'> };

function nlDatum(d: Date): string {
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
}

function euro(cents: number): string {
  return '€' + (cents / 100).toLocaleString('nl-NL', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
}

/** Tekst van de herinnering (los, zodat de test en het voorbeeld dezelfde zinnen gebruiken). */
export function proefHerinneringTekst(i: {
  organisatie: string;
  pakket: string;
  interval: BillingInterval;
  exclCents: number;
  proefTot: Date;
  abonnementUrl: string;
}): { subject: string; text: string } {
  const per = i.interval === 'jaar' ? 'per jaar' : 'per maand';
  const datum = nlDatum(i.proefTot);
  return {
    subject: `Je proef van ${i.pakket} loopt op ${datum} af`,
    text: [
      `Geen kosten als je opzegt vóór ${datum}.`,
      '',
      `Je proef van ${i.pakket} voor ${i.organisatie} loopt op ${datum} af. Wil je doorgaan, dan hoef je niets te doen: op ${datum} schrijven we ${euro(i.exclCents)} excl. btw ${per} af met de machtiging die je bij de start gaf.`,
      '',
      `Opzeggen of een ander pakket kiezen: ${i.abonnementUrl}`,
      '',
      'Zeg je op, dan houd je een gratis basisaccount voor één domein. Je overzicht en acties blijven staan.',
    ].join('\n'),
  };
}

/** Verstuurt de herinneringen die nu aan de beurt zijn. Geeft het aantal verstuurde mails. */
export async function verstuurProefHerinneringen(p: ProefHerinneringPlatform, now = new Date()): Promise<number> {
  const dagen = p.catalog.proef.herinneringDagenVoorEinde;
  const rows = await many<{
    id: string;
    organization_id: string;
    organisatie: string;
    plan: string;
    billing_interval: BillingInterval;
    monthly_price_cents: number;
    trial_ends_at: Date;
    emails: string[];
  }>(
    p.pool,
    `SELECT s.id, s.organization_id, o.name AS organisatie, s.plan, s.billing_interval, s.monthly_price_cents, s.trial_ends_at,
            array(SELECT u.email::text FROM membership m JOIN app_user u ON u.id = m.user_id
                   WHERE m.organization_id = o.id AND m.role = 'eigenaar' ORDER BY u.email) AS emails
       FROM subscription s JOIN organization o ON o.id = s.organization_id
      WHERE s.status = 'proef' AND s.trial_mandate AND s.trial_reminder_sent_at IS NULL
        AND s.trial_ends_at > $1 AND s.trial_ends_at <= $1::timestamptz + make_interval(days => $2)`,
    [now, dagen],
  );
  let n = 0;
  for (const r of rows) {
    // Eerst vastleggen, dan mailen: liever een gemiste mail (zichtbaar in het logboek) dan twee.
    const claim = await p.pool.query('UPDATE subscription SET trial_reminder_sent_at = now() WHERE id = $1 AND trial_reminder_sent_at IS NULL', [r.id]);
    if (!claim.rowCount) continue;
    const plan = findPlan(p.catalog as Catalog, r.plan);
    const monthly = plan ? plan.maandprijsCenten[r.billing_interval] : r.monthly_price_cents;
    const mail = proefHerinneringTekst({
      organisatie: r.organisatie,
      pakket: plan?.naam ?? r.plan,
      interval: r.billing_interval,
      exclCents: periodAmountCents(monthly, r.billing_interval),
      proefTot: r.trial_ends_at,
      abonnementUrl: `${p.config.appOrigin}/o/${r.organization_id}/abonnement`,
    });
    for (const to of r.emails) {
      await p.mailer.send({ to, ...mail, label: 'Abonnement', reden: 'Je ontvangt deze mail één keer, omdat je eigenaar bent van dit Qbicle-account.', tag: 'qbicle-proef' });
      n++;
    }
    await audit(p.pool, SYSTEM_ACTOR, { organizationId: r.organization_id, action: 'proef.herinnering_verstuurd', subject: r.id, detail: { ontvangers: r.emails.length } });
  }
  return n;
}
