import type { Category, ObservedCookie, ObservedRequest } from './types.ts';
import { cookieDatabaseMatch } from './cookiedatabase.ts';

/**
 * Bekende trackers: onze eigen, handmatig bijgehouden lijst. Elke regel moet uit
 * te leggen zijn aan een klant, dus elke tracker heeft een korte uitleg in eigen
 * woorden. Hosts en cookienamen komen uit de openbare documentatie van de
 * aanbieders zelf en uit eigen waarneming; we nemen geen lijsten of teksten
 * over van andere cookiescanners (zie docs/compliance.md, "Bronnen").
 *
 * Herkennen we een cookie niet in deze lijst, dan zoeken we hem op in de Open
 * Cookie Database (Apache 2.0, zie cookiedatabase.ts). Dat geeft alleen de naam
 * van het platform en een categorie, en telt als "mogelijk".
 *
 * Een nieuwe tracker toevoegen: zet hem in de juiste groep hieronder, met
 * hosts (verzoeken) en/of cookies en opslag (localStorage), en een zin uitleg.
 * De test "trackerlijst" controleert dubbele id's en hosts.
 */
export interface TrackerDef {
  id: string;
  /** Naam zoals de klant hem kent. Trackers met dezelfde naam worden samengevoegd. */
  name: string;
  vendor: string;
  category: Category;
  /** Wat het doet, in één zin gewone taal. */
  wat: string;
  /** Hostnamen (en hun subdomeinen) waar de tracker vandaan laadt of naartoe meldt. */
  hosts: string[];
  /** Alleen verzoeken met een pad dat hiermee begint tellen (bijv. facebook.com/tr). */
  paths?: Array<string | RegExp>;
  /**
   * Paden die op elke host tellen, ook op het eigen domein van de klant: zelf
   * gehoste of via de eigen server doorgestuurde trackers (bijv. Matomo, GA4 server-side).
   */
  anyHostPaths?: string[];
  /** Cookienamen die bij deze tracker horen. */
  cookies: RegExp[];
  /** Sleutels in localStorage die bij deze tracker horen. */
  storage?: RegExp[];
}

const G = (vendor: string, category: Category) => ({ vendor, category });

