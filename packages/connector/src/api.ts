import type { ConnectorOverzicht } from '@qbicle/devices';
import { CONNECTOR_VERSIE } from './versie.ts';

/**
 * Verbinding met Qbicle: alleen uitgaand, alleen HTTPS. De Connector opent zelf geen poort en
 * neemt geen verbindingen aan. Het certificaat van Qbicle wordt gewoon gecontroleerd (er is geen
 * optie om dat uit te zetten).
 *
 * Uitzondering, alleen voor een lokale testopstelling: http naar localhost of naar een
 * docker-compose-dienst (zoals http://web:3000) met QBICLE_TESTMODUS=aan.
 */
export class ApiFout extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const LOKAAL = /^(localhost|127\.0\.0\.1|\[::1\]|host\.docker\.internal|web|api)$/;

export function controleerApiUrl(raw: string, testmodus: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw.replace(/\/+$/, ''));
  } catch {
    throw new Error(`QBICLE_API is geen geldig adres: ${raw}`);
  }
  if (url.username || url.password) throw new Error('QBICLE_API mag geen gebruikersnaam of wachtwoord bevatten');
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && testmodus && LOKAAL.test(url.hostname)) return url;
  throw new Error('De Connector praat alleen via https met Qbicle (http alleen in testmodus met een lokaal adres).');
}

export interface KoppelAntwoord {
  sleutel: string;
  connectorId: string;
  organisatie: string;
  netwerk: string;
}

export interface OverzichtAntwoord {
  ok: true;
  volgende: string;
  /** Ondertekende scanopdracht, als een beheerder die gaf. */
  scanopdracht?: string;
  /** Qbicle heeft deze Connector ontkoppeld. */
  ingetrokken?: boolean;
}

export class QbicleApi {
  constructor(
    private readonly base: URL,
    private readonly doFetch: typeof fetch = fetch,
  ) {}

  private async post<T>(pad: string, body: unknown, sleutel?: string): Promise<T> {
    const res = await this.doFetch(`${this.base.href}${pad}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': `Qbicle-Connector/${CONNECTOR_VERSIE} (alleen-lezen)`,
        ...(sleutel ? { authorization: `Bearer ${sleutel}` } : {}),
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = {};
    }
    if (!res.ok) throw new ApiFout(res.status, typeof json.bericht === 'string' ? json.bericht : `Qbicle antwoordde met ${res.status}`, typeof json.fout === 'string' ? json.fout : undefined);
    return json as T;
  }

  koppel(input: { code: string; subnet: string; gateway: string }): Promise<KoppelAntwoord> {
    return this.post('/connector/koppelen', { ...input, connectorVersie: CONNECTOR_VERSIE });
  }

  stuurOverzicht(sleutel: string, overzicht: ConnectorOverzicht): Promise<OverzichtAntwoord> {
    return this.post('/connector/overzicht', overzicht, sleutel);
  }
}
