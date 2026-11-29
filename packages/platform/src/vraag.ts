import Anthropic from '@anthropic-ai/sdk';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { bewakingVoor } from './bewaking.ts';
import { getDashboard } from './dashboard.ts';
import { PlatformError } from './errors.ts';
import { authorize } from './organizations.ts';
import { hit, type Limit } from './ratelimit.ts';

/**
 * Vraag Qbicle: uitleg in gewone taal over de eigen situatie van de klant.
 *
 * Grenzen (keuze Erik 29-11, punt 6 van de Intruder-analyse):
 * - alleen-lezen: het model krijgt geen tools en kan dus niets doen of wijzigen;
 * - het model ziet alleen een samenvatting van de gegevens van deze klant (score,
 *   acties, open signalen, nieuws, assets); geen namen, mailadressen of geheimen;
 * - we bewaren de vraag en het antwoord niet; de audit noteert alleen dát er een vraag was;
 * - zonder ANTHROPIC_API_KEY staat het uit, en de klant ziet dat eerlijk.
 */

export interface VraagAntwoord {
  /** Het antwoord in gewone taal, of een vaste zin als het model weigerde. */
  tekst: string;
  /** True als het model niet kon of wilde antwoorden (dan geen inhoud, wel een nette zin). */
  geweigerd: boolean;
}

/** Het taalmodel achter Vraag Qbicle. In tests vervangen door een nep-client. */
export interface VraagClient {
  beantwoord(input: { system: string; context: string; vraag: string }): Promise<VraagAntwoord>;
}

/** Zoveel vragen per klant per dag. Ruim voor normaal gebruik, begrenst de kosten. */
export const VRAAG_LIMIET: Limit = { bucket: 'vraag-org', max: 30, windowSeconds: 86400 };
export const MAX_VRAAG = 500;

export const MODEL = 'claude-opus-5-5';
const GEWEIGERD = 'Op deze vraag kan ik geen antwoord geven. Stel hem anders, of vraag het je IT-partner.';

export const SYSTEEM = `Je bent Vraag Qbicle, de uitleg-assistent in het Qbicle-dashboard. Qbicle laat Nederlandse MKB-bedrijven zien hoe het staat met de veiligheid van alles wat ze aan het internet hebben hangen (domeinen, mail, websites, certificaten, apparaten) en wat het eerst moet gebeuren.

Je krijgt een samenvatting van de gegevens van één klant in JSON, en een vraag van iemand van dat bedrijf. Zo antwoord je:
- Gebruik alleen de gegevens in de samenvatting. Staat iets er niet in, zeg dan eerlijk dat Qbicle dat (nog) niet weet of niet controleert. Verzin niets: geen lekken, versies, datums of cijfers die er niet staan.
- "Niet gecontroleerd" is niet hetzelfde als "in orde". Zeg dat als het ertoe doet.
- Schrijf in gewoon Nederlands, kort: meestal twee tot vijf zinnen. Geen jargon, tenzij de vraag erom vraagt; leg een vakterm dan in een paar woorden uit.
- Zeg bij een actie wie hem het beste kan doen (zelf, IT-partner of webbouwer), zoals in de samenvatting staat.
- Je kunt niets doen of wijzigen. Beloof dus geen acties; verwijs naar de knop of pagina in Qbicle als die er is.
- Geef geen stappen om systemen van anderen aan te vallen of lekken uit te proberen. Vragen over iets anders dan de veiligheid van dit bedrijf beantwoord je niet; zeg dan vriendelijk waar je wel bij helpt.
- Gebruik geen opmaak met sterretjes of kopjes; gewone zinnen en hooguit een korte opsomming met streepjes.`;

/** Echte client via de officiële SDK. Met server-side fallback bij een weigering. */
export class AnthropicVraagClient implements VraagClient {
  private client: Anthropic;
  constructor(apiKey: string, private model = MODEL) {
    this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  }
  async beantwoord(input: { system: string; context: string; vraag: string }): Promise<VraagAntwoord> {
    const res = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: input.system,
      messages: [
        {
          role: 'user',
          content: `<gegevens>\n${input.context}\n</gegevens>\n\n<vraag>\n${input.vraag}\n</vraag>`,
        },
      ],
    });
    if (res.stop_reason === 'refusal') return { tekst: GEWEIGERD, geweigerd: true };
    const tekst = res.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    return tekst ? { tekst, geweigerd: false } : { tekst: GEWEIGERD, geweigerd: true };
  }
}

