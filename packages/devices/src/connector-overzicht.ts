import { createHmac } from 'node:crypto';
import { isRandomizedMac } from '@qbicle/inventory';
import type { LocalRunResult } from './lokaal.ts';
import { deviceRows, type Risk } from './rapport.ts';

/**
 * Wat de Qbicle Connector naar Qbicle stuurt: per apparaat alleen wat nodig is om het in het
 * overzicht te tonen en te beoordelen. Minimale gegevens (AVG):
 *
 * - Geen MAC-adressen. Per apparaat een vaste, niet terug te rekenen id (HMAC met een sleutel die
 *   alleen op de Connector staat) en het fabrikantdeel van het MAC-adres (eerste 3 bytes; zegt iets
 *   over het merk, niet over de persoon). Bij een privacy-MAC-adres ook dat niet.
 * - Namen die op een persoonsnaam lijken gaan gemaskeerd mee ("iPhone-van-…"); dat gebeurt al in
 *   packages/devices (privacy.ts) vóór het hier komt.
 * - Nooit inhoud van verkeer, nooit wachtwoorden, nooit wat iemand op internet doet.
 */
export interface ConnectorApparaat {
  /** 16 hextekens, stabiel per apparaat en per Connector. */
  id: string;
  type: string;
  zekerheid: 'Vastgesteld' | 'Vermoedelijk' | 'Onbekend';
  naam?: string;
  fabrikant?: string;
  model?: string;
  os?: string;
  ip: string;
  /** "aa:bb:cc": alleen het fabrikantdeel, niet bij privacy-adressen. */
  macPrefix?: string;
  privacyMac?: boolean;
  laatstGezien?: string;
  bronnen: string[];
  redenen: string[];
  waaromOnbekend?: string;
  risico: Risk;
  bevindingen: string[];
  /** Het apparaat is het modem of de router (de rand van het netwerk). */
  rand?: boolean;
}

export interface ConnectorPoort {
  protocol: 'tcp' | 'udp';
  buiten: number;
  naarIp: string;
  naarPoort: number;
  omschrijving?: string;
}

export interface ConnectorOverzicht {
  versie: 1;
  connectorVersie: string;
  gemetenOp: string;
  netwerk: {
    subnet: string;
    gateway: string;
    /** Publieke adressen van de internetaansluiting, als het modem die gaf. */
    wanIps: string[];
    modem?: { fabrikant?: string; model?: string; provider?: string };
    upnpAan?: boolean;
    /** Poorten die het modem via UPnP doorzet; alleen als de lijst volledig is uitgelezen. */
    poorten?: ConnectorPoort[];
    poortenUitgelezen: boolean;
    dubbeleNat?: boolean;
  };
  /** Hoe er gezocht is: alleen meekijken of met scanopdracht. */
  zoeken: 'meekijken' | 'scanopdracht';
  apparaten: ConnectorApparaat[];
  /** Wat niet lukte, in gewone taal. */
  meldingen: string[];
}

export function apparaatId(mac: string, sleutel: Buffer): string {
  return createHmac('sha256', sleutel).update(`qbicle-apparaat:${mac.toLowerCase()}`).digest('hex').slice(0, 16);
}

/** Vingerafdruk van de gateway: dezelfde Connector in hetzelfde netwerk geeft altijd dezelfde waarde. */
export function gatewayVingerafdruk(gatewayMac: string | undefined, gatewayIp: string, sleutel: Buffer): string {
  return createHmac('sha256', sleutel).update(`qbicle-gateway:${(gatewayMac ?? gatewayIp).toLowerCase()}`).digest('hex').slice(0, 24);
}

