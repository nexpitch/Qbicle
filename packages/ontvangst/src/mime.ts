import { createHash } from 'node:crypto';
import { GRENZEN, htmlNaarTekst, kaalAdres, OntvangstFout, type Bijlage, type InkomendBericht, type Koppen } from './bericht.ts';

/**
 * Kleine MIME-parser (RFC 5322/2045/2047) voor wat op het ontvangstadres binnenkomt:
 * kopregels, multipart, base64 en quoted-printable, bijlagen. Geen volledige mailclient:
 * genoeg voor DMARC-rapporten (gzip/zip-bijlage) en back-upmeldingen (tekst).
 */

export type { Koppen };

interface Deel {
  koppen: Koppen;
  inhoud: Buffer;
}

function splitsKopEnLijf(raw: Buffer): { kop: string; lijf: Buffer } {
  const crlf = raw.indexOf('\r\n\r\n');
  const lf = raw.indexOf('\n\n');
  let eind: number;
  let sprong: number;
  if (crlf >= 0 && (lf < 0 || crlf <= lf)) {
    eind = crlf;
    sprong = 4;
  } else if (lf >= 0) {
    eind = lf;
    sprong = 2;
  } else {
    return { kop: raw.toString('latin1'), lijf: Buffer.alloc(0) };
  }
  return { kop: raw.subarray(0, eind).toString('latin1'), lijf: raw.subarray(eind + sprong) };
}

export function leesKoppen(kop: string): Koppen {
  const koppen: Koppen = new Map();
  const regels = kop.split(/\r?\n/);
  let huidig: string | null = null;
  const lijst: string[] = [];
  for (const r of regels) {
    if (/^[ \t]/.test(r) && huidig !== null) {
      huidig += ' ' + r.trim();
      continue;
    }
    if (huidig !== null) lijst.push(huidig);
    huidig = r;
  }
  if (huidig !== null) lijst.push(huidig);
  for (const regel of lijst) {
    const i = regel.indexOf(':');
    if (i <= 0) continue;
    const naam = regel.slice(0, i).trim().toLowerCase();
    const waarde = regel.slice(i + 1).trim();
    const bestaand = koppen.get(naam);
    if (bestaand) bestaand.push(waarde);
    else koppen.set(naam, [waarde]);
  }
  return koppen;
}

const kop1 = (k: Koppen, naam: string): string => k.get(naam)?.[0] ?? '';

