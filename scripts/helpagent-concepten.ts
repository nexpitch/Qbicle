/**
 * Conceptagent van de helpagent (2-12-2026). Draait wekelijks (.github/workflows/helpagent.yml)
 * of met de hand:
 *
 *   npm run helpagent:concepten -- --invoer leervragen.json      lessen uit een bestand (cockpit → Helpagent → Download)
 *   npm run helpagent:concepten                                  lessen ophalen bij QBICLE_HELPAGENT_URL met QBICLE_HELPAGENT_TOKEN
 *   npm run helpagent:concepten -- --droog                       zonder model: laat alleen zien wat hij zou doen
 *
 * Wat hij doet, per les (meest gevraagd eerst, standaard 5):
 *  1. Zoekt bronnen: de helpartikelen, docs/*.md en config-bestanden (zoals config/abonnementen.json),
 *     plus de id's uit het bronnenregister (config/bronnen.json). Niets van internet, geen klantgegevens.
 *  2. Vraagt het model om óf zoekwoorden toe te voegen aan een bestaand artikel, óf een nieuw artikel
 *     te schrijven, alleen uit die bronnen, met bronverwijzing. Geen bron? Dan geen artikel: de les
 *     komt als "gat in de kennisbank" in de samenvatting.
 *  3. Controleert het resultaat: bronnen bestaan en zijn meegegeven, DNS-waarden, bedragen en termijnen
 *     staan letterlijk in een bron (zelfde citaatcontrole als de helpagent), het artikel is geldig.
 *
 * Hij schrijft alleen in packages/help/artikelen. Een mens keurt daarna in de PR volgens de
 * risicoregel (npm run helpagent:risico, docs/helpagent.md). Hij voegt nooit zelf samen.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { controleerWaarden, type LeerOverzicht } from '@qbicle/assistent';
import { artikelen, leesArtikel, maakZoeker, ONDERWERPEN } from '@qbicle/help';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARTIKELEN = join(ROOT, 'packages/help/artikelen');

interface Bron {
  id: string;
  titel: string;
  trefwoorden: string[];
  tekst: string;
}

function arg(naam: string): string | undefined {
  const i = process.argv.indexOf(`--${naam}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/** Alle bronnen die de conceptagent mag gebruiken: alleen wat in de repository staat. */
export function verzamelBronnen(): Bron[] {
  const uit: Bron[] = [];
  for (const a of artikelen()) {
    uit.push({ id: `packages/help/artikelen/${a.slug}.md`, titel: a.titel, trefwoorden: a.trefwoorden, tekst: `${a.samenvatting}\n\n${a.tekst}` });
  }
  const docs = join(ROOT, 'docs');
  for (const f of readdirSync(docs).filter((x) => x.endsWith('.md'))) {
    const tekst = readFileSync(join(docs, f), 'utf8');
    const titel = /^#\s+(.+)$/m.exec(tekst)?.[1] ?? f;
    uit.push({ id: `docs/${f}`, titel, trefwoorden: [], tekst });
  }
  for (const f of ['config/abonnementen.json', 'config/bronnen.json']) {
    if (existsSync(join(ROOT, f))) uit.push({ id: f, titel: f, trefwoorden: f.includes('abonnement') ? ['prijs', 'kosten', 'pakket', 'abonnement', 'domein', 'opzeggen'] : ['bron', 'bronnen'], tekst: readFileSync(join(ROOT, f), 'utf8') });
  }
  return uit;
}

const PRIJS = /€|\b(?:kost\w*|prijs\w*|pakket\w*|abonnement\w*|opzeg\w*|betal\w*|factu\w*|proef\w*)\b/i;

export function bronnenVoor(vraag: string, alle: Bron[], zoeker = maakZoeker(alle)): Bron[] {
  const gekozen = zoeker.zoek(vraag, 6).treffers.map((t) => t.doc);
  if (PRIJS.test(vraag)) {
    const abo = alle.find((b) => b.id === 'config/abonnementen.json');
    if (abo && !gekozen.includes(abo)) gekozen.push(abo);
  }
  return gekozen;
}