export function vraagClientFromEnv(env: NodeJS.ProcessEnv = process.env): VraagClient | undefined {
  if (env.QBICLE_VRAAG_UIT === '1') return undefined;
  const key = env.ANTHROPIC_API_KEY?.trim();
  return key ? new AnthropicVraagClient(key, env.QBICLE_VRAAG_MODEL?.trim() || MODEL) : undefined;
}

const kort = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * De samenvatting die het model ziet. Bewust klein en zonder persoonsgegevens:
 * geen mailadressen van gebruikers, geen namen van wie iets afhandelde.
 */
export async function vraagContext(p: Platform, userId: string, organizationId: string, now = new Date()): Promise<Record<string, unknown>> {
  const d = await getDashboard(p, userId, organizationId, now);
  const b = await bewakingVoor(p.pool, organizationId);
  return {
    datum: now.toISOString().slice(0, 10),
    urgentie: { score: d.urgency, band: d.band.label, verhoogdDoorActiefMisbruik: d.bandRaisedByKev, vorigeKeer: d.urgencyBefore },
    dekking: d.coverage ? { procent: d.coverage.pct, waarschuwing: d.coverage.warning } : 'nog geen scan',
    laatsteScan: d.lastScanAt?.toISOString().slice(0, 10) ?? null,
    domeinen: d.domains,
    aantallen: d.counts,
    acties: d.actions.slice(0, 10).map((a) => ({
      wat: a.title,
      waarom: kort(a.why, 300),
      voorWie: a.forWho,
      niveau: a.level,
      bevindingen: a.findingCount,
      assets: a.assets.slice(0, 5).map((x) => x.label),
    })),
    assets: d.assets.slice(0, 40).map((a) => ({ wat: a.label, soort: a.typeLabel, niveau: a.level, openBevindingen: a.openFindings, zichtbaar: a.exposure })),
    bewaking: {
      openSignalen: b.open.slice(0, 15).map((s) => ({ ernst: s.ernst, titel: s.titel, uitleg: kort(s.uitleg, 300), watNu: kort(s.watNu, 300), asset: s.asset.label, sinds: s.createdAt.toISOString().slice(0, 10) })),
      agents: b.agents.map((a) => ({ naam: a.naam, wat: a.wat, status: a.status, ritme: a.ritme, nodig: a.nodig?.tekst })),
    },
    dreigingsnieuws: b.nieuws.items.slice(0, 10).map((n) => ({
      lek: n.cveId,
      naam: n.naam,
      product: n.productNaam,
      ransomware: n.ransomware,
      uitkomst: n.uitkomst,
      assets: n.assets.map((a) => a.label),
    })),
  };
}

export async function vraagQbicle(
  p: Platform,
  actor: Actor & { userId: string },
  organizationId: string,
  vraag: string,
  now = new Date(),
): Promise<VraagAntwoord> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:lezen');
  if (!p.vraag) throw new PlatformError('conflict', 'Vraag Qbicle staat nog niet aan op deze server.');
  const v = vraag.trim();
  if (v.length < 3) throw new PlatformError('ongeldige_invoer', 'Stel een vraag van minstens een paar woorden.');
  if (v.length > MAX_VRAAG) throw new PlatformError('ongeldige_invoer', `Houd je vraag korter dan ${MAX_VRAAG} tekens.`);
  await hit(p.pool, VRAAG_LIMIET, organizationId);

  const context = JSON.stringify(await vraagContext(p, actor.userId, organizationId, now));
  let antwoord: VraagAntwoord;
  try {
    antwoord = await p.vraag.beantwoord({ system: SYSTEEM, context, vraag: v });
  } catch {
    throw new PlatformError('conflict', 'Vraag Qbicle is even niet bereikbaar. Probeer het over een paar minuten opnieuw.');
  }
  // Alleen dát er een vraag was; de tekst bewaren we niet.
  await audit(p.pool, actor, { organizationId, action: 'vraag.gesteld', detail: { tekens: v.length, geweigerd: antwoord.geweigerd } });
  return antwoord;
}
