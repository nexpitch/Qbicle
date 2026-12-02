import { beoordeelWp } from './kennis/wordpress-org.ts';
import { bekendePlugin, type WpBekendePlugin } from './kennis/wordpress-plugins.ts';

/**
 * Extra controles via de Qbicle-plug-in voor WordPress: back-ups, gevaarlijke instellingen,
 * tweestapsverificatie, AVG-verzoeken, privacyverklaring/cookies, risicovolle of verlaten plug-ins.
 *
 * De plug-in stuurt alleen instellingen, aantallen en datums (zie wordpress-plugin/qbicle/signalen.php).
 * Ontbreekt een deel, dan is die controle "niet gecontroleerd": dat telt nooit als in orde.
 * Dit zijn waarnemingen, geen juridisch oordeel.
 */
export interface WpSignalenIn {
  versie: 1;
  instellingen?: {
    registratieOpen: boolean;
    standaardRol: string;
    debugZichtbaar: boolean;
    bestandseditor: boolean;
    beheerders: number;
    gebruikerAdmin: boolean;
  };
  tweestap?: { plugins: string[]; beheerders: number; beheerdersMet?: number };
  avg?: { open: number; ouderDan30Dagen: number; oudste?: string };
  privacy?: { ingesteld: boolean; gepubliceerd?: boolean; bijgewerkt?: string };
  /** Plug-in 0.4+: WordPress-instelling voor zoekmachines en geverifieerde botbezoeken (zie vindbaarheid.php). */
  vindbaarheid?: { zoekmachinesToegestaan: boolean; botBezoeken: Partial<Record<'Googlebot' | 'Bingbot' | 'Applebot', string>>; paginacache: boolean };
  backup?: {
    bronnen: { plugin: string; laatste?: string | null; gelukt?: boolean | null; extern?: boolean | null }[];
    bestanden: { plek: string; aantal: number; openbaar: boolean | null }[];
  };
}

export type WpControleStatus = 'goed' | 'aandacht' | 'risico' | 'niet-gecontroleerd';
export type WpControleId = 'backup' | 'instellingen' | 'tweestap' | 'avg' | 'privacy' | 'plugins';

export interface WpControle {
  id: WpControleId;
  titel: string;
  status: WpControleStatus;
  /** Eén zin in gewone taal. */
  zin: string;
  /** Wat er moet gebeuren, belangrijkste eerst. Leeg als alles in orde is. */
  acties: { tekst: string; wie: 'webbouwer' | 'hosting' | 'jij' }[];
}

export interface WpSignalenOverzicht {
  controles: WpControle[];
  /** "4 van 6 in orde": alleen 'goed' telt. */
  inOrde: number;
  totaal: number;
  /** Herkende plug-ins uit de kennisbasis, per categorie (voor "wat we herkennen"). */
  herkend: { slug: string; naam: string; categorie: WpBekendePlugin['categorie']; actief: boolean }[];
}

interface PluginIn {
  slug: string;
  naam: string;
  versie: string;
  actief: boolean;
}

const DAG = 86_400_000;
const dagenGeleden = (iso: string, now: Date) => Math.floor((now.getTime() - Date.parse(iso)) / DAG);
const datum = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
const ernst: Record<WpControleStatus, number> = { risico: 0, aandacht: 1, 'niet-gecontroleerd': 2, goed: 3 };
const slechtste = (a: WpControleStatus, b: WpControleStatus): WpControleStatus => (ernst[a] <= ernst[b] ? a : b);
const naamVan = (slug: string, plugins: PluginIn[]) => plugins.find((p) => p.slug === slug)?.naam ?? bekendePlugin(slug)?.naam ?? slug;

const PLEK_NAAM: Record<string, string> = {
  ai1wm: 'All-in-One WP Migration',
  updraft: 'UpdraftPlus',
  duplicator: 'Duplicator',
  'duplicator-pro': 'Duplicator Pro',
  wpvivid: 'WPvivid',
  backwpup: 'BackWPup',
  webroot: 'de hoofdmap van de website',
};

/**
 * Back-ups via de plug-in. We beweren alleen wat de back-up-plug-in zelf vastlegt:
 * - "laatste back-up": de datum die de plug-in bewaart (bij BackWPup de laatste start van een taak);
 * - "gelukt": alleen als de plug-in dat vastlegt (UpdraftPlus), anders onbekend;
 * - "ook buiten de server": alleen dat de plug-in zo is INGESTELD, niet dat de kopie daar aankwam;
 * - "alleen op deze server": alleen dat DEZE plug-in niets naar buiten stuurt. Back-ups van de hostingpartij,
 *   een andere back-updienst of een handmatige download zien we niet. Daarom zeggen we nooit "geen back-up elders".
 * Bij twijfel: "niet gecontroleerd", nooit "in orde".
 */
