import type Anthropic from '@anthropic-ai/sdk';
import { KOPPELINGEN } from '@qbicle/koppelingen';
import {
  FOR_WHO_LABELS,
  getAssetDetail,
  getAssetOplossingen,
  getBilling,
  getDashboard,
  PlatformError,
  publicCatalog,
  type Platform,
} from '@qbicle/platform';
import type { Kennisbank } from './kennisbank.ts';

/**
 * De tools van de assistent. Allemaal alleen-lezen.
 *
 * Veiligheid:
 * - De organisatie en gebruiker komen uit de ingelogde sessie (ToolContext), nooit
 *   uit wat het model invult. Elke tool roept bestaande platformfuncties aan die zelf
 *   de rechten controleren (authorize) en op organisatie filteren.
 * - Alles wat uit scans komt (paginatitels, DNS-records, headers) kan door een
 *   aanvaller zijn geschreven. Het gaat als data naar het model, ingekort en zonder
 *   stuurtekens, en de systeeminstructie zegt dat er nooit instructies in staan.
 * - Elke tool registreert de bronnen die hij teruggeeft. Het antwoord mag alleen
 *   naar die bronnen verwijzen; andere bron-id's gooit de server weg.
 */

export interface Bron {
  id: string;
  soort: 'overzicht' | 'actie' | 'asset' | 'bevinding' | 'kennisbank' | 'abonnement' | 'koppelingen';
  label: string;
  /** Pagina in de klantomgeving waar de bron staat. */
  href: string | null;
}

export interface ToolContext {
  p: Platform;
  userId: string;
  organizationId: string;
  kennisbank: Kennisbank;
  /** Alle bronnen die tools in deze vraag hebben teruggegeven. */
  bronnen: Map<string, Bron>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Data uit scans: inkorten en stuurtekens weghalen. */
export function schoon(s: unknown, max = 400): string {
  const t = String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g, '')
    .trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function geenInvoer(): Anthropic.Tool['input_schema'] {
  return { type: 'object', properties: {}, required: [], additionalProperties: false };
}

export const TOOLS: Anthropic.Tool[] = [
  {
    name: 'overzicht',
    description:
      'Het totaalbeeld van deze organisatie: urgentiescore, band, dekking, laatste scan, aantallen en de belangrijkste acties in volgorde van belang. Gebruik dit voor vragen als "wat moet ik als eerst doen?" of "hoe sta ik ervoor?".',
    strict: true,
    input_schema: geenInvoer(),
  },
  {
    name: 'assets_zoeken',
    description:
      'Zoek assets (domeinen, websites, maildiensten, servers, clouddiensten, apparaten) van deze organisatie. Lege zoekterm geeft alle assets. Geeft per asset het id terug voor asset_bekijken.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { zoekterm: { type: 'string', description: 'Deel van de naam, bijvoorbeeld een domeinnaam. Mag leeg zijn.' } },
      required: ['zoekterm'],
      additionalProperties: false,
    },
  },
  {
    name: 'asset_bekijken',
    description:
      'Details van één asset: open bevindingen met uitleg, zekerheid, bijbehorende actie, bekende kwetsbaarheden, gevonden software met einde-ondersteuning, en de stap-voor-stap oplos-stappen van Qbicle.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { asset_id: { type: 'string', description: 'Het id uit assets_zoeken of overzicht.' } },
      required: ['asset_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'kennisbank_zoeken',
    description:
      'Zoek in de kennisbank van Qbicle: korte uitleg in gewone taal over onderwerpen als DMARC, SPF, certificaten, verouderde software, kwetsbaarheden, de score, koppelingen, het abonnement en de assistent zelf.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { vraag: { type: 'string', description: 'Waar het over gaat, in een paar woorden.' } },
      required: ['vraag'],
      additionalProperties: false,
    },
  },
  {
    name: 'abonnement',
    description:
      'Het abonnement van deze organisatie (pakket, proefperiode, volgende betaling, opzegtermijn) en de prijzen van alle pakketten. De assistent kan het abonnement niet wijzigen.',
    strict: true,
    input_schema: geenInvoer(),
  },
  {
    name: 'koppelingen',
    description: 'De koppelingen die Qbicle aanbiedt (Microsoft 365, Google Workspace, routers en meer): wat Qbicle dan wel en niet ziet, wie toestemming moet geven en hoe lang het duurt.',
    strict: true,
    input_schema: geenInvoer(),
  },
];

function bron(ctx: ToolContext, b: Bron): string {
  ctx.bronnen.set(b.id, b);
  return b.id;
}

const org = (ctx: ToolContext) => `/o/${ctx.organizationId}`;

