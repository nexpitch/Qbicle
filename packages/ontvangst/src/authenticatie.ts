import type { Koppen } from './bericht.ts';

/**
 * Wat onze eigen ontvangende mailserver over de afzender vaststelde (Authentication-Results,
 * RFC 8601). Een afzender kan zelf zo'n kopregel meesturen, dus streng:
 * - alleen kopregels met de authserv-id van onze eigen mailserver (QBICLE_ONTVANGST_AUTHSERV);
 * - precies één regel die onze id noemt (geteld op de ruwe tekst, ook onleesbare regels): staan er
 *   meer, dan vertrouwen we niets. Zo maakt het niet uit of een webhook de volgorde of dubbele
 *   kopregels goed doorgeeft, en kan een aanvaller de echte regel niet onleesbaar laten wegvallen;
 * - afgekapte kopregels (te veel of te lang): niets;
 * - een echte tokenizer (aanhalingstekens, commentaar, escapes): een puntkomma of haakje in een
 *   waarde die de afzender kiest (smtp.mailfrom, smtp.helo) splitst niets. Onevenwichtige
 *   haakjes of aanhalingstekens, of een deel dat niet klopt met "methode=resultaat eigenschap=waarde":
 *   de hele regel telt niet.
 * Zonder geconfigureerde id: niets.
 */
/** Markering in `koppen`: er zijn kopregels weggelaten of afgekapt (te veel of te lang). */
export const AFGEKAPT = 'x-qbicle-afgekapt';

export interface DkimUitslag {
  resultaat: string;
  /** header.d (of het domein uit header.i), kleine letters. */
  domein: string;
}

export function leesAuthenticatie(koppen: Koppen | undefined, authservId: string | undefined): DkimUitslag[] {
  const id = (authservId ?? '').trim().toLowerCase();
  if (!koppen || !id) return [];
  // Kopregels afgekapt bij het inlezen: dan kan de echte regel ontbreken. Niets vertrouwen.
  if (koppen.has(AFGEKAPT)) return [];
  // Tel op de ruwe tekst: elke regel die onze id ergens noemt, telt mee, ook als hij onleesbaar is.
  // Zo kan een aanvaller de echte regel niet onleesbaar maken en de zijne laten overblijven.
  const metId = (koppen.get('authentication-results') ?? []).filter((r) => r.toLowerCase().includes(id));
  if (metId.length !== 1) return [];
  // Vouwen (CRLF + spatie) mag; elk ander regeleinde wijst op aan elkaar geplakte kopregels.
  const regel = metId[0]!.replace(/\r?\n[ \t]+/g, ' ');
  if (/[\r\n]/.test(regel)) return [];
  // Onze id hoort er precies één keer in te staan.
  if (regel.toLowerCase().split(id).length !== 2) return [];
  const delen = tokeniseer(regel);
  if (!delen || delen[0]?.split(/\s+/)[0]?.toLowerCase() !== id) return [];
  const uit: DkimUitslag[] = [];
  const eenmalig = new Set<string>();
  for (const deel of delen.slice(1)) {
    const res = leesResultaat(deel);
    if (res === null) return []; // iets wat we niet begrijpen: niets vertrouwen
    // spf, dmarc en iprev komen één keer voor in een echte regel; twee keer wijst op ingevoegde tekst.
    if (EENMALIG.has(res.methode)) {
      if (eenmalig.has(res.methode)) return [];
      eenmalig.add(res.methode);
    }
    // Een HELO-naam of envelopadres hoort alleen tekens van een hostnaam of adres te bevatten.
    for (const [naam, waarde] of res.props) if (naam.startsWith('smtp.') && !/^[a-z0-9._@+=-]{1,320}$/i.test(waarde)) return [];
    if (res.methode !== 'dkim') continue;
    const d = res.props.get('header.d') ?? res.props.get('header.i')?.split('@')[1];
    if (d && /^[a-z0-9.-]{1,253}$/i.test(d)) uit.push({ resultaat: res.resultaat, domein: d.toLowerCase().replace(/\.$/, '') });
  }
  return uit;
}

/**
 * Splitst op puntkomma's op het hoogste niveau, buiten aanhalingstekens en commentaar; commentaar
 * valt weg en aanhalingstekens worden opgelost. null bij onevenwichtige invoer.
 */
function tokeniseer(regel: string): string[] | null {
  if (regel.length > 16_000) return null;
  const delen: string[] = [];
  let huidig = '';
  let diepte = 0;
  let inQuote = false;
  for (let i = 0; i < regel.length; i++) {
    const c = regel[i]!;
    if (c === '\\' && (inQuote || diepte > 0)) {
      if (i + 1 >= regel.length) return null;
      if (inQuote && diepte === 0) huidig += regel[i + 1];
      i++;
      continue;
    }
    if (diepte > 0) {
      if (c === '(') diepte++;
      else if (c === ')') diepte--;
      if (diepte > 10) return null;
      if (diepte === 0) huidig += ' ';
      continue;
    }
    if (inQuote) {
      if (c === '"') inQuote = false;
      else huidig += /\s/.test(c) ? '\u0001' : c; // een quote is één waarde: spaties splitsen hem niet
      continue;
    }
    if (c === '"') inQuote = true;
    else if (c === '(') diepte = 1;
    else if (c === ')') return null;
    else if (c === ',') return null; // een komma buiten quotes: aan elkaar geplakte kopregels?
    else if (c === ';') {
      delen.push(huidig.trim());
      huidig = '';
    } else huidig += c;
  }
  if (diepte !== 0 || inQuote) return null;
  delen.push(huidig.trim());
  return delen.filter((d, i) => i === 0 || d !== '');
}

const TOKEN = /^[a-z0-9][a-z0-9._-]*$/i;
const EENMALIG = new Set(['spf', 'dmarc', 'iprev']);

/** "methode=resultaat eigenschap=waarde ...", of null als het daar niet aan voldoet. */
function leesResultaat(deel: string): { methode: string; resultaat: string; props: Map<string, string> } | null {
  if (deel.trim().toLowerCase() === 'none') return { methode: 'none', resultaat: 'none', props: new Map() };
  const woorden = deel.split(/\s+/).filter(Boolean);
  const eerste = woorden.shift()?.split('=');
  if (!eerste || eerste.length !== 2 || !TOKEN.test(eerste[0]!) || !TOKEN.test(eerste[1]!)) return null;
  const props = new Map<string, string>();
  for (const w of woorden) {
    // Elk woord moet "eigenschap=waarde" zijn; anders begrijpen we het deel niet.
    const i = w.indexOf('=');
    if (i <= 0) return null;
    const naam = w.slice(0, i).toLowerCase();
    const waarde = w.slice(i + 1);
    if (!TOKEN.test(naam) || !waarde) return null;
    if (props.has(naam)) return null; // dezelfde eigenschap twee keer: niet te vertrouwen
    props.set(naam, waarde);
  }
  return { methode: eerste[0]!.toLowerCase(), resultaat: eerste[1]!.toLowerCase(), props };
}
