import { BREVO_ENDPOINT, BrevoMailer, MailError } from './brevo.ts';

/**
 * Diagnose van de mail via Brevo. Toont nooit de API-sleutel.
 *   bash scripts/mail-test.sh jij@voorbeeld.nl
 * Stappen: instellingen, sleutel en account, afzender en domein, één testmail.
 */
const env = process.env;
const to = process.argv[2]?.trim();
const API = new URL(BREVO_ENDPOINT).origin + '/v3';
const ok = (s: string) => console.log(`  OK    ${s}`);
const fout = (s: string) => console.log(`  FOUT  ${s}`);
const let_op = (s: string) => console.log(`  LET OP ${s}`);
let problemen = 0;

const key = env.BREVO_API_KEY?.trim() ?? '';
const from = env.QBICLE_MAIL_FROM?.trim() ?? '';
const schoon = (t: string) => t.replace(/xkeysib-[A-Za-z0-9-]+/g, '<sleutel>').slice(0, 200);

async function brevo(path: string): Promise<{ status: number; json: any }> {
  const res = await fetch(`${API}${path}`, { headers: { 'api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* geen JSON */
  }
  return { status: res.status, json };
}

console.log('\n1. Instellingen uit .env (zoals de container ze ziet)');
if (!key) {
  fout('BREVO_API_KEY is leeg in de container. Staat hij in .env in de map qbicle (zonder spaties rond =)?');
  problemen++;
} else if (!key.startsWith('xkeysib-')) {
  fout(`BREVO_API_KEY begint niet met "xkeysib-" (${key.length} tekens). Dit is waarschijnlijk de SMTP-sleutel; maak een API-sleutel aan.`);
  problemen++;
} else ok(`BREVO_API_KEY is gezet (${key.length} tekens).`);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) {
  fout('QBICLE_MAIL_FROM ontbreekt of is ongeldig. Zonder afzender gaat de mail naar de Terminal in plaats van naar Brevo.');
  problemen++;
} else ok(`Afzender: ${from}`);
if (env.QBICLE_MAIL_SANDBOX === 'aan') {
  let_op('QBICLE_MAIL_SANDBOX=aan: Brevo neemt de mail aan maar bezorgt hem NIET en toont hem niet in de logs. Haal die regel uit .env.');
  problemen++;
}

if (key) {
  console.log('\n2. Sleutel en account bij Brevo');
  try {
    const acc = await brevo('/account');
    if (acc.status === 200) {
      ok('Sleutel geldig, account bereikbaar.');
      for (const p of (acc.json?.plan ?? []) as { type?: string; credits?: number; creditsType?: string }[]) {
        console.log(`        abonnement: ${p.type ?? '?'}, tegoed: ${p.credits ?? '?'} ${p.creditsType ?? ''}`);
        if (typeof p.credits === 'number' && p.credits <= 0) {
          fout('Geen mailtegoed meer over (dag- of maandlimiet bereikt).');
          problemen++;
        }
      }
    } else {
      const m = schoon(String(acc.json?.message ?? ''));
      fout(`Brevo weigert de sleutel: HTTP ${acc.status} ${m}`);
      if (/ip/i.test(m)) console.log('        Oplossing: Brevo > Security > Authorised IPs: voeg je IP toe of zet de blokkade uit.');
      else console.log('        Oplossing: maak in Brevo een nieuwe API-sleutel (SMTP & API > API keys) en zet die in .env.');
      problemen++;
    }

    if (acc.status === 200 && from) {
      console.log('\n3. Afzender en domein in Brevo');
      const s = await brevo('/senders');
      const sender = ((s.json?.senders ?? []) as { email?: string; active?: boolean }[]).find((x) => x.email?.toLowerCase() === from.toLowerCase());
      const domein = from.split('@')[1]?.toLowerCase();
      const d = await brevo('/senders/domains');
      const dom = ((d.json?.domains ?? []) as { domain_name?: string; authenticated?: boolean; verified?: boolean }[]).find(
        (x) => x.domain_name?.toLowerCase() === domein,
      );
      if (sender?.active) ok(`Afzender ${from} staat in Brevo en is actief.`);
      else if (sender) {
        fout(`Afzender ${from} staat in Brevo maar is niet actief (nog niet bevestigd?).`);
        problemen++;
      } else if (dom?.authenticated) let_op(`Afzender ${from} staat niet los in Brevo, maar het domein ${domein} is geauthenticeerd. Dat is meestal genoeg.`);
      else {
        fout(`Afzender ${from} staat niet in Brevo (Senders, Domains & Dedicated IPs > Senders).`);
        problemen++;
      }
      if (dom) {
        if (dom.authenticated) ok(`Domein ${domein} is geauthenticeerd (DKIM/SPF in orde volgens Brevo).`);
        else {
          fout(`Domein ${domein} staat in Brevo maar is nog niet geauthenticeerd. Controleer de DNS-records en klik op Authenticate.`);
          problemen++;
        }
      } else let_op(`Domein ${domein} staat niet in de domeinenlijst van Brevo.`);
    }
  } catch (err) {
    fout(`Brevo niet bereikbaar vanuit de container: ${(err as Error).name}. Internet of firewall?`);
    problemen++;
  }
}

if (to && key && from) {
  console.log(`\n4. Testmail naar ${to}`);
  try {
    await new BrevoMailer({ apiKey: key, from: { email: from, name: env.QBICLE_MAIL_FROM_NAME?.trim() || 'Qbicle' }, sandbox: env.QBICLE_MAIL_SANDBOX === 'aan' }).send({
      to,
      subject: 'Qbicle testmail',
      text: 'Deze testmail komt van scripts/mail-test.sh. Komt hij aan, dan werkt de koppeling met Brevo.',
    });
    ok('Brevo heeft de mail aangenomen. Kijk in je inbox (en spam) en in Brevo > Transactional > Logs.');
  } catch (err) {
    fout(err instanceof MailError ? err.message : `Onverwachte fout: ${(err as Error).name}`);
    problemen++;
  }
} else if (!to) console.log('\n4. Geen testmail: geef een adres mee, bijvoorbeeld  bash scripts/mail-test.sh jij@voorbeeld.nl');

console.log(problemen ? `\nKlaar: ${problemen} probleem/problemen gevonden (zie FOUT en LET OP hierboven).\n` : '\nKlaar: geen problemen gevonden.\n');
process.exit(problemen ? 1 : 0);