export function maakConnectorOverzicht(
  r: LocalRunResult,
  opts: { sleutel: Buffer; subnet: string; connectorVersie: string; zoeken: ConnectorOverzicht['zoeken']; extraMeldingen?: string[] },
): ConnectorOverzicht {
  const rows = deviceRows(r);
  const upnp = r.readouts.find((x) => x.product === 'upnp');
  const modem = upnp?.devices[0] ?? r.readouts.flatMap((x) => x.devices).find((d) => d.ip === r.gateway);
  const apparaten = rows.map((d): ConnectorApparaat => {
    const privacy = d.mac ? isRandomizedMac(d.mac) : undefined;
    return {
      id: d.mac ? apparaatId(d.mac, opts.sleutel) : apparaatId(`ip:${d.ip}`, opts.sleutel),
      type: d.type,
      zekerheid: d.certainty === 'Door jou opgegeven' ? 'Vastgesteld' : d.certainty,
      ...(d.name ? { naam: d.name } : {}),
      ...(d.vendor ? { fabrikant: d.vendor } : {}),
      ...(d.model ? { model: d.model } : {}),
      ...(d.os ? { os: d.os } : {}),
      ip: d.ip,
      ...(d.mac && !privacy ? { macPrefix: d.mac.slice(0, 8) } : {}),
      ...(privacy ? { privacyMac: true } : {}),
      ...(d.lastSeen ? { laatstGezien: d.lastSeen } : {}),
      bronnen: d.sources,
      redenen: d.reasons,
      ...(d.whyUnknown ? { waaromOnbekend: d.whyUnknown } : {}),
      risico: d.risk,
      bevindingen: d.findings,
      ...(d.ip === r.gateway ? { rand: true } : {}),
    };
  });
  const meldingen = [
    ...r.notes,
    ...r.readouts.flatMap((x) => x.warnings),
    ...r.sources.filter((s) => s.error).map((s) => `${s.sourceId}: ${s.error}`),
    ...(opts.extraMeldingen ?? []),
  ];
  return {
    versie: 1,
    connectorVersie: opts.connectorVersie,
    gemetenOp: r.readouts[0]?.readAt ?? new Date().toISOString(),
    netwerk: {
      subnet: opts.subnet,
      gateway: r.gateway,
      wanIps: [...new Set(r.readouts.flatMap((x) => x.wanIps))],
      ...(() => {
        const m = Object.fromEntries(
          Object.entries({ fabrikant: modem?.vendor !== 'onbekend' ? modem?.vendor : undefined, model: modem?.model, provider: modem?.provider }).filter(([, v]) => v),
        );
        return Object.keys(m).length ? { modem: m } : {};
      })(),
      ...(upnp ? { upnpAan: Boolean(upnp.upnpEnabled) } : {}),
      ...(upnp?.portForwardsRead
        ? {
            poorten: (upnp.portForwards ?? [])
              .filter((f) => f.enabled)
              .map((f) => ({ protocol: f.protocol, buiten: f.externalPort, naarIp: f.internalIp, naarPoort: f.internalPort, ...(f.description ? { omschrijving: f.description } : {}) })),
          }
        : {}),
      poortenUitgelezen: Boolean(upnp?.portForwardsRead),
      ...(upnp?.privateWanIp ? { dubbeleNat: true } : {}),
    },
    zoeken: opts.zoeken,
    apparaten,
    meldingen: [...new Set(meldingen)],
  };
}

// ---------------------------------------------------------------------------------------------
// Ontvangst bij Qbicle: alleen wat we verwachten, met grenzen aan lengte en aantal.

const MAX_APPARATEN = 1024;
const tekst = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  // Geen stuurtekens; de rest wordt bij weergave altijd ge-escaped.
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return t ? t.slice(0, max) : undefined;
};
const ipv4 = (v: unknown): string | undefined =>
  typeof v === 'string' && /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(v) && v.split('.').every((p) => Number(p) <= 255) ? v : undefined;
const poort = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 65535 ? (v as number) : undefined);
const lijst = (v: unknown, n: number, max: number): string[] =>
  Array.isArray(v) ? v.slice(0, n).map((x) => tekst(x, max)).filter((x): x is string => Boolean(x)) : [];
const RISICO: Risk[] = ['hoog', 'midden', 'laag', 'onbekend', 'geen'];
const ZEKERHEID: ConnectorApparaat['zekerheid'][] = ['Vastgesteld', 'Vermoedelijk', 'Onbekend'];