/** "text/plain; charset=utf-8; name=x" -> { waarde: 'text/plain', params: { charset, name } } */
export function leesParams(s: string): { waarde: string; params: Record<string, string> } {
  const delen: string[] = [];
  let buf = '';
  let inQuote = false;
  for (const ch of s) {
    if (ch === '"') inQuote = !inQuote;
    if (ch === ';' && !inQuote) {
      delen.push(buf);
      buf = '';
    } else buf += ch;
  }
  delen.push(buf);
  const waarde = (delen.shift() ?? '').trim().toLowerCase();
  const params: Record<string, string> = {};
  for (const d of delen) {
    const i = d.indexOf('=');
    if (i < 0) continue;
    let k = d.slice(0, i).trim().toLowerCase();
    let v = d.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    // RFC 2231: filename*=utf-8''naam%20met%20spatie
    if (k.endsWith('*')) {
      k = k.slice(0, -1);
      const m = v.match(/^([^']*)'[^']*'(.*)$/);
      if (m) {
        try {
          v = decodeURIComponent(m[2]!);
        } catch {
          v = m[2]!;
        }
      }
    }
    if (!(k in params)) params[k] = v;
  }
  return { waarde, params };
}

function tekenset(buf: Buffer, charset: string | undefined): string {
  const cs = (charset ?? 'utf-8').toLowerCase();
  try {
    return new TextDecoder(cs === 'us-ascii' ? 'utf-8' : cs, { fatal: false }).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/** RFC 2047: =?utf-8?B?...?= en =?iso-8859-1?Q?...?= in kopregels. */
export function decodeerKop(s: string): string {
  return s
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, cs: string, enc: string, tekst: string) => {
      const buf = enc.toUpperCase() === 'B' ? Buffer.from(tekst, 'base64') : qpNaarBuffer(tekst.replace(/_/g, ' '));
      return tekenset(buf, cs);
    });
}

export function qpNaarBuffer(s: string): Buffer {
  const zacht = s.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < zacht.length; i++) {
    const c = zacht[i]!;
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(zacht.slice(i + 1, i + 3))) {
      bytes.push(parseInt(zacht.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = zacht.charCodeAt(i);
      if (code < 256) bytes.push(code);
      else bytes.push(...Buffer.from(c, 'utf8'));
    }
  }
  return Buffer.from(bytes);
}

function decodeerLijf(lijf: Buffer, cte: string): Buffer {
  const c = cte.trim().toLowerCase();
  if (c === 'base64') return Buffer.from(lijf.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (c === 'quoted-printable') return qpNaarBuffer(lijf.toString('latin1'));
  return lijf;
}

function splitsMultipart(lijf: Buffer, grens: string): Buffer[] {
  const tekst = lijf.toString('latin1');
  const scheiding = `--${grens}`;
  const delen: Buffer[] = [];
  let pos = tekst.indexOf(scheiding);
  while (pos >= 0) {
    const start = tekst.indexOf('\n', pos);
    if (start < 0) break;
    if (tekst.startsWith(`${scheiding}--`, pos)) break;
    const volgende = tekst.indexOf(`\n${scheiding}`, start);
    if (volgende < 0) {
      delen.push(Buffer.from(tekst.slice(start + 1), 'latin1'));
      break;
    }
    const eind = tekst[volgende - 1] === '\r' ? volgende - 1 : volgende;
    delen.push(Buffer.from(tekst.slice(start + 1, eind), 'latin1'));
    pos = volgende + 1;
  }
  return delen;
}

interface Verzameld {
  tekst: string[];
  html: string[];
  bijlagen: Bijlage[];
}

function verzamel(raw: Buffer, uit: Verzameld, diepte: number, koppenGegeven?: Koppen, lijfGegeven?: Buffer): void {
  if (diepte > 6) throw new OntvangstFout('Bericht is te diep genest.');
  let koppen: Koppen;
  let lijf: Buffer;
  if (koppenGegeven && lijfGegeven) {
    koppen = koppenGegeven;
    lijf = lijfGegeven;
  } else {
    const s = splitsKopEnLijf(raw);
    koppen = leesKoppen(s.kop);
    lijf = s.lijf;
  }
  const ct = leesParams(kop1(koppen, 'content-type') || 'text/plain');
  const cd = leesParams(kop1(koppen, 'content-disposition'));
  if (ct.waarde.startsWith('multipart/')) {
    const grens = ct.params.boundary;
    if (!grens) return;
    for (const deel of splitsMultipart(lijf, grens)) verzamel(deel, uit, diepte + 1);
    return;
  }
  const naam = decodeerKop(cd.params.filename ?? ct.params.name ?? '');
  const inhoud = decodeerLijf(lijf, kop1(koppen, 'content-transfer-encoding'));
  const isBijlage = cd.waarde === 'attachment' || Boolean(naam) || !(ct.waarde.startsWith('text/') || ct.waarde === 'message/delivery-status');
  if (ct.waarde === 'message/rfc822' && !naam) {
    // Doorgestuurd bericht: de tekst en bijlagen daarvan tellen mee (bijv. een doorgestuurde back-upmail).
    verzamel(inhoud, uit, diepte + 1);
    return;
  }
  if (isBijlage) {
    if (uit.bijlagen.length >= GRENZEN.bijlagen) return;
    if (inhoud.length > GRENZEN.bijlageBytes) throw new OntvangstFout(`Bijlage ${naam || '(zonder naam)'} is te groot.`);
    uit.bijlagen.push({ naam: naam || 'bijlage', type: ct.waarde, grootte: inhoud.length, inhoud });
    return;
  }
  const s = tekenset(inhoud, ct.params.charset);
  if (ct.waarde === 'text/html') uit.html.push(s);
  else uit.tekst.push(s);
}

/** Leest een volledig ruw bericht (zoals een MTA het aflevert). */
export function leesMime(raw: Buffer, ontvangen = new Date()): InkomendBericht & { koppen: Koppen } {
  if (raw.length > GRENZEN.berichtBytes) throw new OntvangstFout('Bericht is te groot.');
  const { kop, lijf } = splitsKopEnLijf(raw);
  const koppen = leesKoppen(kop);
  const uit: Verzameld = { tekst: [], html: [], bijlagen: [] };
  verzamel(raw, uit, 0, koppen, lijf);
  const datumKop = Date.parse(kop1(koppen, 'date'));
  const msgId = kop1(koppen, 'message-id').replace(/[<>\s]/g, '');
  const aan = [...(koppen.get('to') ?? []), ...(koppen.get('cc') ?? []), ...(koppen.get('delivered-to') ?? []), ...(koppen.get('x-original-to') ?? [])]
    .flatMap((r) => r.split(','))
    .map(kaalAdres)
    .filter(Boolean);
  const tekst = (uit.tekst.length ? uit.tekst.join('\n') : htmlNaarTekst(uit.html.join('\n'))).slice(0, GRENZEN.tekstTekens);
  return {
    berichtId: msgId ? msgId.slice(0, 300) : `sha256:${createHash('sha256').update(raw).digest('hex')}`,
    van: kaalAdres(kop1(koppen, 'from')),
    aan: [...new Set(aan)],
    onderwerp: decodeerKop(kop1(koppen, 'subject')).slice(0, 500),
    tekst,
    datum: Number.isFinite(datumKop) ? new Date(datumKop) : ontvangen,
    bijlagen: uit.bijlagen,
    koppen,
    route: 'mime',
  };
}
