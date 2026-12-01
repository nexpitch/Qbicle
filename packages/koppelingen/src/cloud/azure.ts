import { gevaarlijkInBereik, isInternetBron, meervoud, sorteerCloud, tien, type CloudAsset, type CloudBevinding, type CloudUitkomst } from './types.ts';
import type { Dekking } from '../google/client.ts';

/**
 * Microsoft Azure, alleen-lezen zonder geheim van de klant.
 *
 * Qbicle heeft één eigen app bij Microsoft voor Azure (multi-tenant). Microsoft 365 heeft een eigen app
 * (microsoft365/graph.ts): toestemming geldt voor alle rechten van een app, dus apart = minder rechten.
 * De klant doet twee dingen:
 *   1. Toestemming geven bij Microsoft: de app "Qbicle" komt in hun tenant (geen Graph-rechten nodig
 *      voor Azure; dat is een losse stap bij Microsoft 365).
 *   2. Op het abonnement (of de beheergroep voor alle abonnementen) de ingebouwde rol "Lezer"
 *      (Reader) aan "Qbicle" geven.
 * Geen app-registratie, geen clientgeheim en geen tenant-ID overtypen bij de klant: het geheim staat
 * alleen bij Qbicle (kluis) en de tenant-ID komt terug van Microsoft na de toestemming.
 *
 * Lezer kan lijsten en instellingen zien, maar geen sleutels van opslag (listKeys is geen lees-actie)
 * en geen bestanden of gegevens (dat is het data plane, apart geregeld). Voor wie het smaller wil:
 * de eigen rol "Qbicle Lezer" (azureEigenRol) met alleen de acties die we gebruiken.
 */

export const AZURE_ROL = 'Lezer (Reader)';

/** Smalle eigen rol voor IT-partners. AssignableScopes vult de klant in (abonnement). */
export const AZURE_EIGEN_ROL_ACTIES = [
  'Microsoft.Resources/subscriptions/read',
  'Microsoft.Resources/subscriptions/resourceGroups/read',
  'Microsoft.Network/publicIPAddresses/read',
  'Microsoft.Network/networkSecurityGroups/read',
  'Microsoft.Network/networkInterfaces/read',
  'Microsoft.Network/loadBalancers/read',
  'Microsoft.Network/applicationGateways/read',
  'Microsoft.Network/frontDoors/read',
  'Microsoft.Network/dnszones/read',
  'Microsoft.Network/dnszones/recordsets/read',
  'Microsoft.Cdn/profiles/read',
  'Microsoft.Cdn/profiles/endpoints/read',
  'Microsoft.Cdn/profiles/afdEndpoints/read',
  'Microsoft.Storage/storageAccounts/read',
  'Microsoft.Web/sites/read',
  'Microsoft.ApiManagement/service/read',
  'Microsoft.Sql/servers/read',
  'Microsoft.Sql/servers/firewallRules/read',
  'Microsoft.DBforPostgreSQL/flexibleServers/read',
  'Microsoft.DBforMySQL/flexibleServers/read',
  'Microsoft.Compute/virtualMachines/read',
  'Microsoft.Authorization/roleAssignments/read',
];

export function azureEigenRol(abonnementId = '00000000-0000-0000-0000-000000000000'): object {
  return {
    properties: {
      roleName: 'Qbicle Lezer',
      description: 'Qbicle: alleen-lezen, alleen internetgerichte onderdelen en hun beveiligingsinstellingen. Geen sleutels, geen gegevens.',
      assignableScopes: [`/subscriptions/${abonnementId}`],
      permissions: [{ actions: AZURE_EIGEN_ROL_ACTIES, notActions: [], dataActions: [], notDataActions: [] }],
    },
  };
}

/** Rollen die te ruim zijn als ze aan Qbicle hangen. */
export const AZURE_TE_RUIM = ['Owner', 'Contributor', 'User Access Administrator', 'Storage Blob Data Reader', 'Storage Blob Data Contributor', 'Key Vault Secrets User', 'Key Vault Administrator'];

/**
 * Link naar het toestemmingsscherm van Microsoft. Na akkoord stuurt Microsoft de beheerder terug
 * met de tenant-ID; die hoeft de klant dus niet te zoeken. Zonder QBICLE_AZURE_CLIENT_ID: null.
 */
export function azureToestemmingsLink(clientId: string | undefined, terugUrl: string, state: string): string | null {
  if (!clientId || !/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: terugUrl, state });
  return `https://login.microsoftonline.com/organizations/adminconsent?${q.toString()}`;
}

