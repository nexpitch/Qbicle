/**
 * Zoeken in het helpcentrum en in de kennisbank van de AI-assistent. Eén zoekmachine voor
 * beide, zodat ze dezelfde artikelen vinden en dezelfde drempel gebruiken.
 *
 * Bewust zonder vectordatabase of AI: met tientallen artikelen is dit voorspelbaar, snel,
 * gratis en goed te testen. Wat het doet:
 *  - Woorden die in bijna elk artikel staan ("qbicle", "ook", "doen") tellen nauwelijks mee
 *    (zeldzaamheid, IDF). Zo vindt "kan ik Qbicle hacken" niet meer elk artikel.
 *  - Woordgroepen: hacken = inbreken = pentest, en Engelse woorden (email, password, cost)
 *    vinden het Nederlandse artikel.
 *  - Kleine tikfouten ("certifcaat", "dmrac") vinden het goede woord, en meervoud of
 *    vervoeging ("certificaten", "koppel") vindt het grondwoord.
 *  - Een drempel: alleen artikelen die echt passen komen terug. Past niets goed, dan zegt
 *    het helpcentrum eerlijk dat er geen artikel over is (zeker = false).
 */

export interface Zoekbaar {
  titel: string;
  trefwoorden: string[];
  samenvatting?: string;
  tekst: string;
}

export interface ZoekTreffer<T> {
  doc: T;
  /** 0 tot 1: hoe goed het artikel bij de vraag past. */
  relevantie: number;
}

export interface ZoekUitslag<T> {
  treffers: ZoekTreffer<T>[];
  /** true als het beste artikel echt over de vraag gaat; false = geen of alleen een zwakke match. */
  zeker: boolean;
}

/** Onder deze relevantie tonen we een artikel niet. */
export const DREMPEL = 0.3;
/** Vanaf deze relevantie noemen we de beste treffer een echt antwoord. */
export const ZEKER = 0.5;
/** Andere treffers moeten minstens dit deel van de beste halen, zodat de lijst kort en scherp blijft. */
const RELATIEF = 0.5;
/** Gewicht van een zoekwoord dat in geen enkel artikel voorkomt. */
const ONBEKEND = 1;

export function normaal(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9.@ -]+/g, ' ');
}

/** Vraag- en vulwoorden, Nederlands en Engels. Ze zeggen niets over het onderwerp. */
const STOP = new Set(
  (
    'de het een en of ik je jij jou jouw u uw mijn me mij ons onze is zijn ben bent was waren wordt worden word in op van te hoe wat waarom wie welke welk wanneer waar ' +
    'kan kun kunt kunnen moet moeten mag mogen wil wilt willen zou zouden met voor aan dat die dit deze er niet wel om bij we wij ze zij hij ook nog al dan als maar ' +
    'naar uit over door tot zo doen doe gaat gaan ga krijg krijgen heb hebt heeft hebben iets alles meer veel laten laat even graag eigenlijk precies nou hier daar toch want ' +
    'the a an and or i you your my me we our is are was be to of in on for with how what why who which when where can could should would do does did it this that ' +
    'there please about from have has get'
  ).split(' '),
);