export function schoonConnectorOverzicht(body: unknown): ConnectorOverzicht | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || b.versie !== 1) return null;
  const n = b.netwerk as Record<string, unknown> | undefined;
  const subnet = typeof n?.subnet === 'string' && /^[\d.]{7,15}\/\d{1,2}$/.test(n.subnet) ? n.subnet : undefined;
  const gateway = ipv4(n?.gateway);
  if (!n || !subnet || !gateway || !Array.isArray(b.apparaten)) return null;
  const apparaten: ConnectorApparaat[] = [];
  const gezien = new Set<string>();
  for (const x of b.apparaten.slice(0, MAX_APPARATEN)) {
    const a = x as Record<string, unknown>;
    const id = typeof a?.id === 'string' && /^[0-9a-f]{16}$/.test(a.id) ? a.id : undefined;
    const ip = ipv4(a?.ip);
    if (!id || !ip || gezien.has(id)) continue;
    gezien.add(id);
    const mp = typeof a.macPrefix === 'string' && /^[0-9a-f]{2}(:[0-9a-f]{2}){2}$/.test(a.macPrefix) ? a.macPrefix : undefined;
    const naam = tekst(a.naam, 80);
    const fabrikant = tekst(a.fabrikant, 80);
    const model = tekst(a.model, 120);
    const os = tekst(a.os, 60);
    const laatst = typeof a.laatstGezien === 'string' && !Number.isNaN(Date.parse(a.laatstGezien)) ? new Date(a.laatstGezien).toISOString() : undefined;
    const waarom = tekst(a.waaromOnbekend, 400);
    apparaten.push({
      id,
      type: tekst(a.type, 60) ?? 'Onbekend',
      zekerheid: ZEKERHEID.includes(a.zekerheid as never) ? (a.zekerheid as ConnectorApparaat['zekerheid']) : 'Onbekend',
      ...(naam ? { naam } : {}),
      ...(fabrikant ? { fabrikant } : {}),
      ...(model ? { model } : {}),
      ...(os ? { os } : {}),
      ip,
      ...(mp ? { macPrefix: mp } : {}),
      ...(a.privacyMac === true ? { privacyMac: true } : {}),
      ...(laatst ? { laatstGezien: laatst } : {}),
      bronnen: lijst(a.bronnen, 10, 40),
      redenen: lijst(a.redenen, 10, 200),
      ...(waarom ? { waaromOnbekend: waarom } : {}),
      risico: RISICO.includes(a.risico as never) ? (a.risico as Risk) : 'onbekend',
      bevindingen: lijst(a.bevindingen, 20, 300),
      ...(a.rand === true ? { rand: true } : {}),
    });
  }
  const m = n.modem as Record<string, unknown> | undefined;
  const modem = m && typeof m === 'object' ? { fabrikant: tekst(m.fabrikant, 80), model: tekst(m.model, 120), provider: tekst(m.provider, 40) } : undefined;
  const poorten: ConnectorPoort[] = [];
  if (Array.isArray(n.poorten)) {
    for (const x of n.poorten.slice(0, 128)) {
      const f = x as Record<string, unknown>;
      const buiten = poort(f?.buiten);
      const naarPoort = poort(f?.naarPoort);
      const naarIp = ipv4(f?.naarIp);
      if (!buiten || !naarPoort || !naarIp) continue;
      const oms = tekst(f.omschrijving, 80);
      poorten.push({ protocol: f.protocol === 'udp' ? 'udp' : 'tcp', buiten, naarIp, naarPoort, ...(oms ? { omschrijving: oms } : {}) });
    }
  }
  const uitgelezen = n.poortenUitgelezen === true;
  const gemeten = typeof b.gemetenOp === 'string' && !Number.isNaN(Date.parse(b.gemetenOp)) ? new Date(b.gemetenOp).toISOString() : new Date().toISOString();
  return {
    versie: 1,
    connectorVersie: tekst(b.connectorVersie, 40)?.replace(/[^0-9A-Za-z.+_-]/g, '') ?? 'onbekend',
    gemetenOp: gemeten,
    netwerk: {
      subnet,
      gateway,
      wanIps: (Array.isArray(n.wanIps) ? n.wanIps : []).slice(0, 4).map(ipv4).filter((x): x is string => Boolean(x)),
      ...(modem && (modem.fabrikant || modem.model || modem.provider) ? { modem: Object.fromEntries(Object.entries(modem).filter(([, v]) => v)) } : {}),
      ...(typeof n.upnpAan === 'boolean' ? { upnpAan: n.upnpAan } : {}),
      ...(uitgelezen ? { poorten } : {}),
      poortenUitgelezen: uitgelezen,
      ...(n.dubbeleNat === true ? { dubbeleNat: true } : {}),
    },
    zoeken: b.zoeken === 'scanopdracht' ? 'scanopdracht' : 'meekijken',
    apparaten,
    meldingen: lijst(b.meldingen, 20, 400),
  };
}
