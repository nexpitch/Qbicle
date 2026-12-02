import { MAX_BODY_BYTES } from '../net.ts';
import {
  a11yExtraPaginas,
  beoordeelToegankelijkheid,
  combineerPaginas,
  kiesPaginas,
  toegankelijkheidTelling,
  type GecontroleerdePagina,
  type ToegankelijkheidRapport,
} from '../toegankelijkheid.ts';
import type { Check, CheckContext, CheckOutput } from '../types.ts';
import { fetchChain, hostOf, leftDomain, notTheRealPage, type Chain } from './web.ts';

/** Totale tijd voor de extra pagina's; daarna stoppen we en zeggen we eerlijk welke niet gelukt zijn. */
const EXTRA_BUDGET_MS = 25_000;

/**
 * Toegankelijkheid van de voorpagina en een paar belangrijke pagina's (WCAG 2.1 AA, een deel van
 * de punten). De voorpagina is dezelfde die de andere websitechecks al ophaalden. Daarna lezen we
 * hooguit vijf pagina's die vanaf de voorpagina gelinkt zijn (contact, offerte, inloggen ...),
 * één voor één, met een gewoon bezoek zoals een bezoeker: niets invullen, niets aanklikken.
 * Aantal: QBICLE_TOEGANKELIJKHEID_PAGINAS (0 = alleen de voorpagina, hooguit 9).
 *
 * Levert bewust geen bevindingen voor de urgentiescore op: de score gaat over de kans op een
 * hack of incident. Het rapport staat in evidence.toegankelijkheid; de worker bewaart het bij
 * de website (asset_attribute web.toegankelijkheid) en de klantomgeving toont het in een eigen tabblad.
 */
export const toegankelijkheidCheck: Check = {
  key: 'web.toegankelijkheid',
  level: 1,
  group: 'website',
  appliesTo: 'website',
  title: 'Toegankelijkheid van de website',
  async run(ctx): Promise<CheckOutput> {
    const host = hostOf(ctx.asset);
    let chain: Chain;
    try {
      chain = await fetchChain(ctx, `https://${host}/`);
    } catch (e) {
      return {
        outcome: 'unknown',
        evidence: { error: (e as { code?: string }).code ?? String(e) },
        message: `We kregen geen antwoord van https://${host}, dus dit is niet gecontroleerd.`,
      };
    }
    if (chain.leftDomainTo) return leftDomain(chain);
    const bad = notTheRealPage(chain.final);
    if (bad) return bad;
    const res = chain.final;
    if (res.status >= 300) {
      return { outcome: 'unknown', evidence: { url: res.url, status: res.status }, message: 'De doorverwijzingen eindigen niet op een pagina; dit konden we niet controleren.' };
    }
    const type = (res.headers['content-type'] ?? 'text/html').toLowerCase();
    if (!type.includes('html')) {
      return { outcome: 'unknown', evidence: { url: res.url, contentType: type }, message: 'De website stuurt geen webpagina terug, dus toegankelijkheid is niet gecontroleerd.' };
    }
    const voorpagina = beoordeelToegankelijkheid(res.body, {
      website: ctx.asset.value,
      pagina: res.url,
      afgekapt: Buffer.byteLength(res.body, 'utf8') >= MAX_BODY_BYTES - 4,
    });
    const extra = voorpagina.beoordeeld ? await leesExtraPaginas(ctx, kiesPaginas(res.body, res.url, a11yExtraPaginas())) : [];
    const rapport = combineerPaginas(voorpagina, extra);
    if (!rapport.beoordeeld) return { outcome: 'unknown', evidence: { toegankelijkheid: rapport }, message: rapport.reden };
    const t = toegankelijkheidTelling(rapport);
    return {
      outcome: 'ok',
      evidence: { toegankelijkheid: rapport },
      message: t.aandacht
        ? `${t.aandacht} ${t.aandacht === 1 ? 'punt' : 'punten'} voor toegankelijkheid. Telt niet mee in de urgentiescore.`
        : 'Geen punten voor toegankelijkheid gevonden van wat we automatisch kunnen controleren.',
    };
  },
};

/** Leest de gekozen pagina's één voor één, binnen een vast tijdsbudget. */
async function leesExtraPaginas(ctx: CheckContext, urls: string[]): Promise<(ToegankelijkheidRapport | GecontroleerdePagina)[]> {
  const uit: (ToegankelijkheidRapport | GecontroleerdePagina)[] = [];
  const gezien = new Set<string>();
  const start = Date.now();
  for (const url of urls) {
    if (Date.now() - start > EXTRA_BUDGET_MS) {
      uit.push({ url, beoordeeld: false, reden: 'Niet gecontroleerd: de tijd voor deze scan was op.' });
      continue;
    }
    try {
      const chain = await fetchChain(ctx, url);
      if (chain.leftDomainTo) {
        uit.push({ url, beoordeeld: false, reden: `Stuurt door naar ${hostVan(chain.leftDomainTo)}; dat volgen we niet.` });
        continue;
      }
      const res = chain.final;
      if (gezien.has(res.url)) continue;
      gezien.add(res.url);
      if (res.status >= 300) {
        uit.push({ url, beoordeeld: false, reden: `De website gaf foutcode ${res.status} in plaats van de pagina.` });
        continue;
      }
      const type = (res.headers['content-type'] ?? 'text/html').toLowerCase();
      if (!type.includes('html')) continue;
      uit.push(
        beoordeelToegankelijkheid(res.body, { website: ctx.asset.value, pagina: res.url, afgekapt: Buffer.byteLength(res.body, 'utf8') >= MAX_BODY_BYTES - 4 }),
      );
    } catch (e) {
      uit.push({ url, beoordeeld: false, reden: `We kregen geen antwoord (${(e as { code?: string }).code ?? 'fout'}).` });
    }
  }
  return uit;
}

function hostVan(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return 'een ander adres';
  }
}
