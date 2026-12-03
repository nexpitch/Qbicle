import type { Source } from '@qbicle/score';
import { compareVersions, type VulnDb } from '@qbicle/devices';
import { PRODUCTS, productByKey } from './kennis/software.ts';
import { beoordeelWp, wpSource } from './kennis/wordpress-org.ts';
import { sharedVulnDb } from './kennis/index.ts';
import { beoordeel, vulnsFor, type DetectedSoftware } from './software.ts';
import { beoordeelSignalen, type WpSignalenIn, type WpSignalenOverzicht } from './wp-signalen.ts';
import { beoordeelPersoonsgegevens, type PgOverzicht, type PgTermijnen, type WpPersoonsgegevensIn } from './wp-persoonsgegevens.ts';

/**
 * Wat de Qbicle-plug-in voor WordPress (alleen-lezen) één keer per dag doorstuurt, en hoe we dat
 * beoordelen. De plug-in leest alleen versies en een paar instellingen; nooit inhoud, gebruikers of
 * wachtwoorden, en hij verandert niets.
 *
 * Verschil met de check van buitenaf (checks/software.ts): de plug-in ziet álle plug-ins en thema's
 * (ook uitgeschakelde en betaalde), de echte versies, de PHP- en databaseversie, en welke updates
 * WordPress zelf al klaar heeft staan.
 */
export interface WpInventaris {
  versie: 1;
  /** Website waar de plug-in op draait. */
  site: string;
  wordpress: string;
  php: string;
  database?: { soort: string; versie: string };
  /**
   * Wat de plug-in van de server kan lezen. Webserver uit $_SERVER['SERVER_SOFTWARE'] (zonder versie als de
   * hostingpartij die verbergt, bijv. nginx met server_tokens off), besturingssysteem uit /etc/os-release
   * (als open_basedir dat toelaat), OpenSSL uit PHP. Wat niet leesbaar is, ontbreekt gewoon.
   */
  server?: {
    webserver?: string; webserverVersie?: string; os?: string; osVersie?: string; openssl?: string;
    /** Plug-in 0.5+: soort besturingssysteem (PHP_OS_FAMILY, bijv. "linux") en kernelversie (php_uname), ook op gedeelde hosting. */
    osFamilie?: string; kernel?: string;
    /** Plug-in 0.5+: beheerde WordPress-hosting, herkend aan wat die hoster zelf in WordPress zet. */
    hosting?: WpBeheerdeHosting;
  };
  /** Automatische updates voor WordPress zelf (kleine versies) aan of uit. */
  autoUpdatesKern?: boolean;
  plugins: WpOnderdeelIn[];
  themas: WpOnderdeelIn[];
  /** Extra controles: back-ups, instellingen, tweestap, AVG-verzoeken, privacy (plug-in 0.3+, zie wp-signalen.ts). */
  signalen?: WpSignalenIn;
  /** Bekende lekken uit de lekbron (Wordfence/WPScan/Patchstack, nog te kiezen). */
  lekken?: WpLekIn[];
  /** Persoonsgegevens die de site zelf bewaart: alleen aantallen per jaar, nooit inhoud. */
  persoonsgegevens?: WpPersoonsgegevensIn;
  /** Voorbeelddata: de plug-in is nog in ontwikkeling. */
  voorbeeld?: boolean;
}

export interface WpOnderdeelIn {
  slug: string;
  naam: string;
  versie: string;
  actief: boolean;
  /** Update die WordPress zelf al klaar heeft staan (ook voor betaalde plug-ins met een licentie). */
  update?: string;
  autoUpdate?: boolean;
}

export interface WpLekIn {
  soort: 'plugin' | 'thema' | 'wordpress';
  slug: string;
  id: string;
  titel: string;
  /** Lek zit in versies lager dan deze. */
  opgelostIn: string;
  bron: Source;
}

