/**
 * Scoremodel Qbicle Light, versie light-2026.11-v0.4.
 *
 * Gewichten (b) komen uit het technisch ontwerp waar ze daar genoemd zijn.
 * Gewichten met `voorlopig: true` staan niet in het ontwerp en zijn een eerste
 * inschatting; ze worden in de pilot gekalibreerd met een securityspecialist.
 *
 * Wijzig je een gewicht, verhoog dan MODEL_VERSION. Elke score-snapshot bewaart
 * de versie, zodat oude rapporten niet veranderen.
 */

export const MODEL_VERSION = 'light-2026.11-v0.8';
/** Versie als de bedrijfscontext meeweegt (ScoreInput.context). */
export const MODEL_VERSION_CONTEXT = 'light-2026.12-v0.9-context';

/**
 * v0.2, na de eerste testset (22 domeinen, 26-11-2026):
 * - dezelfde bevindingssleutel op meerdere assets (apex en www) telt één keer
 *   volledig en daarna met REPEAT_FACTOR;
 * - per asset telt alleen de zwaarste "kapot certificaat"-bevinding (CERT_BROKEN_KEYS);
 * - per actie een plafond (ACTION_CAP), zodat hygiëne niet optelt tot hoge urgentie.
 */
export const REPEAT_FACTOR = 0.25;

/**
 * v0.3, na de vaste meetset (packages/scanner/meetset):
 * - een kapot certificaat (40 -> 45) komt op zichzelf in Hoge urgentie: bezoekers
 *   krijgen een blokkerende waarschuwing, net als bij kapotte DNSSEC;
 * - softwareversies worden gekoppeld aan bekende lekken en einde-ondersteuning
 *   (web.software_*), met bronvermelding;
 * - een domein zonder MX krijgt eigen sleutels voor SPF/DMARC (mail-dichtzetten);
 * - KEV tilt de band alleen op als de bevinding vastgesteld is, niet bij "mogelijk"
 *   (bijvoorbeeld een distributie die lekken terugzet zonder het versienummer te verhogen);
 * - onder COVERAGE_WARN_PCT dekking geeft het resultaat een waarschuwing.
 */
export const COVERAGE_WARN_PCT = 80;

/**
 * v0.4, na de live testset met v0.3 (26-11-2026, 22 van 22 in de verwachte band):
 * - einde ondersteuning op een Ubuntu/Debian/Red Hat-server telt niet mee
 *   (web.software_einde_distro, b = 0): de distributie werkt die versie vaak nog bij;
 * - plafond mail-dichtzetten van 25 naar 18: een domein dat niet mailt en verder alleen
 *   hygiënepunten heeft, hoort niet in Hoge urgentie (neverssl.com kwam op 54). Met 18 blijft "alleen SPF en DMARC ontbreken" net in Aandacht nodig (26).
 */

/**
 * v0.5, software en server (27-11-2026):
 * - server-software (PHP, webserver, OpenSSL, besturingssysteem) krijgt eigen sleutels
 *   (web.server_*) en een eigen actie voor de hostingpartij (server-bijwerken);
 *   CMS en webwinkel blijven web.software_* voor de webbouwer;
 * - nieuw: ontbrekende updates binnen een ondersteunde reeks (*_update_achter) en
 *   bibliotheken in de browser zonder updates (web.bibliotheek_einde, lichter);
 * - einde-ondersteuning en laatste versies komen uit een snapshot van endoflife.date.
 */

/**
 * v0.6, WordPress-plug-ins en -thema's (30-11-2026):
 * - nieuw: web.plugin_update_achter, één bevinding per website als zichtbare plug-ins of thema's
 *   ouder zijn dan de nieuwste versie op WordPress.org (snapshot). Altijd "mogelijk" (versie uit ?ver=),
 *   licht gewicht; actie software-bijwerken (webbouwer).
 *
 * v0.7, dreigingsnieuws (29-11-2026):
 * - de KEV-lijst (actief misbruikt) en EPSS (kans op misbruik) worden dagelijks ververst,
 *   zodat een bestaand lek direct zwaarder weegt zodra criminelen het gaan gebruiken;
 * - nieuwe trap in de misbruikfactor: EPSS vanaf EPSS_HOOG telt 1,75 (tussen 1,5 en KEV 2,0).
 */
export const EPSS_HOOG = 0.5;

