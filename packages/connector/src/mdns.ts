import { createSocket, type Socket } from 'node:dgram';
import type { ClientDevice } from '@qbicle/devices';
import { inSubnet } from './netwerk.ts';

/**
 * Bonjour (mDNS/DNS-SD) in het eigen netwerk: dezelfde vraag die elke Mac, iPhone of printerdriver
 * stelt ("welke diensten zijn er?"). Apparaten antwoorden zelf met hun naam, diensten en vaak hun
 * model. We sturen alleen standaardvragen naar het mDNS-groepsadres op het eigen netwerk (niveau 2P),
 * nooit naar een apparaat zelf, en lezen alleen wat apparaten aankondigen.
 *
 * We vragen vanaf een gewone (niet-5353) poort; apparaten antwoorden dan rechtstreeks aan ons
 * (RFC 6762, par. 6.7). Zo hoeft de Connector geen poort 5353 te bezetten naast avahi of Bonjour.
 */
const GROEP = '224.0.0.251';
const POORT = 5353;
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const;
const MAX_SOORTEN = 40;

// TXT-sleutels waarin apparaten hun model en fabrikant aankondigen (zelfde als bij dns-sd op de Mac).
const MODEL_KEYS = ['model', 'md', 'am', 'rpmd', 'ty', 'usb_mdl', 'mdl', 'product', 'modelname', 'modelid'];
const VENDOR_KEYS = ['manufacturer', 'usb_mfg', 'mfg', 'mf', 'vendor', 'brand'];

export function encodeName(name: string): Buffer {
  const parts = name.replace(/\.$/, '').split('.');
  const bufs = parts.map((p) => {
    const b = Buffer.from(p, 'utf8');
    return Buffer.concat([Buffer.from([Math.min(b.length, 63)]), b.subarray(0, 63)]);
  });
  return Buffer.concat([...bufs, Buffer.from([0])]);
}

export function vraag(namen: string[]): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(namen.length, 4);
  const qs = namen.map((n) => {
    const tail = Buffer.alloc(4);
    tail.writeUInt16BE(TYPE.PTR, 0);
    tail.writeUInt16BE(1, 2); // IN
    return Buffer.concat([encodeName(n), tail]);
  });
  return Buffer.concat([header, ...qs]);
}

export interface Record {
  naam: string;
  type: number;
  /** PTR/SRV-doel, A-adres of TXT-sleutels. */
  doel?: string;
  txt?: { [k: string]: string };
}

function readName(buf: Buffer, offset: number, depth = 0): { naam: string; next: number } {
  const labels: string[] = [];
  let pos = offset;
  let next = -1;
  for (let guard = 0; guard < 128; guard++) {
    if (pos >= buf.length) throw new Error('kapot pakket');
    const len = buf[pos]!;
    if (len === 0) {
      pos += 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (depth > 10 || pos + 1 >= buf.length) throw new Error('kapot pakket');
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1]!;
      if (next < 0) next = pos + 2;
      const sub = readName(buf, ptr, depth + 1);
      labels.push(sub.naam);
      pos = -1;
      break;
    }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  return { naam: labels.filter(Boolean).join('.'), next: next >= 0 ? next : pos };
}

/** Leest de antwoorden uit een mDNS-pakket. Kapotte of vreemde pakketten leveren een lege lijst. */
export function leesAntwoord(buf: Buffer): Record[] {
  try {
    if (buf.length < 12 || !(buf[2]! & 0x80)) return []; // alleen antwoorden (QR-bit)
    const qd = buf.readUInt16BE(4);
    const rr = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
    let pos = 12;
    for (let i = 0; i < qd; i++) pos = readName(buf, pos).next + 4;
    const out: Record[] = [];
    for (let i = 0; i < Math.min(rr, 200); i++) {
      const { naam, next } = readName(buf, pos);
      const type = buf.readUInt16BE(next);
      const len = buf.readUInt16BE(next + 8);
      const data = next + 10;
      if (data + len > buf.length) break;
      const rec: Record = { naam, type };
      if (type === TYPE.PTR) rec.doel = readName(buf, data).naam;
      else if (type === TYPE.SRV) rec.doel = readName(buf, data + 6).naam;
      else if (type === TYPE.A && len === 4) rec.doel = [...buf.subarray(data, data + 4)].join('.');
      else if (type === TYPE.TXT) {
        rec.txt = {};
        for (let p = data; p < data + len; ) {
          const l = buf[p]!;
          const s = buf.toString('utf8', p + 1, p + 1 + l);
          const eq = s.indexOf('=');
          if (eq > 0) rec.txt[s.slice(0, eq).toLowerCase()] = s.slice(eq + 1).slice(0, 120);
          p += 1 + l;
        }
      }
      if (type === TYPE.PTR || type === TYPE.SRV || type === TYPE.A || type === TYPE.TXT) out.push(rec);
      pos = data + len;
    }
    return out;
  } catch {
    return [];
  }
}

