import { isSameOrSubdomain } from '../domain.ts';
import type { Check, CheckContext, CheckOutput } from '../types.ts';
import {
  bouwVindbaarheid,
  leesPagina,
  parseRobots,
  vindbaarheidTelling,
  type PaginaSignalen,
  type RobotsUitkomst,
  type SitemapUitkomst,
} from '../vindbaarheid.ts';
import { fetchChain, hostOf, leftDomain } from './web.ts';

/** Staat de check aan? Standaard uit (QBICLE_VINDBAARHEID=aan zet hem aan). */
export function vindbaarheidAan(env: Record<string, string | undefined> = process.env): boolean {
  return ['aan', '1', 'true'].includes((env.QBICLE_VINDBAARHEID ?? '').toLowerCase());
}

const MAX_SITEMAPS = 2;

async function haalRobots(ctx: CheckContext, host: string): Promise<RobotsUitkomst> {
  try {
    const chain = await fetchChain(ctx, `https://${host}/robots.txt`);
    if (chain.leftDomainTo) return { soort: 'onbekend', reden: `robots.txt stuurt door naar ${new URL(chain.leftDomainTo).hostname}; dat volgen we niet.` };
    const res = chain.final;
    if (res.status >= 300 && res.status < 400) return { soort: 'onbekend', reden: 'robots.txt bleef doorverwijzen.' };
    if (res.status === 429 || res.status >= 500) return { soort: 'serverfout', status: res.status };
    if (res.status >= 400) return { soort: 'geen', status: res.status };
    return { soort: 'gelezen', robots: parseRobots(res.body) };
  } catch (e) {
    return { soort: 'onbekend', reden: `We kregen geen antwoord (${(e as { code?: string }).code ?? 'fout'}).` };
  }
}

const lijktSitemap = (body: string) => /<(urlset|sitemapindex)[\s>]/i.test(body);

async function haalSitemap(ctx: CheckContext, url: string, opgegeven: boolean): Promise<SitemapUitkomst | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return opgegeven ? { url, opgegeven, stand: 'fout', reden: 'Geen geldig adres.' } : null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!isSameOrSubdomain(u.hostname, ctx.orgDomain)) {
    return opgegeven ? { url, opgegeven, stand: 'niet', reden: `De sitemap staat op een ander domein (${u.hostname}); die halen we niet op.` } : null;
  }
  if (/\.gz$/i.test(u.pathname)) return opgegeven ? { url, opgegeven, stand: 'niet', reden: 'Ingepakte sitemaps (.gz) lezen we niet.' } : null;
  try {
    const chain = await fetchChain(ctx, u.toString());
    const res = chain.final;
    if (chain.leftDomainTo) return opgegeven ? { url, opgegeven, stand: 'niet', reden: 'De sitemap stuurt door naar een ander domein.' } : null;
    if (res.status >= 400) return opgegeven ? { url, opgegeven, stand: 'fout', status: res.status } : null;
    if (res.status >= 300) return opgegeven ? { url, opgegeven, stand: 'niet', reden: 'De sitemap bleef doorverwijzen.' } : null;
    if (!lijktSitemap(res.body)) return opgegeven ? { url, opgegeven, stand: 'fout' } : null;
    return { url, opgegeven, stand: 'ok', status: res.status };
  } catch (e) {
    return opgegeven ? { url, opgegeven, stand: 'niet', reden: `We kregen geen antwoord (${(e as { code?: string }).code ?? 'fout'}).` } : null;
  }
}

/**
 * Vindbaar voor zoekmachines en AI. Staat alleen in CHECKS als de vlag QBICLE_VINDBAARHEID aan
 * staat (standaard uit, zie scan.ts).
 *
 * Leest robots.txt, de voorpagina (die de andere websitechecks al ophaalden) en hooguit twee
 * sitemaps. Levert bewust geen bevindingen voor de urgentiescore: het rapport staat in
 * evidence.vindbaarheid, de worker bewaart het bij de website (web.vindbaarheid) en de
 * klantomgeving toont het in een eigen tabblad.
 */
export const vindbaarheidCheck: Check = {
  key: 'web.vindbaarheid',
  level: 1,
  group: 'website',
  appliesTo: 'website',
  title: 'Vindbaar voor zoekmachines en AI',
  async run(ctx): Promise<CheckOutput> {
    const host = hostOf(ctx.asset);

    let signalen: PaginaSignalen | null = null;
    let pagina = `https://${host}/`;
    try {
      const chain = await fetchChain(ctx, `https://${host}/`);
      if (chain.leftDomainTo) return leftDomain(chain);
      const res = chain.final;
      pagina = res.url;
      const type = (res.headers['content-type'] ?? 'text/html').toLowerCase();
      if (res.status >= 200 && res.status < 300 && type.includes('html')) signalen = leesPagina(res.body, res.headers, res.url);
    } catch {
      /* voorpagina niet te lezen: die punten worden "niet gecontroleerd" */
    }

    const robots = await haalRobots(ctx, host);
    const sitemaps: SitemapUitkomst[] = [];
    const opgegeven = robots.soort === 'gelezen' ? robots.robots.sitemaps.slice(0, MAX_SITEMAPS) : [];
    for (const s of opgegeven) {
      const u = await haalSitemap(ctx, s, true);
      if (u) sitemaps.push(u);
    }
    if (!opgegeven.length && robots.soort !== 'serverfout') {
      const u = await haalSitemap(ctx, `https://${host}/sitemap.xml`, false);
      if (u) sitemaps.push(u);
    }

    const rapport = bouwVindbaarheid({ website: ctx.asset.value, host, orgDomain: ctx.orgDomain, pagina, robots, signalen, sitemaps });
    const t = vindbaarheidTelling(rapport);
    if (!signalen && robots.soort === 'onbekend') {
      return { outcome: 'unknown', evidence: { vindbaarheid: rapport }, message: 'Voorpagina en robots.txt waren niet te lezen, dus vindbaarheid is niet gecontroleerd.' };
    }
    return {
      outcome: 'ok',
      evidence: { vindbaarheid: rapport },
      message: t.aandacht
        ? `${t.aandacht} ${t.aandacht === 1 ? 'punt' : 'punten'} voor vindbaarheid. Telt niet mee in de urgentiescore.`
        : 'Niets gevonden dat zoekmachines of AI-diensten tegenhoudt.',
    };
  },
};