/** Woordgroepen: elk woord in een groep vindt ook de andere woorden. Kleine letters, zonder accenten. */
const GROEPEN: string[][] = [
  ['hacken', 'hack', 'hacker', 'hackers', 'hacking', 'inbreken', 'inbreker', 'inbraak', 'kraken', 'pentest', 'penetratietest', 'pentesten', 'aanvallen', 'aanval', 'breek', 'breken', 'inbreekt', 'binnendringen', 'attack', 'exploit', 'breach'],
  ['mail', 'email', 'e-mail', 'mailen', 'mails', 'emails'],
  ['nepmail', 'phishing', 'spoofing', 'vervalst', 'vervalste', 'namaak', 'nagemaakt'],
  ['wachtwoord', 'wachtwoorden', 'password', 'passwords', 'inlogcode'],
  ['inloggen', 'login', 'log', 'aanmelden', 'signin'],
  ['mfa', '2fa', 'tweestapsverificatie', 'tweestaps', 'authenticator', 'two-factor', 'multifactor', 'authentication', 'authenticatie', 'factor'],
  ['certificaat', 'certificate', 'ssl', 'tls', 'https', 'slotje'],
  ['kosten', 'kost', 'prijs', 'prijzen', 'price', 'pricing', 'cost', 'tarief', 'betalen', 'factuur', 'invoice', 'abonnement', 'subscription'],
  ['opzeggen', 'zeg', 'stoppen', 'cancel', 'beeindigen', 'afmelden'],
  ['domein', 'domain', 'domeinnaam', 'domeinen', 'domains'],
  ['koppelen', 'koppeling', 'connect', 'verbinden', 'integratie', 'integration'],
  ['kwetsbaarheid', 'kwetsbaarheden', 'vulnerability', 'vulnerabilities', 'cve', 'lek', 'lekken', 'beveiligingslek'],
  ['bijwerken', 'update', 'updaten', 'updates', 'verouderd', 'verouderde', 'outdated', 'patch'],
  ['support', 'contact', 'helpdesk', 'hulp', 'help', 'bellen', 'klantenservice'],
  ['score', 'getal', 'cijfer', 'urgentie', 'rating'],
  ['bevestigen', 'verifieren', 'verificatie', 'verify', 'eigendom'],
  ['herinnering', 'herinneringen', 'reminder', 'verloopt', 'verlopen', 'expire', 'expires', 'vervaldatum'],
  ['melding', 'meldingen', 'notificatie', 'notification', 'notifications', 'alert'],
  ['poort', 'poorten', 'port', 'ports', 'firewall', 'portscan', 'poortscan'],
  ['privacy', 'gegevens', 'data', 'avg', 'gdpr'],
];
/**
 * Werkwoorden en vage woorden die wel iets zeggen, maar weinig over het onderwerp:
 * "tweestapsverificatie aanzetten" gaat over tweestapsverificatie, niet over aanzetten.
 */
const ZWAK = new Set(
  'aanzetten uitzetten instellen inschakelen uitschakelen regelen maken werkt werken gebruiken vinden zien uitleg informatie info vraag probleem set up enable disable use need explain'.split(' '),
);
const ZWAK_FACTOR = 0.35;

const GROEP_VAN = new Map<string, number>();
GROEPEN.forEach((g, i) => g.forEach((w) => GROEP_VAN.set(w, i)));

