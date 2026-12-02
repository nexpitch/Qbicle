import type { Net } from './net.ts';

/**
 * Openbare registratiegegevens van een domein via RDAP (de opvolger van WHOIS).
 * Alleen wat de registry openbaar maakt. Privacy (AVG): we tonen alleen de naam
 * van een organisatie als houder, nooit de naam van een persoon.
 */
export interface RdapInfo {
  /** Datum van registratie (ISO), of null als onbekend. */
  geregistreerdOp: string | null;
  /** Naam van de organisatie die het domein houdt; null = afgeschermd, privépersoon of onbekend. */
  houder: string | null;
  /** Bij wie het domein geregistreerd is (registrar). */
  registrar: string | null;
  /** Adres van de registrar voor misbruikmeldingen. */
  misbruikAdres: string | null;
  /** Verloopdatum (ISO) als de registry die publiceert. SIDN (.nl) doet dat niet. */
  verlooptOp?: string;
  /** RDAP-status, bijvoorbeeld "active", "redemption period", "pending delete", "client hold". */
  status?: string[];
}

type VCard = [string, Record<string, unknown>, string, unknown][];
interface Entity {
  roles?: string[];
  vcardArray?: [string, VCard];
  entities?: Entity[];
}
interface RdapDomain {
  events?: { eventAction?: string; eventDate?: string }[];
  status?: string[];
  entities?: Entity[];
}

const AFGESCHERMD = /redact|privacy|withheld|not disclosed|data protected|gdpr|statutory masking/i;

function vcard(e: Entity | undefined, veld: string): string | null {
  const v = e?.vcardArray?.[1]?.find((x) => x[0] === veld)?.[3];
  const s = Array.isArray(v) ? v.filter(Boolean).join(' ') : typeof v === 'string' ? v : '';
  return s.trim() || null;
}

function isOrganisatie(e: Entity): boolean {
  return vcard(e, 'kind') === 'org' || vcard(e, 'org') !== null;
}

export function leesRdap(d: RdapDomain): RdapInfo {
  const ents = d.entities ?? [];
  const metRol = (lijst: Entity[], rol: string) => lijst.find((e) => e.roles?.includes(rol));
  const registrar = metRol(ents, 'registrar');
  const houder = metRol(ents, 'registrant');
  let houderNaam: string | null = null;
  if (houder && isOrganisatie(houder)) {
    const n = vcard(houder, 'org') ?? vcard(houder, 'fn');
    if (n && !AFGESCHERMD.test(n)) houderNaam = n.slice(0, 120);
  }
  const abuse = metRol(registrar?.entities ?? [], 'abuse') ?? metRol(ents, 'abuse');
  const mail = vcard(abuse, 'email');
  return {
    geregistreerdOp: d.events?.find((e) => e.eventAction === 'registration')?.eventDate ?? null,
    houder: houderNaam,
    registrar: vcard(registrar, 'fn')?.slice(0, 120) ?? null,
    misbruikAdres: mail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail.replace(/^mailto:/, '') : null,
    verlooptOp: d.events?.find((e) => e.eventAction === 'expiration')?.eventDate ?? undefined,
    status: Array.isArray(d.status) && d.status.length ? d.status.map((x) => String(x).toLowerCase()).slice(0, 20) : undefined,
  };
}

/** Vraagt RDAP op via rdap.org (stuurt door naar de juiste registry). Null bij elke fout. */
export async function rdapVoor(net: Net, domein: string, start = 'https://rdap.org/domain/'): Promise<RdapInfo | null> {
  let url = `${start}${encodeURIComponent(domein)}`;
  try {
    for (let i = 0; i < 3; i++) {
      const r = await net.httpGet(url);
      if (r.status >= 300 && r.status < 400 && r.headers.location) {
        const volgende = new URL(r.headers.location, url);
        if (volgende.protocol !== 'https:') return null;
        url = volgende.href;
        continue;
      }
      if (r.status !== 200) return null;
      return leesRdap(JSON.parse(r.body) as RdapDomain);
    }
  } catch {
    // RDAP is extra informatie; zonder gaat de controle gewoon door.
  }
  return null;
}