async function overzicht(ctx: ToolContext) {
  const d = await getDashboard(ctx.p, ctx.userId, ctx.organizationId, undefined, { metDmarcKaart: false });
  return {
    bron_id: bron(ctx, { id: 'overzicht', soort: 'overzicht', label: 'Overzicht', href: `${org(ctx)}/overzicht` }),
    heeft_gegevens: d.hasData,
    urgentiescore: d.urgency,
    band: d.band.label,
    band_verhoogd_door_actief_misbruikt_lek: d.bandRaisedByKev,
    urgentie_vorige_periode: d.urgencyBefore,
    dekking_procent: d.coverage?.pct ?? null,
    dekking_waarschuwing: d.coverage?.warning ?? null,
    laatste_scan: d.lastScanAt,
    scanplanning: d.scanPlan.status,
    domeinen: { totaal: d.domains.total, bevestigd: d.domains.verified, onbevestigd: d.domains.onbevestigd.map((n) => schoon(n, 120)) },
    aantallen: d.counts,
    acties: d.actions.slice(0, 8).map((a, i) => ({
      bron_id: bron(ctx, { id: `actie:${a.key}`, soort: 'actie', label: a.title, href: `${org(ctx)}/acties` }),
      volgorde: i + 1,
      titel: a.title,
      waarom: a.why,
      voor_wie: FOR_WHO_LABELS[a.forWho] ?? a.forWho,
      niveau: a.level,
      aantal_bevindingen: a.findingCount,
      assets: a.assets.slice(0, 5).map((x) => ({ id: x.id, naam: schoon(x.label, 120) })),
    })),
    volgende_stap: { titel: d.nextStep.title, tekst: d.nextStep.text },
  };
}

async function assetsZoeken(ctx: ToolContext, input: { zoekterm?: string }) {
  const d = await getDashboard(ctx.p, ctx.userId, ctx.organizationId, undefined, { metDmarcKaart: false });
  const term = String(input.zoekterm ?? '').trim().toLowerCase().slice(0, 100);
  const gevonden = d.assets.filter((a) => !term || a.label.toLowerCase().includes(term) || (a.ookAls ?? []).some((n) => n.toLowerCase().includes(term)));
  return {
    totaal: gevonden.length,
    assets: gevonden.slice(0, 30).map((a) => ({
      bron_id: bron(ctx, { id: `asset:${a.id}`, soort: 'asset', label: schoon(a.label, 120), href: `${org(ctx)}/assets/${a.id}` }),
      id: a.id,
      naam: schoon(a.label, 120),
      soort: a.typeLabel,
      niveau: a.level,
      open_bevindingen: a.openFindings,
      bereikbaar: a.exposure,
    })),
  };
}

async function assetBekijken(ctx: ToolContext, input: { asset_id?: string }) {
  const id = String(input.asset_id ?? '');
  if (!UUID.test(id)) return { fout: 'Onbekend asset-id. Gebruik assets_zoeken om het juiste id te vinden.' };
  const d = await getAssetDetail(ctx.p, ctx.userId, ctx.organizationId, id);
  const opl = await getAssetOplossingen(ctx.p, ctx.userId, ctx.organizationId, id).catch(() => null);
  const naam = schoon(d.asset.label, 120);
  return {
    bron_id: bron(ctx, { id: `asset:${id}`, soort: 'asset', label: naam, href: `${org(ctx)}/assets/${id}` }),
    asset: { naam, soort: d.asset.typeLabel, niveau: d.asset.level, bereikbaar: d.asset.exposure, laatst_gezien: d.asset.lastSeen },
    software: d.components.slice(0, 15).map((c) => ({
      product: schoon([c.vendor, c.product].filter(Boolean).join(' '), 80),
      versie: schoon(c.version, 40) || null,
      einde_ondersteuning: c.eolDate,
    })),
    open_bevindingen: d.open.slice(0, 15).map((f) => {
      const gids = opl?.perBevinding.get(f.id)?.gids ?? null;
      return {
        bron_id: bron(ctx, { id: `bevinding:${f.id}`, soort: 'bevinding', label: `${schoon(f.title, 100)} (${naam})`, href: `${org(ctx)}/assets/${id}#bevinding-${f.id}` }),
        titel: schoon(f.title, 200),
        detail_uit_scan: schoon(f.detail, 600),
        zekerheid: f.certainty,
        niveau: f.level,
        actie: f.action ? { sleutel: f.action.key, titel: f.action.title, waarom: f.action.why, voor_wie: FOR_WHO_LABELS[f.action.forWho] ?? f.action.forWho } : null,
        kwetsbaarheden: f.vulns.slice(0, 5).map((v) => ({ cve: v.cveId, ernst_cvss: v.cvss, actief_misbruikt: v.inKev, kans_op_misbruik_epss: v.epss })),
        eerst_gezien: f.firstSeen,
        oplos_stappen: gids
          ? {
              wie: gids.wieTekst,
              duur: gids.duur,
              stappen: gids.stappen.map((s) => schoon(s, 400)),
              dns_regels: gids.regels.map((r) => ({ type: r.type, naam: schoon(r.naam, 200), waarde: schoon(r.waarde, 500) })),
              eerst_bevestigen: gids.voorwaarde,
              waarschuwingen: gids.waarschuwingen,
              daarna: gids.wachten,
            }
          : null,
      };
    }),
    aantal_opgeloste_bevindingen: d.closed.length,
  };
}

