import { describe, expect, it } from 'vitest';
import { brevoKoppen, leesAuthenticatie, leesBrevoWebhook, leesMime, type Koppen } from '../src/index.ts';

const k = (...ar: string[]): Koppen => new Map([['authentication-results', ar]]);

describe('afzendercontrole: alleen wat onze eigen mailserver vaststelde', () => {
  it('leest dkim=pass met header.d van onze eigen authserv-id', () => {
    expect(leesAuthenticatie(k('mx.qbicle.test; dkim=pass (2048-bit key) header.d=google.com header.s=20230601 header.b=abc; spf=pass smtp.mailfrom=google.com'), 'mx.qbicle.test')).toEqual([
      { resultaat: 'pass', domein: 'google.com' },
    ]);
  });

  it('header.i als er geen header.d is; meerdere handtekeningen', () => {
    expect(leesAuthenticatie(k('MX.Qbicle.Test 1; dkim=pass header.i=@Microsoft.com; dkim=fail header.d=x.nl'), 'mx.qbicle.test')).toEqual([
      { resultaat: 'pass', domein: 'microsoft.com' },
      { resultaat: 'fail', domein: 'x.nl' },
    ]);
  });

  it('alleen de bovenste regel van onze server telt: een meegestuurde regel staat lager', () => {
    expect(leesAuthenticatie(k('mx.qbicle.test; dkim=none', 'mx.qbicle.test; dkim=pass header.d=google.com'), 'mx.qbicle.test')).toEqual([]);
  });

  it('een andere authserv-id, geen id ingesteld of geen kopregels: niets', () => {
    expect(leesAuthenticatie(k('mx.aanvaller.nl; dkim=pass header.d=google.com'), 'mx.qbicle.test')).toEqual([]);
    expect(leesAuthenticatie(k('mx.qbicle.test; dkim=pass header.d=google.com'), '')).toEqual([]);
    expect(leesAuthenticatie(undefined, 'mx.qbicle.test')).toEqual([]);
  });

  it('commentaar kan de authserv-id of het resultaat niet vervalsen', () => {
    expect(leesAuthenticatie(k('(mx.qbicle.test) mx.aanvaller.nl; dkim=pass header.d=google.com'), 'mx.qbicle.test')).toEqual([]);
    expect(leesAuthenticatie(k('mx.qbicle.test; dkim=fail (dkim=pass header.d=google.com) header.d=x.nl'), 'mx.qbicle.test')).toEqual([{ resultaat: 'fail', domein: 'x.nl' }]);
  });

  it('kopregels komen mee uit ruwe MIME en uit de Brevo-webhook, in volgorde', () => {
    const raw = Buffer.from('Authentication-Results: mx.qbicle.test; dkim=pass header.d=google.com\r\nAuthentication-Results: mx.qbicle.test; dkim=fail\r\nFrom: a@google.com\r\nMessage-ID: <x@y>\r\n\r\nhoi');
    expect(leesAuthenticatie(leesMime(raw).koppen, 'mx.qbicle.test')).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    const [b] = leesBrevoWebhook({
      items: [{ MessageId: '<m@g>', From: { Address: 'noreply-dmarc-support@google.com' }, Headers: { 'Authentication-Results': ['mx.qbicle.test; dkim=pass header.d=google.com', 'mx.qbicle.test; dkim=fail'], Subject: 'x' } }],
    });
    expect(leesAuthenticatie(b!.koppen, 'mx.qbicle.test')).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
  });

  it('rare Brevo-kopregels geven geen fout', () => {
    expect(brevoKoppen(null).size).toBe(0);
    expect(brevoKoppen(['a'] as unknown as Record<string, string>).size).toBe(0);
    expect(brevoKoppen({ A: 5 as unknown as string, B: 'x' })).toEqual(new Map([['b', ['x']]]));
  });
});
