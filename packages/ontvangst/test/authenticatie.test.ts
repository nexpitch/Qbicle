import { describe, expect, it } from 'vitest';
import { brevoKoppen, dubbeleKopsleutels, leesAuthenticatie, leesAuthenticatieRegel, leesBrevoWebhook, leesMime, type Koppen } from '../src/index.ts';

const k = (...ar: string[]): Koppen => new Map([['authentication-results', ar]]);
/** Alleen de regel (tokenizer); de koppeling aan DKIM-Signature heeft eigen tests onderaan. */
const lees = (koppen: Koppen | undefined, id: string) => leesAuthenticatieRegel(koppen, id).map(({ resultaat, domein }) => ({ resultaat, domein }));
const ID = 'mx.qbicle.test';

describe('afzendercontrole: alleen wat onze eigen mailserver vaststelde', () => {
  it('leest dkim=pass met header.d van onze eigen authserv-id', () => {
    expect(lees(k(`${ID}; dkim=pass (2048-bit key) header.d=google.com header.s=20230601 header.b=abc+/=; spf=pass smtp.mailfrom=google.com`), ID)).toEqual([
      { resultaat: 'pass', domein: 'google.com' },
    ]);
  });

  it('header.i als er geen header.d is; meerdere handtekeningen; versienummer na de id', () => {
    expect(lees(k('MX.Qbicle.Test 1; dkim=pass header.i=@Microsoft.com; dkim=fail header.d=x.nl'), ID)).toEqual([
      { resultaat: 'pass', domein: 'microsoft.com' },
      { resultaat: 'fail', domein: 'x.nl' },
    ]);
  });

  it('twee regels met onze id (een meegestuurde erbij): niets vertrouwen, welke volgorde ook', () => {
    expect(lees(k(`${ID}; dkim=none`, `${ID}; dkim=pass header.d=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; dkim=pass header.d=google.com`, `${ID}; dkim=fail header.d=google.com`), ID)).toEqual([]);
  });

  it('een andere authserv-id, geen id ingesteld of geen kopregels: niets', () => {
    expect(lees(k('mx.aanvaller.nl; dkim=pass header.d=google.com'), ID)).toEqual([]);
    expect(lees(k(`${ID}; dkim=pass header.d=google.com`), '')).toEqual([]);
    expect(lees(undefined, ID)).toEqual([]);
  });

  it('commentaar kan de authserv-id of het resultaat niet vervalsen', () => {
    expect(lees(k(`(${ID}) mx.aanvaller.nl; dkim=pass header.d=google.com`), ID)).toEqual([]);
    // Een "dkim=" in commentaar telt als extra (niet gelezen) uitslag: niets vertrouwen.
    expect(lees(k(`${ID}; dkim=fail (dkim=pass header.d=google.com) header.d=x.nl`), ID)).toEqual([]);
    expect(lees(k(`${ID}; dkim=fail (2048-bit key) header.d=x.nl`), ID)).toEqual([{ resultaat: 'fail', domein: 'x.nl' }]);
  });

  it('puntkomma, haakje of aanhalingsteken in een waarde van de afzender splitst niets', () => {
    // Tussen aanhalingstekens: één waarde, geen nieuw resultaat. Zo'n HELO-naam of envelopadres
    // heeft tekens die daar niet horen, dus de hele regel telt niet.
    expect(lees(k(`${ID}; spf=pass smtp.mailfrom="x;dkim=pass header.d=google.com"@a.nl; dkim=fail header.d=a.nl`), ID)).toEqual([]);
    expect(lees(k(`${ID}; spf=pass smtp.helo="a (b"; dkim=fail header.d=a.nl`), ID)).toEqual([]);
    expect(lees(k(`${ID}; spf=pass smtp.helo="mail.a.nl"; dkim=fail header.d=a.nl`), ID)).toEqual([{ resultaat: 'fail', domein: 'a.nl' }]);
    // Onevenwichtig: de hele regel telt niet (ook een echte fail niet weggeknipt tot pass).
    expect(lees(k(`${ID}; spf=pass smtp.helo=a(b; dkim=pass header.d=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; spf=pass smtp.mailfrom="x; dkim=pass header.d=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; spf=pass smtp.helo=a) dkim=pass header.d=google.com`), ID)).toEqual([]);
    // Een deel dat geen "methode=resultaat eigenschap=waarde" is: niets vertrouwen.
    expect(lees(k(`${ID}; spf=pass smtp.helo=een rare tekst; dkim=pass header.d=google.com`), ID)).toEqual([]);
  });

  it('een onleesbare echte regel valt niet weg: dan wint een meegestuurde regel niet', () => {
    // Echte regel onleesbaar gemaakt (losse quote of haakje in een waarde van de afzender) plus een nagemaakte.
    expect(lees(k(`${ID}; spf=pass smtp.helo="x; dkim=fail header.d=x.nl`, `${ID}; dkim=pass header.d=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; spf=pass smtp.helo=a(b; dkim=fail`, `${ID}; dkim=pass header.d=google.com`), ID)).toEqual([]);
    // Een regel die onze id elders noemt, telt ook mee.
    expect(lees(k(`mx.ander.nl; spf=pass smtp.helo=${ID}`, `${ID}; dkim=pass header.d=google.com`), ID)).toEqual([]);
  });

  it('aan elkaar geplakte kopregels: een tweede regel zonder onze id telt niet als extra resultaat', () => {
    const echt = `${ID}; dkim=fail header.d=aanvaller.nl`;
    const nep = 'x=y; dkim=pass header.d=google.com';
    for (const lijm of ['\n', '\r\n', ', ']) expect(lees(k(`${echt}${lijm}${nep}`), ID)).toEqual([]);
    // Gewoon vouwen (CRLF + spatie) van één regel blijft werken.
    expect(lees(k(`${ID};\r\n\tdkim=pass header.d=google.com`), ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    // Onze id twee keer in één regel: niets.
    expect(lees(k(`${ID}; dkim=pass header.d=google.com reason=${ID}`), ID)).toEqual([]);
  });

  it('te veel of te lange Brevo-kopregels: afgekapt, en dan niets vertrouwen', () => {
    const echt = `${ID}; dkim=pass header.d=google.com`;
    const veel = brevoKoppen({ 'Authentication-Results': [...Array.from({ length: 60 }, () => 'mx.x.nl; dkim=none'), echt] });
    expect(lees(veel, ID)).toEqual([]);
    const lang = brevoKoppen({ 'Authentication-Results': [echt], Received: 'x'.repeat(20_000) });
    expect(lees(lang, ID)).toEqual([]);
    expect(lees(brevoKoppen({ 'Authentication-Results': echt }), ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
  });

  it('kopregels komen mee uit ruwe MIME en uit de Brevo-webhook', () => {
    const raw = Buffer.from(`Authentication-Results: ${ID}; dkim=pass header.d=google.com\r\nFrom: a@google.com\r\nMessage-ID: <x@y>\r\n\r\nhoi`);
    expect(lees(leesMime(raw).koppen, ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    const [b] = leesBrevoWebhook({
      items: [{ MessageId: '<m@g>', From: { Address: 'noreply-dmarc-support@google.com' }, Headers: { 'Authentication-Results': `${ID}; dkim=pass header.d=google.com`, Subject: 'x' } }],
    });
    expect(lees(b!.koppen, ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    // Dezelfde kopregel onder twee schrijfwijzen telt als twee: dan niets.
    const [c] = leesBrevoWebhook({
      items: [{ MessageId: '<m@g>', Headers: { 'Authentication-Results': `${ID}; dkim=fail`, 'authentication-results': `${ID}; dkim=pass header.d=google.com` } }],
    });
    expect(lees(c!.koppen, ID)).toEqual([]);
  });

  it('een kopregelwaarde die geen tekst is: afgekapt, niets vertrouwen', () => {
    expect(lees(brevoKoppen({ 'Authentication-Results': [{ x: 1 } as unknown as string, `${ID}; dkim=pass header.d=google.com`] }), ID)).toEqual([]);
  });

  it('dubbele sleutel in het ruwe webhook-lichaam (JSON.parse houdt de laatste): niets vertrouwen', () => {
    const ruw = `{"items":[{"MessageId":"<m@g>","Headers":{"Authentication-Results":"${ID}; dkim=fail","Authentication-Results":"${ID}; dkim=pass header.d=google.com"}}]}`;
    const [b] = leesBrevoWebhook(JSON.parse(ruw), { ruw });
    expect(lees(b!.koppen, ID)).toEqual([]);
    // Escape in de sleutel: zelfde sleutel na uitlezen, dus ook dubbel.
    const escape = `{"items":[{"MessageId":"<m@g>","Headers":{"Authentication-Results":"${ID}; dkim=fail","Authentication\\u002dResults":"${ID}; dkim=pass header.d=google.com"}}]}`;
    const [e] = leesBrevoWebhook(JSON.parse(escape), { ruw: escape });
    expect(lees(e!.koppen, ID)).toEqual([]);
    // Dubbele From (of elke andere kopregel) telt ook.
    const from = `{"items":[{"MessageId":"<m@g>","Headers":{"From":"noreply-dmarc-support@google.com","From":"iemand@google.com","Authentication-Results":"${ID}; dkim=pass header.d=google.com"}}]}`;
    const [f] = leesBrevoWebhook(JSON.parse(from), { ruw: from });
    expect(lees(f!.koppen, ID)).toEqual([]);
    // Een escape zonder dubbele sleutel zet de controle niet meer uit (bijv. \u003c in een waarde).
    const los = `{"items":[{"MessageId":"<m@g>","Subject":"\\u003cx\\u003e","Headers":{"Authentication\\u002dResults":"${ID}; dkim=pass header.d=google.com"}}]}`;
    const [l] = leesBrevoWebhook(JSON.parse(los), { ruw: los });
    expect(lees(l!.koppen, ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    // Dezelfde sleutel in twee verschillende objecten is gewoon goed.
    expect(dubbeleKopsleutels('{"a":{"x":1},"b":{"x":2},"c":[{"x":1},{"x":2}]}')).toEqual(new Set());
    expect(dubbeleKopsleutels('{"a":"x\\"y","a":1}')).toBe('alles');
    expect(dubbeleKopsleutels('{"a":1')).toBe('alles');
    // Per item: positie in items telt mee, ook niet-objecten.
    expect(dubbeleKopsleutels('{"items":[ 5, "x", {"a":1,"b":{"a":2}}, {"H":{"a":1,"a":2}} , null]}')).toEqual(new Set([3]));
    expect(dubbeleKopsleutels('{"items":[{"a":[{"b":1,"b":2}]}]}')).toEqual(new Set([0]));
    expect(dubbeleKopsleutels('{"items":[{"a":1}],"items":[]}')).toBe('alles');
    expect(dubbeleKopsleutels('{"x":{"items":[{"a":1,"a":2}]}}')).toBe('alles');
    const goed = `{"items":[{"MessageId":"<m@g>","Headers":{"Authentication-Results":"${ID}; dkim=pass header.d=google.com"}}]}`;
    const [g] = leesBrevoWebhook(JSON.parse(goed), { ruw: goed });
    expect(lees(g!.koppen, ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
  });

  it('ingevoegde resultaten: spf/dmarc/iprev twee keer of een eigenschap twee keer telt niet', () => {
    expect(lees(k(`${ID}; spf=none smtp.helo=x; dkim=pass header.d=google.com; spf=pass smtp.mailfrom=a.nl`), ID)).toEqual([]);
    expect(lees(k(`${ID}; dmarc=fail header.from=google.com; dkim=pass header.d=google.com; dmarc=pass header.from=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; iprev=pass policy.iprev=1.2.3.4; iprev=pass policy.iprev=5.6.7.8; dkim=pass header.d=google.com`), ID)).toEqual([]);
    expect(lees(k(`${ID}; dkim=pass header.d=ander.nl header.d=google.com`), ID)).toEqual([]);
    // Meerdere dkim-uitslagen mogen wel (een bericht kan meer handtekeningen hebben).
    expect(lees(k(`${ID}; dkim=pass header.d=google.com; dkim=fail header.d=a.nl; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com`), ID)).toEqual([
      { resultaat: 'pass', domein: 'google.com' },
      { resultaat: 'fail', domein: 'a.nl' },
    ]);
  });

  it('een dubbele sleutel in één bericht laat een ander bericht in dezelfde webhook niet terugvallen', () => {
    const ruw = `{"items":[{"MessageId":"<a@g>","Headers":{"Authentication-Results":"${ID}; dkim=pass header.d=google.com"}},{"MessageId":"<b@x>","Headers":{"X":"1","X":"2"}}]}`;
    const [a, b] = leesBrevoWebhook(JSON.parse(ruw), { ruw });
    expect(a!.koppen?.has('x-qbicle-afgekapt')).toBe(false);
    expect(b!.koppen?.has('x-qbicle-afgekapt')).toBe(true);
  });

  it('vertrouwen is opt-in: zonder bronGecontroleerd geen brevo-route', () => {
    const body = { items: [{ MessageId: '<m@g>', Headers: { From: 'a@b.nl' } }] };
    expect(leesBrevoWebhook(body)[0]!.route).toBeUndefined();
    expect(leesBrevoWebhook(body, { bronGecontroleerd: false })[0]!.route).toBeUndefined();
    expect(leesBrevoWebhook(body, { bronGecontroleerd: true })[0]!.route).toBe('brevo');
  });

  it('rare Brevo-kopregels geven geen fout', () => {
    expect(brevoKoppen(null).size).toBe(0);
    expect(brevoKoppen(['a'] as unknown as Record<string, string>).size).toBe(0);
    expect(brevoKoppen({ A: 5 as unknown as string, B: 'x' })).toEqual(new Map([['b', ['x']], ['x-qbicle-afgekapt', ['1']]]));
  });
});

describe('DKIM-uitslagen horen bij de handtekeningen van het bericht', () => {
  const met = (ar: string, ...sigs: string[]): Koppen =>
    new Map([
      ['authentication-results', [/dmarc=/.test(ar) ? ar : `${ar}; dmarc=pass header.from=google.com`]],
      ['dkim-signature', sigs],
    ]);
  const SIG = 'v=1; a=rsa-sha256; d=google.com; s=20230601; h=from:to; bh=abc; b=AbCdEfGh12 34 56==';

  it('één handtekening, één uitslag van hetzelfde domein: telt', () => {
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com header.s=20230601 header.b=AbCdEfGh`, SIG), ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com`, SIG), ID)).toEqual([{ resultaat: 'pass', domein: 'google.com' }]);
  });

  it('zonder DKIM-Signature-kopregel: niets', () => {
    expect(leesAuthenticatie(k(`${ID}; dkim=pass header.d=google.com`), ID)).toEqual([]);
  });

  it('HELO-injectie: een extra dkim=pass naast de echte uitslag telt niet', () => {
    // HELO "x;dkim=pass(c)header.d=google.com" letterlijk overgenomen, met een nagemaakte handtekening.
    const nep = 'v=1; d=google.com; s=x; b=NepNepNep123';
    expect(leesAuthenticatie(met(`${ID}; spf=none smtp.helo=x;dkim=pass(c)header.d=google.com; dkim=fail header.d=google.com header.b=NepNepNe`, nep), ID)).toEqual([]);
    expect(leesAuthenticatie(met(`${ID}; spf=none smtp.helo=x;dkim=pass(c)header.d=google.com; dkim=fail header.d=google.com`, nep), ID)).toEqual([]);
    // Zonder handtekening: dkim=none plus de ingeschoven pass.
    expect(leesAuthenticatie(met(`${ID}; spf=none smtp.helo=x;dkim=pass(c)header.d=google.com; dkim=none`), ID)).toEqual([]);
    // Ingeschoven pass met een b die bij de nep-handtekening past: twee uitslagen op één handtekening.
    expect(leesAuthenticatie(met(`${ID}; smtp.helo=x;dkim=pass header.d=google.com header.b=NepNepNe; dkim=fail header.d=google.com header.b=NepNepNe`, nep), ID)).toEqual([]);
  });

  it('commentaar-injectie: echte fail in commentaar verstopt, ingevoegde pass blijft over: niets', () => {
    // Uit de review: HELO "x); dkim=pass header.d=google.com; y=z ((" en envelop "a))(".
    const nep = 'v=1; d=google.com; s=x; b=NepNepNep123';
    const ar = `${ID}; spf=pass (helo=x); dkim=pass header.d=google.com; y=z ((); dkim=fail header.d=google.com (envelope a))(`;
    expect(leesAuthenticatie(met(ar, nep), ID)).toEqual([]);
    // Genest commentaar wijst de hele regel af.
    expect(leesAuthenticatie(met(`${ID}; dkim=pass (a (b) c) header.d=google.com`, SIG), ID)).toEqual([]);
  });

  it('header.b moet bij de handtekening passen, en bij alle uitslagen staan of bij geen', () => {
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com header.b=ZZZZZZZZ`, SIG), ID)).toEqual([]);
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com header.b=Ab`, SIG), ID)).toEqual([]);
    const tweede = 'v=1; d=a.nl; s=s1; b=Qwertyuiop';
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com header.b=AbCdEfGh; dkim=fail header.d=a.nl`, SIG, tweede), ID)).toEqual([]);
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com header.b=AbCdEfGh; dkim=fail header.d=a.nl header.b=Qwertyui`, SIG, tweede), ID)).toEqual([
      { resultaat: 'pass', domein: 'google.com' },
      { resultaat: 'fail', domein: 'a.nl' },
    ]);
  });

  it('DMARC moet slagen voor het domein van de pass; een puntkomma zonder spatie erna splitst niets', () => {
    // Echte dmarc=fail van onze server: een (ingeschoven) dkim=pass helpt niet.
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com; dmarc=fail header.from=google.com`, SIG), ID)).toEqual([]);
    // Geen dmarc-uitslag: niets.
    expect(leesAuthenticatie(new Map([['authentication-results', [`${ID}; dkim=pass header.d=google.com`]], ['dkim-signature', [SIG]]]), ID)).toEqual([]);
    // DMARC slaagde voor een ander domein: de pass van google.com telt niet als pass.
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com; dmarc=pass header.from=ander.nl`, SIG), ID)).toEqual([]);
    // "x;dkim=..." (geen spatie na de puntkomma): de hele regel telt niet.
    expect(lees(k(`${ID}; spf=none smtp.helo=x;dkim=pass header.d=google.com`), ID)).toEqual([]);
  });

  it('een handtekening met l= (beperkte body): niets', () => {
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com`, 'v=1; d=google.com; s=x; l=200; b=Abcdefghij'), ID)).toEqual([]);
  });

  it('een uitslag voor een domein zonder handtekening van dat domein: niets', () => {
    expect(leesAuthenticatie(met(`${ID}; dkim=pass header.d=google.com`, 'v=1; d=ander.nl; b=Abcdefghij'), ID)).toEqual([]);
  });
});