export const WP_BEHEERDE_HOSTING = { wpengine: 'WP Engine', kinsta: 'Kinsta', pantheon: 'Pantheon', pressable: 'Pressable', wpcom: 'WordPress.com' } as const;
export type WpBeheerdeHosting = keyof typeof WP_BEHEERDE_HOSTING;

/** Wat de klant de hoster kan vragen als we een serveronderdeel niet kunnen beoordelen. */
export const VRAAG_HOSTER = 'Dit beheert je hostingpartij; je kunt het niet zelf bijwerken. Vraag je hoster: "Krijgen de webserver en het besturingssysteem van mijn website nog beveiligingsupdates, en hoe snel installeren jullie die?"';

export type WpVeilig = 'lek' | 'geen-bekend-lek' | 'onbekend';
export type WpUpdate = 'einde' | 'nodig' | 'actueel' | 'onbekend';

export interface WpRegel {
  soort: 'wordpress' | 'php' | 'database' | 'webserver' | 'besturingssysteem' | 'openssl' | 'plugin' | 'thema';
  /** Sleutel van het product in de kennisbank (nginx, ubuntu ...), zodat het scherm van buitenaf en via de plug-in kan koppelen. */
  key?: string;
  naam: string;
  versie: string;
  actief?: boolean;
  veilig: WpVeilig;
  lekken: { id: string; titel: string; opgelostIn?: string; bron?: Source }[];
  update: WpUpdate;
  /** Versie om naartoe te gaan. */
  naar?: string;
  /** Laatste dag met beveiligingsupdates (PHP, WordPress), als bekend. */
  ondersteundTot?: string;
  wie: 'webbouwer' | 'hosting';
  /**
   * 'hoster': de versie is niet te zien en de klant kan dit niet zelf bijwerken (server, besturingssysteem bij
   * gedeelde of beheerde hosting). Niet te beoordelen en geen open actie, maar ook nooit "in orde".
   */
  beheer?: 'hoster';
  uitleg: string;
  bronnen: Source[];
}

export interface WpNodig {
  tekst: string;
  wie: 'webbouwer' | 'hosting';
  ernst: 'hoog' | 'middel';
}

export interface WpOverzicht {
  site: string;
  voorbeeld: boolean;
  regels: WpRegel[];
  /** Noodzakelijke updates, belangrijkste eerst, in gewone taal. */
  nodig: WpNodig[];
  autoUpdatesKern: boolean | null;
  aantal: { plugins: number; uit: number; themas: number };
  /** Extra controles via de plug-in (zie wp-signalen.ts). */
  controles: WpSignalenOverzicht;
  /** Persoonsgegevens per bron en per jaar (null als de plug-in dit nog niet stuurt). */
  persoonsgegevens: PgOverzicht | null;
}

const maandJaar = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });

function software(key: 'wordpress' | 'php', versie: string): DetectedSoftware {
  const product = productByKey(key) ?? null;
  return {
    rawProduct: product?.name ?? key,
    rawVersion: versie,
    version: versie,
    source: 'wp-plugin',
    backportDistro: null,
    product,
    categorie: key === 'php' ? 'taal' : 'cms',
    productZekerheid: 'zeker',
    versieZekerheid: 'zeker',
    bronUitleg: 'Qbicle-plug-in voor WordPress',
  };
}

const lekkenVoor = (inv: WpInventaris, soort: WpLekIn['soort'], slug: string, versie: string) =>
  (inv.lekken ?? []).filter((l) => l.soort === soort && l.slug === slug && compareVersions(versie, l.opgelostIn) < 0);

