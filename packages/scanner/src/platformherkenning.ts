import type { Check } from './types.ts';
import { detectStack } from './stack.ts';
import { fetchChain, hostOf } from './checks/web.ts';

/** Wat de gratis check over het websiteplatform mag zeggen: alleen de naam, nooit versies of plug-ins. */
export interface PlatformHerkenning {
  /** "WordPress", "Wix", "Shopify" ...; null als we niets herkennen. */
  naam: string | null;
  /** true: de klant of webbouwer werkt zelf bij (WordPress, Joomla ...); false: het platform doet het (Wix ...). */
  zelfBijwerken: boolean;
}

/**
 * Op welk platform draait de website? Alleen de naam, voor de gratis check ("Verbind WordPress
 * voor een scherpere check"). Gebruikt hetzelfde ene bezoek als de headers-check (gedeelde cache),
 * doet dus geen extra verzoek, en telt nooit mee in de score of de dekking: de uitkomst is
 * altijd "niet van toepassing", de herkenning staat in het bewijs.
 */
export const platformHerkenningCheck: Check = {
  key: 'site.platform',
  level: 1,
  group: 'website',
  appliesTo: 'website',
  title: 'Platform van de website (alleen de naam)',
  async run(ctx) {
    const geen: PlatformHerkenning = { naam: null, zelfBijwerken: false };
    let hops;
    try {
      hops = (await fetchChain(ctx, `https://${hostOf(ctx.asset)}/`)).hops.filter((h) => h.status < 400);
    } catch {
      return { outcome: 'not_applicable', evidence: { platform: geen }, message: 'Website niet bereikt.' };
    }
    const hits = hops.flatMap(detectStack);
    const plat = hits.find((h) => h.categorie === 'platform');
    const eigen = hits.find((h) => h.categorie === 'cms') ?? hits.find((h) => h.categorie === 'webwinkel');
    const platform: PlatformHerkenning = plat ? { naam: plat.naam, zelfBijwerken: false } : eigen ? { naam: eigen.naam, zelfBijwerken: true } : geen;
    return { outcome: 'not_applicable', evidence: { platform }, message: 'Alleen herkenning, geen controle.' };
  },
};
