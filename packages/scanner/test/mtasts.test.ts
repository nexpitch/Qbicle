import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dkimCheck, dkimSleutelBits, normaliseerSelector } from '../src/checks/dkim.ts';
import { mtaStsCheck, mtaStsVoorstel, mxNietInBeleid, mxPastBijPatroon, parseMtaStsPolicy } from '../src/checks/mtasts.ts';
import { scanDomain } from '../src/scan.ts';
import { fakeNet, goodTls, healthyConfig } from './fake-net.ts';
import { ctxFor, keysOf, NOW } from './helpers.ts';

const D = 'voorbeeld.nl';
const MX = 'voorbeeld-nl.mail.protection.outlook.com';
const URL = `https://mta-sts.${D}/.well-known/mta-sts.txt`;

function cfgMet(aanpassen: (c: ReturnType<typeof healthyConfig>) => void) {
  const c = healthyConfig(D);
  aanpassen(c);
  return fakeNet(c);
}

describe('MTA-STS beleid lezen', () => {
  it('leest een geldig beleid', () => {
    const p = parseMtaStsPolicy('version: STSv1\r\nmode: enforce\r\nmx: mail.voorbeeld.nl\r\nmx: *.backup.nl\r\nmax_age: 604800\r\n');
    expect(p).toMatchObject({ version: 'STSv1', mode: 'enforce', mx: ['mail.voorbeeld.nl', '*.backup.nl'], maxAge: 604800, fouten: [] });
  });

  it('noemt elke fout in gewone taal', () => {
    const p = parseMtaStsPolicy('version: STSv2\nmode: strikt\n');
    expect(p.fouten).toHaveLength(4);
    expect(p.fouten.join(' ')).toMatch(/version.*strikt.*max_age.*mx/s);
  });

  it('wildcard past op precies één label', () => {
    expect(mxPastBijPatroon('a.mail.nl', '*.mail.nl')).toBe(true);
    expect(mxPastBijPatroon('a.b.mail.nl', '*.mail.nl')).toBe(false);
    expect(mxPastBijPatroon('mail.nl', '*.mail.nl')).toBe(false);
    expect(mxPastBijPatroon('MX.Voorbeeld.nl.', 'mx.voorbeeld.nl')).toBe(true);
    expect(mxNietInBeleid(['a.mail.nl', 'b.ander.nl'], ['*.mail.nl'])).toEqual(['b.ander.nl']);
  });

  it('voorstel komt uit de echte MX-records, eerst testing', () => {
    const v = mtaStsVoorstel(D, ['alt1.aspmx.l.google.com.', 'aspmx.l.google.com'], NOW, 'mailto:info@voorbeeld.nl');
    expect(v.beleidTesting).toBe('version: STSv1\nmode: testing\nmx: alt1.aspmx.l.google.com\nmx: aspmx.l.google.com\nmax_age: 604800\n');
    expect(v.beleidEnforce).toContain('mode: enforce');
    expect(v.stsRegel).toEqual({ naam: `_mta-sts.${D}`, waarde: 'v=STSv1; id=2026112601' });
    expect(v.tlsRptRegel.waarde).toBe('v=TLSRPTv1; rua=mailto:info@voorbeeld.nl');
  });
});