/**
 * v0.9 (bedrijfscontext, 2-12-2026):
 * - misbruikfactor 2,25 als CISA KEV meldt dat gijzelsoftwarebendes het lek gebruiken;
 * - factor c = KRITIEK_FACTOR voor bevindingen op een bedrijfskritisch asset;
 * - een vastgesteld gijzelsoftwarelek op een bedrijfskritisch asset zet de band minimaal op Direct oppakken.
 * Zonder ransomware- of kritiek-gegevens rekent het model precies als v0.8.
 */
export const RANSOMWARE_FACTOR = 2.25;
export const KRITIEK_FACTOR = 1.3;

/**
 * v0.8, eigenaar per hostingtype (27-11-2026, besluit Erik):
 * - elke bevinding kan een eigenaar hebben (Finding.owner). Bevindingen die alleen het
 *   platform kan veranderen (Wix, Shopify ...) tellen niet mee en geven geen taak, behalve
 *   een kapot of bijna verlopen certificaat, geen https en een actief misbruikt lek (PLATFORM_TELT_MEE);
 * - gewicht 3 en lager is "Ter info" (INFO_MAX_B): zichtbaar, maar geen aandachtspunt;
 * - "Geen Referrer-Policy" is geen bevinding meer (alleen een onveilige waarde, web.referrer_unsafe);
 *   oude bevindingen met web.referrer_missing tellen niet meer mee;
 * - insluiten zonder bescherming telt zwaarder als de pagina een inlog- of betaalformulier heeft
 *   (web.framing_login); zonder formulier is het ter info.
 */
export const INFO_MAX_B = 3;

/** Bevindingen die ook op een platform meetellen: daar moet de klant zelf in actie komen. */
export const PLATFORM_TELT_MEE = new Set([
  'cert.expired',
  'cert.invalid',
  'cert.chain_incomplete',
  'cert.self_signed',
  'cert.untrusted_ca',
  'cert.name_mismatch',
  'cert.expires_14d',
  'web.no_https_redirect',
]);

/**
 * Nalevingschecks die niet meetellen in de urgentiescore en ook niet in de dekking ervan
 * (30-11-2026). De score gaat over de kans op een hack of incident; toegankelijkheid is naleving
 * en krijgt een eigen status bij de website. Zo verandert een pagina die we niet kunnen lezen
 * (bijvoorbeeld een app die pas in de browser wordt opgebouwd) de securitydekking niet.
 * Vindbaarheid voor zoekmachines en AI (2-12-2026) ook: dat is geen beveiligingsrisico.
 */
// domein.verloop: alleen de bevindingen tellen mee. RDAP antwoordt soms niet (drukte bij rdap.org);
// dat mag de dekking niet omlaag halen, want het zegt niets over de beveiliging zelf.
export const BUITEN_SCORE_CHECKS = new Set(['web.toegankelijkheid', 'domein.verloop', 'web.vindbaarheid']);

/** Bevindingen die samen één probleem zijn: een certificaat dat browsers weigeren. */
export const CERT_BROKEN_KEYS = new Set([
  'cert.expired',
  'cert.invalid',
  'cert.chain_incomplete',
  'cert.self_signed',
  'cert.untrusted_ca',
  'cert.name_mismatch',
]);

/** Maximaal gewicht per actie (voorlopig). */
export const ACTION_CAP: Record<string, number> = {
  'website-headers': 10,
  'cookies-beveiligen': 5,
  'versies-verbergen': 5,
  'mail-dichtzetten': 18,
};

/** Deler in de afvlakking 100 × (1 − e^(−som/DIVISOR)). */
export const DIVISOR = 60;

export type ForWho = 'zelf' | 'it-partner' | 'webbouwer' | 'hosting' | 'platform';

export interface ActionDef {
  title: string;
  why: string;
  forWho: ForWho;
}

export interface WeightDef {
  b: number;
  action: string;
  voorlopig?: boolean;
}

