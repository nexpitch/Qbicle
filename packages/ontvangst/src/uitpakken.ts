import { gunzipSync, inflateRawSync } from 'node:zlib';
import { GRENZEN, OntvangstFout } from './bericht.ts';

/**
 * Pakt gzip en zip uit, met een harde grens op de uitgepakte grootte (tegen zip-bommen).
 * Geen zip64, geen versleutelde zip: die komen bij DMARC-rapporten niet voor.
 */

export interface Bestand {
  naam: string;
  inhoud: Buffer;
}

export function isGzip(b: Buffer): boolean {
  return b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
}

export function isZip(b: Buffer): boolean {
  return b.length > 4 && b.readUInt32LE(0) === 0x04034b50;
}

export function gunzip(b: Buffer, max: number = GRENZEN.uitgepaktBytes): Buffer {
  try {
    return gunzipSync(b, { maxOutputLength: max });
  } catch (err) {
    throw new OntvangstFout(`gzip kon niet worden uitgepakt (${(err as { code?: string }).code ?? 'fout'}).`);
  }
}

export function unzip(b: Buffer, max: number = GRENZEN.uitgepaktBytes): Bestand[] {
  // Einde van de centrale map: zoek de handtekening vanaf het eind (commentaar max 64 KB).
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_535); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new OntvangstFout('Geen geldige zip.');
  const aantal = b.readUInt16LE(eocd + 10);
  let pos = b.readUInt32LE(eocd + 16);
  if (aantal > 50) throw new OntvangstFout('Zip met te veel bestanden.');
  const uit: Bestand[] = [];
  let totaal = 0;
  for (let n = 0; n < aantal; n++) {
    if (pos + 46 > b.length || b.readUInt32LE(pos) !== 0x02014b50) throw new OntvangstFout('Beschadigde zip.');
    const vlag = b.readUInt16LE(pos + 8);
    const methode = b.readUInt16LE(pos + 10);
    const ingepakt = b.readUInt32LE(pos + 20);
    const uitgepakt = b.readUInt32LE(pos + 24);
    const naamLen = b.readUInt16LE(pos + 28);
    const extraLen = b.readUInt16LE(pos + 30);
    const commLen = b.readUInt16LE(pos + 32);
    const lokaal = b.readUInt32LE(pos + 42);
    const naam = b.subarray(pos + 46, pos + 46 + naamLen).toString('utf8');
    pos += 46 + naamLen + extraLen + commLen;
    if (naam.endsWith('/')) continue;
    if (vlag & 0x1) throw new OntvangstFout('Versleutelde zip wordt niet ondersteund.');
    if (ingepakt === 0xffffffff || uitgepakt === 0xffffffff) throw new OntvangstFout('Zip64 wordt niet ondersteund.');
    if (lokaal + 30 > b.length || b.readUInt32LE(lokaal) !== 0x04034b50) throw new OntvangstFout('Beschadigde zip.');
    const start = lokaal + 30 + b.readUInt16LE(lokaal + 26) + b.readUInt16LE(lokaal + 28);
    const data = b.subarray(start, start + ingepakt);
    const rest = max - totaal;
    let inhoud: Buffer;
    if (methode === 0) inhoud = Buffer.from(data);
    else if (methode === 8) {
      try {
        inhoud = inflateRawSync(data, { maxOutputLength: Math.max(1, rest) });
      } catch (err) {
        throw new OntvangstFout(`Zip kon niet worden uitgepakt (${(err as { code?: string }).code ?? 'fout'}).`);
      }
    } else throw new OntvangstFout(`Zip-methode ${methode} wordt niet ondersteund.`);
    totaal += inhoud.length;
    if (totaal > max) throw new OntvangstFout('Uitgepakt te groot.');
    uit.push({ naam, inhoud });
  }
  return uit;
}

/** Pakt uit wat ingepakt is; anders het bestand zelf. */
export function pakUit(naam: string, b: Buffer): Bestand[] {
  if (isGzip(b)) return [{ naam: naam.replace(/\.gz$/i, ''), inhoud: gunzip(b) }];
  if (isZip(b)) return unzip(b);
  return [{ naam, inhoud: b }];
}
