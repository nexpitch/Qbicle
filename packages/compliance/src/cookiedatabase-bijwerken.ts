import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cookieDbFromCsv, type CookieDbFile } from './cookiedatabase.ts';

/**
 * Ververst data/open-cookie-database.json uit de Open Cookie Database
 * (github.com/jkwakman/Open-Cookie-Database, Apache 2.0).
 *
 *   npm run cookies:bijwerken             schrijft naar packages/compliance/data/
 *   npm run cookies:bijwerken -- pad.json schrijft naar een ander bestand
 *
 * Draait los van de checks (bijvoorbeeld maandelijks). We leggen de commit vast,
 * zodat altijd na te gaan is welke versie we gebruikten. Lijkt de nieuwe lijst
 * veel kleiner dan verwacht, dan stopt het script zonder iets te overschrijven.
 */
const REPO = 'jkwakman/Open-Cookie-Database';
const MIN_AANTAL = 1500;

async function main() {
  const out = process.argv[2] ?? fileURLToPath(new URL('../data/open-cookie-database.json', import.meta.url));
  const headers = { 'user-agent': 'qbicle-cookies-bijwerken' };
  let commit: string | undefined;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=1&path=open-cookie-database.csv`, { headers });
    if (res.ok) commit = ((await res.json()) as Array<{ sha: string }>)[0]?.sha;
  } catch {
    // Geen commit bekend: we gebruiken de laatste versie op master.
  }
  const ref = commit ?? 'master';
  const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${ref}/open-cookie-database.csv`, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const cookies = cookieDbFromCsv(await res.text());
  if (cookies.length < MIN_AANTAL) throw new Error(`maar ${cookies.length} cookies gevonden (verwacht ${MIN_AANTAL}+)`);
  const file: CookieDbFile = {
    bron: `https://github.com/${REPO}`,
    licentie: 'Apache-2.0, Copyright Jaap Kwakman en bijdragers. Alleen naam, platform, categorie en domein; beschrijvingen niet overgenomen.',
    commit,
    opgehaald: new Date().toISOString().slice(0, 10),
    aantal: cookies.length,
    cookies,
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(file).replace(/\},\{/g, '},\n{') + '\n');
  console.log(`Geschreven: ${out} (${cookies.length} cookies, commit ${commit?.slice(0, 7) ?? 'onbekend'})`);
}

main().catch((e) => {
  console.error(`Bijwerken mislukt, niets overschreven: ${(e as Error).message}`);
  process.exit(1);
});