export interface AzureNsgRegel {
  naam: string;
  richting: 'Inbound' | 'Outbound';
  toegang: 'Allow' | 'Deny';
  protocol: string;
  bronnen: string[];
  poorten: string[];
}
export interface AzureAbonnementRuw {
  id: string;
  naam: string;
  publiekeIps: { naam: string; ip: string | null; gekoppeldAan?: string }[] | null;
  nsgs: { naam: string; regels: AzureNsgRegel[]; inGebruik: boolean }[] | null;
  loadbalancers: { naam: string; soort: 'loadbalancer' | 'application-gateway' | 'front-door'; adres: string }[] | null;
  webapps: { naam: string; hostnamen: string[]; alleenHttps: boolean }[] | null;
  apis: { naam: string; adres: string }[] | null;
  opslag: { naam: string; openbaarToegestaan: boolean; alleenHttps: boolean; netwerk: 'alle' | 'beperkt' }[] | null;
  databases: { naam: string; soort: string; openVoorInternet: boolean; adres?: string }[] | null;
  dnsZones: { naam: string; records: { naam: string; type: string }[] }[] | null;
  /** Rollen die Qbicle zelf heeft. */
  rollenQbicle: string[] | null;
  fouten: Record<string, string>;
}
export interface AzureRuw {
  abonnementen: AzureAbonnementRuw[];
  fout?: string;
}

const poortBereik = (p: string): [number | undefined, number | undefined] => {
  if (p === '*') return [undefined, undefined];
  const [a, b] = p.split('-').map(Number);
  return [a, b ?? a];
};