function backup(s: WpSignalenIn['backup'], plugins: PluginIn[], now: Date): WpControle {
  const titel = 'Back-ups';
  if (!s) return { id: 'backup', titel, status: 'niet-gecontroleerd', zin: 'De plug-in kon de back-ups niet controleren.', acties: [] };
  const acties: WpControle['acties'] = [];
  let status: WpControleStatus = 'goed';
  let zin = '';

  // Openbaar = de plug-in vroeg het bestand op bij de eigen website en kreeg het. Dat is getest, geen aanname.
  const bestanden = s.bestanden.filter((b) => b.plek !== 'debug-log');
  const openbaar = bestanden.filter((b) => b.openbaar === true);
  if (openbaar.length) {
    status = 'risico';
    zin = 'Iedereen kan back-upbestanden van je website downloaden. Daar kunnen klantgegevens en wachtwoorden van de database in staan.';
    acties.push({ wie: 'webbouwer', tekst: `Haal de back-upbestanden uit ${openbaar.map((b) => PLEK_NAAM[b.plek] ?? b.plek).join(' en ')} weg of scherm de map af, en bewaar back-ups buiten de website.` });
  }

  const metDatum = s.bronnen.filter((b) => b.laatste);
  const nieuwste = metDatum.map((b) => b.laatste!).sort().at(-1);
  if (!s.bronnen.length) {
    status = slechtste(status, 'niet-gecontroleerd');
    zin ||= 'We zien geen back-upplug-in. Misschien maakt je hostingpartij back-ups; dat kunnen we niet zien.';
    acties.push({ wie: 'jij', tekst: 'Vraag je hostingpartij of webbouwer of er dagelijks een back-up wordt gemaakt die buiten de server staat, en wanneer die voor het laatst is teruggezet als test.' });
  } else if (!nieuwste) {
    status = slechtste(status, 'niet-gecontroleerd');
    const namen = s.bronnen.map((b) => naamVan(b.plugin, plugins));
    zin ||= `${namen.join(', ')} ${namen.length === 1 ? 'is' : 'zijn'} geïnstalleerd. Of daarmee back-ups worden gemaakt en wanneer de laatste was, kunnen we niet zien.`;
    acties.push({ wie: 'webbouwer', tekst: `Controleer in ${namen.join(', ')} of er automatisch back-ups worden gemaakt, of de laatste gelukt is en waar die staat.` });
  } else {
    const dagen = dagenGeleden(nieuwste, now);
    const wanneer = dagen < 1 ? 'in het afgelopen etmaal' : dagen === 1 ? '1 dag geleden' : `${dagen} dagen geleden`;
    const laatsteBronnen = metDatum.filter((b) => b.laatste === nieuwste);
    const naam = naamVan(laatsteBronnen[0]!.plugin, plugins);
    const mislukt = laatsteBronnen.some((b) => b.gelukt === false);
    const geluktBekend = laatsteBronnen.some((b) => b.gelukt === true);
    // "Alleen op deze server" alleen als ÉLKE herkende plug-in dat zegt. Eén plug-in die we niet kunnen lezen
    // (bijv. Jetpack) kan elders bewaren, en dan beweren we niets over de plek.
    const alleenLokaal = s.bronnen.every((b) => b.extern === false);
    const externIngesteld = metDatum.some((b) => b.extern === true);
    if (mislukt) {
      status = slechtste(status, 'aandacht');
      zin ||= `De laatste back-up (${datum(nieuwste)}) is volgens ${naam} mislukt.`;
      acties.push({ wie: 'webbouwer', tekst: 'Zoek uit waarom de laatste back-up mislukte en maak een nieuwe.' });
    }
    if (dagen > 30) {
      status = slechtste(status, 'aandacht');
      zin ||= `De laatste back-up is van ${datum(nieuwste)}, ${dagen} dagen geleden.`;
      acties.push({ wie: 'webbouwer', tekst: 'Stel een automatische back-up in, minstens elke week (bij een webwinkel elke dag).' });
    }
    if (alleenLokaal) {
      status = slechtste(status, 'aandacht');
      zin ||= `Laatste back-up ${wanneer}. ${naam} bewaart back-ups alleen op deze server. Of er ook een kopie elders is, bijvoorbeeld bij je hostingpartij, kunnen we niet zien.`;
      acties.push({ wie: 'webbouwer', tekst: `Ga na of er ook een kopie buiten deze server is, bijvoorbeeld bij de hostingpartij. Zo niet: laat ${naam} of een andere back-up-plug-in ook naar cloudopslag kopiëren.` });
    } else if (externIngesteld && geluktBekend) {
      const naamExtern = naamVan(metDatum.find((b) => b.extern === true)!.plugin, plugins);
      zin ||= `Laatste back-up ${wanneer}. ${naamExtern} is ingesteld om ook een kopie buiten de server te bewaren.`;
    } else if (externIngesteld) {
      status = slechtste(status, 'niet-gecontroleerd');
      zin ||= `Laatste back-up gestart ${wanneer}, ingesteld om ook buiten de server te bewaren. Of die back-up gelukt is, zien we niet.`;
      acties.push({ wie: 'webbouwer', tekst: `Controleer in ${naam} of de laatste back-up gelukt is.` });
    } else {
      status = slechtste(status, 'niet-gecontroleerd');
      zin ||= `Laatste back-up ${wanneer}. Of er ook een kopie buiten de server staat, kunnen we niet zien.`;
      acties.push({ wie: 'webbouwer', tekst: 'Ga na of er een kopie buiten deze server is, bijvoorbeeld bij de hostingpartij of in cloudopslag.' });
    }
  }
  if (bestanden.some((b) => b.openbaar === null) && !openbaar.length) {
    zin += ' Of de back-upbestanden op de server afgeschermd zijn, konden we niet nagaan.';
    status = slechtste(status, 'niet-gecontroleerd');
  }
  return { id: 'backup', titel, status, zin, acties };
}

