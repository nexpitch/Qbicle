/**
 * Toegang tot Microsoft Graph, alleen-lezen, zonder Microsoft-SDK.
 *
 * Productie: Qbicle heeft één eigen app bij Microsoft ("Qbicle Microsoft 365, alleen-lezen",
 * multi-tenant, op de BV). De klant geeft die app met één klik toestemming (admin consent) in zijn
 * eigen tenant. Daarna vraagt Qbicle per ronde een token aan voor díe tenant (client credentials).
 * Per klant bewaren we dus geen geheim, alleen de tenant-ID die Microsoft na de toestemming
 * terugstuurt. Het clientgeheim staat alleen bij Qbicle (kluis / .env).
 *
 * Het token zelf vertelt welke rechten de klant echt gaf (claim `roles`) en voor welke tenant het
 * is (claim `tid`). Zo controleren we "te veel rechten" en de tenant zonder extra verzoeken.
 */

import type { Fetch } from '../google/client.ts';

export const GRAPH = 'https://graph.microsoft.com/v1.0';
const LOGIN = 'https://login.microsoftonline.com';

/**
 * De zes applicatierechten (Microsoft Graph, type "Application") die Qbicle vraagt. Allemaal
 * alleen-lezen. Bewust niet: MailboxSettings.Read (regels en afwezigheidsberichten van elke mailbox)
 * en UserAuthenticationMethod.Read.All (telefoonnummers van MFA). Deze lijst is leidend: de catalogus, de documentatie en de te-veel-check gebruiken
 * hem, en een test bewaakt dat er nooit iets met Write, Mail.Read of Files in komt.
 */
export const M365_RECHTEN = [
  'Organization.Read.All',
  'User.Read.All',
  'AuditLog.Read.All',
  'Policy.Read.All',
  'RoleManagement.Read.Directory',
  'SecurityEvents.Read.All',
] as const;
export type M365Recht = (typeof M365_RECHTEN)[number];