const SYSTEEM = `Je schrijft de kennisbank van Qbicle, een platform dat MKB-bedrijven laat zien hoe veilig en actueel hun internetgerichte systemen zijn. De helpagent van Qbicle antwoordt alleen uit deze kennisbank.

Je krijgt een vraag die klanten stelden en waar de helpagent geen goed antwoord op had, plus bronnen uit de repository van Qbicle (tussen <bronnen> en </bronnen>). Dat zijn je enige bronnen.

Kies één actie:
- "trefwoorden": een bestaand helpartikel (id begint met packages/help/artikelen/) beantwoordt de vraag al, maar werd niet gevonden. Geef de slug van dat artikel en hooguit 6 nieuwe zoekwoorden (de woorden die de klant gebruikte).
- "nieuw": geen artikel beantwoordt de vraag, maar de bronnen bevatten het antwoord wel. Schrijf een nieuw artikel.
- "geen_bron": de bronnen bevatten het antwoord niet. Schrijf dan niets. Gok nooit.

Regels voor een nieuw artikel:
1. Alleen feiten uit de bronnen. Geen eigen kennis, geen beloftes die er niet staan.
2. Neem DNS-waarden, bedragen, termijnen en aantallen letterlijk over uit een bron.
3. Noem in bronnen de id's van de bronnen die je gebruikte (minstens één).
4. Gewone taal voor iemand zonder securitykennis, korte zinnen, eerst het antwoord, dan de stappen. Markdown met hooguit ## kopjes, lijsten en **vet**. Geen HTML.
5. Geen uitleg over inbreken of aanvallen, geen juridisch advies.
6. slug: kleine letters, cijfers en streepjes. onderwerp: een van ${Object.keys(ONDERWERPEN).join(', ')}.

Antwoord met JSON volgens het schema.`;

const SCHEMA = {
  type: 'object',
  properties: {
    actie: { type: 'string', enum: ['trefwoorden', 'nieuw', 'geen_bron'] },
    reden: { type: 'string' },
    artikel_slug: { type: 'string' },
    nieuwe_trefwoorden: { type: 'array', items: { type: 'string' } },
    slug: { type: 'string' },
    titel: { type: 'string' },
    samenvatting: { type: 'string' },
    onderwerp: { type: 'string' },
    trefwoorden: { type: 'array', items: { type: 'string' } },
    tekst: { type: 'string' },
    bronnen: { type: 'array', items: { type: 'string' } },
  },
  required: ['actie', 'reden', 'artikel_slug', 'nieuwe_trefwoorden', 'slug', 'titel', 'samenvatting', 'onderwerp', 'trefwoorden', 'tekst', 'bronnen'],
  additionalProperties: false,
} as const;

interface Voorstel {
  actie: 'trefwoorden' | 'nieuw' | 'geen_bron';
  reden: string;
  artikel_slug: string;
  nieuwe_trefwoorden: string[];
  slug: string;
  titel: string;
  samenvatting: string;
  onderwerp: string;
  trefwoorden: string[];
  tekst: string;
  bronnen: string[];
}