export function beoordeelAzure(r: AzureRuw): CloudUitkomst {
  const dekking: Dekking[] = [];
  const assets: CloudAsset[] = [];
  const teVeel: string[] = [];
  const v = { nsgOpen: [] as string[], nsgSsh: [] as string[], opslag: [] as string[], opslagHttp: [] as string[], db: [] as string[], webHttp: [] as string[] };
  const voeg = (a: CloudAsset) => {
    if (!assets.some((x) => x.soort === a.soort && x.waarde === a.waarde)) assets.push(a);
  };
  if (r.fout) dekking.push({ onderdeel: 'abonnementen', status: 'niet_gecontroleerd', reden: r.fout });
  if (!r.fout && !r.abonnementen.length) dekking.push({ onderdeel: 'abonnementen', status: 'niet_gecontroleerd', reden: 'Qbicle ziet geen abonnement. Geef Qbicle de rol Lezer op het abonnement.' });

  for (const a of r.abonnementen) {
    const dek = (onderdeel: string, ok: boolean) =>
      dekking.push(ok ? { onderdeel: `${a.naam}: ${onderdeel}`, status: 'gecontroleerd' } : { onderdeel: `${a.naam}: ${onderdeel}`, status: 'niet_gecontroleerd', reden: a.fouten[onderdeel] ?? 'Niet kunnen lezen.' });
    const bron = (x: string) => `Azure ${a.naam}: ${x}`;
    for (const rol of a.rollenQbicle ?? []) if (AZURE_TE_RUIM.includes(rol)) teVeel.push(`${a.naam}: ${rol}`);

    dek('ip-adressen', a.publiekeIps !== null);
    for (const ip of a.publiekeIps ?? []) if (ip.ip) voeg({ soort: 'ip', waarde: ip.ip, bron: bron(`openbaar IP ${ip.naam}${ip.gekoppeldAan ? ` (${ip.gekoppeldAan})` : ' (niet in gebruik)'}`), openbaar: true, scannen: Boolean(ip.gekoppeldAan) });

    dek('netwerkregels', a.nsgs !== null);
    for (const n of a.nsgs ?? []) {
      const open = new Set<string>();
      for (const rg of n.regels) {
        if (rg.richting !== 'Inbound' || rg.toegang !== 'Allow' || !rg.bronnen.some(isInternetBron)) continue;
        if (!['tcp', '*'].includes(rg.protocol.toLowerCase())) continue;
        for (const p of rg.poorten) for (const x of gevaarlijkInBereik(...poortBereik(p))) open.add(x);
      }
      if (!open.size) continue;
      const tekst = `${a.naam} ${n.naam}: ${[...open].join(', ')}`;
      if (!n.inGebruik) continue;
      if (open.size === 1 && [...open][0]!.startsWith('22 ')) v.nsgSsh.push(tekst);
      else v.nsgOpen.push(tekst);
      voeg({ soort: 'beveiligingsgroep', waarde: n.naam, bron: bron('netwerkbeveiligingsgroep'), openbaar: true, scannen: false });
    }

    dek('load-balancers', a.loadbalancers !== null);
    for (const lb of a.loadbalancers ?? []) voeg({ soort: lb.soort === 'front-door' ? 'cdn' : 'loadbalancer', waarde: lb.adres, bron: bron(`${lb.soort === 'application-gateway' ? 'application gateway' : lb.soort === 'front-door' ? 'Front Door' : 'load balancer'} ${lb.naam}`), openbaar: true, scannen: true });

    dek('websites', a.webapps !== null);
    for (const w of a.webapps ?? []) {
      for (const h of w.hostnamen) voeg({ soort: 'hostnaam', waarde: h, bron: bron(`App Service ${w.naam}`), openbaar: true, scannen: true });
      if (!w.alleenHttps) v.webHttp.push(`${a.naam} ${w.naam}`);
    }
    dek("api's", a.apis !== null);
    for (const api of a.apis ?? []) voeg({ soort: 'api', waarde: api.adres, bron: bron(`API Management ${api.naam}`), openbaar: true, scannen: true });

    dek('opslag', a.opslag !== null);
    for (const s of a.opslag ?? []) {
      voeg({ soort: 'bucket', waarde: `${s.naam}.blob.core.windows.net`, bron: bron('opslagaccount'), openbaar: s.openbaarToegestaan, scannen: false });
      if (s.openbaarToegestaan) v.opslag.push(`${a.naam} ${s.naam}`);
      if (!s.alleenHttps) v.opslagHttp.push(`${a.naam} ${s.naam}`);
    }
    dek('databases', a.databases !== null);
    for (const d of a.databases ?? []) {
      if (!d.openVoorInternet) continue;
      v.db.push(`${a.naam} ${d.naam} (${d.soort})`);
      if (d.adres) voeg({ soort: 'database', waarde: d.adres, bron: bron(`database ${d.naam}`), openbaar: true, scannen: false });
    }
    dek('dns', a.dnsZones !== null);
    for (const z of a.dnsZones ?? []) {
      voeg({ soort: 'dns-zone', waarde: z.naam, bron: bron('Azure DNS'), openbaar: true, scannen: false });
      for (const rec of z.records) if (['A', 'AAAA', 'CNAME'].includes(rec.type)) voeg({ soort: 'hostnaam', waarde: rec.naam === '@' ? z.naam : `${rec.naam}.${z.naam}`, bron: bron(`Azure DNS ${rec.type}`), openbaar: true, scannen: true });
    }
  }

  const b: CloudBevinding[] = [];
  const n = (xs: unknown[]) => xs.length;
  if (n(v.nsgOpen)) b.push({ code: 'az.nsg.open', onderdeel: 'netwerkregels', urgentie: 'crit', titel: `${n(v.nsgOpen)} ${meervoud(n(v.nsgOpen), 'netwerkregel zet', 'netwerkregels zetten')} beheer- of databasepoorten open voor heel internet`, actie: 'Sta deze poorten alleen toe vanaf het IP-adres van kantoor, of gebruik Azure Bastion.', bewijs: tien(v.nsgOpen) });
  if (n(v.opslag)) b.push({ code: 'az.opslag.openbaar', onderdeel: 'opslag', urgentie: 'crit', titel: `${n(v.opslag)} ${meervoud(n(v.opslag), 'opslagaccount staat', 'opslagaccounts staan')} openbare toegang toe`, actie: 'Zet "Anonieme toegang tot blobs toestaan" uit in de configuratie van het opslagaccount.', bewijs: tien(v.opslag) });
  if (n(v.db)) b.push({ code: 'az.db.open', onderdeel: 'databases', urgentie: 'crit', titel: `${n(v.db)} ${meervoud(n(v.db), 'database is', 'databases zijn')} bereikbaar vanaf heel internet`, actie: 'Haal de firewallregel 0.0.0.0–255.255.255.255 weg en sta alleen bekende adressen of een privé-endpoint toe.', bewijs: tien(v.db) });
  if (n(v.nsgSsh)) b.push({ code: 'az.nsg.ssh', onderdeel: 'netwerkregels', urgentie: 'warn', titel: `SSH (poort 22) open voor heel internet in ${n(v.nsgSsh)} ${meervoud(n(v.nsgSsh), 'netwerkregel', 'netwerkregels')}`, actie: 'Gebruik Azure Bastion of beperk SSH tot het IP-adres van kantoor.', bewijs: tien(v.nsgSsh) });
  if (n(v.webHttp)) b.push({ code: 'az.web.http', onderdeel: 'websites', urgentie: 'warn', titel: `${n(v.webHttp)} ${meervoud(n(v.webHttp), 'website accepteert', 'websites accepteren')} onversleuteld verkeer (HTTP)`, actie: 'Zet "Alleen HTTPS" aan bij de App Service onder Configuratie.', bewijs: tien(v.webHttp) });
  if (n(v.opslagHttp)) b.push({ code: 'az.opslag.http', onderdeel: 'opslag', urgentie: 'warn', titel: `${n(v.opslagHttp)} ${meervoud(n(v.opslagHttp), 'opslagaccount accepteert', 'opslagaccounts accepteren')} onversleuteld verkeer`, actie: 'Zet "Veilige overdracht vereist" aan.', bewijs: tien(v.opslagHttp) });
  return { bevindingen: sorteerCloud(b), dekking, assets, teVeelRechten: teVeel };
}

