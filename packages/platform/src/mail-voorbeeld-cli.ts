import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { mailerFromEnv, mailOmgevingFromEnv } from './brevo.ts';
import { signaalOpmaak } from './bewakingmail.ts';
import { opgemaakt, type Mail } from './mailer.ts';

/**
 * Voorbeelden van alle soorten mail in het gedeelde sjabloon, zonder database of klantgegevens.
 *
 *   bash scripts/mail-voorbeeld.sh                     schrijft rapporten/mail/*.html en *.txt
 *   bash scripts/mail-voorbeeld.sh jij@voorbeeld.nl    stuurt ze ook naar jezelf (via Brevo uit .env)
 *
 * De voorbeelden zijn verzonnen (Bakkerij Jan, bakkerij-jan.nl).
 */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { map: { type: 'string', default: 'rapporten/mail' } } });
const app = 'https://app.qbicle.nl';
const org = '3f2a9c1e-0000-4000-8000-000000000001';
const sig = (id: string, ernst: 'crit' | 'warn', titel: string) => ({ id, ernst, titel });

const voorbeelden: { naam: string; mail: Mail }[] = [
  {
    naam: '1-bewaking-een-verandering',
    mail: {
      to: 'jan@bakkerij-jan.nl',
      naam: 'Jan de Bakker',
      subject: 'Er is iets veranderd aan bakkerij-jan.nl',
      text: '',
      opmaak: signaalOpmaak(app, org, 'Bakkerij Jan', [sig('f4c4c8fb-601d-487f-b89e-242b912e481f', 'warn', 'Nieuw certificaat voor shop.bakkerij-jan.nl')], {
        titel: 'Er is iets veranderd aan bakkerij-jan.nl',
        inleiding: 'Bij de controle van bakkerij-jan.nl zagen we iets anders dan normaal:',
      }),
    },
  },
  {
    naam: '2-bewaking-meerdere-urgent',
    mail: {
      to: 'jan@bakkerij-jan.nl',
      naam: 'Jan de Bakker',
      subject: 'Belangrijk: er is iets veranderd aan bakkerij-jan.nl dat je moet nakijken',
      text: '',
      opmaak: signaalOpmaak(
        app,
        org,
        'Bakkerij Jan',
        [
          sig('a1b2c3d4-0000-4000-8000-000000000001', 'crit', 'De mail van bakkerij-jan.nl gaat nu via een andere server (mx.onbekend-hosting.net)'),
          sig('b2c3d4e5-0000-4000-8000-000000000002', 'warn', 'Nieuw certificaat voor shop.bakkerij-jan.nl'),
          sig('c3d4e5f6-0000-4000-8000-000000000003', 'warn', 'Poort 3389 (extern bureaublad) staat open op 203.0.113.10'),
        ],
        { titel: 'Er is iets veranderd aan bakkerij-jan.nl', inleiding: 'Bij de controle van bakkerij-jan.nl zagen we iets anders dan normaal:' },
      ),
    },
  },
  {
    naam: '3-inloggen',
    mail: {
      to: 'jan@bakkerij-jan.nl',
      naam: 'Jan de Bakker',
      subject: 'Inloggen bij Qbicle',
      label: 'Inloggen',
      reden: 'Je ontvangt deze e-mail omdat iemand met dit adres wilde inloggen bij Qbicle.',
      text: `Je inloglink voor Qbicle staat klaar.\n\nHij werkt 15 minuten en één keer.\n\nInloggen bij Qbicle:\n${app}/inloggen/bevestigen#token=qbl_voorbeeld\n\nHeb je dit niet zelf aangevraagd? Dan kun je deze mail negeren; er gebeurt niets.`,
    },
  },
  {
    naam: '4-uitnodiging',
    mail: {
      to: 'anna@bakkerij-jan.nl',
      naam: null,
      subject: 'Uitnodiging voor Bakkerij Jan op Qbicle',
      label: 'Uitnodiging',
      reden: 'Je ontvangt deze e-mail omdat jan@bakkerij-jan.nl je uitnodigde voor Bakkerij Jan in Qbicle.',
      text: `jan@bakkerij-jan.nl nodigt je uit voor Bakkerij Jan op Qbicle, als beheerder.\n\nDe uitnodiging is 7 dagen geldig.\n\nUitnodiging accepteren:\n${app}/uitnodiging#token=qbi_voorbeeld\n\nKen je de afzender niet? Dan kun je deze mail negeren.`,
    },
  },
  {
    naam: '5-proef-loopt-af',
    mail: {
      to: 'jan@bakkerij-jan.nl',
      naam: 'Jan de Bakker',
      subject: 'Je proef van MKB loopt op 16 december 2026 af',
      label: 'Abonnement',
      reden: 'Je ontvangt deze mail één keer, omdat je eigenaar bent van dit Qbicle-account.',
      text: `Geen kosten als je opzegt vóór 16 december 2026.\n\nJe proef van MKB voor Bakkerij Jan loopt op 16 december 2026 af. Wil je doorgaan, dan hoef je niets te doen: op 16 december 2026 schrijven we €49 excl. btw per maand af met de machtiging die je bij de start gaf.\n\nOpzeggen of een ander pakket kiezen: ${app}/o/${org}/abonnement\n\nZeg je op, dan houd je een gratis basisaccount voor één domein. Je overzicht en acties blijven staan.`,
    },
  },
  {
    naam: '6-offerte-ontvangen',
    mail: {
      to: 'inkoop@holding.nl',
      naam: 'Petra Jansen',
      subject: 'We hebben je aanvraag ontvangen',
      label: 'Offerte op maat',
      reden: 'Je ontvangt deze e-mail omdat dit adres is gebruikt voor een offerte-aanvraag op qbicle.nl.',
      text: 'Bedankt voor je aanvraag voor een voorstel op maat van Qbicle.\nWe nemen binnen twee werkdagen persoonlijk contact met je op.\n\nWil je liever meteen overleggen? Bel onze Client Service Director, Erik Bakermans: 06 21 86 22 35.\n\nHeb je deze aanvraag niet gedaan? Dan kun je deze mail negeren. We verwijderen de aanvraag dan.\n\nMet vriendelijke groet,\nQbicle',
    },
  },
];