const SOORT = /^(_[A-Za-z0-9-]{1,40})\.(_tcp|_udp)\.local$/;

/** Voegt antwoorden per afzender samen tot apparaten (afzender = het apparaat zelf). */
export function apparatenUit(antwoorden: Array<{ van: string; records: Record[] }>, at: string): ClientDevice[] {
  const perIp = new Map<string, ClientDevice>();
  for (const { van, records } of antwoorden) {
    const c = perIp.get(van) ?? { ip: van, services: [], lastSeen: at };
    for (const r of records) {
      if (r.type === TYPE.PTR && SOORT.test(r.naam) && r.doel && !r.naam.startsWith('_services.')) {
        const s = r.naam.replace(/\.local$/, '');
        if (!c.services!.includes(s)) c.services!.push(s);
      }
      if (r.type === TYPE.A && r.doel === van) c.hostname ??= r.naam.replace(/\.local$/, '').split('.')[0];
      if (r.type === TYPE.SRV && r.doel) c.hostname ??= r.doel.replace(/\.local$/, '').split('.')[0];
      if (r.type === TYPE.TXT && r.txt) {
        for (const k of MODEL_KEYS) if (r.txt[k] && !c.model) c.model = r.txt[k];
        for (const k of VENDOR_KEYS) if (r.txt[k] && !c.vendor) c.vendor = r.txt[k];
      }
    }
    perIp.set(van, c);
  }
  return [...perIp.values()].filter((c) => c.services!.length || c.hostname);
}

async function verzamel(socket: Socket, pakketten: Buffer[], ms: number, eigenSubnet: string, eigenIp: string): Promise<Array<{ van: string; records: Record[] }>> {
  const out: Array<{ van: string; records: Record[] }> = [];
  const luister = (msg: Buffer, rinfo: { address: string }) => {
    // Alleen antwoorden uit het eigen netwerk, niet van onszelf.
    if (rinfo.address === eigenIp || !inSubnet(rinfo.address, eigenSubnet)) return;
    const records = leesAntwoord(msg);
    if (records.length) out.push({ van: rinfo.address, records });
  };
  socket.on('message', luister);
  for (const p of pakketten) socket.send(p, POORT, GROEP);
  await new Promise((r) => setTimeout(r, ms));
  socket.off('message', luister);
  return out;
}

/**
 * Twee rondes: eerst "welke soorten diensten zijn er?", dan per soort "wie biedt die aan?".
 * Duurt ongeveer 6 seconden. Lukt het niet (geen multicast in deze omgeving), dan een lege lijst.
 */
export async function bonjour(opts: { eigenIp: string; subnet: string; wachtMs?: number }): Promise<ClientDevice[]> {
  const at = new Date().toISOString();
  const wacht = opts.wachtMs ?? 3000;
  const socket = createSocket({ type: 'udp4', reuseAddr: true });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('error', reject);
      socket.bind(0, opts.eigenIp, () => resolve());
    });
    socket.on('error', () => undefined);
    try {
      socket.setMulticastInterface(opts.eigenIp);
      socket.setMulticastTTL(1);
    } catch {
      // niet elke omgeving staat dit toe; het groepsadres werkt dan via de standaardroute
    }
    const ronde1 = await verzamel(socket, [vraag(['_services._dns-sd._udp.local'])], wacht, opts.subnet, opts.eigenIp);
    const soorten = [
      ...new Set(
        ronde1.flatMap((a) => a.records.filter((r) => r.type === TYPE.PTR && r.naam.startsWith('_services.') && r.doel && SOORT.test(r.doel)).map((r) => r.doel!)),
      ),
    ].slice(0, MAX_SOORTEN);
    const pakketten: Buffer[] = [];
    for (let i = 0; i < soorten.length; i += 8) pakketten.push(vraag(soorten.slice(i, i + 8)));
    const ronde2 = pakketten.length ? await verzamel(socket, pakketten, wacht, opts.subnet, opts.eigenIp) : [];
    return apparatenUit([...ronde1, ...ronde2], at);
  } catch {
    return [];
  } finally {
    try {
      socket.close();
    } catch {
      // al dicht
    }
  }
}
