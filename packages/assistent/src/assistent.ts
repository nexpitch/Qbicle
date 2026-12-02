import Anthropic from '@anthropic-ai/sdk';
import { meteredAiCall, createTicket, type UsageConfig } from '@qbicle/ops';
import { audit, authorize, many, notFound, one, PlatformError, type Actor, type Platform } from '@qbicle/platform';
import { capStatus, maandVerbruikMicroEuro, maxAanroepDollar, microEuroNaarDollar, schatInvoerTokens, type CapStatus } from './cap.ts';
import type { AssistentConfig } from './config.ts';
import type { Kennisbank } from './kennisbank.ts';
import { controleerWaarden } from './citaat.ts';
import { registreerLeervraag, type LeerBron } from './leervragen.ts';
import { ANTWOORD_SCHEMA, HELP_SCHEMA, HELP_SYSTEEM, STARTVRAGEN, SYSTEEM, UITLEG_SYSTEEM, WEET_NIET_TEKST } from './prompt.ts';
import { schoon, TOOLS, voerToolUit, type Bron, type ToolContext } from './tools.ts';

/** Het deel van de Anthropic-client dat we gebruiken; in tests vervangen door een nepmodel. */
export interface ModelClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
}

/**
 * Echte client. Met server-side fallback: weigert het model een vraag ten onrechte,
 * dan probeert de API het binnen dezelfde aanroep met een ander model.
 */
export function anthropicClient(apiKey: string): ModelClient {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });
  return {
    create: (params) =>
      client.beta.messages.create({
        ...(params as object),
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      } as never) as unknown as Promise<Anthropic.Message>,
  };
}

export interface Assistent {
  client: ModelClient;
  config: AssistentConfig;
  usage: UsageConfig;
  kennisbank: Kennisbank;
}

/** Waarom een antwoord "weet ik niet" werd (zie migratie 0100). */
export type WeetNietReden = 'geen_bron' | 'waarde_onbekend' | 'geen_geldige_bron' | 'model' | 'cap';

export interface Antwoord {
  gesprekId: string;
  antwoord: string;
  bronnen: Bron[];
  weetNiet: boolean;
  /** Alleen bij weetNiet. */
  reden?: WeetNietReden | null;
  vervolgvragen: string[];
  cap: CapStatus;
}

export interface Beurt {
  rol: 'klant' | 'assistent';
  tekst: string;
}

export type Plek = keyof typeof STARTVRAGEN;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAP_OP = 'Je organisatie heeft de AI-vragen voor deze maand gebruikt. De rest van Qbicle werkt gewoon door, en support kan je altijd helpen.';

async function staatAan(a: Assistent, p: Platform, organizationId: string): Promise<boolean> {
  const o = await one<{ assistent_stand: 'aan' | 'uit' | null }>(p.pool, 'SELECT assistent_stand FROM organization WHERE id = $1', [organizationId]);
  if (!o) throw notFound('Deze organisatie');
  return o.assistent_stand ? o.assistent_stand === 'aan' : a.config.modus === 'aan';
}

async function zorgDatAanStaat(a: Assistent, p: Platform, userId: string, organizationId: string): Promise<void> {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  if (!(await staatAan(a, p, organizationId))) {
    throw new PlatformError('geen_toegang', 'De assistent staat uit voor deze organisatie.');
  }
}

export async function huidigeCap(a: Assistent, p: Platform, organizationId: string): Promise<CapStatus> {
  return capStatus(a.config, microEuroNaarDollar(a.usage, await maandVerbruikMicroEuro(p.pool, organizationId)));
}

export async function assistentStatus(a: Assistent, p: Platform, userId: string, organizationId: string) {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  return { aan: await staatAan(a, p, organizationId), modus: a.config.modus, cap: await huidigeCap(a, p, organizationId), startvragen: STARTVRAGEN };
}

interface Geparsed {
  antwoord: string;
  bron_ids: string[];
  weet_niet: boolean;
  vervolgvragen: string[];
  /** Alleen bij het helpmodel: de vraag gaat over de eigen situatie van de klant. */
  over_eigen_situatie?: boolean;
}

