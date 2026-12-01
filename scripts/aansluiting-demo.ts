/**
 * Demo van de pagina "Internetaansluiting" voor screenshots (alleen lokaal/test, nooit productie).
 * Maakt een testdatabase met drie klanten en nep-registers (er gaat niets het netwerk op):
 *   - kpn:    KPN glasvezel, eerst niet bevestigd, daarna bevestigd met modemkeuze;
 *   - vpn:    beheerder klikte via een VPN (cloudadres);
 *   - mobiel: 4G/5G-internet (gedeeld adres).
 * Plus /demo/doorgezet: zo ziet de pagina eruit als de routerkoppeling een doorgezette poort meldt.
 * Start de web-app op poort 3079 en print per klant org en cookie.
 *
 *   DATABASE_URL=postgres://... QBICLE_AANSLUITING=aan npx tsx scripts/aansluiting-demo.ts
 */
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { extractToken } from '@qbicle/platform';
import { herkenAansluiting, weergave } from '@qbicle/aansluiting';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';
import { AansluitingPage } from '../apps/web/src/pages/aansluiting.tsx';

process.env.QBICLE_AANSLUITING ??= 'aan';
const ORIGIN = 'http://localhost:3079';
const IPS = { kpn: '86.80.1.10', vpn: '52.28.1.1', mobiel: '62.140.7.7' };
const p = await createTestPlatform();
p.config.appOrigin = 'http://localhost:3079';
const RDAP: Record<string, [string, string]> = {
  [IPS.kpn]: ['KPN-RETAIL', 'KPN B.V.'],
  [IPS.vpn]: ['AMAZON-FRA', 'Amazon Data Services'],
  [IPS.mobiel]: ['ODIDO-MOBILE-CGN', 'Odido Netherlands B.V.'],
};
p.aansluitingBron = {
  rdap: async (ip) => (RDAP[ip] ? { netnaam: RDAP[ip]![0], organisatie: RDAP[ip]![1], bereik: null, contactMails: [] } : null),
  ptr: async (ip) => (ip === IPS.kpn ? ['x86-80-1-10.ftth.kpn.example'] : []),
  asn: async (ip) => (ip === IPS.kpn ? { nummer: 1136, naam: 'KPN KPN National, NL' } : null),
};
const web = createWeb(p, { secureCookies: false, trustProxy: true });
const post = (path: string, body: unknown, ip: string, cookie = '') =>
  web.request(path, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

async function klant(email: string, naam: string, ip: string) {
  await post('/api/v1/registratie', { email, organisatie: naam, pakket: 'mkb', interval: 'maand', akkoord: 'aan' }, ip);
  const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(email)!.text, 'qbl_')! }, ip);
  const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
  return { org, cookie: login.headers.get('set-cookie')!.split(';')[0]! };
}

const kpn = await klant('eigenaar@korenschoof.nl', 'Bakkerij De Korenschoof', IPS.kpn);
const vpn = await klant('eigenaar@vandijk-advies.nl', 'Van Dijk Advies', IPS.vpn);
const mobiel = await klant('eigenaar@bouwbedrijf-oost.nl', 'Bouwbedrijf Oost', IPS.mobiel);
await post(`/api/v1/organisaties/${vpn.org}/aansluiting/bevestigen`, {}, IPS.vpn, vpn.cookie);
await post(`/api/v1/organisaties/${mobiel.org}/aansluiting/bevestigen`, { vastAlleenWij: 'on' }, IPS.mobiel, mobiel.cookie);

// Voorbeeld met een doorgezette poort (routerkoppeling), nog niet aangesloten op de echte pagina.
const demo = new Hono();
demo.get('/demo/doorgezet', (c) => {
  const h = herkenAansluiting({ ip: IPS.kpn, rdap: { netnaam: 'KPN-RETAIL', organisatie: 'KPN B.V.', bereik: null, contactMails: [] }, ptr: ['x.ftth.kpn.example'], asn: { nummer: 1136, naam: 'KPN' } });
  const nu = new Date();
  const w = weergave({
    bevestiging: { herkenning: h, bevestigdAt: nu, geldig: true },
    buiten: null,
    binnen: { bron: 'routerkoppeling', merk: 'Sagemcom', model: 'KPN Box 12', externAdres: IPS.kpn, at: nu, doorgezet: [{ extern: 3389, protocol: 'TCP', naar: '192.168.2.10:3389', omschrijving: null }, { extern: 554, protocol: 'TCP', naar: '192.168.2.40:554', omschrijving: 'camera' }] },
    bereikbaar: null,
    modemKeuze: 'kpn-box-12',
    links: { buiten: null, binnen: '#' },
  });
  const k = { id: 'demo', adres: IPS.kpn, herkenning: h, vastAlleenWij: true, modemKeuze: 'kpn-box-12', bevestigdAt: nu, geldigTot: new Date(nu.getTime() + 7 * 86_400_000), geldig: true, bereikbaar: null, bereikbaarAt: null };
  return c.html(AansluitingPage({ user: { email: 'eigenaar@korenschoof.nl', name: null } as never, org: { id: kpn.org, name: 'Bakkerij De Korenschoof' }, w, k, magBeheren: true, verbonden: IPS.kpn, bereikbaarAan: false }) as never);
});

demo.all('*', (c) => web.fetch(c.req.raw, c.env));

serve({ fetch: demo.fetch, port: 3079 }, () => console.log(JSON.stringify({ kpn, vpn, mobiel, ips: IPS })));
