import { createSocket } from 'node:dgram';
import { hostsIn } from '@qbicle/devices';

/**
 * Alleen met een geldige scanopdracht: elk adres in het eigen netwerk één keer "aantikken" met een
 * leeg UDP-pakketje naar poort 9 (de discard-dienst, die niets doet). Het besturingssysteem vraagt
 * daarvoor eerst via ARP wie dat adres heeft; zo komen ook stille apparaten in de ARP-tabel.
 *
 * Geen ping (daarvoor zijn extra rechten nodig), geen poortscan: één pakketje per adres, rustig na
 * elkaar (standaard 20 ms ertussen, dus 254 adressen in ongeveer 5 seconden).
 */
export async function tikNetwerkAan(subnet: string, opts: { tussenMs?: number; eigenIp?: string; stuur?: (ip: string) => void } = {}): Promise<number> {
  const adressen = hostsIn(subnet).filter((ip) => ip !== opts.eigenIp);
  if (adressen.length === 0) return 0;
  const tussen = opts.tussenMs ?? 20;
  if (opts.stuur) {
    for (const ip of adressen) opts.stuur(ip);
    return adressen.length;
  }
  const socket = createSocket('udp4');
  socket.on('error', () => undefined);
  try {
    for (const ip of adressen) {
      socket.send(Buffer.alloc(0), 9, ip, () => undefined);
      await new Promise((r) => setTimeout(r, tussen));
    }
    // ARP-antwoorden even de tijd geven.
    await new Promise((r) => setTimeout(r, 2000));
  } finally {
    socket.close();
  }
  return adressen.length;
}

/**
 * Zonder scanopdracht toegestaan: één leeg pakketje naar de eigen gateway (het modem of de router), zodat
 * die in de ARP-tabel staat. Dat is hetzelfde verkeer dat elke computer naar zijn gateway stuurt.
 */
export async function porGateway(gateway: string): Promise<void> {
  const socket = createSocket('udp4');
  socket.on('error', () => undefined);
  try {
    socket.send(Buffer.alloc(0), 9, gateway, () => undefined);
    await new Promise((r) => setTimeout(r, 500));
  } finally {
    socket.close();
  }
}
