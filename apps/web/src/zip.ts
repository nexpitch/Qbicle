import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Kleine ZIP-maker (zonder compressie) voor het downloaden van de Qbicle-plug-in voor WordPress.
 * WordPress installeert een plug-in uit een zip met één map erin ("qbicle/qbicle.php").
 */

const CRC_TABEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABEL[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Vaste datum (1 januari 2026), zodat dezelfde bestanden altijd dezelfde zip geven. */
const DOS_TIJD = 0;
const DOS_DATUM = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function maakZip(bestanden: { naam: string; data: Uint8Array }[]): Uint8Array {
  const delen: Buffer[] = [];
  const centraal: Buffer[] = [];
  let offset = 0;
  for (const f of bestanden) {
    const naam = Buffer.from(f.naam, 'utf8');
    const crc = crc32(f.data);
    const kop = Buffer.alloc(30);
    kop.writeUInt32LE(0x04034b50, 0);
    kop.writeUInt16LE(20, 4);
    kop.writeUInt16LE(0x0800, 6); // UTF-8-namen
    kop.writeUInt16LE(0, 8); // opgeslagen, geen compressie
    kop.writeUInt16LE(DOS_TIJD, 10);
    kop.writeUInt16LE(DOS_DATUM, 12);
    kop.writeUInt32LE(crc, 14);
    kop.writeUInt32LE(f.data.length, 18);
    kop.writeUInt32LE(f.data.length, 22);
    kop.writeUInt16LE(naam.length, 26);
    kop.writeUInt16LE(0, 28);
    delen.push(kop, naam, Buffer.from(f.data));
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0, 10);
    c.writeUInt16LE(DOS_TIJD, 12);
    c.writeUInt16LE(DOS_DATUM, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(f.data.length, 20);
    c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(naam.length, 28);
    c.writeUInt32LE(offset, 42);
    centraal.push(c, naam);
    offset += kop.length + naam.length + f.data.length;
  }
  const cd = Buffer.concat(centraal);
  const eind = Buffer.alloc(22);
  eind.writeUInt32LE(0x06054b50, 0);
  eind.writeUInt16LE(bestanden.length, 8);
  eind.writeUInt16LE(bestanden.length, 10);
  eind.writeUInt32LE(cd.length, 12);
  eind.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...delen, cd, eind]));
}

/** Zip van een map, met de mapnaam als bovenste map in de zip. */
export function zipMap(map: string, bovenNaam: string): Uint8Array {
  const bestanden: { naam: string; data: Uint8Array }[] = [];
  const loop = (dir: string) => {
    for (const n of readdirSync(dir).sort()) {
      // Verborgen bestanden (.DS_Store, .git, editor-bestanden) horen niet in een download.
      if (n.startsWith('.') || n.endsWith('~')) continue;
      const pad = join(dir, n);
      if (statSync(pad).isDirectory()) loop(pad);
      else bestanden.push({ naam: `${bovenNaam}/${relative(map, pad).split('\\').join('/')}`, data: readFileSync(pad) });
    }
  };
  loop(map);
  return maakZip(bestanden);
}
