/**
 * Mollie-testsleutel uitproberen, los van de rest van Qbicle (geen database nodig).
 * Starten via: bash scripts/mollie-test.sh [eenmalig|machtiging|status tr_...]
 *
 * - eenmalig    : testbetaling van € 1,21 (€ 1,00 + 21% btw). Je krijgt een link naar de
 *                 Mollie-testpagina; kies daar "Paid" of "Failed" en zie de status hier veranderen.
 * - machtiging  : zoals Qbicle het doet: testklant, eerste betaling (iDEAL of kaart) die een
 *                 machtiging opzet, daarna een incasso op die machtiging. Zo zie je de hele keten.
 * - status <id> : status van een bestaande testbetaling.
 *
 * De sleutel komt uit .env (MOLLIE_API_KEY) en wordt nooit getoond. Alleen test_-sleutels.
 */
import { centsToValue, mapFailure } from './mollie.ts';

const BASE = 'https://api.mollie.com/v2';
const key = (process.env.MOLLIE_API_KEY ?? '').trim();

function stop(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (!key) stop('MOLLIE_API_KEY is leeg. Zet je testsleutel in .env (stap 1 in docs/betalingen.md) en probeer opnieuw.');
if (!key.startsWith('test_')) stop('MOLLIE_API_KEY is geen testsleutel (moet met test_ beginnen). Dit script werkt alleen in testmodus.');

async function mollie<T>(method: 'GET' | 'POST', path: string, body?: unknown, idem?: string): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(idem ? { 'Idempotency-Key': idem } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => stop('Mollie is niet bereikbaar. Heb je internet? Probeer het zo nog eens.'));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401) stop('Mollie weigert de sleutel. Kopieer de testsleutel opnieuw uit het Mollie-dashboard (Ontwikkelaars > API-sleutels) naar .env.');
    stop(`Mollie gaf een fout (${res.status}): ${String(data.title ?? '')} ${String(data.detail ?? '')}`.trim());
  }
  return data as T;
}

type Pay = { id: string; status: string; mandateId?: string; customerId?: string; details?: { bankReasonCode?: string } | null; _links?: { checkout?: { href: string } } };

const NL: Record<string, string> = {
  open: 'open (wacht op de klant)',
  pending: 'in behandeling (bank verwerkt de incasso)',
  authorized: 'geautoriseerd',
  paid: 'BETAALD',
  failed: 'MISLUKT',
  expired: 'verlopen',
  canceled: 'geannuleerd',
};

async function wachtOpUitkomst(id: string, maxSec = 600): Promise<Pay> {
  let last = '';
  const until = Date.now() + maxSec * 1000;
  for (;;) {
    const p = await mollie<Pay>('GET', `/payments/${encodeURIComponent(id)}`);
    if (p.status !== last) {
      console.log(`  Status: ${NL[p.status] ?? p.status}${p.status === 'failed' ? ` (reden: ${mapFailure(p)})` : ''}`);
      last = p.status;
    }
    if (['paid', 'failed', 'expired', 'canceled'].includes(p.status) || Date.now() > until) return p;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

async function eenmalig(): Promise<void> {
  const ref = `qbicle-test-${Date.now()}`;
  const p = await mollie<Pay>(
    'POST',
    '/payments',
    {
      amount: { currency: 'EUR', value: centsToValue(121) },
      description: 'Qbicle testbetaling (€ 1,00 + 21% btw)',
      redirectUrl: 'https://www.qbicle.nl/',
      method: ['ideal', 'creditcard'],
      metadata: { test: ref },
    },
    ref,
  );
  console.log(`\nTestbetaling aangemaakt: ${p.id}`);
  console.log(`Open deze link en kies op de Mollie-testpagina "Paid" of "Failed":\n\n  ${p._links?.checkout?.href}\n`);
  console.log('Ik kijk elke 3 seconden naar de status (stoppen: Ctrl+C).');
  const done = await wachtOpUitkomst(p.id);
  console.log(done.status === 'paid' ? '\nGelukt: de testsleutel werkt.' : '\nKlaar. Probeer het nog eens en kies dan "Paid".');
}

async function machtiging(): Promise<void> {
  const ref = `qbicle-test-${Date.now()}`;
  const c = await mollie<{ id: string }>('POST', '/customers', { name: 'Qbicle testklant', metadata: { test: ref } }, `${ref}-klant`);
  console.log(`\n1. Testklant aangemaakt bij Mollie: ${c.id}`);
  const first = await mollie<Pay>(
    'POST',
    '/payments',
    {
      amount: { currency: 'EUR', value: centsToValue(7139) },
      description: 'Qbicle MKB, eerste maand (test)',
      redirectUrl: 'https://www.qbicle.nl/',
      method: ['ideal', 'creditcard'],
      sequenceType: 'first',
      customerId: c.id,
      metadata: { test: ref },
    },
    `${ref}-eerste`,
  );
  console.log(`2. Eerste betaling (€ 71,39 = € 59,00 + 21% btw): ${first.id}`);
  console.log(`   Open deze link, kies iDEAL of kaart en dan "Paid":\n\n   ${first._links?.checkout?.href}\n`);
  const paid = await wachtOpUitkomst(first.id);
  if (paid.status !== 'paid' || !paid.mandateId) stop('\nGeen machtiging: de eerste betaling is niet betaald. Probeer opnieuw en kies "Paid".');
  const m = await mollie<{ id: string; status: string; method: string }>('GET', `/customers/${c.id}/mandates/${paid.mandateId}`);
  console.log(`3. Machtiging: ${m.id} (${m.method === 'directdebit' ? 'SEPA-incasso' : 'kaart'}, status ${m.status})`);
  const rec = await mollie<Pay>(
    'POST',
    '/payments',
    {
      amount: { currency: 'EUR', value: centsToValue(7139) },
      description: 'Qbicle MKB, volgende maand (test-incasso)',
      sequenceType: 'recurring',
      customerId: c.id,
      mandateId: m.id,
      metadata: { test: ref },
    },
    `${ref}-incasso`,
  );
  console.log(`4. Incasso op de machtiging aangemaakt: ${rec.id}`);
  console.log('   In testmodus zet Mollie een incasso meestal binnen een paar minuten op betaald.');
  await wachtOpUitkomst(rec.id, 300);
  console.log('\nKlaar. Zo werkt de maandelijkse incasso in Qbicle ook.');
}

async function status(id: string | undefined): Promise<void> {
  if (!id || !/^tr_[A-Za-z0-9]+$/.test(id)) stop('Geef een betaling-id op, bijvoorbeeld: bash scripts/mollie-test.sh status tr_abc123');
  const p = await mollie<Pay>('GET', `/payments/${id}`);
  console.log(`${p.id}: ${NL[p.status] ?? p.status}${p.status === 'failed' ? ` (reden: ${mapFailure(p)})` : ''}`);
}

const [cmd, arg] = process.argv.slice(2);
const run = cmd === 'machtiging' ? machtiging() : cmd === 'status' ? status(arg) : eenmalig();
run.catch((e: unknown) => stop(`Er ging iets mis: ${e instanceof Error ? e.message : String(e)}`));
