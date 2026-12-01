import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ACTIONS } from '@qbicle/score';
import { mailerFromEnv } from './brevo.ts';
import type { DashboardAction } from './dashboard.ts';
import { bouwWeekmail, kiesEenDing, type DingInput } from './weekmail.ts';

/**
 * Voorbeeldmails van "Maandag één ding", zonder database of klantgegevens.
 *
 *   bash scripts/weekmail-voorbeeld.sh                     schrijft rapporten/weekmail/*.html en *.txt
 *   bash scripts/weekmail-voorbeeld.sh jij@voorbeeld.nl    stuurt ze ook naar jezelf (via Brevo uit .env)
 *
 * De voorbeelden zijn verzonnen (Bakkerij Jan, bakkerij-jan.nl).
 */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { map: { type: 'string', default: 'rapporten/weekmail' } } });

const actie = (key: string, level: DashboardAction['level'], weight: number): DashboardAction => ({
  key,
  title: ACTIONS[key]?.title ?? key,
  why: ACTIONS[key]?.why ?? '',
  forWho: ACTIONS[key]?.forWho ?? 'it-partner',
  weight,
  level,
  findingCount: 1,
  assets: [{ id: 'voorbeeld-asset', label: 'bakkerij-jan.nl' }],
});

const basis = (d: Partial<DingInput['dashboard']>, rest: Partial<DingInput> = {}): DingInput => ({
  organisatieId: 'voorbeeld',
  organisatie: 'Bakkerij Jan',
  dashboard: {
    hasData: true,
    urgency: 38,
    urgencyBefore: 52,
    level: 'warn',
    actions: [],
    domains: { total: 1, verified: 1, namen: ['bakkerij-jan.nl'], onbevestigd: [] },
    lastScanAt: new Date(),
    ...d,
  },
  alOpgepakt: new Set(),
  ...rest,
});

const eersteActie = Object.keys(ACTIONS)[0]!;
const dmarc = Object.keys(ACTIONS).find((k) => k.includes('dmarc')) ?? eersteActie;
const cert = Object.keys(ACTIONS).find((k) => k.startsWith('cert-vernieuwen')) ?? eersteActie;

const voorbeelden: { naam: string; input: DingInput; elders?: number }[] = [
  { naam: '1-actie', input: basis({ actions: [actie(dmarc, 'warn', 12)] }) },
  { naam: '2-urgent', input: basis({ urgency: 81, urgencyBefore: 64, level: 'crit', actions: [actie(cert, 'crit', 30), actie(dmarc, 'warn', 12)] }) },
  { naam: '3-datalek', input: basis({ actions: [actie(dmarc, 'warn', 12)] }, { datalek: { adressen: 2, inlog: true } }) },
  { naam: '4-bevestigen', input: basis({ lastScanAt: null, domains: { total: 1, verified: 0, namen: ['bakkerij-jan.nl'], onbevestigd: ['bakkerij-jan.nl'] } }) },
  { naam: '5-in-orde', input: basis({ urgency: 8, urgencyBefore: 8, level: 'ok' }) },
  { naam: '6-it-partner-meer-klanten', input: basis({ actions: [actie(dmarc, 'warn', 12)] }), elders: 3 },
];

mkdirSync(values.map!, { recursive: true });
const afmeldUrl = 'https://app.qbicle.nl/weekmail/afmelden/qbw_voorbeeld';
const mails = voorbeelden.map((v) => ({ naam: v.naam, ...bouwWeekmail(kiesEenDing(v.input), { appOrigin: 'https://app.qbicle.nl', afmeldUrl, elders: v.elders ?? 0 }) }));
for (const m of mails) {
  writeFileSync(join(values.map!, `${m.naam}.html`), m.html);
  writeFileSync(join(values.map!, `${m.naam}.txt`), `Onderwerp: ${m.subject}\n\n${m.text}\n`);
  console.log(`${m.naam}: ${m.subject}`);
}
console.log(`\n${mails.length} voorbeelden in ${values.map}/ (open de .html-bestanden in je browser).`);

const naar = positionals[0];
if (naar) {
  const mailer = mailerFromEnv();
  for (const m of mails) await mailer.send({ to: naar, subject: `[Voorbeeld] ${m.subject}`, text: m.text, html: m.html, tag: 'qbicle-weekmail-voorbeeld' });
  console.log(`Verstuurd naar ${naar}.`);
}