describe('MTA-STS check', () => {
  it('in orde: afdwingen en alle mailservers in het beleid', async () => {
    const r = await keysOf(mtaStsCheck, ctxFor(cfgMet(() => {})));
    expect(r).toMatchObject({ outcome: 'ok', keys: [] });
  });

  it('mailserver ontbreekt terwijl het beleid afdwingt: zware bevinding', async () => {
    const net = cfgMet((c) => {
      c.http![URL] = { status: 200, body: 'version: STSv1\nmode: enforce\nmx: oud.mailserver.nl\nmax_age: 604800\n' };
    });
    const r = await keysOf(mtaStsCheck, ctxFor(net));
    expect(r.keys).toEqual(['mtasts.mx_mismatch']);
    expect(r.out.findings![0]!.detail).toContain(MX);
    expect(r.out.evidence?.mxNietInBeleid).toEqual([MX]);
  });

  it('zelfde fout op testing is licht', async () => {
    const net = cfgMet((c) => {
      c.http![URL] = { status: 200, body: 'version: STSv1\nmode: testing\nmx: oud.mailserver.nl\nmax_age: 604800\n' };
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).keys).toEqual(['mtasts.mx_mismatch_testing']);
  });

  it('testing zonder fouten: volgende stap is afdwingen', async () => {
    const net = cfgMet((c) => {
      c.http![URL] = { status: 200, body: `version: STSv1\nmode: testing\nmx: ${MX}\nmax_age: 604800\n` };
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).keys).toEqual(['mtasts.testing']);
  });

  it('ontbreekt terwijl DMARC al streng staat: volgende stap', async () => {
    const net = cfgMet((c) => {
      delete c.txt![`_mta-sts.${D}`];
    });
    const r = await keysOf(mtaStsCheck, ctxFor(net));
    expect(r.keys).toEqual(['mtasts.missing']);
    expect((r.out.evidence?.voorstel as { beleidTesting: string }).beleidTesting).toContain(`mx: ${MX}`);
    expect(net.requests).toEqual([]);
  });

  it('ontbreekt terwijl DMARC nog niet streng staat: nog niet aan de orde', async () => {
    const net = cfgMet((c) => {
      delete c.txt![`_mta-sts.${D}`];
      c.txt![`_dmarc.${D}`] = ['v=DMARC1; p=none'];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).outcome).toBe('not_applicable');
  });

  it('domein zonder mail: niet van toepassing', async () => {
    const net = cfgMet((c) => {
      c.mx = {};
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).outcome).toBe('not_applicable');
  });

  it('webadres bestaat niet: beleid onleesbaar, zonder verbinding', async () => {
    const net = cfgMet((c) => {
      c.addresses![`mta-sts.${D}`] = [];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).keys).toEqual(['mtasts.policy_unreachable']);
    expect(net.requests).toEqual([]);
  });

  it('intern adres wordt nooit benaderd', async () => {
    const net = cfgMet((c) => {
      c.addresses![`mta-sts.${D}`] = ['10.0.0.8'];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).keys).toEqual(['mtasts.policy_unreachable']);
    expect(net.requests).toEqual([]);
  });

  it('ongeldig certificaat of doorsturen: verzenders negeren het beleid', async () => {
    const cert = cfgMet((c) => {
      c.tls![`mta-sts.${D}`] = { ...goodTls(`mta-sts.${D}`), authorized: false, authorizationError: 'CERT_HAS_EXPIRED' };
    });
    expect((await keysOf(mtaStsCheck, ctxFor(cert))).keys).toEqual(['mtasts.policy_unreachable']);
    const redirect = cfgMet((c) => {
      c.http![URL] = { status: 301, headers: { location: 'https://elders.nl/' } };
    });
    expect((await keysOf(mtaStsCheck, ctxFor(redirect))).keys).toEqual(['mtasts.policy_unreachable']);
  });

  it('storing bij ons: niet gecontroleerd, nooit in orde', async () => {
    const net = cfgMet((c) => {
      c.tls![`mta-sts.${D}`] = Object.assign(new Error('time-out'), { code: 'ETIMEDOUT' });
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).outcome).toBe('unknown');
    const dns = cfgMet((c) => {
      c.txt![`_mta-sts.${D}`] = new Error('SERVFAIL');
    });
    expect((await keysOf(mtaStsCheck, ctxFor(dns))).outcome).toBe('unknown');
  });

  it('twee MTA-STS-regels of geen id: ongeldig', async () => {
    const twee = cfgMet((c) => {
      c.txt![`_mta-sts.${D}`] = ['v=STSv1; id=1', 'v=STSv1; id=2'];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(twee))).keys).toEqual(['mtasts.policy_invalid']);
    const zonderId = cfgMet((c) => {
      c.txt![`_mta-sts.${D}`] = ['v=STSv1;'];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(zonderId))).keys).toEqual(['mtasts.policy_invalid']);
  });

  it('MTA-STS zonder TLS-rapportage: je hoort niets als het misgaat', async () => {
    const net = cfgMet((c) => {
      delete c.txt![`_smtp._tls.${D}`];
    });
    expect((await keysOf(mtaStsCheck, ctxFor(net))).keys).toEqual(['tlsrpt.missing']);
  });

  it('niveau 0 slaat de check over (hij haalt een bestand op)', async () => {
    const r = await scanDomain(D, { net: fakeNet(healthyConfig(D)), now: NOW, maxLevel: 0 });
    expect(r.checks.some((c) => c.checkKey === 'mail.mtasts')).toBe(false);
  });
});

