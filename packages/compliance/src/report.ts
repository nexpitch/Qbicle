import type { ConsentEvaluation } from './evaluate.ts';
import type { ConsentObservations } from './types.ts';

const LABEL = { ok: 'In orde', finding: 'Aandacht nodig', unknown: 'Onbekend', error: 'Fout', not_applicable: 'Niet van toepassing' } as const;
const ZEKER = { vastgesteld: 'Technisch vastgesteld', mogelijk: 'Mogelijk risico', onbekend: 'Onbekend', opgegeven: 'Door jou opgegeven' } as const;

/** Samenvatting in gewone taal voor de opdrachtregel. */
export function formatConsentReport(obs: ConsentObservations, ev: ConsentEvaluation): string {
  const lines: string[] = [];
  const b = obs.visits['geen-keuze'].banner;
  lines.push(`Cookiecheck ${obs.url}`);
  lines.push(
    b.found
      ? `Cookiebanner: gevonden (${b.platform}); akkoord: ${b.acceptText ?? 'niet gevonden'}; weigeren: ${b.rejectText ?? 'niet gevonden'}`
      : 'Cookiebanner: niet gevonden',
  );
  lines.push('');
  for (const c of ev.checks) {
    lines.push(`[${LABEL[c.outcome]}] ${c.title}`);
    if (c.message) lines.push(`    ${c.message}`);
    for (const f of c.findings) lines.push(`    - ${f.title} (${ZEKER[f.certainty]})`, `      ${f.detail}`);
  }
  lines.push('');
  for (const [s, list] of Object.entries(ev.seen)) {
    lines.push(`Trackers bij "${s}": ${list.length ? list.map((t) => t.name).join(', ') : 'geen'}`);
  }
  const other = [...new Set(Object.values(ev.otherSeen).flat().map((t) => t.name))];
  if (other.length) lines.push(`Ook gezien (geen toestemming nodig): ${other.join(', ')}`);
  if (ev.unknownThirdParties.length) lines.push(`Onbekende partijen (niet beoordeeld): ${ev.unknownThirdParties.join(', ')}`);
  if (ev.unknownThirdPartyCookies.length) lines.push(`Onbekende cookies van derden: ${ev.unknownThirdPartyCookies.join(', ')}`);
  if (ev.measurementNote) lines.push(`Let op: ${ev.measurementNote}`);
  const db = ev.coverage.cookieDatabase;
  lines.push(
    '',
    `Gecontroleerd op ${ev.coverage.trackers} bekende trackers` +
      (db ? ` en ${db.aantal} cookies uit de Open Cookie Database (stand ${db.opgehaald}).` : '.'),
    'Niet gecontroleerd:',
    ...ev.coverage.nietGecontroleerd.map((n) => `  - ${n}`),
    '',
    'Dit is een technische waarneming, geen juridisch oordeel.',
  );
  return lines.join('\n');
}