function instellingen(s: WpSignalenIn['instellingen'], debugLog: { openbaar: boolean | null } | undefined): WpControle {
  const titel = 'Instellingen van WordPress';
  if (!s) return { id: 'instellingen', titel, status: 'niet-gecontroleerd', zin: 'De plug-in kon de instellingen niet lezen.', acties: [] };
  const punten: { status: WpControleStatus; zin: string; actie: string }[] = [];
  const rol = s.standaardRol.toLowerCase();
  if (s.registratieOpen && ['administrator', 'editor', 'shop_manager'].includes(rol)) {
    punten.push({ status: 'risico', zin: `Iedereen kan zich registreren en wordt dan meteen ${rol === 'administrator' ? 'beheerder' : rol === 'editor' ? 'redacteur' : 'winkelbeheerder'}. Dat is een bekend teken van een hack.`, actie: 'Zet registratie uit of de standaardrol op "abonnee", en controleer wie er beheerder is.' });
  }
  if (debugLog?.openbaar === true) {
    punten.push({ status: 'risico', zin: 'Het foutenlogboek (debug.log) is voor iedereen te downloaden. Daar staan vaak paden, e-mailadressen of andere gegevens in.', actie: 'Verwijder debug.log en zet WP_DEBUG_LOG uit of schrijf het logboek buiten de website weg.' });
  }
  if (s.debugZichtbaar) punten.push({ status: 'aandacht', zin: 'Foutmeldingen staan zichtbaar op de website. Die verraden hoe je website in elkaar zit.', actie: 'Zet WP_DEBUG_DISPLAY uit in wp-config.php.' });
  if (s.bestandseditor) punten.push({ status: 'aandacht', zin: 'Beheerders kunnen code aanpassen via de bestandseditor. Een gestolen wachtwoord wordt zo meteen een overgenomen website.', actie: "Zet de bestandseditor uit met DISALLOW_FILE_EDIT in wp-config.php." });
  if (s.beheerders > 3) punten.push({ status: 'aandacht', zin: `Er zijn ${s.beheerders} beheerders. Elk beheerdersaccount is een ingang.`, actie: 'Loop de beheerders na en geef wie het niet nodig heeft een lagere rol.' });
  if (s.gebruikerAdmin) punten.push({ status: 'aandacht', zin: 'Er bestaat een gebruiker "admin". Dat is de eerste naam die aanvallers proberen.', actie: 'Maak een beheerder met een andere naam en verwijder de gebruiker "admin".' });
  if (!punten.length) return { id: 'instellingen', titel, status: 'goed', zin: `Geen gevaarlijke instellingen gevonden. ${s.beheerders} ${s.beheerders === 1 ? 'beheerder' : 'beheerders'}.`, acties: [] };
  punten.sort((a, b) => ernst[a.status] - ernst[b.status]);
  return {
    id: 'instellingen',
    titel,
    status: punten[0]!.status,
    zin: punten[0]!.zin + (punten.length > 1 ? ` En nog ${punten.length - 1} ${punten.length === 2 ? 'punt' : 'punten'}.` : ''),
    acties: punten.map((p) => ({ wie: 'webbouwer' as const, tekst: p.actie })),
  };
}