/** Beoordeelt WordPress, PHP, database, plug-ins en thema's zoals de plug-in ze doorgeeft. */
export function beoordeelInventaris(inv: WpInventaris, now: Date, db: VulnDb = sharedVulnDb(), pgTermijnen: PgTermijnen = {}): WpOverzicht {
  const regels: WpRegel[] = [];
  const nodig: (WpNodig & { volgorde: number })[] = [];

  // WordPress zelf ----------------------------------------------------------------------
  {
    const sw = software('wordpress', inv.wordpress);
    const b = beoordeel(sw, now);
    const nvd = sw.product ? vulnsFor(sw, db) : [];
    const eigen = lekkenVoor(inv, 'wordpress', 'wordpress', inv.wordpress);
    const lekken = [
      ...eigen.map((l) => ({ id: l.id, titel: l.titel, opgelostIn: l.opgelostIn, bron: l.bron })),
      ...nvd.map((h) => ({ id: h.cveId, titel: h.description ?? h.cveId, bron: { name: `NVD ${h.cveId}`, url: `https://nvd.nist.gov/vuln/detail/${h.cveId}` } })),
    ];
    const update: WpUpdate = b.status === 'einde' ? 'einde' : b.status === 'achter' ? 'nodig' : b.status === 'onbekend' ? 'onbekend' : 'actueel';
    const naar = b.status === 'einde' ? b.nieuwste : b.laatsteInReeks;
    regels.push({
      soort: 'wordpress',
      key: 'wordpress',
      naam: 'WordPress',
      versie: inv.wordpress,
      veilig: lekken.length ? 'lek' : 'geen-bekend-lek',
      lekken,
      update,
      ...(naar && update !== 'actueel' ? { naar } : {}),
      ...(b.eol?.date ? { ondersteundTot: b.eol.date } : {}),
      wie: 'webbouwer',
      uitleg:
        update === 'nodig'
          ? `Er staan beveiligingsupdates klaar voor WordPress ${b.eol?.cycle ?? ''} (nieuwste: ${naar}).`
          : update === 'einde'
            ? `WordPress ${b.eol?.cycle} krijgt geen beveiligingsupdates meer.`
            : update === 'actueel'
              ? 'WordPress is bijgewerkt.'
              : 'We hebben nog geen gegevens over updates voor deze versie.',
      bronnen: [{ name: 'endoflife.date', url: 'https://endoflife.date/wordpress' }],
    });
    if (lekken.length) nodig.push({ volgorde: 0, ernst: 'hoog', wie: 'webbouwer', tekst: `Werk WordPress bij${naar ? ` naar ${naar}` : ''}: er zit een bekend lek in versie ${inv.wordpress}.` });
    else if (update === 'einde') nodig.push({ volgorde: 1, ernst: 'hoog', wie: 'webbouwer', tekst: `Werk WordPress bij naar ${naar ?? 'een ondersteunde versie'}: versie ${inv.wordpress} krijgt geen beveiligingsupdates meer.` });
    else if (update === 'nodig') nodig.push({ volgorde: 2, ernst: 'middel', wie: 'webbouwer', tekst: `Werk WordPress bij van ${inv.wordpress} naar ${naar}.` });
  }

  // PHP ---------------------------------------------------------------------------------
  {
    const sw = software('php', inv.php);
    const b = beoordeel(sw, now);
    const update: WpUpdate = b.status === 'einde' ? 'einde' : b.status === 'achter' ? 'nodig' : b.status === 'onbekend' ? 'onbekend' : 'actueel';
    const naar = b.status === 'einde' || b.status === 'binnenkort' ? b.nieuwste : b.laatsteInReeks;
    regels.push({
      soort: 'php',
      key: 'php',
      naam: 'PHP',
      versie: inv.php,
      veilig: update === 'einde' ? 'onbekend' : 'geen-bekend-lek',
      lekken: [],
      update,
      ...(naar && update !== 'actueel' ? { naar } : {}),
      ...(b.eol?.date ? { ondersteundTot: b.eol.date } : {}),
      wie: 'hosting',
      uitleg:
        update === 'einde'
          ? `PHP ${b.eol?.cycle} krijgt ${b.eol?.date ? `sinds ${maandJaar(b.eol.date)} ` : ''}geen beveiligingsupdates meer. Nieuwe lekken worden niet meer gedicht.`
          : b.status === 'binnenkort'
            ? `PHP ${b.eol?.cycle} krijgt binnenkort geen beveiligingsupdates meer. Plan de overstap.`
            : update === 'nodig'
              ? `Er staan updates klaar voor PHP ${b.eol?.cycle} (nieuwste: ${naar}).`
              : update === 'actueel'
                ? `PHP ${b.eol?.cycle ?? inv.php} krijgt beveiligingsupdates${b.eol?.date ? ` tot ${maandJaar(b.eol.date)}` : ''}.`
                : 'We hebben nog geen gegevens over updates voor deze versie.',
      bronnen: [{ name: 'endoflife.date', url: 'https://endoflife.date/php' }],
    });
    if (update === 'einde') nodig.push({ volgorde: 1, ernst: 'hoog', wie: 'hosting', tekst: `Laat je hostingpartij PHP ${inv.php} bijwerken${naar ? ` naar ${naar.split('.').slice(0, 2).join('.')}` : ''}: deze versie krijgt geen beveiligingsupdates meer.` });
    else if (b.status === 'binnenkort') nodig.push({ volgorde: 3, ernst: 'middel', wie: 'hosting', tekst: `Plan met je hostingpartij de overstap van PHP ${inv.php}: de updates stoppen binnenkort.` });
  }

  // Server: webserver, besturingssysteem, OpenSSL -----------------------------------------
  const srv = inv.server ?? {};
  const os = srv.os ? PRODUCTS.find((p) => p.key === srv.os!.toLowerCase() || p.match.test(srv.os!)) : undefined;
  const distro = os && ['ubuntu', 'debian', 'rhel', 'centos'].includes(os.key) ? os.name : null;
  const hoster = srv.hosting ? WP_BEHEERDE_HOSTING[srv.hosting] : undefined;
  const beheerder = hoster ? `Je website draait bij ${hoster}, hosting speciaal voor WordPress: zij werken de server en het besturingssysteem bij. ` : '';
  const serverRegel = (soort: 'webserver' | 'besturingssysteem' | 'openssl', ruw: string, versie: string | undefined) => {
    const product = PRODUCTS.find((p) => p.key === ruw.toLowerCase() || p.match.test(ruw)) ?? null;
    const naam = product?.name ?? ruw;
    if (!versie) {
      regels.push({
        soort, ...(product ? { key: product.key } : {}), naam, versie: '', veilig: 'onbekend', lekken: [], update: 'onbekend', wie: 'hosting', beheer: 'hoster',
        uitleg: `${beheerder}Ook de plug-in ziet de versie niet: de server geeft hem niet door aan WordPress. Of hij bijgewerkt is, kunnen we dus niet zeggen. ${VRAAG_HOSTER}`,
        bronnen: [],
      });
      return;
    }
    const sw: DetectedSoftware = {
      rawProduct: ruw, rawVersion: versie, version: versie, source: 'wp-plugin', backportDistro: soort === 'besturingssysteem' ? null : distro,
      product, categorie: soort === 'besturingssysteem' ? 'besturingssysteem' : soort === 'openssl' ? 'tls-bibliotheek' : 'webserver',
      productZekerheid: 'zeker', versieZekerheid: 'zeker', bronUitleg: 'Qbicle-plug-in voor WordPress',
    };
    const b = beoordeel(sw, now);
    let update: WpUpdate = b.status === 'einde' ? 'einde' : b.status === 'achter' ? 'nodig' : b.status === 'onbekend' ? 'onbekend' : 'actueel';
    let uitleg =
      update === 'einde' ? `${naam} ${b.eol?.cycle ?? versie} krijgt geen beveiligingsupdates meer.`
      : update === 'nodig' ? `Er staan updates klaar (nieuwste in deze reeks: ${b.laatsteInReeks}).`
      : update === 'actueel' ? `Krijgt beveiligingsupdates${b.eol?.date ? ` tot ${maandJaar(b.eol.date)}` : ''}.`
      : 'We hebben nog geen gegevens over updates voor deze versie.';
    // Pakketten van Ubuntu, Debian of Red Hat krijgen fixes zonder hoger versienummer: niet als achterstand tellen.
    if (sw.backportDistro && (update === 'einde' || update === 'nodig' || update === 'actueel')) {
      update = 'onbekend';
      uitleg = `Pakket van ${sw.backportDistro}. Die zet beveiligingsfixes terug zonder het versienummer te verhogen; of het bijgewerkt is, hangt af van de updates van ${sw.backportDistro} (zie besturingssysteem).`;
    }
    regels.push({
      soort, ...(product ? { key: product.key } : {}), naam, versie, veilig: update === 'einde' ? 'onbekend' : 'geen-bekend-lek', lekken: [], update,
      ...(update === 'einde' && b.nieuwste ? { naar: b.nieuwste } : {}),
      ...(b.eol?.date ? { ondersteundTot: b.eol.date } : {}),
      wie: 'hosting', uitleg,
      bronnen: product?.eolSlug ? [{ name: 'endoflife.date', url: `https://endoflife.date/${product.eolSlug}` }] : [],
    });
    if (update === 'einde') nodig.push({ volgorde: 1, ernst: 'hoog', wie: 'hosting', tekst: `Laat je hostingpartij ${naam} ${versie} vervangen of bijwerken: deze versie krijgt geen beveiligingsupdates meer.` });
  };
  if (srv.os) serverRegel('besturingssysteem', srv.os, srv.osVersie);
  else if (srv.osFamilie) {
    // /etc/os-release niet leesbaar (gebruikelijk bij gedeelde hosting). Alleen wat gemeten is; uit de kernel leiden we geen distributie af.
    const familie = ({ linux: 'Linux', windows: 'Windows', bsd: 'BSD', darwin: 'macOS', solaris: 'Solaris' } as Record<string, string>)[srv.osFamilie] ?? srv.osFamilie;
    regels.push({
      soort: 'besturingssysteem', naam: familie, versie: '', veilig: 'onbekend', lekken: [], update: 'onbekend', wie: 'hosting', beheer: 'hoster',
      uitleg: `${beheerder}De server draait op ${familie}${srv.kernel ? ` (kernel ${srv.kernel})` : ''}. Welke versie (bijvoorbeeld Ubuntu 22.04) mag WordPress niet lezen; dat is gebruikelijk bij gedeelde hosting. Of hij nog beveiligingsupdates krijgt, kunnen we dus niet zeggen. ${VRAAG_HOSTER}`,
      bronnen: [],
    });
  }
  if (srv.webserver) serverRegel('webserver', srv.webserver, srv.webserverVersie);
  if (srv.openssl) serverRegel('openssl', 'OpenSSL', srv.openssl);

  if (inv.database) {
    regels.push({
      soort: 'database',
      naam: ({ mariadb: 'MariaDB', mysql: 'MySQL' } as Record<string, string>)[inv.database.soort.toLowerCase()] ?? inv.database.soort,
      versie: inv.database.versie,
      veilig: 'onbekend',
      lekken: [],
      update: 'onbekend',
      wie: 'hosting',
      uitleg: 'Ter informatie. De database is meestal werk van je hostingpartij.',
      bronnen: [],
    });
  }

  const achter: { soort: 'plugin' | 'thema'; tekst: string }[] = [];
  // Plug-ins en thema's -----------------------------------------------------------------
  for (const [soort, lijst] of [['plugin', inv.plugins], ['thema', inv.themas]] as const) {
    for (const o of lijst) {
      const wp = beoordeelWp(soort, o.slug, o.versie, now);
      const lekken = lekkenVoor(inv, soort, o.slug, o.versie).map((l) => ({ id: l.id, titel: l.titel, opgelostIn: l.opgelostIn, bron: l.bron }));
      const kandidaten = [o.update, wp?.status === 'achter' ? wp.nieuwste : undefined, ...lekken.map((l) => l.opgelostIn)].filter(
        (v): v is string => !!v && compareVersions(v, o.versie) > 0,
      );
      const naar = kandidaten.sort((a, b) => compareVersions(b, a))[0];
      const update: WpUpdate = naar ? 'nodig' : o.update !== undefined || wp?.status === 'actueel' ? 'actueel' : wp ? 'onbekend' : 'actueel';
      const woord = soort === 'plugin' ? 'Deze plug-in' : 'Dit thema';
      const uit = !o.actief ? ` ${woord} staat uit; gebruik je hem niet, laat hem dan verwijderen.` : '';
      const verlaten = wp?.verlaten && wp.bijgewerkt ? ` De maker heeft hem sinds ${maandJaar(wp.bijgewerkt)} niet meer bijgewerkt.` : '';
      regels.push({
        soort,
        naam: o.naam,
        versie: o.versie,
        actief: o.actief,
        veilig: lekken.length ? 'lek' : 'geen-bekend-lek',
        lekken,
        update,
        ...(naar ? { naar } : {}),
        wie: 'webbouwer',
        uitleg:
          (lekken.length
            ? `Er zit een bekend lek in deze versie: ${lekken[0]!.titel.toLowerCase()}. Opgelost in ${lekken[0]!.opgelostIn}.`
            : naar
              ? `Er is een nieuwere versie (${naar}).`
              : 'Bijgewerkt.') +
          uit +
          verlaten,
        bronnen: [...(wp ? [wpSource(soort, o.slug)] : []), ...lekken.flatMap((l) => (l.bron ? [l.bron] : []))],
      });
      if (lekken.length) {
        nodig.push({ volgorde: 0, ernst: 'hoog', wie: 'webbouwer', tekst: o.actief ? `Werk ${o.naam} bij naar ${lekken[0]!.opgelostIn}: er zit een bekend lek in versie ${o.versie}.` : `Verwijder ${o.naam} (staat uit) of werk hem bij naar ${lekken[0]!.opgelostIn}: er zit een bekend lek in versie ${o.versie}.` });
      } else if (naar && o.actief) {
        achter.push({ soort, tekst: `${o.naam} ${o.versie} → ${naar}` });
      }
    }
  }

  // Alle gewone updates van plug-ins en thema's samen: één regel, zodat het lijstje kort blijft.
  if (achter.length) {
    const p = achter.filter((a) => a.soort === 'plugin').length;
    const t = achter.length - p;
    const wat = [p ? `${p} ${p === 1 ? 'plug-in' : 'plug-ins'}` : '', t ? `${t} ${t === 1 ? 'thema' : "thema's"}` : ''].filter(Boolean).join(' en ');
    nodig.push({ volgorde: 4, ernst: 'middel', wie: 'webbouwer', tekst: achter.length === 1 ? `Werk ${achter[0]!.tekst.replace(' → ', ' bij naar ')}.` : `Werk ${wat} bij: ${achter.map((a) => a.tekst).join(', ')}.` });
  }

  return {
    site: inv.site,
    voorbeeld: !!inv.voorbeeld,
    regels,
    nodig: nodig.sort((a, b) => a.volgorde - b.volgorde).map(({ volgorde: _, ...n }) => n),
    autoUpdatesKern: inv.autoUpdatesKern ?? null,
    aantal: { plugins: inv.plugins.length, uit: inv.plugins.filter((p) => !p.actief).length, themas: inv.themas.length },
    controles: beoordeelSignalen(inv.signalen, inv.plugins, now),
    persoonsgegevens: inv.persoonsgegevens ? beoordeelPersoonsgegevens(inv.persoonsgegevens, pgTermijnen, now) : null,
  };
}

/** Leest het opgeslagen overzicht van de plug-in (asset_attribute 'wp.inventaris'), als de vorm klopt. */
export function wpInventarisUit(value: unknown): WpInventaris | null {
  const v = value as Partial<WpInventaris> | undefined;
  if (!v || v.versie !== 1 || typeof v.wordpress !== 'string' || typeof v.php !== 'string' || !Array.isArray(v.plugins) || !Array.isArray(v.themas)) return null;
  return v as WpInventaris;
}