const schoonRegel = (s: string, max: number) => s.replace(/[\r\n]+/g, ' ').replace(/[<>]/g, '').trim().slice(0, max);
const schoonWoord = (s: string) => s.toLowerCase().replace(/[,\r\n:<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

/** Zoekwoorden toevoegen aan de kop van een bestaand artikel. Geeft null als er niets nieuws bij komt. */
export function voegTrefwoordenToe(bestand: string, woorden: string[]): string | null {
  const kop = /^---\n([\s\S]*?)\n---\n/.exec(bestand);
  if (!kop) return null;
  const regel = /^trefwoorden:(.*)$/m.exec(kop[1]!);
  const huidig = (regel?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const erbij = [...new Set(woorden.map(schoonWoord))].filter((w) => w.length >= 3 && !huidig.includes(w)).slice(0, 6);
  if (!erbij.length) return null;
  const nieuweRegel = `trefwoorden: ${[...huidig, ...erbij].join(', ')}`;
  const nieuweKop = regel ? kop[1]!.replace(/^trefwoorden:.*$/m, nieuweRegel) : `${kop[1]}\n${nieuweRegel}`;
  return `---\n${nieuweKop}\n---\n${bestand.slice(kop[0].length)}`;
}

/** Controleert een nieuw artikel en maakt het bestand; gooit met een reden als het niet goed is. */
export function maakArtikelBestand(v: Voorstel, meegegeven: Bron[]): { slug: string; bestand: string } {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+){0,8}$/.test(v.slug) || v.slug.length > 60) throw new Error(`ongeldige slug "${v.slug}"`);
  if (existsSync(join(ARTIKELEN, `${v.slug}.md`))) throw new Error(`artikel ${v.slug} bestaat al`);
  if (!(v.onderwerp in ONDERWERPEN)) throw new Error(`onbekend onderwerp "${v.onderwerp}"`);
  const ids = new Set(meegegeven.map((b) => b.id));
  const bronnen = [...new Set(v.bronnen)];
  if (!bronnen.length) throw new Error('geen bronnen genoemd');
  const vreemd = bronnen.filter((b) => !ids.has(b));
  if (vreemd.length) throw new Error(`bronnen die niet zijn meegegeven: ${vreemd.join(', ')}`);
  if (/<[a-z!/]/i.test(v.tekst)) throw new Error('HTML in de tekst');
  if (v.tekst.length < 200 || v.tekst.length > 6000) throw new Error('tekst te kort of te lang');
  const teksten = meegegeven.filter((b) => bronnen.includes(b.id)).map((b) => b.tekst);
  const c = controleerWaarden(`${v.samenvatting}\n${v.tekst}`, teksten);
  if (!c.ok) throw new Error(`waarden staan niet in de genoemde bronnen: ${c.ontbrekend.map((x) => x.tekst).join(', ')}`);
  const kop = [
    `titel: ${schoonRegel(v.titel, 90)}`,
    `samenvatting: ${schoonRegel(v.samenvatting, 300)}`,
    `onderwerp: ${v.onderwerp}`,
    `trefwoorden: ${[...new Set(v.trefwoorden.map(schoonWoord).filter((w) => w.length >= 2))].slice(0, 15).join(', ')}`,
    'volgorde: 90',
    `bronnen: ${bronnen.join(', ')}`,
  ];
  const bestand = `---\n${kop.join('\n')}\n---\n${v.tekst.trim()}\n`;
  leesArtikel(v.slug, bestand); // gooit als het artikel niet geldig is
  return { slug: v.slug, bestand };
}

async function haalLessen(): Promise<LeerOverzicht> {
  const invoer = arg('invoer');
  if (invoer) return JSON.parse(readFileSync(invoer, 'utf8')) as LeerOverzicht;
  const url = process.env.QBICLE_HELPAGENT_URL?.trim();
  const token = process.env.QBICLE_HELPAGENT_TOKEN?.trim();
  if (!url || !token) throw new Error('Geen --invoer en geen QBICLE_HELPAGENT_URL/QBICLE_HELPAGENT_TOKEN.');
  const res = await fetch(`${url.replace(/\/$/, '')}/api/v1/intern/helpagent/leervragen?weken=1`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Lessen ophalen mislukt: HTTP ${res.status}`);
  return (await res.json()) as LeerOverzicht;
}

async function main() {
  const droog = process.argv.includes('--droog');
  const max = Math.max(1, Math.min(10, Number(arg('max')) || 5));
  const samenvattingPad = arg('samenvatting');
  const lessen = await haalLessen();
  const alle = verzamelBronnen();
  const zoeker = maakZoeker(alle);
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!droog && !key) throw new Error('ANTHROPIC_API_KEY ontbreekt (of gebruik --droog).');
  const client = key ? new Anthropic({ apiKey: key, maxRetries: 3, timeout: 120_000 }) : null;
  const model = process.env.QBICLE_HELPAGENT_CONCEPT_MODEL?.trim() || 'claude-sonnet-5-5';

  const regels: string[] = [];
  const gaten: string[] = [];
  const kandidaten = lessen.onderwerpen.slice(0, max);
  for (const les of kandidaten) {
    const bronnen = bronnenVoor(les.vraag, alle, zoeker);
    const kop = `**${les.vraag}** (${les.aantal}×)`;
    if (droog || !client) {
      regels.push(`- ${kop}: zou ${bronnen.length} bron(nen) gebruiken: ${bronnen.map((b) => b.id).join(', ') || 'geen'}`);
      continue;
    }
    if (!bronnen.length) {
      gaten.push(`- ${kop}: geen enkele bron gevonden`);
      continue;
    }
    const res = await client.messages.create({
      model,
      max_tokens: 4000,
      system: SYSTEEM,
      messages: [
        {
          role: 'user',
          content: `<bronnen>\n${JSON.stringify(bronnen.map((b) => ({ id: b.id, titel: b.titel, tekst: b.tekst.slice(0, 12_000) })))}\n</bronnen>\n\nVraag van klanten (geschoond, ${les.aantal} keer gesteld): ${les.vraag}`,
        },
      ],
      output_config: { format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
    } as Anthropic.MessageCreateParamsNonStreaming);
    const tekst = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
    let v: Voorstel;
    try {
      v = JSON.parse(tekst) as Voorstel;
    } catch {
      regels.push(`- ${kop}: geen geldig antwoord van het model, overgeslagen`);
      continue;
    }
    try {
      if (v.actie === 'geen_bron') {
        gaten.push(`- ${kop}: ${schoonRegel(v.reden, 200)}`);
      } else if (v.actie === 'trefwoorden') {
        const pad = join(ARTIKELEN, `${v.artikel_slug.replace(/^packages\/help\/artikelen\//, '').replace(/\.md$/, '')}.md`);
        if (!/^[a-z0-9-]+$/.test(v.artikel_slug.replace(/^packages\/help\/artikelen\//, '').replace(/\.md$/, '')) || !existsSync(pad)) throw new Error(`artikel ${v.artikel_slug} bestaat niet`);
        const nieuw = voegTrefwoordenToe(readFileSync(pad, 'utf8'), v.nieuwe_trefwoorden);
        if (!nieuw) throw new Error('geen nieuwe zoekwoorden');
        writeFileSync(pad, nieuw);
        regels.push(`- ${kop}: zoekwoorden toegevoegd aan \`${pad.slice(ROOT.length + 1)}\` (${schoonRegel(v.reden, 160)})`);
      } else {
        const a = maakArtikelBestand(v, bronnen);
        writeFileSync(join(ARTIKELEN, `${a.slug}.md`), a.bestand);
        regels.push(`- ${kop}: nieuw conceptartikel \`packages/help/artikelen/${a.slug}.md\` uit ${v.bronnen.map((b) => `\`${b}\``).join(', ')}`);
      }
    } catch (err) {
      regels.push(`- ${kop}: niet overgenomen (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  const md = [
    `## Helpagent: lessen van de week (vanaf ${lessen.vanaf})`,
    '',
    `${lessen.totaal} vragen zonder goed antwoord, ${lessen.onderwerpen.length} verschillende. De ${kandidaten.length} meest gestelde zijn bekeken${droog ? ' (droog, zonder model)' : ''}.`,
    '',
    ...(regels.length ? regels : ['- Geen wijzigingen.']),
    '',
    '### Gaten in de kennisbank (geen bron gevonden)',
    '',
    ...(gaten.length ? gaten : ['- Geen.']),
    '',
    'Keuren: zie het risicolabel van deze PR en docs/helpagent.md. Oranje en rood keurt altijd een mens.',
  ].join('\n');
  if (samenvattingPad) writeFileSync(samenvattingPad, md);
  console.log(md);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