export const TRACKERS: TrackerDef[] = [
  // ── Google ──────────────────────────────────────────────────────────────
  {
    id: 'google-analytics',
    name: 'Google Analytics',
    ...G('Google', 'analytisch'),
    wat: 'Meet hoe bezoekers je website gebruiken.',
    hosts: ['google-analytics.com', 'analytics.google.com'],
    anyHostPaths: ['/g/collect'],
    cookies: [/^_ga$/, /^_ga_[A-Z0-9]+$/, /^_gid$/, /^_gat(_.*)?$/, /^__utm[abcz]$/, /^_gac_/],
  },
  {
    id: 'google-tag-manager',
    name: 'Google Tag Manager',
    ...G('Google', 'tagmanager'),
    wat: 'Laadt andere scripts, zoals Google Analytics of advertentiepixels; meet zelf niets.',
    hosts: ['googletagmanager.com'],
    anyHostPaths: ['/gtm.js'],
    cookies: [],
  },
  {
    id: 'google-ads',
    name: 'Google Ads en DoubleClick',
    ...G('Google', 'marketing'),
    wat: 'Meet welke advertenties tot bezoek of aankoop leiden en toont gerichte advertenties.',
    hosts: ['doubleclick.net', 'googleadservices.com', 'googlesyndication.com', 'adservice.google.com', 'adtrafficquality.google'],
    cookies: [/^_gcl_(au|aw|dc|gb|gs|ag)$/, /^IDE$/, /^test_cookie$/, /^DSID$/, /^__gads$/, /^__gpi$/, /^__eoi$/],
    storage: [/^_gcl_ls$/],
  },
  {
    id: 'google-ads-google-domein',
    name: 'Google Ads en DoubleClick',
    ...G('Google', 'marketing'),
    wat: 'Conversiemeting van Google Ads via google.com.',
    hosts: ['google.com', 'google.nl', 'google.be', 'google.de', 'google.co.uk'],
    paths: ['/pagead/', '/ads/', '/ccm/collect'],
    cookies: [],
  },
  {
    id: 'youtube',
    name: 'YouTube (ingesloten video)',
    ...G('Google', 'marketing'),
    wat: 'Een ingesloten YouTube-video; Google volgt de bezoeker al voordat die op afspelen drukt.',
    hosts: ['youtube.com'],
    cookies: [/^VISITOR_INFO1_LIVE$/, /^YSC$/, /^VISITOR_PRIVACY_METADATA$/, /^__Secure-ROLLOUT_TOKEN$/],
  },
  {
    id: 'youtube-nocookie',
    name: 'YouTube (privacyvriendelijke modus)',
    ...G('Google', 'privacyvriendelijk'),
    wat: 'Een ingesloten YouTube-video in de modus zonder cookies tot de bezoeker afspeelt.',
    hosts: ['youtube-nocookie.com'],
    cookies: [],
  },

  // ── Social media en advertentieplatforms ─────────────────────────────────
  {
    id: 'meta-pixel',
    name: 'Meta (Facebook) Pixel',
    ...G('Meta', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op Facebook en Instagram.',
    hosts: ['connect.facebook.net'],
    cookies: [/^_fbp$/, /^_fbc$/, /^fr$/],
  },
  {
    id: 'meta-pixel-beacon',
    name: 'Meta (Facebook) Pixel',
    ...G('Meta', 'marketing'),
    wat: 'Het meetverzoek van de Meta Pixel.',
    hosts: ['facebook.com'],
    paths: ['/tr'],
    cookies: [],
  },
  {
    id: 'facebook-plugins',
    name: 'Facebook-knoppen en -berichten',
    ...G('Meta', 'marketing'),
    wat: 'Ingesloten Facebook-knoppen of -berichten; Meta ziet daarmee wie de pagina bekijkt.',
    hosts: ['facebook.com'],
    paths: ['/plugins/', /^\/v\d+\.\d+\/plugins\//],
    cookies: [],
  },
  {
    id: 'instagram-embed',
    name: 'Instagram (ingesloten bericht)',
    ...G('Meta', 'marketing'),
    wat: 'Een ingesloten Instagram-bericht; Meta ziet daarmee wie de pagina bekijkt.',
    hosts: ['instagram.com'],
    cookies: [],
  },
  {
    id: 'linkedin-insight',
    name: 'LinkedIn Insight Tag',
    ...G('LinkedIn', 'marketing'),
    wat: 'Meet bezoek voor advertenties op LinkedIn en laat zien welke bedrijven langskomen.',
    hosts: ['snap.licdn.com', 'px.ads.linkedin.com', 'dc.ads.linkedin.com'],
    cookies: [/^li_fat_id$/, /^bcookie$/, /^bscookie$/, /^lidc$/, /^li_sugr$/, /^li_giant$/, /^UserMatchHistory$/, /^AnalyticsSyncHistory$/],
  },
  {
    id: 'tiktok-pixel',
    name: 'TikTok Pixel',
    ...G('TikTok', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op TikTok.',
    hosts: ['analytics.tiktok.com', 'analytics-ipv6.tiktok.com'],
    cookies: [/^_ttp$/, /^_tt_enable_cookie$/, /^ttcsid(_.*)?$/],
    storage: [/^tt_(appInfo|sessionId|pixel_session_index)$/],
  },
  {
    id: 'pinterest-tag',
    name: 'Pinterest Tag',
    ...G('Pinterest', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op Pinterest.',
    hosts: ['ct.pinterest.com'],
    cookies: [/^_pin_unauth$/, /^_pinterest_ct(_ua|_rt)?$/, /^_epik$/, /^_derived_epik$/],
  },
  {
    id: 'pinterest-tag-script',
    name: 'Pinterest Tag',
    ...G('Pinterest', 'marketing'),
    wat: 'Het script van de Pinterest Tag.',
    hosts: ['s.pinimg.com'],
    paths: ['/ct/'],
    cookies: [],
  },
  {
    id: 'snap-pixel',
    name: 'Snapchat Pixel',
    ...G('Snap', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op Snapchat.',
    hosts: ['sc-static.net', 'tr.snapchat.com', 'tr-shadow.snapchat.com'],
    cookies: [/^_scid(_r)?$/, /^_sctr$/, /^_schn$/],
  },
  {
    id: 'x-pixel',
    name: 'X (Twitter) Pixel',
    ...G('X', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op X (Twitter).',
    hosts: ['static.ads-twitter.com', 'analytics.twitter.com', 'ads-api.twitter.com', 'ads-api.x.com'],
    cookies: [/^muc_ads$/, /^personalization_id$/, /^guest_id_(ads|marketing)$/, /^_twclid$/],
  },
  {
    id: 'x-pixel-tco',
    name: 'X (Twitter) Pixel',
    ...G('X', 'marketing'),
    wat: 'Het meetverzoek van de X-pixel.',
    hosts: ['t.co'],
    paths: ['/i/adsct', '/1/i/adsct'],
    cookies: [],
  },
  {
    id: 'reddit-pixel',
    name: 'Reddit Pixel',
    ...G('Reddit', 'marketing'),
    wat: 'Houdt bij wie je website bezoekt, voor advertenties op Reddit.',
    hosts: ['alb.reddit.com', 'pixel-config.reddit.com'],
    cookies: [/^_rdt_uuid$/, /^_rdt_cid$/],
  },
  {
    id: 'reddit-pixel-script',
    name: 'Reddit Pixel',
    ...G('Reddit', 'marketing'),
    wat: 'Het script van de Reddit Pixel.',
    hosts: ['redditstatic.com'],
    paths: ['/ads/'],
    cookies: [],
  },
  {
    id: 'microsoft-ads',
    name: 'Microsoft Advertising (Bing)',
    ...G('Microsoft', 'marketing'),
    wat: 'Meet welke advertenties op Bing tot bezoek of aankoop leiden.',
    hosts: ['bat.bing.com', 'bat.bing.net'],
    cookies: [/^_uetsid$/, /^_uetvid$/, /^MUID$/],
    storage: [/^_uetsid(_exp)?$/, /^_uetvid(_exp)?$/],
  },
  {
    id: 'microsoft-clarity',
    name: 'Microsoft Clarity',
    ...G('Microsoft', 'marketing'),
    wat: 'Neemt op hoe bezoekers klikken en scrollen (sessie-opnames en heatmaps).',
    hosts: ['clarity.ms'],
    cookies: [/^_clck$/, /^_clsk$/, /^CLID$/, /^ANONCHK$/],
    storage: [/^_clck$/, /^_clsk$/],
  },
  {
    id: 'yahoo-ads',
    name: 'Yahoo-advertenties',
    ...G('Yahoo', 'marketing'),
    wat: 'Meet bezoek voor advertenties via Yahoo.',
    hosts: ['analytics.yahoo.com', 'ads.yahoo.com'],
    cookies: [],
  },

  // ── Advertentienetwerken en affiliates ──────────────────────────────────
  { id: 'criteo', name: 'Criteo', ...G('Criteo', 'marketing'), wat: 'Toont advertenties van producten die de bezoeker eerder bekeek.', hosts: ['criteo.com', 'criteo.net'], cookies: [/^cto_bundle$/, /^cto_bidid$/] },
  { id: 'taboola', name: 'Taboola', ...G('Taboola', 'marketing'), wat: 'Advertenties en aanbevolen artikelen op basis van surfgedrag.', hosts: ['taboola.com'], cookies: [/^t_gid$/, /^taboola_/] },
  { id: 'outbrain', name: 'Outbrain', ...G('Outbrain', 'marketing'), wat: 'Advertenties en aanbevolen artikelen op basis van surfgedrag.', hosts: ['outbrain.com'], cookies: [/^obuid$/] },
  { id: 'amazon-ads', name: 'Amazon-advertenties', ...G('Amazon', 'marketing'), wat: 'Meet en toont advertenties via Amazon.', hosts: ['amazon-adsystem.com'], cookies: [/^ad-id$/, /^ad-privacy$/] },
  { id: 'adroll', name: 'AdRoll', ...G('AdRoll', 'marketing'), wat: 'Toont advertenties aan eerdere bezoekers (retargeting).', hosts: ['adroll.com'], cookies: [/^__adroll(_fpc|_shared)?$/, /^__ar_v4$/] },
  { id: 'quantcast', name: 'Quantcast', ...G('Quantcast', 'marketing'), wat: 'Meet bezoekersprofielen voor advertenties.', hosts: ['quantserve.com', 'quantcount.com'], cookies: [/^__qca$/] },
  { id: 'adform', name: 'Adform', ...G('Adform', 'marketing'), wat: 'Advertentieplatform dat bezoek meet en advertenties toont.', hosts: ['adform.net', 'adformdsp.net'], cookies: [] },
  { id: 'the-trade-desk', name: 'The Trade Desk', ...G('The Trade Desk', 'marketing'), wat: 'Advertentieplatform dat bezoekers herkent voor gerichte advertenties.', hosts: ['adsrvr.org'], cookies: [/^TDID$/, /^TDCPM$/] },
  { id: 'xandr', name: 'Xandr (Microsoft Invest)', ...G('Microsoft', 'marketing'), wat: 'Advertentieplatform dat bezoekers herkent voor gerichte advertenties.', hosts: ['adnxs.com'], cookies: [/^uuid2$/, /^anj$/] },
  { id: 'rtb-house', name: 'RTB House', ...G('RTB House', 'marketing'), wat: 'Toont advertenties aan eerdere bezoekers (retargeting).', hosts: ['creativecdn.com'], cookies: [] },
  { id: 'teads', name: 'Teads', ...G('Teads', 'marketing'), wat: 'Video-advertentieplatform.', hosts: ['teads.tv'], cookies: [] },
  { id: 'pubmatic', name: 'PubMatic', ...G('PubMatic', 'marketing'), wat: 'Verkoopt advertentieruimte en herkent bezoekers daarvoor.', hosts: ['pubmatic.com'], cookies: [] },
  { id: 'magnite', name: 'Magnite (Rubicon)', ...G('Magnite', 'marketing'), wat: 'Verkoopt advertentieruimte en herkent bezoekers daarvoor.', hosts: ['rubiconproject.com'], cookies: [] },
  { id: 'openx', name: 'OpenX', ...G('OpenX', 'marketing'), wat: 'Verkoopt advertentieruimte en herkent bezoekers daarvoor.', hosts: ['openx.net'], cookies: [] },
  { id: 'awin', name: 'Awin (affiliate)', ...G('Awin', 'marketing'), wat: 'Meet verkopen via partnersites (affiliate marketing).', hosts: ['dwin1.com', 'awin1.com'], cookies: [/^_aw_m_\d+$/, /^_aw_sn_\d+$/] },
  { id: 'tradetracker', name: 'TradeTracker (affiliate)', ...G('TradeTracker', 'marketing'), wat: 'Meet verkopen via partnersites (affiliate marketing).', hosts: ['tradetracker.net'], cookies: [] },
  { id: 'daisycon', name: 'Daisycon (affiliate)', ...G('Daisycon', 'marketing'), wat: 'Meet verkopen via partnersites (affiliate marketing).', hosts: ['ds1.nl'], cookies: [] },
  { id: 'sharethis', name: 'ShareThis', ...G('ShareThis', 'marketing'), wat: 'Deelknoppen die ook bezoekersprofielen bijhouden.', hosts: ['sharethis.com'], cookies: [/^__stid$/, /^__sharethis_cookie_test__$/] },

  // ── Bezoekersherkenning B2B (welk bedrijf bezoekt je site) ──────────────
  { id: 'leadinfo', name: 'Leadinfo', ...G('Leadinfo', 'marketing'), wat: 'Laat zien welke bedrijven je website bezoeken.', hosts: ['leadinfo.net'], cookies: [/^_li_id\./, /^_li_ses\./] },
  { id: 'leadfeeder', name: 'Leadfeeder (Dealfront)', ...G('Dealfront', 'marketing'), wat: 'Laat zien welke bedrijven je website bezoeken.', hosts: ['lfeeder.com'], cookies: [/^_lfa$/], storage: [/^_lfa/] },
  { id: 'snitcher', name: 'Snitcher', ...G('Snitcher', 'marketing'), wat: 'Laat zien welke bedrijven je website bezoeken.', hosts: ['snitcher.com'], cookies: [] },

  // ── Sessie-opnames, heatmaps en gedrag ──────────────────────────────────
  { id: 'hotjar', name: 'Hotjar', ...G('Hotjar (Contentsquare)', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen (sessie-opnames en heatmaps).', hosts: ['hotjar.com', 'hotjar.io'], cookies: [/^_hj/], storage: [/^_hj/] },
  { id: 'contentsquare', name: 'Contentsquare', ...G('Contentsquare', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen.', hosts: ['contentsquare.net'], cookies: [/^_cs_(id|s|c|mk)$/] },
  { id: 'mouseflow', name: 'Mouseflow', ...G('Mouseflow', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen.', hosts: ['mouseflow.com'], cookies: [/^mf_/] },
  { id: 'lucky-orange', name: 'Lucky Orange', ...G('Lucky Orange', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen.', hosts: ['luckyorange.com', 'luckyorange.net'], cookies: [/^_lo_(uid|v|rid|np_)/] },
  { id: 'crazy-egg', name: 'Crazy Egg', ...G('Crazy Egg', 'marketing'), wat: 'Heatmaps en opnames van bezoekersgedrag.', hosts: ['crazyegg.com'], cookies: [/^_ceir$/, /^cebs$/, /^_ce\.(s|clock_data|clock_event)$/] },
  { id: 'fullstory', name: 'FullStory', ...G('FullStory', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen.', hosts: ['fullstory.com'], cookies: [/^fs_uid$/, /^fs_lua$/] },
  { id: 'smartlook', name: 'Smartlook', ...G('Smartlook', 'marketing'), wat: 'Neemt op hoe bezoekers klikken en scrollen.', hosts: ['smartlook.com', 'smartlook.cloud'], cookies: [/^SL_C_/] },
  { id: 'yandex-metrica', name: 'Yandex Metrica', ...G('Yandex', 'marketing'), wat: 'Statistieken en sessie-opnames van Yandex.', hosts: ['mc.yandex.ru', 'mc.yandex.com', 'mc.webvisor.org'], cookies: [/^_ym_/], storage: [/^_ym/] },

  // ── Statistieken en productanalyse ──────────────────────────────────────
  { id: 'matomo', name: 'Matomo', ...G('Matomo (vaak zelf gehost)', 'analytisch'), wat: 'Meet hoe bezoekers je website gebruiken; kan ook op je eigen server draaien.', hosts: ['matomo.cloud', 'innocraft.cloud'], anyHostPaths: ['/matomo.js', '/piwik.js', '/matomo.php', '/piwik.php'], cookies: [/^_pk_(id|ses|ref|cvar|hsr)/] },
  { id: 'adobe-analytics', name: 'Adobe Analytics', ...G('Adobe', 'analytisch'), wat: 'Meet hoe bezoekers je website gebruiken.', hosts: ['omtrdc.net', '2o7.net'], cookies: [/^s_(cc|sq|vi|fid|ppv)$/, /^AMCVS?_/] },
  { id: 'adobe-audience', name: 'Adobe Audience Manager', ...G('Adobe', 'marketing'), wat: 'Bouwt bezoekersprofielen voor advertenties.', hosts: ['demdex.net', 'everesttech.net'], cookies: [/^demdex$/, /^dextp$/, /^dpm$/] },
  { id: 'mixpanel', name: 'Mixpanel', ...G('Mixpanel', 'analytisch'), wat: 'Meet hoe bezoekers je website of app gebruiken.', hosts: ['mixpanel.com', 'mxpnl.com'], cookies: [/^mp_.*_mixpanel$/] },
  { id: 'segment', name: 'Segment', ...G('Twilio Segment', 'analytisch'), wat: 'Verzamelt bezoekersgegevens en stuurt ze door naar andere diensten.', hosts: ['segment.com', 'segment.io'], cookies: [/^ajs_(user_id|anonymous_id)$/], storage: [/^ajs_(user_id|anonymous_id|user_traits)$/] },
  { id: 'amplitude', name: 'Amplitude', ...G('Amplitude', 'analytisch'), wat: 'Meet hoe bezoekers je website of app gebruiken.', hosts: ['amplitude.com'], cookies: [/^AMP_/] },
  { id: 'heap', name: 'Heap', ...G('Heap (Contentsquare)', 'analytisch'), wat: 'Meet hoe bezoekers je website gebruiken.', hosts: ['heapanalytics.com', 'heap-api.com'], cookies: [/^_hp2_/] },
  { id: 'vwo', name: 'VWO', ...G('Wingify', 'analytisch'), wat: 'Test varianten van je website (A/B-testen).', hosts: ['visualwebsiteoptimizer.com'], cookies: [/^_vwo_/, /^_vis_opt_/] },
  { id: 'optimizely', name: 'Optimizely', ...G('Optimizely', 'analytisch'), wat: 'Test varianten van je website (A/B-testen).', hosts: ['optimizely.com'], cookies: [/^optimizelyEndUserId$/] },
  { id: 'vimeo', name: 'Vimeo (ingesloten video)', ...G('Vimeo', 'analytisch'), wat: 'Een ingesloten Vimeo-video die kijkgedrag meet.', hosts: ['player.vimeo.com'], cookies: [/^vuid$/] },
  { id: 'jetpack-stats', name: 'Jetpack Stats (WordPress.com)', ...G('Automattic', 'analytisch'), wat: 'Bezoekersstatistieken van de WordPress-plug-in Jetpack.', hosts: ['stats.wp.com', 'pixel.wp.com'], cookies: [/^tk_(ai|qs)$/] },

  // ── Marketingautomatisering, chat en nieuwsbrieven ──────────────────────
  { id: 'hubspot', name: 'HubSpot', ...G('HubSpot', 'marketing'), wat: 'Volgt bezoekers voor marketing en verkoop in HubSpot.', hosts: ['hs-scripts.com', 'hs-analytics.net', 'hsadspixel.net', 'track.hubspot.com', 'hscollectedforms.net'], cookies: [/^__hstc$/, /^hubspotutk$/, /^__hssc$/, /^__hssrc$/] },
  { id: 'salesforce-pardot', name: 'Salesforce Account Engagement (Pardot)', ...G('Salesforce', 'marketing'), wat: 'Volgt bezoekers voor marketing en verkoop.', hosts: ['pardot.com'], cookies: [/^visitor_id\d+/, /^pi_opt_in\d+/] },
  { id: 'marketo', name: 'Marketo', ...G('Adobe', 'marketing'), wat: 'Volgt bezoekers voor marketing en verkoop.', hosts: ['marketo.net', 'mktoresp.com'], cookies: [/^_mkto_trk$/] },
  { id: 'activecampaign', name: 'ActiveCampaign', ...G('ActiveCampaign', 'marketing'), wat: 'Volgt bezoekers voor e-mailmarketing.', hosts: ['trackcmp.net'], cookies: [/^prism_\d+$/] },
  { id: 'mailchimp', name: 'Mailchimp', ...G('Intuit Mailchimp', 'marketing'), wat: 'Volgt bezoekers voor e-mailmarketing.', hosts: ['chimpstatic.com'], cookies: [] },
  { id: 'klaviyo', name: 'Klaviyo', ...G('Klaviyo', 'marketing'), wat: 'Volgt bezoekers voor e-mailmarketing.', hosts: ['klaviyo.com'], cookies: [/^__kla_id$/] },
  { id: 'intercom', name: 'Intercom (chat)', ...G('Intercom', 'analytisch'), wat: 'Chatvenster dat bezoekers ook herkent als ze nog niet chatten.', hosts: ['intercom.io', 'intercomcdn.com'], cookies: [/^intercom-(id|session|device-id)-/] },
  { id: 'tawk', name: 'tawk.to (chat)', ...G('tawk.to', 'analytisch'), wat: 'Chatvenster dat bezoekers ook herkent als ze nog niet chatten.', hosts: ['tawk.to'], cookies: [/^__tawkuuid$/, /^TawkConnectionTime$/] },

  // ── Tagmanagers (meten zelf niets) ──────────────────────────────────────
  { id: 'adobe-launch', name: 'Adobe Experience Platform Tags', ...G('Adobe', 'tagmanager'), wat: 'Laadt andere scripts; meet zelf niets.', hosts: ['adobedtm.com'], cookies: [] },
  { id: 'tealium', name: 'Tealium', ...G('Tealium', 'tagmanager'), wat: 'Laadt andere scripts; meet zelf niets.', hosts: ['tiqcdn.com'], cookies: [] },

  // ── Privacyvriendelijke statistieken (zonder cookies) ───────────────────
  { id: 'plausible', name: 'Plausible', ...G('Plausible', 'privacyvriendelijk'), wat: 'Statistieken zonder cookies en zonder bezoekersprofielen.', hosts: ['plausible.io'], cookies: [] },
  { id: 'fathom', name: 'Fathom', ...G('Fathom', 'privacyvriendelijk'), wat: 'Statistieken zonder cookies en zonder bezoekersprofielen.', hosts: ['usefathom.com'], cookies: [] },
  { id: 'simple-analytics', name: 'Simple Analytics', ...G('Simple Analytics', 'privacyvriendelijk'), wat: 'Statistieken zonder cookies en zonder bezoekersprofielen.', hosts: ['simpleanalyticscdn.com'], cookies: [] },
  { id: 'pirsch', name: 'Pirsch', ...G('Pirsch', 'privacyvriendelijk'), wat: 'Statistieken zonder cookies en zonder bezoekersprofielen.', hosts: ['pirsch.io'], cookies: [] },
  { id: 'umami', name: 'Umami', ...G('Umami', 'privacyvriendelijk'), wat: 'Statistieken zonder cookies en zonder bezoekersprofielen.', hosts: ['umami.is'], cookies: [] },
];

/**
 * Diensten van derden die geen tracker zijn (lettertypen, bibliotheken,
 * cookiebanners, beveiliging, betalen). Die tonen we niet bij "onbekende partijen".
 * Let op: ook deze diensten zien het IP-adres van de bezoeker. [jurist]
 */
export const KNOWN_SERVICES: string[] = [
  // lettertypen en bibliotheken
  'fonts.googleapis.com', 'fonts.gstatic.com', 'gstatic.com', 'ajax.googleapis.com', 'cdnjs.cloudflare.com', 'jsdelivr.net',
  'unpkg.com', 'code.jquery.com', 'use.typekit.net', 'p.typekit.net', 'use.fontawesome.com', 'kit.fontawesome.com', 'bootstrapcdn.com',
  // kaarten
  'maps.googleapis.com',
  // cookiebanners
  'cookiebot.com', 'cookiebot.eu', 'cookielaw.org', 'onetrust.com', 'cdn-cookieyes.com', 'cookieyes.com', 'usercentrics.eu',
  'complianz.io', 'hs-banner.com', 'consentmanager.net', 'iubenda.com', 'didomi.io', 'cookieinformation.com', 'privacy-mgmt.com',
  // beveiliging en betalen
  'recaptcha.net', 'hcaptcha.com', 'challenges.cloudflare.com', 'js.stripe.com', 'm.stripe.network', 'js.mollie.com',
  // platforms van de website zelf
  's.w.org', 'parastorage.com', 'wixstatic.com', 'cdn.shopify.com', 'squarespace-cdn.com', 'static1.squarespace.com',
];
const KNOWN_SERVICE_PATHS: Array<[string, string]> = [['google.com', '/recaptcha/']];

/**
 * Cookies en opslag van cookiebanners zelf: die bewaren alleen de keuze van
 * de bezoeker en zijn functioneel.
 */
const CONSENT_COOKIES: RegExp[] = [
  /^CookieConsent(BulkSetting-.*)?$/, // Cookiebot
  /^OptanonConsent$/, // OneTrust
  /^OptanonAlertBoxClosed$/,
  /^eupubconsent(-v2)?$/, // IAB TCF
  /^euconsent(-v2)?$/,
  /^addtl_consent$/,
  /^cookieyes-consent$/,
  /^cmplz_/, // Complianz
  /^uc_(settings|user_interaction|gcm)$/, // Usercentrics
  /^CookieInformationConsent$/,
  /^didomi_token$/,
  /^borlabs-cookie$/,
  /^klaro$/,
  /^_iub_cs-/, // iubenda
  /^notice_(preferences|gdpr_prefs)$/, // TrustArc
  /^cookielawinfo-/, // CookieLawInfo (WordPress)
  /^moove_gdpr_popup$/,
  /^mtm_(cookie_)?consent(_removed)?$/, // Matomo-toestemming
  /^__hs_(opt_out|do_not_track|cookie_cat_pref)$/, // HubSpot-banner
  /^qbicle_testkeuze$/, // alleen in onze testpagina's
];

export function isConsentCookie(name: string): boolean {
  return CONSENT_COOKIES.some((r) => r.test(name));
}

export function hostMatches(host: string, base: string): boolean {
  const h = host.toLowerCase();
  return h === base || h.endsWith(`.${base}`);
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '/';
  }
}

/** Herkende tracker, met waar we hem van kennen. */
export interface TrackerMatch extends TrackerDef {
  /** 'qbicle' = onze eigen lijst; 'open-cookie-database' = alleen op cookienaam uit die database. */
  bron: 'qbicle' | 'open-cookie-database';
}

/**
 * Zoekt de tracker bij een cookie: eerst in onze eigen lijst, dan in de Open
 * Cookie Database. Geef het domein van de cookie mee als je dat weet: sommige
 * namen uit de database tellen alleen op het domein van die partij.
 */
export function trackerForCookie(cookie: Pick<ObservedCookie, 'name'> & Partial<Pick<ObservedCookie, 'domain'>>): TrackerMatch | undefined {
  const own = TRACKERS.find((t) => t.cookies.some((r) => r.test(cookie.name)));
  if (own) return { ...own, bron: 'qbicle' };
  const db = cookieDatabaseMatch(cookie.name, cookie.domain);
  if (!db) return undefined;
  return {
    id: `ocd:${db.platform}`,
    name: db.platform,
    vendor: db.controller || db.platform,
    category: db.category,
    wat: '',
    hosts: [],
    cookies: [],
    bron: 'open-cookie-database',
  };
}

/** Zoekt de tracker bij een sleutel in localStorage (alleen onze eigen lijst). */
export function trackerForStorageKey(key: string): TrackerMatch | undefined {
  const own = TRACKERS.find((t) => t.storage?.some((r) => r.test(key)));
  return own ? { ...own, bron: 'qbicle' } : undefined;
}

/**
 * Zoekt de tracker bij een verzoek. Verzoeken naar het eigen domein tellen
 * alleen via `anyHostPaths` (zelf gehoste of server-side trackers).
 */
export function trackerForRequest(req: Pick<ObservedRequest, 'url' | 'host'> & { thirdParty?: boolean }): TrackerMatch | undefined {
  const path = pathOf(req.url);
  const thirdParty = req.thirdParty !== false;
  const byHost = thirdParty
    ? TRACKERS.find((t) => t.hosts.some((h) => hostMatches(req.host, h)) && (!t.paths || t.paths.some((p) => (typeof p === 'string' ? path.startsWith(p) : p.test(path)))))
    : undefined;
  const t = byHost ?? TRACKERS.find((x) => x.anyHostPaths?.some((p) => path === p || path.endsWith(p)));
  return t ? { ...t, bron: 'qbicle' } : undefined;
}

/** Bekende dienst die geen tracker is (lettertype, bibliotheek, cookiebanner, beveiliging). */
export function isKnownService(req: Pick<ObservedRequest, 'url' | 'host'>): boolean {
  if (KNOWN_SERVICES.some((h) => hostMatches(req.host, h))) return true;
  const path = pathOf(req.url);
  return KNOWN_SERVICE_PATHS.some(([h, p]) => hostMatches(req.host, h) && path.startsWith(p));
}

const TWO_LEVEL = new Set(['co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'co.nz', 'com.br', 'co.jp', 'co.za', 'com.tr', 'com.cn']);

/** Benadering van het hoofddomein (bijv. cdn.voorbeeld.co.uk -> voorbeeld.co.uk). */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length <= 2 || /^\d+$/.test(parts[parts.length - 1]!)) return parts.join('.');
  const n = TWO_LEVEL.has(parts.slice(-2).join('.')) ? 3 : 2;
  return parts.slice(-n).join('.');
}

/** Of een tracker of cookie in deze categorie toestemming vraagt. */
export function needsConsent(category: Category): boolean {
  return category === 'analytisch' || category === 'marketing';
}