export const ACTIONS: Record<string, ActionDef> = {
  'cert-vernieuwen': {
    title: 'Laat het certificaat van je website vernieuwen of repareren',
    why: 'Bezoekers krijgen een waarschuwing of de verbinding is niet te vertrouwen. Dat kost klanten en vertrouwen.',
    forWho: 'webbouwer',
  },
  'cert-automatisch': {
    title: 'Zorg dat het websitecertificaat automatisch wordt verlengd',
    why: 'Het certificaat verloopt binnenkort. Verloopt het, dan krijgen bezoekers een waarschuwing.',
    forWho: 'webbouwer',
  },
  'tls-oud-uitzetten': {
    title: 'Laat oude, onveilige verbindingen (TLS 1.0 en 1.1) uitzetten',
    why: 'Je website accepteert nog versleuteling die sinds 2021 als onveilig geldt. Moderne browsers gebruiken die niet meer; aanvallers kunnen er soms wel misbruik van maken.',
    forWho: 'webbouwer',
  },
  'domein-verlengen': {
    title: 'Zorg dat je domeinnaam op tijd verlengd wordt',
    why: 'Verloopt je domeinnaam, dan stoppen website en mail tegelijk, en kan iemand anders de naam registreren.',
    forWho: 'zelf',
  },
  'spf-instellen': {
    title: 'Leg vast welke servers namens jou mogen mailen (SPF)',
    why: 'Zonder deze instelling kan iedereen makkelijker mail versturen die van jouw domein lijkt te komen.',
    forWho: 'it-partner',
  },
  'spf-repareren': {
    title: 'Laat de SPF-instelling van je mail repareren',
    why: 'De instelling bevat een fout, waardoor ontvangers hem negeren of iedereen namens jou laten mailen.',
    forWho: 'it-partner',
  },
  'dmarc-instellen': {
    title: 'Zet DMARC aan, zodat anderen niet uit jouw naam kunnen mailen',
    why: 'Nu kan iedereen mail sturen die van jullie lijkt te komen. De eerste stap verandert niets aan jullie eigen mail; daarna gaat het stap voor stap strenger.',
    forWho: 'it-partner',
  },
  'subdomein-overname': {
    title: 'Ruim vergeten verwijzingen op die een ander kan overnemen',
    why: 'Een subdomein wijst nog naar een dienst die jullie niet meer gebruiken. Een ander kan die plek claimen en een nepsite op jullie eigen adres zetten.',
    forWho: 'it-partner',
  },
  'dns-opruimen': {
    title: 'Haal oude verwijzingen uit je DNS',
    why: 'Er staan verwijzingen naar namen die niet meer bestaan. Opruimen voorkomt verrassingen later.',
    forWho: 'it-partner',
  },
  'beheer-afschermen': {
    title: 'Zet beheerschermen alleen open voor je eigen netwerk',
    why: 'Een beheerscherm is voor iedereen op internet bereikbaar. Aanvallers proberen daar de hele dag in te komen.',
    forWho: 'it-partner',
  },
  'toegang-op-afstand': {
    title: 'Houd de inlog voor medewerkers van buitenaf extra goed bij',
    why: 'VPN- en Citrix-portalen zijn een favoriet doelwit. Installeer updates meteen en zet tweestapsverificatie aan.',
    forWho: 'it-partner',
  },
  'nagemaakt-domein': {
    title: 'Let op domeinen die op het jouwe lijken',
    why: 'Iemand heeft een domeinnaam die bijna hetzelfde is als die van jou, en kan daarmee mailen. Zo komen nepfacturen bij je klanten terecht. Waarschuw collega’s en vaste klanten, en zet de waarschuwing voor nagemaakte afzenders in je mail aan.',
    forWho: 'it-partner',
  },
  'mta-sts-instellen': {
    title: 'Zorg dat mail aan jullie altijd versleuteld binnenkomt (MTA-STS)',
    why: 'Zonder MTA-STS kan iemand onderweg de versleuteling weghalen en mail aan jullie meelezen. Het beleid en de regels staan voor je klaar.',
    forWho: 'it-partner',
  },
  'mta-sts-repareren': {
    title: 'Herstel het MTA-STS-beleid van je mail',
    why: 'MTA-STS staat aan maar klopt niet. Dan beschermt het niets, of erger: dan wordt mail aan jullie geweigerd.',
    forWho: 'it-partner',
  },
  'dkim-vernieuwen': {
    title: 'Laat een sterkere handtekening voor je mail maken (DKIM)',
    why: 'Met een te korte sleutel kan iemand mail ondertekenen alsof die echt van jullie komt.',
    forWho: 'it-partner',
  },
  'dmarc-aanscherpen': {
    title: 'Laat nepmail uit jouw naam tegenhouden',
    why: 'Je mail is al deels beschermd, maar nepmail uit jouw naam komt nog gewoon aan. Je IT-partner kan dit veilig strenger zetten.',
    forWho: 'it-partner',
  },
  'https-afdwingen': {
    title: 'Stuur alle bezoekers automatisch naar de beveiligde website (https)',
    why: 'Een deel van de bezoekers komt nu op een onbeveiligde verbinding terecht.',
    forWho: 'webbouwer',
  },
  'website-headers': {
    title: 'Laat de standaard beveiligingsinstellingen van je website aanzetten',
    why: 'Browsers kunnen je bezoekers extra beschermen, maar alleen als de website daarom vraagt.',
    forWho: 'webbouwer',
  },
  'cookies-beveiligen': {
    title: 'Laat cookies van je website beter beveiligen',
    why: 'Sommige cookies kunnen worden meegelezen of door scripts worden gestolen.',
    forWho: 'webbouwer',
  },
  'versies-verbergen': {
    title: 'Laat de website niet meer vertellen welke softwareversie hij gebruikt',
    why: 'Aanvallers zoeken gericht naar websites met een bekende, kwetsbare versie.',
    forWho: 'webbouwer',
  },
  'software-bijwerken': {
    title: 'Laat de software van je website bijwerken naar een ondersteunde versie',
    why: 'Je website draait software met bekende lekken of zonder beveiligingsupdates. Aanvallers zoeken daar gericht naar.',
    forWho: 'webbouwer',
  },
  'server-bijwerken': {
    title: 'Laat je hostingpartij de server en PHP bijwerken naar een ondersteunde versie',
    why: 'De server van je website draait software zonder beveiligingsupdates, met ontbrekende updates of met bekende lekken. Dat zit onder je website en is meestal werk van de hostingpartij.',
    forWho: 'hosting',
  },
  'mail-dichtzetten': {
    title: 'Mail je niet vanaf dit domein? Zet het dan dicht voor nepmail',
    why: 'We zien geen tekenen dat er vanaf dit domein gemaild wordt, maar anderen kunnen het wel als afzender misbruiken. Verstuur je er echt geen mail mee (ook geen nieuwsbrief of factuurmail), dan voorkomen twee DNS-regels dat. Twijfel je, begin dan met DMARC op meekijken.',
    forWho: 'it-partner',
  },
  'dnssec-aanzetten': {
    title: 'Vraag je domeinbeheerder om DNSSEC aan te zetten',
    why: 'DNSSEC voorkomt dat bezoekers en mail via vervalste antwoorden naar een verkeerde server gaan.',
    forWho: 'it-partner',
  },
  'dnssec-repareren': {
    title: 'Laat de DNSSEC-instelling van je domein direct repareren',
    why: 'DNSSEC staat aan maar klopt niet. Daardoor kan je domein voor een deel van internet onbereikbaar zijn.',
    forWho: 'it-partner',
  },
  'caa-instellen': {
    title: 'Leg vast welke partijen certificaten voor je domein mogen uitgeven (CAA)',
    why: 'Zo wordt het moeilijker om ongemerkt een certificaat voor jouw domein te laten maken.',
    forWho: 'it-partner',
  },
  'securitytxt-plaatsen': {
    title: 'Zet op je website hoe mensen beveiligingsproblemen kunnen melden',
    why: 'Wie een lek vindt, weet dan waar het gemeld kan worden, in plaats van het te laten liggen.',
    forWho: 'webbouwer',
  },
  // Infra-inventaris (routers en netwerkapparatuur). Alle teksten en gewichten voorlopig.
  'firmware-bijwerken': {
    title: 'Laat de software van je router en netwerkapparaten bijwerken',
    why: 'Er is een update of er zijn bekende lekken. Aanvallers zoeken juist naar routers en camera\'s die niet zijn bijgewerkt.',
    forWho: 'it-partner',
  },
  'apparaat-vervangen-of-bijwerken': {
    title: 'Werk apparaten met bekende lekken bij, of vervang ze',
    why: 'Op je netwerk hangt een apparaat met een bekende kwetsbaarheid. Via zo\'n apparaat kan een aanvaller verder je netwerk in.',
    forWho: 'it-partner',
  },
  'apparaat-in-beheer': {
    title: 'Neem laptops en telefoons op in je beheertool',
    why: 'Van apparaten die niet in beheer zijn weet niemand of ze updates krijgen.',
    forWho: 'it-partner',
  },
  'updates-installeren': {
    title: 'Installeer de achterstallige updates',
    why: 'Updates dichten lekken die al bekend zijn bij aanvallers.',
    forWho: 'it-partner',
  },
  'apparaat-vervangen': {
    title: 'Vervang apparaten die geen beveiligingsupdates meer krijgen',
    why: 'De fabrikant dicht nieuwe lekken in deze apparaten niet meer. Vooral bij een router is dat een open deur.',
    forWho: 'it-partner',
  },
  'poort-sluiten': {
    title: 'Sluit poorten die vanaf internet naar binnen open staan',
    why: 'Via een open poort kan iedereen op internet je apparaat proberen. Gebruik voor toegang op afstand een VPN.',
    forWho: 'it-partner',
  },
  'upnp-uitzetten': {
    title: 'Zet UPnP uit op je router',
    why: 'Met UPnP kunnen apparaten en malware zelf ongemerkt een opening naar internet maken.',
    forWho: 'it-partner',
  },
  'mfa-aanzetten': {
    title: 'Zet tweestapsverificatie aan voor beheerders',
    why: 'Met alleen een gestolen wachtwoord kan iemand anders alles overnemen.',
    forWho: 'it-partner',
  },
};