export function testRuwAzure(): AzureRuw {
  return {
    abonnementen: [
      {
        id: '00000000-0000-0000-0000-000000000001',
        naam: 'Productie',
        publiekeIps: [
          { naam: 'web-ip', ip: '198.51.100.30', gekoppeldAan: 'vm-web' },
          { naam: 'oud-ip', ip: '198.51.100.31' },
        ],
        nsgs: [
          { naam: 'vm-web-nsg', inGebruik: true, regels: [{ naam: 'RDP', richting: 'Inbound', toegang: 'Allow', protocol: 'TCP', bronnen: ['*'], poorten: ['3389'] }, { naam: 'HTTPS', richting: 'Inbound', toegang: 'Allow', protocol: 'TCP', bronnen: ['Internet'], poorten: ['443'] }] },
        ],
        loadbalancers: [{ naam: 'agw-portaal', soort: 'application-gateway', adres: 'portaal-voorbeeld.westeurope.cloudapp.azure.com' }],
        webapps: [{ naam: 'voorbeeld-web', hostnamen: ['voorbeeld-web.azurewebsites.net', 'klant.voorbeeld.nl'], alleenHttps: false }],
        apis: [{ naam: 'voorbeeld-apim', adres: 'https://voorbeeld-apim.azure-api.net' }],
        opslag: [
          { naam: 'voorbeeldbestanden', openbaarToegestaan: true, alleenHttps: true, netwerk: 'alle' },
          { naam: 'voorbeeldback', openbaarToegestaan: false, alleenHttps: true, netwerk: 'beperkt' },
        ],
        databases: [{ naam: 'sql-voorbeeld', soort: 'Azure SQL', openVoorInternet: true, adres: 'sql-voorbeeld.database.windows.net' }],
        dnsZones: [{ naam: 'voorbeeld.nl', records: [{ naam: 'klant', type: 'CNAME' }, { naam: '@', type: 'A' }] }],
        rollenQbicle: ['Reader'],
        fouten: {},
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------
// Echte controle (alleen met de vlag aan): token met het geheim van Qbicle, abonnementen lezen.
// ---------------------------------------------------------------------------------------

export class AzureFout extends Error {
  constructor(
    readonly code: 'niet_ingesteld' | 'geen_toegang' | 'netwerk',
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export async function controleerAzure(tenantId: string, env: Record<string, string | undefined> = process.env, f: Fetch = fetch): Promise<{ abonnementen: { id: string; naam: string }[] }> {
  const id = env.QBICLE_AZURE_CLIENT_ID;
  const geheim = env.QBICLE_AZURE_CLIENT_SECRET;
  if (!id || !geheim) throw new AzureFout('niet_ingesteld', 'Qbicle heeft de Microsoft-app nog niet ingesteld.');
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) throw new AzureFout('geen_toegang', 'Onbekende tenant. Geef eerst toestemming bij Microsoft.');
  let tok: Response;
  try {
    tok = await f(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: geheim, scope: 'https://management.azure.com/.default' }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AzureFout('netwerk', 'Microsoft was niet bereikbaar.');
  }
  const t = (await tok.json().catch(() => null)) as { access_token?: string } | null;
  if (!tok.ok || !t?.access_token) throw new AzureFout('geen_toegang', 'Microsoft geeft Qbicle geen toegang tot deze tenant. Is er toestemming gegeven met een beheerdersaccount?');
  const res = await f('https://management.azure.com/subscriptions?api-version=2022-12-01', { headers: { authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new AzureFout('netwerk', 'Azure was niet bereikbaar.');
  });
  const body = (await res.json().catch(() => null)) as { value?: { subscriptionId: string; displayName: string }[] } | null;
  const abonnementen = (body?.value ?? []).map((s) => ({ id: s.subscriptionId, naam: s.displayName }));
  if (!abonnementen.length) throw new AzureFout('geen_toegang', 'Qbicle ziet nog geen abonnement. Geef "Qbicle" de rol Lezer op het abonnement (Toegangsbeheer (IAM)). Het kan een paar minuten duren voor dat werkt.');
  return { abonnementen };
}
