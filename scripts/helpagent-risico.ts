/**
 * Risicolabel voor een wijziging aan de kennisbank (helpagent, 2-12-2026).
 *
 *   npm run helpagent:risico -- --basis origin/main [--samenvatting pad.md] [--uitkomst pad.json]
 *
 * Vergelijkt elk gewijzigd artikel in packages/help/artikelen met de basis en geeft het hoogste
 * risico: groen (alleen zoekwoorden of spelling), oranje (nieuwe uitleg, mens keurt) of rood
 * (juridisch, score, klantactie, prijs, beveiliging van Qbicle: mens plus primaire bron).
 * Zie packages/help/src/risico.ts en docs/helpagent.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hoogsteRisico, risicoVanWijziging, type Risico } from '@qbicle/help';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const basis = arg('basis') ?? 'origin/main';
if (!/^[\w./-]+$/.test(basis)) throw new Error('ongeldige basis');
const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

// Gewijzigd tegenover de basis, plus nog niet gecommitte wijzigingen (zoals na de conceptagent).
const namen = new Set(
  [...git('diff', '--name-only', `${basis}...HEAD`, '--', 'packages/help/artikelen').split('\n'), ...git('status', '--porcelain', '--', 'packages/help/artikelen').split('\n').map((r) => r.slice(3))]
    .map((x) => x.trim())
    .filter((x) => /^packages\/help\/artikelen\/[a-z0-9-]+\.md$/.test(x)),
);

const regels: { bestand: string; risico: Risico; redenen: string[] }[] = [];
for (const bestand of [...namen].sort()) {
  const slug = bestand.slice('packages/help/artikelen/'.length, -3);
  let oud: string | undefined;
  try {
    oud = git('show', `${basis}:${bestand}`);
  } catch {
    oud = undefined;
  }
  const nieuw = existsSync(join(ROOT, bestand)) ? readFileSync(join(ROOT, bestand), 'utf8') : undefined;
  try {
    regels.push({ bestand, ...risicoVanWijziging(slug, oud, nieuw) });
  } catch (err) {
    regels.push({ bestand, risico: 'rood', redenen: [`artikel niet te lezen: ${err instanceof Error ? err.message : String(err)}`] });
  }
}

const risico = regels.length ? hoogsteRisico(regels.map((r) => r.risico)) : 'geen';
const UITLEG: Record<string, string> = {
  geen: 'Geen artikelen gewijzigd.',
  groen: 'Groen: alleen zoekwoorden of spelling. Mag automatisch samenvoegen als de evaluatieset groen is en QBICLE_HELPAGENT_AUTOMERGE = 1.',
  oranje: 'Oranje: nieuwe uitleg. Eén mens leest en keurt.',
  rood: 'Rood: juridisch, score, klantactie, prijs of beveiliging van Qbicle. Mens keurt met primaire bron; juridisch via de jurist.',
};
const md = [
  `### Risico kennisbank: ${risico}`,
  '',
  UITLEG[risico],
  '',
  ...regels.map((r) => `- \`${r.bestand}\`: **${r.risico}** (${r.redenen.join('; ')})`),
].join('\n');
const samenvatting = arg('samenvatting');
const uitkomst = arg('uitkomst');
if (samenvatting) writeFileSync(samenvatting, md);
if (uitkomst) writeFileSync(uitkomst, JSON.stringify({ risico, regels }, null, 2));
console.log(md);