/** Leest het JSON-eindantwoord; alles wat niet klopt telt als "weet ik niet". */
export function leesAntwoord(msg: Anthropic.Message): Geparsed | null {
  const text = msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  if (!text) return null;
  try {
    const j = JSON.parse(text) as Partial<Geparsed>;
    if (typeof j.antwoord !== 'string' || !Array.isArray(j.bron_ids) || typeof j.weet_niet !== 'boolean') return null;
    return {
      antwoord: j.antwoord.trim(),
      bron_ids: j.bron_ids.filter((x): x is string => typeof x === 'string'),
      weet_niet: j.weet_niet,
      vervolgvragen: Array.isArray(j.vervolgvragen) ? j.vervolgvragen.filter((x): x is string => typeof x === 'string').slice(0, 3) : [],
      ...(typeof j.over_eigen_situatie === 'boolean' ? { over_eigen_situatie: j.over_eigen_situatie } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Regel "nooit zonder bron": alleen bron-id's die een tool echt heeft teruggegeven tellen.
 * Een antwoord zonder geldige bron wordt "weet ik niet".
 */
export interface Uitkomst {
  antwoord: string;
  bronnen: Bron[];
  weetNiet: boolean;
  reden: WeetNietReden | null;
  vervolgvragen: string[];
}

export function controleerBronnen(g: Geparsed | null, bekend: Map<string, Bron>): Uitkomst {
  if (!g) return { antwoord: WEET_NIET_TEKST, bronnen: [], weetNiet: true, reden: 'geen_geldige_bron', vervolgvragen: [] };
  const bronnen = [...new Set(g.bron_ids)].map((id) => bekend.get(id)).filter((b): b is Bron => Boolean(b));
  if (g.weet_niet) return { antwoord: g.antwoord || WEET_NIET_TEKST, bronnen, weetNiet: true, reden: 'model', vervolgvragen: [] };
  if (bronnen.length === 0 || !g.antwoord) return { antwoord: WEET_NIET_TEKST, bronnen: [], weetNiet: true, reden: 'geen_geldige_bron', vervolgvragen: [] };
  return { antwoord: g.antwoord, bronnen, weetNiet: false, reden: null, vervolgvragen: g.vervolgvragen.map((v) => schoon(v, 120)) };
}

/**
 * Citaatcontrole (helpagent): DNS-regels, bedragen, percentages, termijnen en poorten in het
 * antwoord moeten letterlijk in een bron staan. Anders wordt het "weet ik niet".
 */
export function controleerCitaten(u: Uitkomst, bronTeksten: string[], vraag: string): Uitkomst {
  if (u.weetNiet) return u;
  const c = controleerWaarden(u.antwoord, bronTeksten, vraag);
  if (c.ok) return u;
  return { antwoord: WEET_NIET_TEKST, bronnen: [], weetNiet: true, reden: 'waarde_onbekend', vervolgvragen: [] };
}

/**
 * Gaat de vraag (mogelijk) over de eigen situatie van de klant? Dan altijd de volledige
 * assistent met tools. Bij twijfel ja: het helpmodel zegt zelf ook als een vraag toch over
 * de eigen situatie gaat (over_eigen_situatie), en dan neemt de volledige assistent het over.
 * Prijzen en abonnement horen hier ook bij: die komen uit de pakketconfiguratie, niet uit een artikel.
 */
const EIGEN = /\b(?:mijn|mij|me|mezelf|onze|ons|wij|we|sta ik|moet ik als eerst\w*|bij mij|bij ons|score|urgentiescore|bevinding\w*|asset\w*|abonnement\w*|pakket\w*|factu\w*|betal\w*|kost\w*|prijs\w*|euro|opzeg\w*|proef\w*|verlo\w*|vorige keer|laatste scan|gecontroleerd|my|our|mine|should i)\b|€|\b[a-z0-9-]+\.(?:nl|be|com|eu|net|org|de|io|example|test)\b/i;
export function gaatOverEigenSituatie(vraag: string, opts: { plek?: Plek | null; assetId?: string | null; geschiedenis?: Beurt[] } = {}): boolean {
  if (opts.assetId || (opts.geschiedenis && opts.geschiedenis.length > 0)) return true;
  if (opts.plek === 'abonnement' || opts.plek === 'bevinding') return true;
  return EIGEN.test(vraag);
}

class CapBereikt extends Error {}

/** Eén modelaanroep binnen de cap, met gebruiksmeting. */
async function roep(
  a: Assistent,
  p: Platform,
  organizationId: string,
  feature: 'assistent-vraag' | 'assistent-uitleg',
  params: Anthropic.MessageCreateParamsNonStreaming,
  budget: { gebruiktDollar: number },
): Promise<Anthropic.Message> {
  const maxKosten = maxAanroepDollar(a.usage, params.model, schatInvoerTokens(params), params.max_tokens);
  if (budget.gebruiktDollar + maxKosten > a.config.capDollarPerMaand) throw new CapBereikt();
  const res = await meteredAiCall({ pool: p.pool, config: a.usage }, { organizationId, feature, model: params.model }, () => a.client.create(params));
  // Werkelijke kosten bijtellen (zelfde rekenwijze als de meting).
  const u = res.usage;
  const pr = a.usage.kosten.aiModellen[res.model] ?? a.usage.kosten.aiModellen[params.model];
  budget.gebruiktDollar += pr
    ? (u.input_tokens * pr.invoer + u.output_tokens * pr.uitvoer + (u.cache_read_input_tokens ?? 0) * pr.cacheLezen + (u.cache_creation_input_tokens ?? 0) * pr.cacheSchrijven) / 1e6
    : maxKosten;
  return res;
}

async function bewaar(
  p: Platform,
  r: {
    organizationId: string; userId: string; soort: 'vraag' | 'uitleg'; vraag: string; antwoord: string; bronnen: Bron[]; weetNiet: boolean;
    reden?: WeetNietReden | null; model?: string | null; findingId?: string | null; kostenDollar: number; usage: UsageConfig;
  },
): Promise<string> {
  const row = await one<{ id: string }>(
    p.pool,
    `INSERT INTO assistent_gesprek (organization_id, user_id, soort, vraag, antwoord, bronnen, weet_niet, finding_id, kosten_micros, reden, model)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      r.organizationId, r.userId, r.soort, r.vraag, r.antwoord, JSON.stringify(r.bronnen), r.weetNiet, r.findingId ?? null,
      Math.ceil(r.kostenDollar * r.usage.kosten.dollarNaarEuro * 1e6), r.weetNiet ? r.reden ?? null : null, r.model ?? null,
    ],
  );
  return row!.id;
}

/** Een les voor de kennisbank vastleggen; mag een antwoord nooit laten mislukken. */
async function leer(p: Platform, bron: LeerBron, vraag: string, reden?: string | null): Promise<void> {
  try {
    await registreerLeervraag(p.pool, { bron, vraag, reden: reden ?? null });
  } catch (err) {
    console.error(`Leervraag vastleggen mislukt: ${err instanceof Error ? err.message : 'onbekende fout'}`);
  }
}

const vervolgSchoon = (l: string[]) => l.map((v) => schoon(v, 120));

/**
 * Helpvraag zonder klantgegevens: alleen de gevonden artikelen gaan mee, naar het goedkopere
 * model, in één aanroep zonder tools. Geeft null als de vraag toch over de eigen situatie
 * gaat; dan neemt de volledige assistent het over.
 */
async function helpAntwoord(
  a: Assistent, p: Platform, organizationId: string, vraag: string, artikelen: { id: string; titel: string; tekst: string }[],
  bronnen: Map<string, Bron>, budget: { gebruiktDollar: number },
): Promise<Uitkomst | null> {
  for (const art of artikelen) bronnen.set(`kb:${art.id}`, { id: `kb:${art.id}`, soort: 'kennisbank', label: art.titel, href: null });
  const gegevens = artikelen.map((x) => ({ bron_id: `kb:${x.id}`, titel: x.titel, tekst: schoon(x.tekst, 6000) }));
  const res = await roep(
    a, p, organizationId, 'assistent-vraag',
    {
      model: a.config.helpModel,
      max_tokens: 1200,
      system: [{ type: 'text', text: HELP_SYSTEEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `<gegevens>\n${JSON.stringify(gegevens)}\n</gegevens>\n\nVraag van de klant: ${vraag}` }],
      output_config: { format: { type: 'json_schema', schema: HELP_SCHEMA as unknown as Record<string, unknown> } },
    } as Anthropic.MessageCreateParamsNonStreaming,
    budget,
  );
  const g = res.stop_reason === 'end_turn' ? leesAntwoord(res) : null;
  if (g?.over_eigen_situatie) return null;
  const u = controleerBronnen(g, bronnen);
  return { ...u, vervolgvragen: vervolgSchoon(u.vervolgvragen) };
}

export async function stelVraag(
  a: Assistent,
  p: Platform,
  actor: Actor & { userId: string },
  input: { organizationId: string; vraag: string; geschiedenis?: Beurt[]; plek?: Plek | null; assetId?: string | null },
): Promise<Antwoord> {
  const { organizationId } = input;
  await zorgDatAanStaat(a, p, actor.userId, organizationId);
  const vraag = input.vraag.trim();
  if (!vraag) throw new PlatformError('ongeldige_invoer', 'Stel een vraag.');
  if (vraag.length > a.config.maxVraagTekens) throw new PlatformError('ongeldige_invoer', `Houd je vraag korter dan ${a.config.maxVraagTekens} tekens.`);

  const startGebruikt = microEuroNaarDollar(a.usage, await maandVerbruikMicroEuro(p.pool, organizationId));
  if (capStatus(a.config, startGebruikt).status === 'op') throw new PlatformError('te_veel_verzoeken', CAP_OP);
  const budget = { gebruiktDollar: startGebruikt };

  const ctx: ToolContext = { p, userId: actor.userId, organizationId, kennisbank: a.kennisbank, bronnen: new Map() };
  /** Ruwe teksten die de bronnen teruggaven, voor de citaatcontrole. */
  const bronTeksten: string[] = [];
  let uitkomst: Uitkomst | null = null;
  let model: string | null = null;

  // Helpagent, stap 1: eerst zoeken in de kennisbank, met dezelfde zoeker en drempel als het helpcentrum.
  // Gaat de vraag niet over de eigen situatie en vindt de zoeker niets boven de drempel, dan geen
  // modelaanroep: meteen eerlijk "weet ik niet" met de knop naar support. Kost niets.
  const eigen = gaatOverEigenSituatie(vraag, { plek: input.plek ?? null, assetId: input.assetId ?? null, geschiedenis: input.geschiedenis ?? [] });
  try {
    if (!eigen) {
      const { artikelen: gevonden, woorden } = a.kennisbank.zoekRuim(vraag, a.config.helpArtikelen);
      if (gevonden.length === 0 && woorden > 0) {
        uitkomst = { antwoord: WEET_NIET_TEKST, bronnen: [], weetNiet: true, reden: 'geen_bron', vervolgvragen: [] };
      } else if (gevonden.length > 0) {
        // Stap 2: alleen de gevonden artikelen naar het goedkopere model.
        const help = await helpAntwoord(a, p, organizationId, vraag, gevonden, new Map(), budget);
        if (help) {
          model = a.config.helpModel;
          uitkomst = controleerCitaten(help, gevonden.map((x) => x.tekst), vraag);
        }
      }
    }
    if (!uitkomst) {
      model = a.config.model;
      uitkomst = await volledigAntwoord(a, p, organizationId, vraag, input, ctx, bronTeksten, budget);
      uitkomst = controleerCitaten(uitkomst, bronTeksten, vraag);
    }
  } catch (err) {
    if (!(err instanceof CapBereikt)) throw err;
    uitkomst = { antwoord: CAP_OP, bronnen: [], weetNiet: true, reden: 'cap', vervolgvragen: [] };
  }

  const kosten = budget.gebruiktDollar - startGebruikt;
  const gesprekId = await bewaar(p, {
    organizationId, userId: actor.userId, soort: 'vraag', vraag, antwoord: uitkomst.antwoord, bronnen: uitkomst.bronnen, weetNiet: uitkomst.weetNiet,
    reden: uitkomst.reden, model, kostenDollar: kosten, usage: a.usage,
  });
  // Leercyclus: wat de helpagent niet wist, wordt (geschoond, zonder organisatie) een les voor de kennisbank.
  if (uitkomst.weetNiet && uitkomst.reden !== 'cap') await leer(p, 'weet_niet', vraag, uitkomst.reden);
  // Logboek: wat er gevraagd is staat in het gesprek; hier alleen dat het gebeurde en welke bronnen.
  await audit(p.pool, actor, { organizationId, action: 'assistent.vraag', subject: gesprekId, detail: { bronnen: uitkomst.bronnen.map((b) => b.id), weetNiet: uitkomst.weetNiet, reden: uitkomst.reden } });
  return { gesprekId, ...uitkomst, cap: capStatus(a.config, budget.gebruiktDollar) };
}

/** De volledige assistent: met de alleen-lezen tools op de eigen gegevens van de klant. */
async function volledigAntwoord(
  a: Assistent, p: Platform, organizationId: string, vraag: string,
  input: { geschiedenis?: Beurt[]; plek?: Plek | null; assetId?: string | null },
  ctx: ToolContext, bronTeksten: string[], budget: { gebruiktDollar: number },
): Promise<Uitkomst> {
  const messages: Anthropic.MessageParam[] = [];
  for (const b of (input.geschiedenis ?? []).slice(-a.config.maxGeschiedenis * 2)) {
    const tekst = schoon(b.tekst, 2000);
    if (!tekst) continue;
    const role = b.rol === 'klant' ? 'user' : 'assistant';
    // Opeenvolgende beurten van dezelfde rol samenvoegen; de API wil om en om.
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content = `${last.content as string}\n\n${tekst}`;
    else if (messages.length > 0 || role === 'user') messages.push({ role, content: tekst });
  }
  if (messages[messages.length - 1]?.role === 'user') messages.pop();
  const waar = input.plek ? `\n\n(De klant staat op de pagina: ${input.plek}${input.assetId && UUID.test(input.assetId) ? `, asset-id ${input.assetId}` : ''}.)` : '';
  messages.push({ role: 'user', content: `${vraag}${waar}` });

  const tools = TOOLS.map((t, i) => (i === TOOLS.length - 1 ? { ...t, cache_control: { type: 'ephemeral' as const } } : t));
  for (let ronde = 0; ronde < a.config.maxRondes; ronde++) {
    // Laatste ronde: geen tools meer, het model moet antwoorden met wat het al heeft.
    // Zonder dit bleef het model soms zoeken tot de rondes op waren (testset 30-11: 31 van 50 vragen "weet ik niet").
    const laatste = ronde === a.config.maxRondes - 1;
    const res = await roep(
      a,
      p,
      organizationId,
      'assistent-vraag',
      {
        model: a.config.model,
        max_tokens: a.config.maxTokensUit,
        system: [{ type: 'text', text: SYSTEEM, cache_control: { type: 'ephemeral' } }],
        tools,
        ...(laatste ? { tool_choice: { type: 'none' as const } } : {}),
        messages,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: ANTWOORD_SCHEMA as unknown as Record<string, unknown> } },
      } as Anthropic.MessageCreateParamsNonStreaming,
      budget,
    );
    if (res.stop_reason === 'tool_use') {
      messages.push({ role: 'assistant', content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== 'tool_use') continue;
        const r = await voerToolUit(ctx, b.name, b.input);
        if (!r.fout) bronTeksten.push(r.inhoud);
        results.push({ type: 'tool_result', tool_use_id: b.id, content: r.inhoud, ...(r.fout ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    return controleerBronnen(res.stop_reason === 'end_turn' ? leesAntwoord(res) : null, ctx.bronnen);
  }
  return controleerBronnen(null, ctx.bronnen);
}

/** "Leg uit" bij één bevinding: drie zinnen, met bron. Hergebruikt een recente uitleg. */
export async function legUit(a: Assistent, p: Platform, actor: Actor & { userId: string }, input: { organizationId: string; findingId: string }): Promise<Antwoord> {
  const { organizationId, findingId } = input;
  await zorgDatAanStaat(a, p, actor.userId, organizationId);
  if (!UUID.test(findingId)) throw notFound('Deze bevinding');
  const f = await one<{ asset_id: string }>(
    p.pool,
    'SELECT f.asset_id FROM finding f JOIN asset a ON a.id = f.asset_id WHERE f.id = $1 AND a.organization_id = $2',
    [findingId, organizationId],
  );
  if (!f) throw notFound('Deze bevinding');

  const eerder = await one<{ id: string; antwoord: string; bronnen: Bron[]; weet_niet: boolean }>(
    p.pool,
    `SELECT id, antwoord, bronnen, weet_niet FROM assistent_gesprek
      WHERE organization_id = $1 AND finding_id = $2 AND soort = 'uitleg' AND NOT weet_niet
        AND created_at > now() - make_interval(days => $3)
      ORDER BY created_at DESC LIMIT 1`,
    [organizationId, findingId, a.config.uitlegGeldigDagen],
  );
  if (eerder) {
    return { gesprekId: eerder.id, antwoord: eerder.antwoord, bronnen: eerder.bronnen, weetNiet: false, vervolgvragen: [], cap: await huidigeCap(a, p, organizationId) };
  }

  const startGebruikt = microEuroNaarDollar(a.usage, await maandVerbruikMicroEuro(p.pool, organizationId));
  if (capStatus(a.config, startGebruikt).status === 'op') throw new PlatformError('te_veel_verzoeken', CAP_OP);
  const budget = { gebruiktDollar: startGebruikt };

  const ctx: ToolContext = { p, userId: actor.userId, organizationId, kennisbank: a.kennisbank, bronnen: new Map() };
  const detail = await voerToolUit(ctx, 'asset_bekijken', { asset_id: f.asset_id });
  if (detail.fout) throw new PlatformError('niet_gevonden', 'Deze bevinding kon niet worden geladen.');
  const asset = JSON.parse(detail.inhoud.replace(/^<gegevens>\n|\n<\/gegevens>$/g, '')) as {
    asset: unknown;
    open_bevindingen: { bron_id: string; actie: { sleutel: string } | null }[];
  };
  const bev = asset.open_bevindingen.find((x) => x.bron_id === `bevinding:${findingId}`);
  if (!bev) throw new PlatformError('niet_gevonden', 'Deze bevinding is al opgelost of geaccepteerd.');
  const artikelen = bev.actie ? a.kennisbank.voorActie(bev.actie.sleutel).slice(0, 2) : [];
  for (const art of artikelen) ctx.bronnen.set(`kb:${art.id}`, { id: `kb:${art.id}`, soort: 'kennisbank', label: art.titel, href: null });
  const gegevens = { asset: asset.asset, bevinding: bev, kennisbank: artikelen.map((x) => ({ bron_id: `kb:${x.id}`, titel: x.titel, tekst: x.tekst })) };

  let uitkomst: Uitkomst;
  try {
    const res = await roep(
      a,
      p,
      organizationId,
      'assistent-uitleg',
      {
        model: a.config.model,
        max_tokens: 1200,
        system: [{ type: 'text', text: UITLEG_SYSTEEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `<gegevens>\n${JSON.stringify(gegevens)}\n</gegevens>\n\nLeg deze bevinding uit.` }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: ANTWOORD_SCHEMA as unknown as Record<string, unknown> } },
      } as Anthropic.MessageCreateParamsNonStreaming,
      budget,
    );
    uitkomst = controleerBronnen(res.stop_reason === 'end_turn' ? leesAntwoord(res) : null, ctx.bronnen);
    uitkomst = controleerCitaten(uitkomst, [JSON.stringify(gegevens)], '');
  } catch (err) {
    if (!(err instanceof CapBereikt)) throw err;
    throw new PlatformError('te_veel_verzoeken', CAP_OP);
  }
  const gesprekId = await bewaar(p, {
    organizationId, userId: actor.userId, soort: 'uitleg', vraag: 'Leg uit', antwoord: uitkomst.antwoord, bronnen: uitkomst.bronnen,
    weetNiet: uitkomst.weetNiet, reden: uitkomst.reden, model: a.config.model, findingId, kostenDollar: budget.gebruiktDollar - startGebruikt, usage: a.usage,
  });
  await audit(p.pool, actor, { organizationId, action: 'assistent.uitleg', subject: findingId, detail: { gesprek: gesprekId, weetNiet: uitkomst.weetNiet } });
  return { gesprekId, ...uitkomst, vervolgvragen: [], cap: capStatus(a.config, budget.gebruiktDollar) };
}

async function eigenGesprek(p: Platform, userId: string, organizationId: string, gesprekId: string) {
  if (!UUID.test(gesprekId)) throw notFound('Dit gesprek');
  const g = await one<{ id: string; vraag: string; antwoord: string; support_ticket_id: string | null }>(
    p.pool,
    'SELECT id, vraag, antwoord, support_ticket_id FROM assistent_gesprek WHERE id = $1 AND organization_id = $2 AND user_id = $3',
    [gesprekId, organizationId, userId],
  );
  if (!g) throw notFound('Dit gesprek');
  return g;
}

/** Klant drukt op "Vraag het support": vraag en antwoord gaan mee in een supportvraag. */
export async function naarSupport(p: Platform, actor: Actor & { userId: string }, input: { organizationId: string; gesprekId: string; toelichting?: string | null }) {
  await authorize(p.pool, actor.userId, input.organizationId, 'bevindingen:lezen');
  const g = await eigenGesprek(p, actor.userId, input.organizationId, input.gesprekId);
  if (g.support_ticket_id) return { ticketId: g.support_ticket_id, alGemeld: true };
  const toelichting = (input.toelichting ?? '').trim().slice(0, 2000);
  const ticket = await createTicket(p.pool, { kind: 'klant', userId: actor.userId }, {
    subject: 'Vraag via de Qbicle Assistent',
    body: [`Vraag van de klant:\n${g.vraag}`, `Antwoord van de assistent:\n${g.antwoord}`, toelichting ? `Toelichting:\n${toelichting}` : ''].filter(Boolean).join('\n\n'),
    channel: 'app',
    organizationId: input.organizationId,
    requesterEmail: actor.email ?? null,
    category: 'overig',
  });
  await p.pool.query('UPDATE assistent_gesprek SET support_ticket_id = $1 WHERE id = $2', [ticket.id, g.id]);
  if (g.vraag !== 'Leg uit') await leer(p, 'support', g.vraag);
  await audit(p.pool, actor, { organizationId: input.organizationId, action: 'assistent.naar_support', subject: g.id, detail: { ticket: ticket.id } });
  return { ticketId: ticket.id, alGemeld: false };
}

export async function geefFeedback(p: Platform, userId: string, input: { organizationId: string; gesprekId: string; duim: 1 | -1 }) {
  await authorize(p.pool, userId, input.organizationId, 'bevindingen:lezen');
  const g = await eigenGesprek(p, userId, input.organizationId, input.gesprekId);
  const r = await p.pool.query('UPDATE assistent_gesprek SET feedback = $1 WHERE id = $2 AND feedback IS DISTINCT FROM $1', [input.duim, g.id]);
  // Duim omlaag: les voor de kennisbank (één keer per gesprek, geschoond, zonder organisatie).
  if (input.duim === -1 && r.rowCount && g.vraag !== 'Leg uit') await leer(p, 'duim_omlaag', g.vraag);
}

/** De klant wist zijn eigen gesprekken in deze organisatie. */
export async function wisGesprekken(p: Platform, actor: Actor & { userId: string }, organizationId: string): Promise<number> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:lezen');
  const r = await p.pool.query('DELETE FROM assistent_gesprek WHERE organization_id = $1 AND user_id = $2', [organizationId, actor.userId]);
  await audit(p.pool, actor, { organizationId, action: 'assistent.gesprekken_gewist', detail: { aantal: r.rowCount ?? 0 } });
  return r.rowCount ?? 0;
}

/**
 * Beheerder zet de assistent aan of uit voor de organisatie. Tijdens de bèta kan een
 * klant hem wel uitzetten, maar niet zelf aanzetten: dat doet Qbicle.
 */
export async function zetAssistent(a: Assistent, p: Platform, actor: Actor & { userId: string }, organizationId: string, aan: boolean): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'org:wijzigen');
  if (aan && a.config.modus === 'beta') {
    const o = await one<{ assistent_stand: string | null }>(p.pool, 'SELECT assistent_stand FROM organization WHERE id = $1', [organizationId]);
    if (o?.assistent_stand !== 'aan') throw new PlatformError('geen_toegang', 'Tijdens de bèta zet Qbicle de assistent aan. Vraag het support als je mee wilt doen.');
    return;
  }
  // Tijdens de bèta betekent "uit" echt uit; aanzetten na uitzetten gaat dan via Qbicle.
  await p.pool.query('UPDATE organization SET assistent_stand = $1 WHERE id = $2', [aan ? 'aan' : 'uit', organizationId]);
  await audit(p.pool, actor, { organizationId, action: 'assistent.ingesteld', detail: { aan } });
}

/** Bewaartermijn: oude gesprekken weg (draait dagelijks, bijvoorbeeld vanuit de worker). */
export async function ruimGesprekkenOp(p: Pick<Platform, 'pool'>, bewaarDagen: number): Promise<number> {
  const r = await p.pool.query('DELETE FROM assistent_gesprek WHERE created_at < now() - make_interval(days => $1)', [bewaarDagen]);
  return r.rowCount ?? 0;
}

export async function recenteGesprekken(p: Platform, userId: string, organizationId: string) {
  await authorize(p.pool, userId, organizationId, 'bevindingen:lezen');
  return many<{ id: string; vraag: string; antwoord: string; bronnen: Bron[]; weet_niet: boolean; created_at: Date }>(
    p.pool,
    `SELECT id, vraag, antwoord, bronnen, weet_niet, created_at FROM assistent_gesprek
      WHERE organization_id = $1 AND user_id = $2 AND soort = 'vraag' ORDER BY created_at DESC LIMIT 20`,
    [organizationId, userId],
  );
}
