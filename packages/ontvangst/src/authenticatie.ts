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

/**
 * De DKIM-uitslagen uit onze eigen Authentication-Results, alleen als ze precies passen bij de
 * DKIM-Signature-kopregels van het bericht: evenveel uitslagen als handtekeningen, elke uitslag bij
 * een eigen handtekening van hetzelfde domein (en met header.b het begin van die b=). Zo telt een
 * `dkim=pass` die via een HELO-naam of envelopadres in de regel is geschoven niet: er staat dan
 * een uitslag meer dan er handtekeningen zijn, of twee uitslagen bij één handtekening.
 */
export function leesAuthenticatie(koppen: Koppen | undefined, authservId: string | undefined): DkimUitslag[] {
  const dmarc: DmarcUitslag[] = [];
  const uit = leesAuthenticatieRegel(koppen, authservId, dmarc);
  if (!koppen || !uit.length) return [];
  // Onze mailserver moet ook DMARC voor het From-domein hebben laten slagen. Een ingeschoven
  // dkim=pass maakt een echte dmarc=fail niet ongedaan (een tweede dmarc-uitslag wijzen we af).
  if (dmarc.length !== 1 || dmarc[0]!.resultaat !== 'pass' || !dmarc[0]!.from) return [];
  const vanDomein = dmarc[0]!.from;
  if (uit.some((u) => u.resultaat === 'none')) return []; // "geen handtekening" naast een uitslag: tegenspraak
  const sigs = (koppen.get('dkim-signature') ?? []).map(leesHandtekening);
  if (uit.length !== sigs.length) return [];
  // l= (alleen het begin van de body ondertekend): er kan ondertekende inhoud zijn met iets erachter.
  if (sigs.some((sig) => sig.l)) return [];
  const metB = uit.filter((u) => u.b);
  if (metB.length && metB.length !== uit.length) return [];
  const gebruikt = new Set<number>();
  for (const u of uit) {
    const i = sigs.findIndex((sig, j) => !gebruikt.has(j) && sig.d === u.domein && (!u.b || (u.b.length >= 8 && sig.b.startsWith(u.b))));
    if (i < 0) return [];
    gebruikt.add(i);
  }
  // Alleen een pass van het domein waarvoor DMARC slaagde, telt als pass.
  return uit.filter((u) => u.resultaat !== 'pass' || u.domein === vanDomein).map(({ resultaat, domein }) => ({ resultaat, domein }));
}

interface DmarcUitslag {
  resultaat: string;
  /** header.from, kleine letters. */
  from: string;
}

function leesHandtekening(waarde: string): { d: string; b: string; l: boolean } {
  const tags = new Map<string, string>();
  for (const deel of waarde.split(';')) {
    const i = deel.indexOf('=');
    if (i <= 0) continue;
    const naam = deel.slice(0, i).trim().toLowerCase();
    if (!tags.has(naam)) tags.set(naam, deel.slice(i + 1).replace(/\s+/g, ''));
  }
  return { d: (tags.get('d') ?? '').toLowerCase().replace(/\.$/, ''), b: tags.get('b') ?? '', l: tags.has('l') };
}

/**
 * Alleen de regel zelf lezen, zonder koppeling aan de handtekeningen. Voor tests van de tokenizer;
 * productiecode gebruikt `leesAuthenticatie`.
 */
export function leesAuthenticatieRegel(koppen: Koppen | undefined, authservId: string | undefined, dmarcUit?: DmarcUitslag[]): (DkimUitslag & { b?: string })[] {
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
  // Elke "dkim=" in de ruwe regel moet een gelezen uitslag worden. Staat er een in commentaar of in
  // een waarde (bijv. via een HELO-naam), dan klopt het aantal niet en vertrouwen we niets.
  const dkimInRuw = regel.match(/dkim\s*=/gi)?.length ?? 0;
  const delen = tokeniseer(regel);
  if (!delen || delen[0]?.split(/\s+/)[0]?.toLowerCase() !== id) return [];
  const uit: (DkimUitslag & { b?: string })[] = [];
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
    if (res.methode === 'dmarc') {
      const from = (res.props.get('header.from') ?? '').toLowerCase().replace(/\.$/, '');
      dmarcUit?.push({ resultaat: res.resultaat, from: /^[a-z0-9.-]{1,253}$/.test(from) ? from : '' });
    }
    if (res.methode !== 'dkim') continue;
    if (res.resultaat === 'none') {
      uit.push({ resultaat: 'none', domein: '' });
      continue;
    }
    const d = res.props.get('header.d') ?? res.props.get('header.i')?.split('@')[1];
    // Een dkim-uitslag zonder (geldig) domein begrijpen we niet: niets vertrouwen.
    if (!d || !/^[a-z0-9.-]{1,253}$/i.test(d)) return [];
    const b = res.props.get('header.b');
    uit.push({ resultaat: res.resultaat, domein: d.toLowerCase().replace(/\.$/, ''), ...(b ? { b } : {}) });
  }
  if (uit.length !== dkimInRuw) return [];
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
      if (diepte > 1) return null; // genest commentaar: een echte mailserver doet dat niet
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
      // Een echte mailserver zet na de puntkomma een spatie (of vouwt de regel). "x;dkim=..." wijst
      // op een waarde van de afzender (HELO-naam, envelopadres) die de regel opsplitst.
      if (i + 1 < regel.length && !/\s/.test(regel[i + 1]!)) return null;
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