export const WEIGHTS: Record<string, WeightDef> = {
  // Certificaat
  'cert.expired': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.invalid': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.chain_incomplete': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.self_signed': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.untrusted_ca': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.name_mismatch': { b: 45, action: 'cert-vernieuwen', voorlopig: true },
  'cert.expires_14d': { b: 20, action: 'cert-automatisch' },
  'tls.only_legacy': { b: 45, action: 'tls-oud-uitzetten', voorlopig: true },
  'tls.legacy_enabled': { b: 5, action: 'tls-oud-uitzetten', voorlopig: true },
  'cert.expires_30d': { b: 10, action: 'cert-automatisch', voorlopig: true },

  // E-mail: SPF
  'spf.plus_all': { b: 30, action: 'spf-repareren' },
  'spf.missing': { b: 15, action: 'spf-instellen' },
  'spf.multiple': { b: 15, action: 'spf-repareren', voorlopig: true },
  'spf.syntax': { b: 15, action: 'spf-repareren', voorlopig: true },
  'spf.too_many_lookups': { b: 15, action: 'spf-repareren', voorlopig: true },
  'spf.include_broken': { b: 15, action: 'spf-repareren', voorlopig: true },
  'spf.neutral_all': { b: 10, action: 'spf-repareren', voorlopig: true },
  'spf.no_all': { b: 5, action: 'spf-repareren', voorlopig: true },

  // E-mail op een domein zonder MX (verstuurt geen mail): dichtzetten, iets lager gewicht.
  'spf.missing_no_mail': { b: 10, action: 'mail-dichtzetten', voorlopig: true },
  'dmarc.missing_no_mail': { b: 15, action: 'mail-dichtzetten', voorlopig: true },

  // E-mail: DMARC
  'dmarc.missing': { b: 20, action: 'dmarc-instellen' },
  'dmarc.multiple': { b: 20, action: 'dmarc-instellen', voorlopig: true },
  'dmarc.syntax': { b: 20, action: 'dmarc-instellen', voorlopig: true },
  'dmarc.p_none': { b: 10, action: 'dmarc-aanscherpen' },
  'dmarc.partial': { b: 5, action: 'dmarc-aanscherpen', voorlopig: true },
  'dmarc.sp_none': { b: 5, action: 'dmarc-aanscherpen', voorlopig: true },
  'dmarc.no_rua': { b: 2, action: 'dmarc-aanscherpen', voorlopig: true },
  // E-mail: DKIM-sleutel te kort (RFC 8301: minimaal 1024 bits).
  'dkim.weak_key': { b: 10, action: 'dkim-vernieuwen', voorlopig: true },
  // E-mail: MTA-STS en TLS-rapportage (2-12-2026). Ontbreken weegt licht: het is de stap ná DMARC.
  // Een mailserver die ontbreekt terwijl het beleid afdwingt, laat mail weigeren: zwaar.
  'mtasts.mx_mismatch': { b: 30, action: 'mta-sts-repareren', voorlopig: true },
  'mtasts.policy_unreachable': { b: 5, action: 'mta-sts-repareren', voorlopig: true },
  'mtasts.policy_invalid': { b: 5, action: 'mta-sts-repareren', voorlopig: true },
  'mtasts.mx_mismatch_testing': { b: 3, action: 'mta-sts-repareren', voorlopig: true },
  'mtasts.missing': { b: 2, action: 'mta-sts-instellen', voorlopig: true },
  'mtasts.testing': { b: 1, action: 'mta-sts-instellen', voorlopig: true },
  'mtasts.mode_none': { b: 1, action: 'mta-sts-instellen', voorlopig: true },
  'tlsrpt.missing': { b: 1, action: 'mta-sts-instellen', voorlopig: true },
  // Nagemaakte domeinen: zekerheid "mogelijk" (kan ook een eerlijk ander bedrijf zijn).
  'lookalike.mail': { b: 8, action: 'nagemaakt-domein', voorlopig: true },
  // Iemand anders heeft een domein dat naar jullie website doorstuurt (klant zei "niet van ons").
  'lookalike.doorsturen': { b: 8, action: 'nagemaakt-domein', voorlopig: true },

  // Domeinregistratie (2-12): verlopen domein legt website en mail plat.
  'domein.opzegfase': { b: 45, action: 'domein-verlengen', voorlopig: true },
  'domein.geblokkeerd': { b: 45, action: 'domein-verlengen', voorlopig: true },
  'domein.verloopt_binnenkort': { b: 20, action: 'domein-verlengen', voorlopig: true },
  // Subdomeinen (30-11): vergeten verwijzingen en inlogpagina's.
  'subdomein.overname': { b: 40, action: 'subdomein-overname', voorlopig: true },
  'subdomein.dode_verwijzing': { b: 2, action: 'dns-opruimen', voorlopig: true },
  'inlog.beheer_open': { b: 15, action: 'beheer-afschermen', voorlopig: true },
  'inlog.zonder_https': { b: 15, action: 'https-afdwingen', voorlopig: true },
  // Alleen ter informatie: normaal, maar goed om te weten. Telt niet mee.
  'inlog.op_afstand': { b: 0, action: 'toegang-op-afstand', voorlopig: true },

  // Domein
  'dnssec.missing': { b: 3, action: 'dnssec-aanzetten' },
  'dnssec.invalid': { b: 45, action: 'dnssec-repareren', voorlopig: true },
  'caa.missing': { b: 2, action: 'caa-instellen', voorlopig: true },

  // Website
  'web.no_https_redirect': { b: 10, action: 'https-afdwingen', voorlopig: true },
  'web.hsts_missing': { b: 5, action: 'website-headers' },
  'web.hsts_short': { b: 2, action: 'website-headers', voorlopig: true },
  'web.csp_missing': { b: 3, action: 'website-headers' },
  'web.framing_unprotected': { b: 3, action: 'website-headers', voorlopig: true },
  'web.framing_login': { b: 6, action: 'website-headers', voorlopig: true },
  'web.xcto_missing': { b: 2, action: 'website-headers', voorlopig: true },
  'web.referrer_unsafe': { b: 2, action: 'website-headers', voorlopig: true },
  // Vervallen in v0.6; blijft staan zodat oude bevindingen niet als onbekend meetellen.
  'web.referrer_missing': { b: 0, action: 'website-headers', voorlopig: true },
  'web.cookie_insecure': { b: 5, action: 'cookies-beveiligen', voorlopig: true },
  'web.cookie_no_httponly': { b: 2, action: 'cookies-beveiligen', voorlopig: true },
  'web.version_disclosed': { b: 3, action: 'versies-verbergen', voorlopig: true },
  // Software met bekende lekken (m volgt uit KEV/EPSS/NCSC) of zonder updates.
  'web.software_kwetsbaar': { b: 25, action: 'software-bijwerken', voorlopig: true },
  'web.software_einde_ondersteuning': { b: 15, action: 'software-bijwerken', voorlopig: true },
  'web.software_einde_binnenkort': { b: 3, action: 'software-bijwerken', voorlopig: true },
  // Alleen ter informatie: telt niet mee en levert geen actie op.
  'web.software_einde_distro': { b: 0, action: 'software-bijwerken', voorlopig: true },
  'web.software_update_achter': { b: 5, action: 'software-bijwerken', voorlopig: true },
  'web.bibliotheek_einde': { b: 5, action: 'software-bijwerken', voorlopig: true },
  'web.plugin_update_achter': { b: 4, action: 'software-bijwerken', voorlopig: true },
  // Zelfde gewichten voor de server, maar de actie gaat naar de hostingpartij.
  'web.server_kwetsbaar': { b: 25, action: 'server-bijwerken', voorlopig: true },
  'web.server_einde_ondersteuning': { b: 15, action: 'server-bijwerken', voorlopig: true },
  'web.server_einde_binnenkort': { b: 3, action: 'server-bijwerken', voorlopig: true },
  'web.server_einde_distro': { b: 0, action: 'server-bijwerken', voorlopig: true },
  'web.server_update_achter': { b: 1, action: 'server-bijwerken', voorlopig: true },
  'web.securitytxt_missing': { b: 3, action: 'securitytxt-plaatsen' },
  'web.securitytxt_expired': { b: 2, action: 'securitytxt-plaatsen', voorlopig: true },
  'web.securitytxt_bijna_verlopen': { b: 1, action: 'securitytxt-plaatsen', voorlopig: true },

  // Infra-inventaris. Tellen alleen mee als de inventaris bevindingen aanlevert;
  // Light-rapporten veranderen er niet door. Kalibratie in de pilot, daarna eigen modelversie (infra-2027.x).
  'netwerkapparaat.kwetsbaarheid': { b: 30, action: 'firmware-bijwerken', voorlopig: true },
  'netwerkapparaat.update_beschikbaar': { b: 8, action: 'firmware-bijwerken', voorlopig: true },
  'apparaat.kwetsbaarheid': { b: 20, action: 'apparaat-vervangen-of-bijwerken', voorlopig: true },
  'netwerkapparaat.einde_ondersteuning': { b: 25, action: 'apparaat-vervangen', voorlopig: true },
  'netwerkapparaat.einde_ondersteuning_binnenkort': { b: 5, action: 'apparaat-vervangen', voorlopig: true },
  'apparaat.einde_ondersteuning': { b: 10, action: 'apparaat-vervangen', voorlopig: true },
  'apparaat.einde_ondersteuning_binnenkort': { b: 2, action: 'apparaat-vervangen', voorlopig: true },
  'apparaat.beheerpoort_open_naar_internet': { b: 30, action: 'poort-sluiten', voorlopig: true },
  'apparaat.poort_open_naar_internet': { b: 10, action: 'poort-sluiten', voorlopig: true },
  'netwerkapparaat.upnp_aan': { b: 3, action: 'upnp-uitzetten', voorlopig: true },
  'apparaat.onbeheerd': { b: 5, action: 'apparaat-in-beheer', voorlopig: true },
  'apparaat.updates_achter': { b: 10, action: 'updates-installeren', voorlopig: true },
  'account.admin_zonder_mfa': { b: 30, action: 'mfa-aanzetten', voorlopig: true },
};

/** Gewicht voor een onbekende sleutel: liever zichtbaar meetellen dan wegvallen. */
export const FALLBACK_WEIGHT: WeightDef = { b: 10, action: 'onbekend', voorlopig: true };

export interface Band {
  key: 'weinig' | 'aandacht' | 'hoog' | 'direct';
  label: string;
  min: number;
}

/** Banden uit het ontwerp, oplopend. */
export const BANDS: Band[] = [
  { key: 'weinig', label: 'Weinig urgent', min: 0 },
  { key: 'aandacht', label: 'Aandacht nodig', min: 25 },
  { key: 'hoog', label: 'Hoge urgentie', min: 50 },
  { key: 'direct', label: 'Direct oppakken', min: 75 },
];

export const VISIBILITY_FACTOR = {
  primair: 1.0,
  subdomein: 0.7,
  'alleen-ct': 0.5,
} as const;

export const CERTAINTY_FACTOR = {
  vastgesteld: 1.0,
  mogelijk: 0.5,
  onbekend: 0,
  // "Door jou opgegeven" is een feit van de klant zelf; telt als vastgesteld.
  opgegeven: 1.0,
} as const;

/** Maximaal aantal acties in het rapport. */
export const MAX_ACTIONS = 3;
