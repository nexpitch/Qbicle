/**
 * Minimale, veilige XML-lezer voor DMARC-rapporten. Bewust geen DTD's en geen eigen
 * entiteiten (geen XXE, geen "billion laughs"): een <!DOCTYPE> of <!ENTITY> is een fout.
 * Namespace-voorvoegsels laten we vallen (DMARC 2.0 gebruikt xmlns="urn:ietf:params:xml:ns:dmarc-2.0").
 */

export interface XmlElement {
  naam: string;
  kinderen: XmlElement[];
  tekst: string;
}

export class XmlFout extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlFout';
  }
}

const ENTITEITEN: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeer(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,4});/g, (heel, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(Math.min(parseInt(e.slice(2), 16), 0x10ffff));
    if (e.startsWith('#')) return String.fromCodePoint(Math.min(parseInt(e.slice(1), 10), 0x10ffff));
    return ENTITEITEN[e] ?? heel;
  });
}

const lokaal = (naam: string) => {
  const i = naam.indexOf(':');
  return (i >= 0 ? naam.slice(i + 1) : naam).toLowerCase();
};

export function leesXml(bron: string, maxElementen = 500_000): XmlElement {
  if (/<!DOCTYPE|<!ENTITY/i.test(bron)) throw new XmlFout('XML met DOCTYPE of ENTITY wordt niet gelezen.');
  const wortel: XmlElement = { naam: '#wortel', kinderen: [], tekst: '' };
  const stapel: XmlElement[] = [wortel];
  let i = 0;
  let teller = 0;
  const n = bron.length;
  while (i < n) {
    const lt = bron.indexOf('<', i);
    if (lt < 0) {
      stapel[stapel.length - 1]!.tekst += decodeer(bron.slice(i));
      break;
    }
    if (lt > i) stapel[stapel.length - 1]!.tekst += decodeer(bron.slice(i, lt));
    if (bron.startsWith('<?', lt)) {
      const e = bron.indexOf('?>', lt);
      if (e < 0) throw new XmlFout('Onafgesloten verwerkingsinstructie.');
      i = e + 2;
    } else if (bron.startsWith('<!--', lt)) {
      const e = bron.indexOf('-->', lt);
      if (e < 0) throw new XmlFout('Onafgesloten commentaar.');
      i = e + 3;
    } else if (bron.startsWith('<![CDATA[', lt)) {
      const e = bron.indexOf(']]>', lt);
      if (e < 0) throw new XmlFout('Onafgesloten CDATA.');
      stapel[stapel.length - 1]!.tekst += bron.slice(lt + 9, e);
      i = e + 3;
    } else if (bron.startsWith('</', lt)) {
      const e = bron.indexOf('>', lt);
      if (e < 0) throw new XmlFout('Onafgesloten eindtag.');
      const naam = lokaal(bron.slice(lt + 2, e).trim());
      const top = stapel.pop();
      if (!top || top.naam !== naam || stapel.length === 0) throw new XmlFout(`Eindtag </${naam}> past niet.`);
      i = e + 1;
    } else {
      // Starttag; attributen hebben we niet nodig, maar een '>' binnen aanhalingstekens moet kloppen.
      let e = lt + 1;
      let quote: string | null = null;
      while (e < n) {
        const c = bron[e]!;
        if (quote) {
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
        e++;
      }
      if (e >= n) throw new XmlFout('Onafgesloten tag.');
      const inhoud = bron.slice(lt + 1, e);
      const leeg = inhoud.endsWith('/');
      const naam = lokaal((inhoud.match(/^[^\s/>]+/) ?? [''])[0]!);
      if (!naam) throw new XmlFout('Tag zonder naam.');
      if (++teller > maxElementen) throw new XmlFout('Te veel elementen.');
      const el: XmlElement = { naam, kinderen: [], tekst: '' };
      stapel[stapel.length - 1]!.kinderen.push(el);
      if (!leeg) stapel.push(el);
      i = e + 1;
    }
  }
  if (stapel.length !== 1) throw new XmlFout('XML is niet goed afgesloten.');
  const top = wortel.kinderen[0];
  if (!top) throw new XmlFout('Lege XML.');
  return top;
}

export const kind = (el: XmlElement | undefined, naam: string): XmlElement | undefined => el?.kinderen.find((k) => k.naam === naam);
export const kinderen = (el: XmlElement | undefined, naam: string): XmlElement[] => el?.kinderen.filter((k) => k.naam === naam) ?? [];
export const tekstVan = (el: XmlElement | undefined, naam: string): string => (kind(el, naam)?.tekst ?? '').trim();
