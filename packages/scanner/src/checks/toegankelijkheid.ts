import { MAX_BODY_BYTES } from '../net.ts';
import { beoordeelToegankelijkheid, toegankelijkheidTelling } from '../toegankelijkheid.ts';
import type { Check, CheckOutput } from '../types.ts';
import { fetchChain, hostOf, leftDomain, notTheRealPage, type Chain } from './web.ts';

/**
 * Toegankelijkheid van de voorpagina (WCAG 2.1 AA, een deel van de punten). Gebruikt dezelfde
 * pagina die de andere websitechecks al ophaalden: geen extra bezoek, niets uitproberen.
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
  title: 'Toegankelijkheid van de voorpagina',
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
    const rapport = beoordeelToegankelijkheid(res.body, {
      website: ctx.asset.value,
      pagina: res.url,
      afgekapt: Buffer.byteLength(res.body, 'utf8') >= MAX_BODY_BYTES - 4,
    });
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