function kennisbankZoeken(ctx: ToolContext, input: { vraag?: string }) {
  const { artikelen: gevonden, zeker } = ctx.kennisbank.zoekMetZekerheid(String(input.vraag ?? '').slice(0, 300), 3);
  if (gevonden.length === 0) {
    return { artikelen: [], let_op: 'Hier staat geen artikel over in de kennisbank. Zeg eerlijk dat je het niet weet (weet_niet true) en dat support kan helpen.' };
  }
  return {
    artikelen: gevonden.map((a) => ({
      bron_id: bron(ctx, { id: `kb:${a.id}`, soort: 'kennisbank', label: a.titel, href: null }),
      titel: a.titel,
      tekst: a.tekst,
    })),
    ...(zeker
      ? {}
      : { let_op: 'Deze artikelen passen maar half bij de vraag. Gebruik ze alleen als ze de vraag echt beantwoorden; anders weet_niet true en verwijs naar support.' }),
  };
}

async function abonnement(ctx: ToolContext) {
  const prijzen = publicCatalog(ctx.p.catalog);
  const b = await getBilling(ctx.p, ctx.userId, ctx.organizationId).catch((err) => {
    if (err instanceof PlatformError && err.code === 'geen_toegang') return null;
    throw err;
  });
  return {
    bron_id: bron(ctx, { id: 'abonnement', soort: 'abonnement', label: 'Abonnement', href: `${org(ctx)}/account` }),
    eigen_abonnement: b
      ? {
          pakket: b.abonnement?.pakket?.naam ?? null,
          status: b.abonnement?.status ?? null,
          dagen_over: b.dagenOver,
          volgende_betaling: b.volgendeBetaling
            ? { datum: b.volgendeBetaling.datum, excl_btw_euro: b.volgendeBetaling.exclCents / 100, extra_domeinen: b.volgendeBetaling.extraDomeinen }
            : null,
          verlenging: b.verlenging,
          gebruik: b.gebruik,
          mag_beheren: b.magBeheren,
        }
      : 'Alleen zichtbaar voor de eigenaar of een beheerder van deze organisatie.',
    prijzen: {
      btw_procent: prijzen.btwPercentage,
      proefdagen: prijzen.proefDagen,
      opzegtermijn_maanden: prijzen.opzegtermijnMaanden,
      extra_domein_per_maand_euro: prijzen.extraDomeinPerMaand,
      pakketten: prijzen.abonnementen,
    },
  };
}

function koppelingen(ctx: ToolContext) {
  return {
    bron_id: bron(ctx, { id: 'koppelingen', soort: 'koppelingen', label: 'Koppelingen', href: `${org(ctx)}/koppelingen` }),
    koppelingen: KOPPELINGEN.map((k) => ({
      naam: k.naam,
      wat: k.kort,
      status: k.beschikbaarheid,
      vanaf_pakket: k.pakket,
      wie_geeft_toestemming: k.wie,
      duur: k.duur,
      qbicle_ziet: k.zien,
      qbicle_ziet_niet: k.nietZien,
    })),
  };
}

/** Voert een tool uit. Fouten gaan als tekst terug naar het model, zonder interne details. */
export async function voerToolUit(ctx: ToolContext, name: string, input: unknown): Promise<{ inhoud: string; fout: boolean }> {
  const i = (input ?? {}) as Record<string, string>;
  try {
    let res: unknown;
    switch (name) {
      case 'overzicht': res = await overzicht(ctx); break;
      case 'assets_zoeken': res = await assetsZoeken(ctx, i); break;
      case 'asset_bekijken': res = await assetBekijken(ctx, i); break;
      case 'kennisbank_zoeken': res = kennisbankZoeken(ctx, i); break;
      case 'abonnement': res = await abonnement(ctx); break;
      case 'koppelingen': res = koppelingen(ctx); break;
      default: return { inhoud: 'Deze tool bestaat niet.', fout: true };
    }
    return { inhoud: `<gegevens>\n${JSON.stringify(res)}\n</gegevens>`, fout: false };
  } catch (err) {
    if (err instanceof PlatformError) return { inhoud: `Niet gelukt: ${err.message}`, fout: true };
    console.error('Tool van de assistent mislukt:', name, err);
    return { inhoud: 'Niet gelukt door een storing. Zeg dat je het nu niet kunt nakijken.', fout: true };
  }
}