describe('DKIM: eigen namen en sterkte', () => {
  it('normaliseert wat een klant invult', () => {
    expect(normaliseerSelector(' S1 ')).toBe('s1');
    expect(normaliseerSelector('s=mx2023;')).toBe('mx2023');
    expect(normaliseerSelector('k3._domainkey.voorbeeld.nl')).toBe('k3');
    expect(normaliseerSelector('sel.sub')).toBe('sel.sub');
    expect(normaliseerSelector('kapot selector')).toBeNull();
    expect(normaliseerSelector('')).toBeNull();
  });

  it('vindt een sleutel onder een naam uit de rapporten of van de klant', async () => {
    const net = cfgMet((c) => {
      delete c.txt![`selector1._domainkey.${D}`];
      c.txt![`qbx2026._domainkey.${D}`] = ['v=DKIM1; k=rsa; p=MIIBIjANBgkq'];
    });
    const zonder = await keysOf(dkimCheck, ctxFor(net));
    expect(zonder.outcome).toBe('unknown');
    expect(zonder.out.message).toContain('Vul hem in');

    const ctx = { ...ctxFor(net), dkimExtra: async () => [{ selector: 'qbx2026', bron: 'opgegeven' as const }] };
    const met = await keysOf(dkimCheck, ctx);
    expect(met.outcome).toBe('ok');
    expect(met.out.message).toContain('qbx2026 (door jullie opgegeven)');
  });

  it('opgegeven naam zonder sleutel: zeg dat we hem geprobeerd hebben', async () => {
    const net = cfgMet((c) => {
      delete c.txt![`selector1._domainkey.${D}`];
    });
    const ctx = { ...ctxFor(net), dkimExtra: async () => [{ selector: 'verkeerd', bron: 'opgegeven' as const }] };
    const r = await keysOf(dkimCheck, ctx);
    expect(r.outcome).toBe('unknown');
    expect(r.out.message).toContain('verkeerd');
  });

  it('meet de sterkte van de sleutel en meldt een te korte', async () => {
    const spki = (bits: number) =>
      generateKeyPairSync('rsa', { modulusLength: bits }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    const kort = spki(512);
    expect(dkimSleutelBits(`v=DKIM1; k=rsa; p=${kort}`)).toBe(512);
    expect(dkimSleutelBits(`v=DKIM1; k=rsa; p=${spki(2048)}`)).toBe(2048);
    expect(dkimSleutelBits('v=DKIM1; k=ed25519; p=abc')).toBeNull();
    expect(dkimSleutelBits('v=DKIM1; p=MIIBIjANBgkq')).toBeNull();

    const net = cfgMet((c) => {
      c.txt![`selector1._domainkey.${D}`] = [`v=DKIM1; k=rsa; p=${kort}`];
    });
    const r = await keysOf(dkimCheck, ctxFor(net));
    expect(r.keys).toEqual(['dkim.weak_key']);
    expect(r.out.findings![0]!.detail).toContain('512 bits');
  });

  it('scanDomain geeft de extra namen door aan de checks', async () => {
    const c = healthyConfig(D);
    delete c.txt![`selector1._domainkey.${D}`];
    c.txt![`uitrapport._domainkey.${D}`] = ['v=DKIM1; k=rsa; p=MIIBIjANBgkq'];
    const r = await scanDomain(D, { net: fakeNet(c), now: NOW, maxLevel: 0, dkimSelectors: async () => [{ selector: 'uitrapport', bron: 'rapport' }] });
    const dkim = r.checks.find((x) => x.checkKey === 'mail.dkim')!;
    expect(dkim.outcome).toBe('ok');
    expect((dkim.evidence.extra as { selector: string; gevonden: boolean }[])[0]).toMatchObject({ selector: 'uitrapport', gevonden: true });
  });
});
