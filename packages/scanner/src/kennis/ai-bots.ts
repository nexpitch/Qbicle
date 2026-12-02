/**
 * Namen (product tokens in robots.txt) van zoekmachines en AI-diensten, voor de check
 * "Vindbaar voor zoekmachines en AI" (2-12-2026).
 *
 * Alleen namen die de aanbieder zelf publiceert. Per naam staat de bron erbij, zodat we elk
 * kwartaal kunnen nalopen of er iets veranderd is. Nieuwe namen pas toevoegen als de
 * aanbieder ze zelf documenteert: we beweren alleen wat aantoonbaar klopt.
 *
 * Soorten:
 * - zoekmachine: gewone zoekresultaten (Google, Bing).
 * - ai-zoeken: zoekt voor een AI-antwoord met bronnen (ChatGPT zoeken, Claude, Perplexity).
 * - ai-gebruiker: haalt een pagina op omdat een gebruiker daar in de AI-dienst om vroeg.
 * - ai-training: verzamelt teksten om AI-modellen te trainen. Volgens de aanbieders los van
 *   zoekresultaten.
 */

export type BotSoort = 'zoekmachine' | 'ai-zoeken' | 'ai-gebruiker' | 'ai-training';

export interface BekendeBot {
  /** Naam zoals die in robots.txt staat (hoofdletters maken niet uit). */
  naam: string;
  /** Dienst in gewone taal. */
  dienst: string;
  aanbieder: string;
  /** Korte merknaam voor in één zin (ChatGPT, Claude, Perplexity). */
  merk: string;
  soort: BotSoort;
  /** Documentatie van de aanbieder. */
  bron: string;
}

export const BEKENDE_BOTS: BekendeBot[] = [
  { naam: 'Googlebot', merk: 'Google', dienst: 'Google', aanbieder: 'Google', soort: 'zoekmachine', bron: 'https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers' },
  { naam: 'Bingbot', merk: 'Bing', dienst: 'Bing', aanbieder: 'Microsoft', soort: 'zoekmachine', bron: 'https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0' },

  { naam: 'OAI-SearchBot', merk: 'ChatGPT', dienst: 'ChatGPT zoeken', aanbieder: 'OpenAI', soort: 'ai-zoeken', bron: 'https://platform.openai.com/docs/bots' },
  { naam: 'Claude-SearchBot', merk: 'Claude', dienst: 'Claude zoeken', aanbieder: 'Anthropic', soort: 'ai-zoeken', bron: 'https://support.anthropic.com/en/articles/8896518' },
  { naam: 'PerplexityBot', merk: 'Perplexity', dienst: 'Perplexity', aanbieder: 'Perplexity', soort: 'ai-zoeken', bron: 'https://docs.perplexity.ai/guides/bots' },

  { naam: 'ChatGPT-User', merk: 'ChatGPT', dienst: 'ChatGPT op verzoek van een gebruiker', aanbieder: 'OpenAI', soort: 'ai-gebruiker', bron: 'https://platform.openai.com/docs/bots' },
  { naam: 'Claude-User', merk: 'Claude', dienst: 'Claude op verzoek van een gebruiker', aanbieder: 'Anthropic', soort: 'ai-gebruiker', bron: 'https://support.anthropic.com/en/articles/8896518' },
  { naam: 'Perplexity-User', merk: 'Perplexity', dienst: 'Perplexity op verzoek van een gebruiker', aanbieder: 'Perplexity', soort: 'ai-gebruiker', bron: 'https://docs.perplexity.ai/guides/bots' },

  { naam: 'GPTBot', merk: 'OpenAI', dienst: 'OpenAI (training)', aanbieder: 'OpenAI', soort: 'ai-training', bron: 'https://platform.openai.com/docs/bots' },
  { naam: 'ClaudeBot', merk: 'Anthropic', dienst: 'Anthropic (training)', aanbieder: 'Anthropic', soort: 'ai-training', bron: 'https://support.anthropic.com/en/articles/8896518' },
  { naam: 'Google-Extended', merk: 'Google Gemini', dienst: 'Google Gemini (training)', aanbieder: 'Google', soort: 'ai-training', bron: 'https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers' },
  { naam: 'Applebot-Extended', merk: 'Apple', dienst: 'Apple Intelligence (training)', aanbieder: 'Apple', soort: 'ai-training', bron: 'https://support.apple.com/en-us/119829' },
  { naam: 'Meta-ExternalAgent', merk: 'Meta', dienst: 'Meta AI (training)', aanbieder: 'Meta', soort: 'ai-training', bron: 'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers' },
  { naam: 'CCBot', merk: 'Common Crawl', dienst: 'Common Crawl (veel gebruikt voor training)', aanbieder: 'Common Crawl', soort: 'ai-training', bron: 'https://commoncrawl.org/ccbot' },
];