function tweestap(s: WpSignalenIn['tweestap']): WpControle {
  const titel = 'Tweestapsverificatie voor beheerders';
  if (!s) return { id: 'tweestap', titel, status: 'niet-gecontroleerd', zin: 'De plug-in kon dit niet nagaan.', acties: [] };
  const n = s.beheerders;
  if (!s.plugins.length) {
    return {
      id: 'tweestap', titel, status: 'aandacht',
      zin: `We zien geen tweestapsverificatie. ${n === 1 ? 'De beheerder logt' : `De ${n} beheerders loggen`} in met alleen een wachtwoord, tenzij je hostingpartij het inloggen afschermt.`,
      acties: [{ wie: 'webbouwer', tekst: 'Installeer een plug-in voor tweestapsverificatie (bijvoorbeeld Two Factor of WP 2FA) en verplicht die voor beheerders.' }],
    };
  }
  if (s.beheerdersMet === undefined) {
    return { id: 'tweestap', titel, status: 'niet-gecontroleerd', zin: 'Er is een plug-in voor tweestapsverificatie, maar we kunnen niet zien welke beheerders hem gebruiken.', acties: [{ wie: 'webbouwer', tekst: 'Controleer of tweestapsverificatie voor alle beheerders verplicht is.' }] };
  }
  const zonder = Math.max(0, n - s.beheerdersMet);
  if (!zonder) return { id: 'tweestap', titel, status: 'goed', zin: n === 1 ? 'De beheerder gebruikt tweestapsverificatie.' : `Alle ${n} beheerders gebruiken tweestapsverificatie.`, acties: [] };
  return {
    id: 'tweestap', titel, status: 'aandacht',
    zin: `${zonder} van de ${n} beheerders ${zonder === 1 ? 'gebruikt' : 'gebruiken'} geen tweestapsverificatie.`,
    acties: [{ wie: 'webbouwer', tekst: 'Verplicht tweestapsverificatie voor alle beheerders.' }],
  };
}

function avg(s: WpSignalenIn['avg'], now: Date): WpControle {
  const titel = 'Verzoeken om inzage of verwijdering (AVG)';
  if (!s) return { id: 'avg', titel, status: 'niet-gecontroleerd', zin: 'De plug-in kon dit niet nagaan.', acties: [] };
  if (s.ouderDan30Dagen > 0) {
    const d = s.oudste ? dagenGeleden(s.oudste, now) : null;
    return {
      id: 'avg', titel, status: 'risico',
      zin: `${s.ouderDan30Dagen === 1 ? 'Er staat een verzoek' : `Er staan ${s.ouderDan30Dagen} verzoeken`} langer dan 30 dagen open${d ? ` (het oudste ${d} dagen)` : ''}. De AVG geeft je in de regel een maand.`,
      acties: [{ wie: 'jij', tekst: 'Handel de verzoeken af onder Extra > Persoonsgegevens exporteren of wissen in WordPress, of laat ze netjes sluiten als ze niet meer nodig zijn.' }],
    };
  }
  if (s.open > 0) {
    return { id: 'avg', titel, status: 'aandacht', zin: `${s.open === 1 ? 'Er staat een verzoek' : `Er staan ${s.open} verzoeken`} open. Reageer binnen een maand.`, acties: [{ wie: 'jij', tekst: 'Handel de verzoeken af onder Extra > Persoonsgegevens exporteren of wissen.' }] };
  }
  return { id: 'avg', titel, status: 'goed', zin: 'Er staan in WordPress geen verzoeken open. Verzoeken per mail zien we niet.', acties: [] };
}