export function woorden(s: string): string[] {
  return normaal(s)
    .split(/[\s]+/)
    .flatMap((w) => {
      const x = w.replace(/^[.-]+|[.-]+$/g, '');
      // "security.txt" en "e-mail" heel houden én in delen ("security", "txt"). Een samenstelling
      // die we al kennen ("e-mail", "two-factor") blijft heel, anders telt "mail" dubbel.
      if (!/[.-]/.test(x) || GROEP_VAN.has(x)) return [x];
      return [x, ...x.split(/[.-]+/)];
    })
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** Damerau-Levenshtein met een plafond: alleen nodig voor kleine tikfouten. */
function afstand(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rijMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const k = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + k);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rijMin = Math.min(rijMin, v);
    }
    if (rijMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

/**
 * Hoe goed past zoekwoord q op woord x uit een artikel? 1 = precies, minder = vervoeging,
 * groepswoord of tikfout, 0 = niet.
 */
function past(q: string, x: string): number {
  if (q === x) return 1;
  const gq = GROEP_VAN.get(q);
  if (gq !== undefined && gq === GROEP_VAN.get(x)) return 0.9;
  const kort = Math.min(q.length, x.length);
  if (kort >= 4) {
    // Vervoeging en meervoud: "koppel" / "koppelen", "certificaat" / "certificaten".
    let p = 0;
    while (p < kort && q[p] === x[p]) p++;
    if (p === kort || p >= Math.max(5, kort - 2)) return 0.85;
  }
  // Tikfouten: één fout vanaf 5 letters, twee vanaf 9. Getallen en korte afkortingen nooit.
  if (q.length >= 5 && !/\d/.test(q)) {
    const max = q.length >= 9 ? 2 : 1;
    if (afstand(q, x, max) <= max) return 0.7;
  }
  return 0;
}

interface Index<T> {
  doc: T;
  velden: { woorden: Set<string>; gewicht: number }[];
}

// Titel net boven trefwoorden: bij gelijke stand wint het artikel dat er echt over gaat.
const GEWICHT = { titel: 3, trefwoorden: 2.7, samenvatting: 2, tekst: 1 } as const;

export interface Zoeker<T> {
  zoek(vraag: string, max?: number): ZoekUitslag<T>;
}

export function maakZoeker<T extends Zoekbaar>(docs: T[]): Zoeker<T> {
  const index: Index<T>[] = docs.map((doc) => ({
    doc,
    velden: [
      { woorden: new Set(woorden(doc.titel)), gewicht: GEWICHT.titel },
      { woorden: new Set(doc.trefwoorden.flatMap(woorden)), gewicht: GEWICHT.trefwoorden },
      { woorden: new Set(woorden(doc.samenvatting ?? '')), gewicht: GEWICHT.samenvatting },
      { woorden: new Set(woorden(doc.tekst)), gewicht: GEWICHT.tekst },
    ],
  }));
  const N = Math.max(1, docs.length);

  /** Beste match van zoekwoord q in een artikel: gewicht van het veld maal hoe goed het past. */
  function inDoc(q: string, x: Index<T>): number {
    let beste = 0;
    for (const v of x.velden) {
      if (v.gewicht <= beste) continue;
      let m = v.woorden.has(q) ? 1 : 0;
      if (m < 1) for (const w of v.woorden) m = Math.max(m, past(q, w));
      beste = Math.max(beste, v.gewicht * m);
    }
    return beste;
  }

  return {
    zoek(vraag, max = 8) {
      const q = [...new Set(woorden(vraag.slice(0, 300)))].slice(0, 12);
      if (!q.length) return { treffers: [], zeker: false };
      const matrix = q.map((w) => index.map((x) => inDoc(w, x)));
      // Zeldzaamheid per zoekwoord (IDF): een woord dat in bijna elk artikel staat ("qbicle"),
      // zegt weinig. Een woord dat nergens staat (weer, Eredivisie) telt mee als gewoon woord,
      // zodat een vraag over iets anders geen half antwoord krijgt.
      const gevonden = matrix.map((rij) => rij.filter((s) => s > 0).length);
      const idf = gevonden.map((df, i) => Math.log(1 + (N - df + 0.5) / (df + 0.5)) * (ZWAK.has(q[i]!) ? ZWAK_FACTOR : 1));
      const noemer = Math.max(
        1,
        idf.reduce((s, w, i) => s + (gevonden[i]! > 0 ? w : ZWAK.has(q[i]!) ? ONBEKEND * ZWAK_FACTOR : ONBEKEND), 0),
      );
      const uit: ZoekTreffer<T>[] = [];
      index.forEach((x, d) => {
        let score = 0;
        for (let i = 0; i < q.length; i++) score += (idf[i]! * matrix[i]![d]!) / GEWICHT.titel;
        const relevantie = score / noemer;
        if (relevantie >= DREMPEL) uit.push({ doc: x.doc, relevantie: Math.round(relevantie * 1000) / 1000 });
      });
      uit.sort((a, b) => b.relevantie - a.relevantie);
      const beste = uit[0]?.relevantie ?? 0;
      const treffers = uit.filter((t) => t.relevantie >= beste * RELATIEF).slice(0, max);
      return { treffers, zeker: beste >= ZEKER };
    },
  };
}
