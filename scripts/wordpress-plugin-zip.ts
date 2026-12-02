/**
 * Bouwt een verse zip van de Qbicle-plug-in voor WordPress en controleert hem eerst.
 *
 *   npm run wp:zip            -> dist/qbicle-wordpress-<versie>.zip
 *
 * Dezelfde zip krijg je in de app via de knop "Download de plug-in" (/downloads/qbicle-wordpress.zip).
 * Nieuwe versie uitbrengen: verhoog "Version:" en QBICLE_PLUGIN_VERSIE in qbicle.php, "Stable tag:" en de
 * changelog in readme.txt; deze controle weigert als die niet gelijk zijn.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { controleerWpPlugin, wpPluginVersie, wpPluginZip } from '../apps/web/src/wpzip.ts';

const map = join(import.meta.dirname, '../wordpress-plugin/qbicle');
const fout = controleerWpPlugin(map);
// Syntaxcontrole met PHP, als PHP op deze computer staat (anders slaan we hem over en zeggen dat).
const php = spawnSync('php', ['-v'], { encoding: 'utf8' });
if (php.status === 0) {
  for (const n of readdirSync(map).filter((x) => x.endsWith('.php'))) {
    const r = spawnSync('php', ['-l', join(map, n)], { encoding: 'utf8' });
    if (r.status !== 0) fout.push(`${n}: ${r.stdout || r.stderr}`.trim());
  }
} else {
  console.log('Let op: PHP staat niet op deze computer, de syntaxcontrole (php -l) is overgeslagen.');
}
if (fout.length) {
  console.error('De plug-in is niet in orde:\n- ' + fout.join('\n- '));
  process.exit(1);
}
const versie = wpPluginVersie(map);
mkdirSync('dist', { recursive: true });
const uit = join('dist', `qbicle-wordpress-${versie}.zip`);
writeFileSync(uit, wpPluginZip(map));
console.log(`Klaar: ${uit} (versie ${versie}). Installeren: WordPress > Plugins > Nieuwe plug-in > Plug-in uploaden.`);
