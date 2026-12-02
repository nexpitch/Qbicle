import { existsSync, writeFileSync } from 'node:fs';
import { leesSoorten, PARTNER_SOORT_NAAM, zetPartnerSoorten, commissiefactuurVoorQbicle, listCommissiefacturen, SYSTEM_ACTOR, zetCommissiefactuurStatus, type UitbetalingStatus } from '@qbicle/platform';
import { cockpitFromEnv } from './from-env.ts';
import { isStaffRole, STAFF_ROLE_LABEL } from './core/roles.ts';
import { addStaff, hasStaff, listStaff, resetStaffMfa } from './core/staff.ts';
import { amsterdamDate, prepareRun } from './core/collections.ts';

/**
 * Beheer van cockpit-medewerkers vanaf de opdrachtregel. Vooral voor de eerste
 * beheerder (daarna kan het in de cockpit zelf, onder Medewerkers).
 *
 *   npm run cockpit:beheer -- toevoegen erik@voorbeeld.nl beheerder
 *   npm run cockpit:beheer -- lijst
 *   npm run cockpit:beheer -- mfa-reset erik@voorbeeld.nl
 *   npm run cockpit:beheer -- heeft-medewerkers     (exitcode 0 = ja, 1 = nee)
 *   npm run cockpit:beheer -- incasso-klaarzetten [JJJJ-MM-DD]   (voor de geplande taak/agent)
 *
 * Partnercommissie (docs/partnerportaal.md): factuur van een partner bekijken, goedkeuren of afwijzen,
 * en op betaald zetten nadat het geld via de bank is overgemaakt. Qbicle betaalt hier niets automatisch uit.
 *   npm run cockpit:beheer -- commissie-facturen [ingediend|goedgekeurd|afgewezen|betaald]
 *   npm run cockpit:beheer -- commissie-factuur <id> <pad.pdf>       (pdf opslaan om te controleren)
 *   npm run cockpit:beheer -- commissie-goedkeuren <id>
 *   npm run cockpit:beheer -- commissie-afwijzen <id> "<reden voor de partner>"
 *   npm run cockpit:beheer -- commissie-betaald <id>
 *
 * Partnersoort (docs/vindbaarheid.md): wat een partner doet. Klanten met een vindbaarheidspunt zien dan hun partner.
 *   npm run cockpit:beheer -- partner-soort <partner-organisatie-id> it-beheer,webbouw,marketing
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const [cmd, arg1, arg2] = process.argv.slice(2);
const { cockpit } = cockpitFromEnv();
const actor = { ...SYSTEM_ACTOR, kind: 'medewerker' as const };

try {
  switch (cmd) {
    case 'toevoegen': {
      const role = arg2 ?? 'beheerder';
      if (!arg1 || !isStaffRole(role)) throw new Error('Gebruik: toevoegen <e-mail> [beheerder|financieel|support|lezer]');
      await addStaff(cockpit, arg1, role, actor);
      console.log(`${arg1} is toegevoegd als ${STAFF_ROLE_LABEL[role]}. Log in via de cockpit en stel je authenticator in.`);
      break;
    }
    case 'lijst': {
      for (const r of await listStaff(cockpit)) {
        console.log(`${r.email}\t${STAFF_ROLE_LABEL[r.role]}\t${r.revoked_at ? 'ingetrokken' : r.mfa ? 'MFA ingesteld' : 'MFA nog instellen'}`);
      }
      break;
    }
    case 'mfa-reset': {
      const r = (await listStaff(cockpit)).find((s) => s.email === arg1?.toLowerCase() && !s.revoked_at);
      if (!r) throw new Error(`Geen actieve medewerker ${arg1 ?? ''}`);
      await resetStaffMfa(cockpit, r.user_id, actor);
      console.log(`MFA van ${r.email} is gereset. Bij de volgende keer inloggen stelt die opnieuw een authenticator in.`);
      break;
    }
    case 'partner-soort': {
      // Wat een partner doet (it-beheer, webbouw, marketing). Klanten met een vindbaarheidspunt zien dan de partner.
      if (!arg1 || !arg2) throw new Error('Gebruik: partner-soort <partner-organisatie-id> <it-beheer,webbouw,marketing>');
      const soorten = leesSoorten(arg2);
      const r = await zetPartnerSoorten(cockpit.p.pool, arg1, soorten);
      console.log(`${r.naam}: ${soorten.map((s) => PARTNER_SOORT_NAAM[s]).join(', ') || 'geen soort'}.`);
      break;
    }
    case 'heeft-medewerkers': {
      const ja = await hasStaff(cockpit);
      await cockpit.p.pool.end();
      process.exit(ja ? 0 : 1);
    }
    case 'incasso-klaarzetten': {
      // Zet een batch klaar; indienen gebeurt nooit automatisch, altijd na controle in de cockpit.
      const date = arg1 ?? amsterdamDate(new Date(Date.now() + 5 * 86_400_000));
      const r = await prepareRun(cockpit.p, { collectionDate: date, source: 'agent' }, { userId: null });
      console.log(r ? `Batch klaargezet met ${r.items} regel(s) voor ${date}: ${cockpit.config.origin}/incasso/${r.runId}` : `Niets te incasseren tot ${date}.`);
      break;
    }
    case 'commissie-facturen': {
      const status = arg1 as UitbetalingStatus | undefined;
      for (const u of await listCommissiefacturen(cockpit.p, status)) {
        console.log(`${u.id}\t${u.partner}\t${u.factuurnummer}\t€ ${(u.bedragCenten / 100).toFixed(2)} excl. btw\t${u.status}${u.test ? ' (test)' : ''}\t${u.ingediendOp.toISOString().slice(0, 10)}`);
      }
      break;
    }
    case 'commissie-factuur': {
      if (!arg1 || !arg2) throw new Error('Gebruik: commissie-factuur <id> <pad.pdf>');
      const f = await commissiefactuurVoorQbicle(cockpit.p, arg1);
      writeFileSync(arg2, f.bestand);
      console.log(`Opgeslagen: ${arg2} (${f.bestandsnaam})`);
      break;
    }
    case 'commissie-goedkeuren':
    case 'commissie-afwijzen':
    case 'commissie-betaald': {
      if (!arg1) throw new Error(`Gebruik: ${cmd} <id>${cmd === 'commissie-afwijzen' ? ' "<reden>"' : ''}`);
      const status = cmd === 'commissie-goedkeuren' ? 'goedgekeurd' : cmd === 'commissie-afwijzen' ? 'afgewezen' : 'betaald';
      if (status === 'afgewezen' && !arg2) throw new Error('Geef een reden die de partner te zien krijgt.');
      const u = await zetCommissiefactuurStatus(cockpit.p, actor, arg1, status, arg2 ?? null);
      console.log(`Factuur ${u.factuurnummer} staat nu op ${u.status}.`);
      break;
    }
    default:
      console.log(
        'Opdrachten: toevoegen <e-mail> [rol] | lijst | mfa-reset <e-mail> | heeft-medewerkers | incasso-klaarzetten [datum] | commissie-facturen [status] | commissie-factuur <id> <pad> | commissie-goedkeuren <id> | commissie-afwijzen <id> <reden> | commissie-betaald <id>',
      );
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await cockpit.p.pool.end().catch(() => {});
}