export class GraphFout extends Error {
  constructor(
    /**
     * geen_recht: 401/403 zonder licentiereden; licentie: de functie vraagt Entra ID P1/P2;
     * geen_mailbox: account heeft geen Exchange-mailbox; niet_gevonden: 404;
     * token: geen token voor deze tenant; overig: alles anders.
     */
    readonly soort: 'geen_recht' | 'licentie' | 'geen_mailbox' | 'niet_gevonden' | 'token' | 'overig',
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Claims uit het toegangstoken. We controleren de handtekening niet: het token komt rechtstreeks van Microsoft over TLS. */
export interface TokenClaims {
  tid?: string;
  roles?: string[];
  appid?: string;
}

export function leesTokenClaims(token: string): TokenClaims {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as TokenClaims;
  } catch {
    return {};
  }
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isTenantId = (t: string) => GUID.test(t);

/** Foutcodes waarmee Microsoft aangeeft dat een functie een Entra ID P1/P2-licentie vraagt. */
const LICENTIE_CODES = ['Authentication_RequestFromNonPremiumTenantOrB2CTenant', 'Authentication_RequestFromUnsupportedUserRole', 'RequestFromNonPremiumTenant'];

export interface GraphClientOpties {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  fetch?: Fetch;
  /** Wachten bij 429 (te veel verzoeken); in tests direct. */
  wacht?: (ms: number) => Promise<void>;
  nu?: () => Date;
}

export class GraphClient {
  private token: { waarde: string; claims: TokenClaims; verloopt: number } | null = null;
  private readonly f: Fetch;
  private readonly wacht: (ms: number) => Promise<void>;
  private readonly nu: () => Date;

  constructor(private readonly o: GraphClientOpties) {
    if (!isTenantId(o.tenantId)) throw new GraphFout('token', 'Onbekende tenant. Geef eerst toestemming bij Microsoft.');
    this.f = o.fetch ?? fetch;
    this.wacht = o.wacht ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.nu = o.nu ?? (() => new Date());
  }

  get tenantId(): string {
    return this.o.tenantId;
  }

  /** Token voor deze tenant, met de claims. Geeft nooit de foutomschrijving van Microsoft door. */
  async claims(): Promise<TokenClaims> {
    return (await this.geldigToken()).claims;
  }

  private async geldigToken() {
    const nu = this.nu().getTime();
    if (this.token && this.token.verloopt > nu + 60_000) return this.token;
    let r: Response;
    try {
      r = await this.f(`${LOGIN}/${this.o.tenantId}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.o.clientId, client_secret: this.o.clientSecret, scope: 'https://graph.microsoft.com/.default' }).toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GraphFout('token', 'Microsoft was niet bereikbaar. Probeer het over een paar minuten opnieuw.');
    }
    const d = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_codes?: number[] };
    if (!r.ok || !d.access_token) {
      // AADSTS7000229 / 700016 / 65001: app niet in deze tenant, of geen toestemming.
      const uitleg =
        d.error === 'invalid_client'
          ? 'Microsoft weigert het geheim van de Qbicle-app. Dit ligt aan Qbicle, niet aan jullie: we zijn gewaarschuwd.'
          : 'Microsoft geeft Qbicle geen toegang tot deze tenant. Is de toestemming gegeven met een beheerdersaccount, en niet weer ingetrokken?';
      throw new GraphFout('token', uitleg, r.status);
    }
    const claims = leesTokenClaims(d.access_token);
    if (claims.tid && claims.tid.toLowerCase() !== this.o.tenantId.toLowerCase()) {
      throw new GraphFout('token', 'Microsoft gaf een token voor een andere tenant. We lezen niets.');
    }
    this.token = { waarde: d.access_token, claims, verloopt: nu + Math.min(d.expires_in ?? 3600, 3600) * 1000 };
    return this.token;
  }

  async get<T>(url: string): Promise<T> {
    const u = url.startsWith('/') ? `${GRAPH}${url}` : url;
    // Alleen Graph zelf, ook voor @odata.nextLink (anders zou een vervalst antwoord ons token ergens anders heen kunnen sturen).
    const host = new URL(u);
    if (host.protocol !== 'https:' || host.hostname !== 'graph.microsoft.com') throw new GraphFout('overig', 'Alleen Microsoft Graph is toegestaan.');
    const t = await this.geldigToken();
    for (let poging = 0; ; poging++) {
      let r: Response;
      try {
        r = await this.f(u, { headers: { authorization: `Bearer ${t.waarde}`, accept: 'application/json', ConsistencyLevel: 'eventual' }, signal: AbortSignal.timeout(20_000) });
      } catch {
        throw new GraphFout('overig', 'Microsoft Graph was niet bereikbaar.');
      }
      if (r.ok) return (await r.json()) as T;
      if ((r.status === 429 || r.status === 503) && poging < 3) {
        const sec = Number(r.headers.get('retry-after'));
        await this.wacht(Math.min(Number.isFinite(sec) && sec > 0 ? sec * 1000 : 2000 * (poging + 1), 10_000));
        continue;
      }
      const d = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      const code = d.error?.code ?? '';
      if (LICENTIE_CODES.includes(code)) throw new GraphFout('licentie', 'Hiervoor is Microsoft Entra ID P1 nodig (zit in Microsoft 365 Business Premium).', r.status);
      if (code === 'MailboxNotEnabledForRESTAPI' || code === 'ResourceNotFound' || code === 'ErrorMailboxNotFound') throw new GraphFout('geen_mailbox', 'Geen mailbox.', r.status);
      if (r.status === 401 || r.status === 403) throw new GraphFout('geen_recht', 'Geen leesrecht voor dit onderdeel.', r.status);
      if (r.status === 404) throw new GraphFout('niet_gevonden', 'Niet gevonden.', r.status);
      throw new GraphFout('overig', `Microsoft Graph gaf een fout (${r.status}).`, r.status);
    }
  }

  /** Alle pagina's van een lijst (@odata.nextLink), met een harde grens. */
  async alles<T>(url: string, max = 5_000): Promise<T[]> {
    const uit: T[] = [];
    let volgende: string | undefined = url;
    while (volgende && uit.length < max) {
      const d: { value?: T[]; '@odata.nextLink'?: string } = await this.get(volgende);
      uit.push(...(d.value ?? []));
      volgende = d['@odata.nextLink'];
    }
    return uit.slice(0, max);
  }
}

export function redenVanGraph(e: unknown): string {
  if (e instanceof GraphFout) return e.message;
  return 'Onbekende fout bij het lezen.';
}
