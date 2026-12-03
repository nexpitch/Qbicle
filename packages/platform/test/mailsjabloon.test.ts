import { describe, expect, it } from 'vitest';
import { aanhef, BrevoMailer, isOpenbaarHttps, logoIsBereikbaar, logoUrlVoor, DEFAULT_CONFIG, maakMail, mailOmgevingFromEnv, opgemaakt, referentieVoor, tekstNaarOpmaak, type MailOmgeving } from '../src/index.ts';

const omg: MailOmgeving = { appOrigin: 'https://app.qbicle.nl', leverancier: DEFAULT_CONFIG.supplier };

describe('mailsjabloon', () => {
  it('aanhef met voornaam, zonder naam "Hallo,"', () => {
    expect(aanhef('Erik Bakermans')).toBe('Beste Erik,');
    expect(aanhef(null)).toBe('Hallo,');
    expect(aanhef('  ')).toBe('Hallo,');
    expect(aanhef('anna@bakkerij.nl')).toBe('Hallo,');
    expect(aanhef('Anna', 'en')).toBe('Dear Anna,');
  });

  it('referentie is kort, vast en leesbaar', () => {
    expect(referentieVoor('f4c4c8fb-601d-487f-b89e-242b912e481f')).toBe('QB-F4C4C8FB');
  });

  it('HTML: woordmerk met alt-tekst, aanhef, kop, knoppen, referentie en voettekst van Nexpitch BV', () => {
    const { html, text } = maakMail(
      'Er is iets veranderd aan nexpitch.com',
      {
        label: 'Bewaking',
        ernst: 'warn',
        kop: 'Nieuw certificaat voor en.nexpitch.com.',
        blokken: [{ soort: 'knoppen', knoppen: [{ label: 'Dit klopt', href: 'https://app.qbicle.nl/o/1/bewaking#s' }, { label: 'Dit herken ik niet', href: 'https://app.qbicle.nl/o/1/bewaking#s', soort: 'waarschuwing' }] }],
        meerInfo: { href: 'https://app.qbicle.nl/help/bewaking' },
        referentie: 'QB-F4C4C8FB',
        reden: 'Je ontvangt deze melding omdat je eigenaar bent.',
        instellingen: { label: 'Meldingen instellen', href: 'https://app.qbicle.nl/o/1/meldingen' },
      },
      'Erik Bakermans',
      omg,
    );
    expect(html).toContain('<img src="https://app.qbicle.nl/static/woordmerk-mail.png"');
    expect(html).toContain('alt="Qbicle"');
    expect(html).toContain('Beste Erik,');
    expect(html).toContain('Dit herken ik niet');
    expect(html).toContain('QB-F4C4C8FB');
    expect(html).toContain('Nexpitch BV');
    expect(html).toContain('KvK 62097563');
    expect(html).toContain('prefers-color-scheme:dark');
    // Geen tracking: het logo heeft geen parameters en er is geen andere afbeelding.
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).not.toMatch(/woordmerk-mail\.png\?/);
    expect(text).toMatch(/^Qbicle · Bewaking\n\nBeste Erik,\n\n\[Nakijken\] Nieuw certificaat voor en\.nexpitch\.com\./);
    expect(text).toContain('Dit klopt:\nhttps://app.qbicle.nl/o/1/bewaking#s');
    expect(text).toContain('Referentie: QB-F4C4C8FB');
    expect(text).toContain('Meldingen instellen: https://app.qbicle.nl/o/1/meldingen');
  });

  it('nooit een kapot logo: lokaal of op een privé-adres alleen de tekst "Qbicle"', () => {
    for (const appOrigin of ['http://localhost:3300', 'https://localhost:3000', 'http://app.qbicle.nl', 'https://192.168.1.5', 'https://qbicle.test']) {
      const { html } = maakMail('x', { kop: 'Hoi.', blokken: [] }, null, { ...omg, appOrigin });
      expect(html).not.toMatch(/<img /);
      expect(html).toMatch(/<span style="[^"]*color:#FFFFFF[^"]*">Qbicle<\/span>/);
    }
    expect(logoUrlVoor({ appOrigin: 'http://localhost:3300', logoUrl: 'https://cdn.qbicle.nl/woordmerk-mail.png' })).toBe('https://cdn.qbicle.nl/woordmerk-mail.png');
    expect(logoUrlVoor({ appOrigin: 'https://app.qbicle.nl', logoUrl: 'http://cdn.qbicle.nl/x.png' })).toBeNull();
    expect(isOpenbaarHttps('https://app.qbicle.nl/static/woordmerk-mail.png')).toBe(true);
    expect(isOpenbaarHttps('https://10.0.0.1/x.png')).toBe(false);
  });

  it('escapet alles wat van buiten komt', () => {
    const { html } = maakMail('x', { kop: 'Jan & <script>', blokken: [{ soort: 'alinea', tekst: '"<b>"' }] }, '<img>', omg);
    expect(html).not.toContain('<script>');
    expect(html).toContain('Jan &amp; &lt;script&gt;');
    expect(html).toContain('Beste &lt;img&gt;,');
  });

  it('platte tekst wordt het sjabloon: korte eerste zin = kop, "label:\\nlink" = knop, "- " = lijst', () => {
    const o = tekstNaarOpmaak('Hallo,\n\nJe inloglink staat klaar.\n\nInloggen bij Qbicle:\nhttps://app.qbicle.nl/inloggen#token=x\n\n- een\n- [Direct nakijken] twee\n\nOpzeggen: https://app.qbicle.nl/abonnement');
    expect(o.kop).toBe('Je inloglink staat klaar.');
    expect(o.blokken).toEqual([
      { soort: 'knoppen', knoppen: [{ label: 'Inloggen bij Qbicle', href: 'https://app.qbicle.nl/inloggen#token=x', soort: 'hoofd' }] },
      { soort: 'lijst', regels: [{ tekst: 'een' }, { tekst: 'twee', urgent: true }] },
      { soort: 'knoppen', knoppen: [{ label: 'Opzeggen', href: 'https://app.qbicle.nl/abonnement', soort: 'tweede' }] },
    ]);
  });

  it('opgemaakt: eigen html blijft, anders HTML en tekst met aanhef en voettekst', () => {
    expect(opgemaakt({ to: 'a@b.nl', subject: 's', text: 't', html: '<p>eigen</p>' }, omg).html).toBe('<p>eigen</p>');
    const m = opgemaakt({ to: 'a@b.nl', subject: 's', text: 'Klik hier:\nhttps://app.qbicle.nl/x', naam: 'Anna de Vries', label: 'Inloggen' }, omg);
    expect(m.html).toContain('Beste Anna,');
    expect(m.html).toContain('>Inloggen</td>');
    expect(m.text).toContain('Beste Anna,');
    expect(m.text).toContain('Qbicle is een handelsnaam van Nexpitch BV');
  });

  it('Engels: aanhef en voettekst in het Engels', () => {
    const m = opgemaakt({ to: 'a@b.nl', subject: 's', text: 'Thank you.', taal: 'en' }, omg);
    expect(m.html).toContain('lang="en"');
    expect(m.text).toContain('Hello,');
    expect(m.text).toContain('Qbicle is a trade name of Nexpitch BV');
  });

  it('Brevo met sjabloon stuurt HTML en tekst mee', async () => {
    const calls: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(init.body as string);
      return new Response('{}', { status: 201 });
    }) as unknown as typeof fetch;
    await new BrevoMailer({ apiKey: 'k'.repeat(30), from: { email: 'noreply@qbicle.nl', name: 'Qbicle' }, fetch: f, sjabloon: omg, controleerLogo: async () => true }).send({ to: 'a@b.nl', subject: 's', text: 'Hoi daar.' });
    const body = JSON.parse(calls[0]!);
    expect(body.htmlContent).toContain('woordmerk-mail.png');
    expect(body.textContent).toContain('Hallo,');
  });

  it('logo laadt niet (bijv. app nog niet live): tekst "Qbicle", nooit een kapot plaatje; uitkomst wordt bewaard', async () => {
    const calls: string[] = [];
    let controles = 0;
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(init.body as string);
      return new Response('{}', { status: 201 });
    }) as unknown as typeof fetch;
    const m = new BrevoMailer({ apiKey: 'k'.repeat(30), from: { email: 'noreply@qbicle.nl', name: 'Qbicle' }, fetch: f, sjabloon: omg, controleerLogo: async () => (controles++, false) });
    await m.send({ to: 'a@b.nl', subject: 's', text: 'Hoi daar.' });
    await m.send({ to: 'a@b.nl', subject: 's', text: 'Nog een.' });
    for (const c of calls) {
      const html = JSON.parse(c).htmlContent as string;
      expect(html).not.toMatch(/<img /);
      expect(html).toContain('>Qbicle</span>');
    }
    expect(controles).toBe(1);
  });

  it('logoIsBereikbaar: alleen een openbaar https-adres dat een afbeelding teruggeeft', async () => {
    const png = (async () => new Response('x', { status: 200, headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch;
    const html = (async () => new Response('x', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const weg = (async () => { throw new Error('ENOTFOUND'); }) as unknown as typeof fetch;
    expect(await logoIsBereikbaar('https://app.qbicle.nl/static/woordmerk-mail.png', png)).toBe(true);
    expect(await logoIsBereikbaar('https://app.qbicle.nl/static/woordmerk-mail.png', html)).toBe(false);
    expect(await logoIsBereikbaar('https://app.qbicle.nl/static/woordmerk-mail.png', weg)).toBe(false);
    expect(await logoIsBereikbaar('http://localhost:3300/static/woordmerk-mail.png', png)).toBe(false);
  });

  it('omgeving uit env: logo-adres en leverancier', () => {
    const e = mailOmgevingFromEnv({ QBICLE_APP_ORIGIN: 'https://app.qbicle.nl', QBICLE_MAIL_LOGO_URL: 'https://cdn.example/logo.png' });
    expect(e.logoUrl).toBe('https://cdn.example/logo.png');
    expect(e.leverancier.naam).toBe('Nexpitch BV');
  });
});
