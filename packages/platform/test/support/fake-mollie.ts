/**
 * Nagemaakte Mollie-API voor tests: genoeg van /v2/payments, /v2/customers en mandates om de
 * koppeling na te spelen zonder netwerk en zonder sleutel. Houdt idempotentiesleutels bij zoals
 * Mollie dat doet (zelfde sleutel = zelfde antwoord).
 */
export interface FakePayment {
  id: string;
  status: 'open' | 'pending' | 'paid' | 'failed' | 'expired' | 'canceled';
  amount: { currency: string; value: string };
  description: string;
  sequenceType: string;
  customerId?: string;
  mandateId?: string;
  webhookUrl?: string;
  redirectUrl?: string;
  method?: unknown;
  metadata?: { paymentId?: string };
  amountChargedBack?: { currency: string; value: string };
  details?: { bankReasonCode?: string };
}

export class FakeMollie {
  payments = new Map<string, FakePayment>();
  customers = new Map<string, { id: string; name: string }>();
  mandates = new Map<string, { id: string; customerId: string; status: string; method: string; details: Record<string, string> }>();
  calls: { method: string; path: string; body: Record<string, unknown> | null; headers: Record<string, string> }[] = [];
  private idem = new Map<string, unknown>();
  private n = 0;
  /** Volgende POST /payments faalt met deze HTTP-status (eenmalig). */
  failNext: number | null = null;

  readonly fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const path = u.pathname.replace(/^\/v2/, '');
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    this.calls.push({ method, path, body, headers });
    const key = headers['Idempotency-Key'];
    if (method === 'POST' && key && this.idem.has(`${path}:${key}`)) return json(201, this.idem.get(`${path}:${key}`));
    if (method === 'POST' && this.failNext) {
      const s = this.failNext;
      this.failNext = null;
      return json(s, { status: s, title: 'Fout', detail: 'Nagemaakte fout' });
    }
    let res: unknown;
    if (method === 'POST' && path === '/customers') {
      const c = { id: `cst_test${++this.n}aaaa`, name: String(body!.name) };
      this.customers.set(c.id, c);
      res = c;
    } else if (method === 'POST' && path === '/payments') {
      if (body!.sequenceType === 'recurring') {
        const m = this.mandates.get(String(body!.mandateId));
        if (!m || m.status !== 'valid') return json(422, { status: 422, title: 'Unprocessable Entity', detail: 'Mandate invalid', field: 'mandateId' });
      }
      const p: FakePayment = {
        id: `tr_test${++this.n}bbbb`,
        status: body!.sequenceType === 'recurring' ? 'pending' : 'open',
        amount: body!.amount as FakePayment['amount'],
        description: String(body!.description),
        sequenceType: String(body!.sequenceType ?? 'oneoff'),
        customerId: body!.customerId as string | undefined,
        mandateId: body!.mandateId as string | undefined,
        webhookUrl: body!.webhookUrl as string | undefined,
        redirectUrl: body!.redirectUrl as string | undefined,
        method: body!.method,
        metadata: body!.metadata as FakePayment['metadata'],
      };
      this.payments.set(p.id, p);
      res = this.view(p);
    } else if (method === 'GET' && path.startsWith('/payments/')) {
      const p = this.payments.get(path.split('/')[2]!);
      if (!p) return json(404, { status: 404, title: 'Not Found', detail: 'No payment exists with token' });
      res = this.view(p);
    } else if (method === 'GET' && /^\/customers\/[^/]+\/mandates\/[^/]+$/.test(path)) {
      const m = this.mandates.get(path.split('/')[4]!);
      if (!m) return json(404, { status: 404, title: 'Not Found' });
      res = m;
    } else {
      return json(404, { status: 404, title: 'Not Found' });
    }
    if (method === 'POST' && key) this.idem.set(`${path}:${key}`, res);
    return json(201, res);
  }) as unknown as typeof fetch;

  /** Zoals de testpagina van Mollie: kies de uitkomst. Bij 'first' + paid ontstaat een machtiging. */
  settle(id: string, status: FakePayment['status'], opts: { method?: 'directdebit' | 'creditcard'; bankReasonCode?: string } = {}): void {
    const p = this.payments.get(id)!;
    p.status = status;
    if (opts.bankReasonCode) p.details = { bankReasonCode: opts.bankReasonCode };
    if (status === 'paid' && p.sequenceType === 'first' && p.customerId) {
      const m = {
        id: `mdt_test${++this.n}cccc`,
        customerId: p.customerId,
        status: 'valid',
        method: opts.method ?? 'directdebit',
        details: (opts.method === 'creditcard' ? { cardHolder: 'T. Tester', cardNumber: '6787' } : { consumerName: 'Drukkerij Eva', consumerAccount: 'NL55INGB0000000000' }) as Record<string, string>,
      };
      this.mandates.set(m.id, m);
      p.mandateId = m.id;
    }
  }

  chargeback(id: string, value: string): void {
    this.payments.get(id)!.amountChargedBack = { currency: 'EUR', value };
  }

  lastPayment(): FakePayment {
    return [...this.payments.values()].at(-1)!;
  }

  private view(p: FakePayment) {
    return { ...p, resource: 'payment', _links: p.sequenceType === 'recurring' ? {} : { checkout: { href: `https://www.mollie.com/checkout/test-mode?id=${p.id}` } } };
  }
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/hal+json' } });
}
