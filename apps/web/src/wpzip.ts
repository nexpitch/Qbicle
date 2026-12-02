import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipMap } from './zip.ts';

/**
 * De Qbicle-plug-in voor WordPress als zip, plus een controle op de dingen die WordPress en wij eisen.
 * Gebruikt door de downloadknop (/downloads/qbicle-wordpress.zip) en door `npm run wp:zip`.
 */

export function wpPluginVersie(map: string): string {
  const kop = readFileSync(join(map, 'qbicle.php'), 'utf8');
  const m = /^\s*\*\s*Version:\s*([0-9][0-9A-Za-z.-]*)\s*$/m.exec(kop);
  if (!m) throw new Error('Geen "Version:" in de kop van qbicle.php');
  return m[1]!;
}

export const wpPluginZip = (map: string): Uint8Array => zipMap(map, 'qbicle');

/** Verboden in de plug-in: debuguitvoer, code uitvoeren, op afstand iets laten doen. */
const VERBODEN: [RegExp, string][] = [
  [/\bvar_dump\s*\(/, 'var_dump'],
  [/\bprint_r\s*\(/, 'print_r'],
  [/\berror_log\s*\(/, 'error_log'],
  [/\b(?:shell_exec|exec|system|passthru|proc_open|popen)\s*\(/, 'commando uitvoeren'],
  [/\beval\s*\(/, 'eval'],
  [/\bbase64_decode\s*\(/, 'base64_decode'],
  [/\b(?:dbDelta|CREATE\s+TABLE|DROP\s+TABLE|ALTER\s+TABLE)\b/i, 'eigen databasetabellen'],
  [/\bregister_rest_route\s*\(/, 'eigen REST-eindpunt (niets mag binnenkomen)'],
  [/wp_ajax_nopriv_/, 'AJAX zonder inlog'],
  [/http:\/\/(?!\.\.\.)/, 'http:// zonder s'],
  [/\b(?:qbw_|sk_live_|test_[A-Za-z0-9]{20,})/, 'iets dat op een sleutel lijkt'],
];

/** Lijst met problemen; leeg = in orde. */
export function controleerWpPlugin(map: string): string[] {
  const fout: string[] = [];
  const bestanden = readdirSync(map).filter((n) => !n.startsWith('.'));
  for (const nodig of ['qbicle.php', 'readme.txt', 'uninstall.php']) if (!bestanden.includes(nodig)) fout.push(`${nodig} ontbreekt`);
  if (fout.length) return fout;
  const versie = wpPluginVersie(map);
  const hoofd = readFileSync(join(map, 'qbicle.php'), 'utf8');
  const readme = readFileSync(join(map, 'readme.txt'), 'utf8');
  if (!hoofd.includes(`define('QBICLE_PLUGIN_VERSIE', '${versie}')`)) fout.push(`QBICLE_PLUGIN_VERSIE is niet ${versie}`);
  if (!new RegExp(`^Stable tag:\\s*${versie.replace(/\./g, '\\.')}\\s*$`, 'm').test(readme)) fout.push(`Stable tag in readme.txt is niet ${versie}`);
  if (!readme.includes(`= ${versie} =`)) fout.push(`Changelog in readme.txt mist ${versie}`);
  for (const veld of ['Plugin Name:', 'Requires at least:', 'Requires PHP:', 'License:', 'Text Domain:']) if (!hoofd.includes(veld)) fout.push(`kop qbicle.php mist ${veld}`);
  const uninstall = readFileSync(join(map, 'uninstall.php'), 'utf8');
  if (!uninstall.includes('WP_UNINSTALL_PLUGIN')) fout.push('uninstall.php controleert WP_UNINSTALL_PLUGIN niet');

  const opgeslagen = new Set<string>();
  for (const n of bestanden.filter((x) => x.endsWith('.php'))) {
    const code = readFileSync(join(map, n), 'utf8');
    if (!/if\s*\(\s*!\s*defined\(\s*'(ABSPATH|WP_UNINSTALL_PLUGIN)'\s*\)\s*\)/.test(code)) fout.push(`${n}: geen ABSPATH-controle bovenaan`);
    for (const [re, wat] of VERBODEN) if (re.test(code)) fout.push(`${n}: ${wat}`);
    // Elke actie via admin-post: rechten én nonce.
    for (const m of code.matchAll(/add_action\(\s*'admin_post_([a-z_]+)'[\s\S]*?\n\}\);/g)) {
      if (!m[0].includes("current_user_can('manage_options')")) fout.push(`${n}: admin_post_${m[1]} zonder rechtencontrole`);
      if (!m[0].includes(`check_admin_referer('${m[1]}')`)) fout.push(`${n}: admin_post_${m[1]} zonder nonce`);
    }
    for (const m of code.matchAll(/(?:update_option|add_option)\(\s*([A-Z_]+|'[a-z_]+')/g)) opgeslagen.add(m[1]!);
    for (const m of code.matchAll(/set_transient\(\s*'([a-z_]+)'/g)) if (!uninstall.includes(`delete_transient('${m[1]}')`)) fout.push(`uninstall.php ruimt transient ${m[1]} niet op`);
  }
  // Constanten terugvertalen naar optienamen.
  const alles = bestanden.filter((x) => x.endsWith('.php')).map((n) => readFileSync(join(map, n), 'utf8')).join('\n');
  for (const o of opgeslagen) {
    const naam = o.startsWith("'") ? o.slice(1, -1) : (new RegExp(`(?:const\\s+${o}\\s*=|define\\(\\s*'${o}'\\s*,)\\s*'([a-z_]+)'`).exec(alles)?.[1] ?? o);
    if (!uninstall.includes(`delete_option('${naam}')`)) fout.push(`uninstall.php ruimt optie ${naam} niet op`);
  }
  return fout;
}
