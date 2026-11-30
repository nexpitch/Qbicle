import type { Source } from '@qbicle/score';
import { compareVersions, type VulnDb } from '@qbicle/devices';
import { productByKey } from './kennis/software.ts';
import { beoordeelWp, wpSource } from './kennis/wordpress-org.ts';
import { sharedVulnDb } from './kennis/index.ts';
import { beoordeel, vulnsFor, type DetectedSoftware } from './software.ts';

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
  /** Automatische updates voor WordPress zelf (kleine versies) aan of uit. */
  autoUpdatesKern?: boolean;
  plugins: WpOnderdeelIn[];
  themas: WpOnderdeelIn[];
  /** Bekende lekken uit de lekbron (Wordfence/WPScan/Patchstack, nog te kiezen). */
  lekken?: WpLekIn[];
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

export type WpVeilig = 'lek' | 'geen-bekend-lek' | 'onbekend';
export type WpUpdate = 'einde' | 'nodig' | 'actueel' | 'onbekend';

export interface WpRegel {
  soort: 'wordpress' | 'php' | 'database' | 'plugin' | 'thema';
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
export function beoordeelInventaris(inv: WpInventaris, now: Date, db: VulnDb = sharedVulnDb()): WpOverzicht {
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

  if (inv.database) {
    regels.push({
      soort: 'database',
      naam: inv.database.soort,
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
  };
}

/** Leest het opgeslagen overzicht van de plug-in (asset_attribute 'wp.inventaris'), als de vorm klopt. */
export function wpInventarisUit(value: unknown): WpInventaris | null {
  const v = value as Partial<WpInventaris> | undefined;
  if (!v || v.versie !== 1 || typeof v.wordpress !== 'string' || typeof v.php !== 'string' || !Array.isArray(v.plugins) || !Array.isArray(v.themas)) return null;
  return v as WpInventaris;
}