// Links in de voorbeelden wijzen naar app.qbicle.nl. Het logo in de verstuurde mail volgt de echte instelling
// (QBICLE_MAIL_LOGO_URL of QBICLE_APP_ORIGIN); de mailer zet het er alleen in als het aantoonbaar laadt.
const omg = { ...mailOmgevingFromEnv({ ...process.env, QBICLE_APP_ORIGIN: app }), logoUrl: mailOmgevingFromEnv(process.env).logoUrl ?? `${(process.env.QBICLE_APP_ORIGIN || 'http://localhost:3000').replace(/\/+$/, '')}/static/woordmerk-mail.png` };
mkdirSync(values.map!, { recursive: true });
// In de bestanden staat het woordmerk ingesloten, zodat je ze ook zonder server goed ziet.
const logo = `data:image/png;base64,${readFileSync(new URL('../../../apps/web/src/static/woordmerk-mail.png', import.meta.url)).toString('base64')}`;
const mails = voorbeelden.map((v) => ({ naam: v.naam, bron: v.mail, mail: opgemaakt(v.mail, omg), bestand: opgemaakt(v.mail, { ...omg, logoUrl: logo }) }));
for (const m of mails) {
  writeFileSync(join(values.map!, `${m.naam}.html`), m.bestand.html!);
  writeFileSync(join(values.map!, `${m.naam}.txt`), `Onderwerp: ${m.mail.subject}\n\n${m.mail.text}`);
  console.log(`${m.naam}: ${m.mail.subject}`);
}
console.log(`\n${mails.length} voorbeelden in ${values.map}/ (open de .html-bestanden in je browser).`);

const naar = positionals[0];
if (naar) {
  const mailer = mailerFromEnv();
  // De bron gaat naar de mailer, zodat die het sjabloon zelf toepast, net als bij echte mail
  // (met de logo-controle: laadt het logo niet, dan staat er de tekst "Qbicle").
  for (const m of mails) await mailer.send({ ...m.bron, to: naar, subject: `[Voorbeeld] ${m.bron.subject}`, tag: 'qbicle-mail-voorbeeld' });
  console.log(`Verstuurd naar ${naar}.`);
}