function privacy(s: WpSignalenIn['privacy'], plugins: PluginIn[], now: Date): WpControle {
  const titel = 'Privacyverklaring en cookies';
  const cookie = plugins.find((p) => p.actief && bekendePlugin(p.slug)?.categorie === 'cookies');
  const cookieZin = cookie ? ` Cookiemelding via ${cookie.naam}.` : ' We zien geen cookieplug-in; of je toestemming nodig hebt, laat de cookiecheck zien.';
  if (!s) return { id: 'privacy', titel, status: 'niet-gecontroleerd', zin: 'De plug-in kon de privacyverklaring niet nagaan.' + cookieZin, acties: [] };
  if (!s.ingesteld || s.gepubliceerd === false) {
    return {
      id: 'privacy', titel, status: 'aandacht',
      zin: (s.ingesteld ? 'De privacyverklaring is niet gepubliceerd.' : 'In WordPress is geen privacyverklaring ingesteld.') + ' Misschien staat hij elders; dat zien we niet.' + cookieZin,
      acties: [{ wie: 'webbouwer', tekst: 'Publiceer de privacyverklaring en stel hem in onder Instellingen > Privacy.' }],
    };
  }
  const dagen = s.bijgewerkt ? dagenGeleden(s.bijgewerkt, now) : null;
  if (dagen !== null && dagen > 730) {
    return {
      id: 'privacy', titel, status: 'aandacht',
      zin: `De privacyverklaring is sinds ${datum(s.bijgewerkt!)} niet bijgewerkt. Klopt hij nog met de diensten die je nu gebruikt?` + cookieZin,
      acties: [{ wie: 'jij', tekst: 'Loop de privacyverklaring na: welke gegevens, welke diensten (formulieren, analytics, nieuwsbrief), hoe lang bewaard.' }],
    };
  }
  return { id: 'privacy', titel, status: 'goed', zin: `Privacyverklaring gepubliceerd${s.bijgewerkt ? `, bijgewerkt op ${datum(s.bijgewerkt)}` : ''}.` + cookieZin, acties: [] };
}

function risicoPlugins(plugins: PluginIn[], now: Date): WpControle {
  const titel = 'Risicovolle of verlaten plug-ins';
  const punten: { status: WpControleStatus; zin: string; actie: string }[] = [];
  for (const p of plugins) {
    const k = bekendePlugin(p.slug);
    if (k?.categorie === 'risico') {
      punten.push(
        p.actief
          ? { status: 'risico', zin: `${p.naam} staat aan: ${k.risico}.`, actie: `Verwijder ${p.naam}, of zet hem alleen aan als het echt nodig is.` }
          : { status: 'aandacht', zin: `${p.naam} staat uit maar is nog geïnstalleerd: ${k.risico}.`, actie: `Verwijder ${p.naam}.` },
      );
      continue;
    }
    const wp = beoordeelWp('plugin', p.slug, p.versie, now);
    if (wp?.verlaten && p.actief) {
      punten.push({ status: 'aandacht', zin: `${p.naam} wordt sinds ${wp.bijgewerkt ? new Date(wp.bijgewerkt).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }) : 'lange tijd'} niet meer bijgewerkt. Nieuwe lekken worden dan niet gedicht.`, actie: `Zoek een vervanger voor ${p.naam}.` });
    }
  }
  if (!punten.length) return { id: 'plugins', titel, status: 'goed', zin: 'Geen risicovolle of verlaten plug-ins gevonden.', acties: [] };
  punten.sort((a, b) => ernst[a.status] - ernst[b.status]);
  return {
    id: 'plugins', titel, status: punten[0]!.status,
    zin: punten[0]!.zin + (punten.length > 1 ? ` En nog ${punten.length - 1} ${punten.length === 2 ? 'plug-in' : 'plug-ins'}.` : ''),
    acties: punten.map((p) => ({ wie: 'webbouwer' as const, tekst: p.actie })),
  };
}

/** Beoordeelt de extra controles. Zonder signalen (oude plug-in): alles niet gecontroleerd. */
export function beoordeelSignalen(s: WpSignalenIn | undefined, plugins: PluginIn[], now: Date): WpSignalenOverzicht {
  const debugLog = s?.backup?.bestanden.find((b) => b.plek === 'debug-log');
  const controles = [
    backup(s?.backup, plugins, now),
    instellingen(s?.instellingen, debugLog),
    tweestap(s?.tweestap),
    avg(s?.avg, now),
    privacy(s?.privacy, plugins, now),
    s ? risicoPlugins(plugins, now) : { id: 'plugins' as const, titel: 'Risicovolle of verlaten plug-ins', status: 'niet-gecontroleerd' as const, zin: 'Werk de Qbicle-plug-in bij om dit te controleren.', acties: [] },
  ];
  const herkend = plugins.flatMap((p) => {
    const k = bekendePlugin(p.slug);
    return k ? [{ slug: p.slug, naam: p.naam, categorie: k.categorie, actief: p.actief }] : [];
  });
  return { controles, inOrde: controles.filter((c) => c.status === 'goed').length, totaal: controles.length, herkend };
}
