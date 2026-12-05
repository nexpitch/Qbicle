/** @jsxImportSource hono/jsx */
import { clientIp, createApi, SESSION_COOKIE, type ApiOptions } from '@qbicle/api/src/app.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  awsSnelleLink,
  appsToegangAan,
  azureToestemmingsLink,
  echteKoppelingAan,
  searchConsoleServiceAccount,
  searchConsoleZichtbaar,
  type KoppelingStand,
  externeIdVoor,
  koppelGeheim,
  KoppelingFout,
  parseRolArn,
  qbicleAws,
  teststandVoor,
  vindKoppeling,
} from '@qbicle/koppelingen';
import {
  aanmeldStand,
  isOidcProvider,
  authenticate,
  actueelDnsBewezenDomeinen,
  getBewaking,
  listMeldkanalen,
  authorize,
  one,
  getSysteem,
  getScanopdracht,
  listScanopdrachten,
  sterkBevestigdeDomeinen,
  getKantooraansluiting,
  listSystemen,
  nis2VoorMenu,
  getNis2,
  getBedrijfskern,
  listCloudPartijen,
  getBilling,
  getBillingDetails,
  getInvoice,
  listContacts,
  listInvitations,
  listMembers,
  previewPlanChange,
  getBillingHistory,
  getOrganization,
  getPayment,
  listInvoices,
  listOrganizationChoices,
  listOrganizationsForUser,
  nagemaakteDomeinen,
  nagemaaktBeoordelingen,
  markOrganizationUsed,
  vindDomeinBijGebruiker,
  organizationDeleteInfo,
  organizationMergeInfo,
  samenvoegenAan,
  PlatformError,
  syncPayment,
  type Platform,
  type Session,
  getLogboek,
  logboekCsv,
  BASIS_PAKKET,
  basisGrens,
  basisPakket,
  telGratisBasisklanten,
  getGratisCheck,
  gratisCheckVanOrganisatie,
  getProefKeuze,
  proefMetBetaalmethodeNodig,
} from '@qbicle/platform';
import { ProefBevestigdPage, ProefStartenPage } from './pages/proef.tsx';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  can,
  demoDataAllowed,
  domainImpact,
  domainScanInfo,
  getScan,
  domainOverview,
  findDnsHost,
  getAssetDetail,
  getAssetOplossingen,
  getDashboard,
  getChecklist,
  leesActiesFilter,
  leesIndeling,
  bouwStartgids,
  getStartgidsKeuzes,
  loadScanAdressen,
  listDomains,
  resolveAccess,
} from '@qbicle/platform';
import { Layout, NietInPakketPage, euro } from './layout.tsx';
import { BasisAanmeldenPage, GratisCheckPage, GratisCheckResultaatPage } from './pages/gratischeck.tsx';
import { WP_PLUGIN_DOWNLOAD } from './pages/wpplugin.tsx';
import { wpPluginVersie, wpPluginZip } from './wpzip.ts';
import { isTestProvider, wpGekoppeldeWebsites, wpKoppeling, type WpKoppeling } from '@qbicle/platform';
import {
  getDeal,
  getDealBetaling,
  getDealRapport,
  getDealVragenlijst,
  getDealBewijs,
  downloadDealDocument,
  verbindDealM365,
  kluisKoppelModus,
  kluisM365State,
  kluisM365StateOk,
  kluisGoogleClientId,
  auditKluisAan,
  bewezenDealDomeinen,
  kluisDomeinRecord,
  getDealVoortgang,
  dealVoorBetaling,
  listAuditAccounts,
  listDealMembers,
  listDeals,
} from '@qbicle/platform';
import {
  AuditBetalingPage,
  AuditCheckMailPage,
  AuditDealPage,
  AuditDealsPage,
  AuditDeelnemersPage,
  AuditInloggenPage,
  AuditNdaPage,
  AuditNieuwPage,
  AuditStartPage,
  AuditTokenPage,
  AuditVragenlijstPage,
  AuditBewijsPage,
} from './pages/audit.tsx';
import { dealPdf } from './dealpdf.ts';
import { invoicePdf } from './pdf.ts';
import { FacturenPage, facturenCsv } from './pages/facturen.tsx';
import { AccountPage, UitnodigingPage } from './pages/account.tsx';
import { BewakingKaart, BewakingPage } from './pages/bewaking.tsx';
import { AssetPage, nagemaaktDomeinUitTitel, AssetsPage, DashboardPage, DekkingPage, DomeinBeherenPage, DomeinenBeheer, koppelingenSectie, systemenSectie, WaarStaatDomeinPage } from './pages/dashboard.tsx';
import type { NagemaaktBeoordeling } from '@qbicle/platform';
import { loadContact } from '@qbicle/platform';
import { OffertePage, OfferteVerstuurdPage } from './pages/offerte.tsx';
import type { NagemaaktDomein } from '@qbicle/scanner';
import { AanmeldenPage, CheckMailPage, InloggenPage, TestAccountPage, TokenPage } from './pages/aanmelden.tsx';
import { PrivacyPage, VoorwaardenPage } from './pages/juridisch.tsx';
import { BronnenPage } from './pages/bronnen.tsx';
import { AbonnementPage, OpzeggenPage, WijzigenPage } from './pages/abonnement-beheer.tsx';
import { AfrekenenPage } from './pages/afrekenen.tsx';
import {
  BetalingPage,
  FactuurPage,
  TestBetaalPage,
  WelkomPage,
} from './pages/abonnement.tsx';
import { ScanPage } from './pages/scan.tsx';
import { ActiesPage } from './pages/acties.tsx';
import { LogboekPage } from './pages/logboek.tsx';
import { KiesOrganisatiePage, OrganisatiesSamenvoegenPage, OrganisatieVerwijderenPage } from './pages/organisaties.tsx';
import { SysteemFormPage, SystemenPage } from './pages/systemen.tsx';
import { BedrijfskernPage } from './pages/bedrijfskern.tsx';
import { NieuweScanopdrachtPage, PoortscanPage, PoortscanUitPage, ScanadresBevestigdPage, ScanopdrachtPage } from './pages/poortscan.tsx';
import { poortscanAan } from '@qbicle/poortscan';
import { shodanAan } from '@qbicle/shodan';
import { ShodanPage, ShodanUitPage } from './pages/shodan.tsx';
import { shodanPdf } from './shodanpdf.ts';
import { shodanOverzicht, shodanRapport, shodanSuggesties } from '@qbicle/platform';
import { webPartnersVanKlant } from '@qbicle/platform';
import { leesAssetFilter } from '@qbicle/platform';
import { getBedrijfsprofiel, profielCompleet } from '@qbicle/platform';
import { aansluitingAan, bereikbaarheidAan, normaalIp, weergave } from '@qbicle/aansluiting';
import { AansluitingKaart, AansluitingPage, AansluitingUitPage } from './pages/aansluiting.tsx';
import { ItStappenplanPage, KoppelingDetailPage, KoppelingenPage } from './pages/koppelingen.tsx';
import { ApparatenPage } from './pages/apparaten.tsx';
import { connectorAan, listNetwerken } from '@qbicle/platform';
import { MeldingenPage } from './pages/meldingen.tsx';
import { DatalekAdresBevestigdPage, DatalekkenPage, DatalekkenUitPage, WeekmailAfmeldPage } from './pages/datalekken.tsx';
import { MailNamensJouPage, MailNamensJouUitPage } from './pages/mailnamensjou.tsx';
import { dmarcAan, getMailNamensJou } from '@qbicle/platform';
import { audit as auditLog, datalekcheckInPakket, getLosseAdressen, datalekGratisAan, recenteLekken, datalekAankondiging, datalekBewijs, getDatalekInstelling, datalekLancering, datalekZichtbaar, datalekBronFromEnv, getDatalekken, getStand, pakketgrens, weekmailAfmelden } from '@qbicle/platform';
import { StandPage } from './pages/stand.tsx';
import { BackupPage, BackupUitPage } from './pages/backup.tsx';
import { backupAan, backupAdres, getBackupOverzicht, magBackupAdresZien } from '@qbicle/platform';
import { standPdf } from './standpdf.ts';
import { a11yPdf } from './a11ypdf.ts';
import { ToegankelijkheidRapportPage } from './pages/toegankelijkheidrapport.tsx';
import { StatusPage } from './pages/status.tsx';
import { HelpArtikelPage, HelpContactPage, HelpPage } from './pages/help.tsx';
import { artikel as helpArtikel, zoekHelp } from '@qbicle/help';
import { registreerLeervraag } from '@qbicle/assistent';
import { loadUsageConfig, statusJson, systeemStatus, type SysteemStatus, type UsageConfig } from '@qbicle/ops';
import { getMeldingen, type KoppelingMeldingInput } from '@qbicle/platform';
import { KOPPELINGEN } from '@qbicle/koppelingen';
import QRCode from 'qrcode';
import { getCommissiefactuurBestand, getPartnerCommissie, getPartnerPortaal, openstaandeMfaSleutel, partnerportaalAan, partnerSessieNodig, portaalToegang } from '@qbicle/platform';
import { isUuid, getPartnerLogboek, isPartnerLogPeriode, isPartnerLogSoort, leesLogSortering, partnerLogboekCsv, partnerLogFilterQuery, type PartnerLogPeriode } from '@qbicle/platform';
import { getJeItPartners, getPartnerAccount, getTeDoen, isAboBetaalwijze, isAboSortering, isAboStatusFilter, isKlantFilter, isKlantSortering, listGeblokkeerd } from '@qbicle/platform';
import {
  AbonnementenPage,
  PartnerLogboekPage,
  CommissiePage,
  KlantToevoegenPage,
  PartnerAccountPage,
  PartnerGebruikersPage,
  PartnerMfaPage,
  PartnerOvereenkomstPage,
  PartnerPortaalPage,
  TeDoenPage,
} from './pages/partnerportaal.tsx';
import { JeItPartnerKaart } from './pages/it-partner.tsx';
import { CloudAssetsSectie, CloudKiezenPage, type CloudKoppelInfo } from './pages/cloud.tsx';
import { MeldingenKaart, MeldkanalenPage, OntvangerPage } from './pages/meldkanalen.tsx';

/**
 * De web-app voor klanten (Licht-stijl). Server-side gerenderde pagina's;
 * wijzigingen gaan altijd via de JSON-API onder /api/v1, die hier in hetzelfde
 * proces draait. Zo is er één plek voor rechten en validatie, en staan app en
 * API op hetzelfde adres (cookie en CSRF-controle werken zonder uitzonderingen).
 */

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

interface StaticFile {
  body: Uint8Array;
  type: string;
}

function loadStatic(): Map<string, StaticFile> {
  const files = new Map<string, StaticFile>();
  const add = (name: string, path: string, type: string) => files.set(name, { body: readFileSync(path), type });
  add('app.css', join(here, 'static/app.css'), 'text/css; charset=utf-8');
  add('qbicle.css', join(here, 'static/qbicle.css'), 'text/css; charset=utf-8');
  add('v08.css', join(here, 'static/v08.css'), 'text/css; charset=utf-8');
  add('app.js', join(here, 'static/app.js'), 'text/javascript; charset=utf-8');
  add('woordmerk.png', join(here, 'static/woordmerk.png'), 'image/png');
  add('icoon.png', join(here, 'static/icoon.png'), 'image/png');
  // Woordmerk voor mail: wit op Nacht, vast adres zonder parameters (geen tracking), zie mailsjabloon.ts.
  add('woordmerk-mail.png', join(here, 'static/woordmerk-mail.png'), 'image/png');
  add('inter.woff2', require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'), 'font/woff2');
  add('manrope.woff2', require.resolve('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'), 'font/woff2');
  return files;
}

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ');

/** Geen camera, microfoon, locatie, betaal-API e.d.: de klantomgeving heeft ze niet nodig. */
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()';

type Vars = { session: Session | undefined };

/** Toegang via een IT-partner met het partnerportaal aan, maar de sessie deed nog geen tweede stap. */
class PartnerMfaNodig extends Error {
  constructor(readonly partnerId: string) {
    super('Tweestapsverificatie nodig');
  }
}

export function createWeb(p: Platform, opts: ApiOptions): Hono<{ Variables: Vars }> {
  const api = createApi(p, opts);
  const app = new Hono<{ Variables: Vars }>();
  const cookieName = opts.secureCookies ? SESSION_COOKIE : 'qbicle_sessie';
  const files = loadStatic();
  // Vaste scanadressen voor Aan de slag (config/scanadressen.json); leeg = stap niet tonen.
  const scanAdressen = loadScanAdressen();

  // De API in hetzelfde proces.
  app.all('/api/*', (c) => api.fetch(c.req.raw, c.env));

  // De Qbicle-plug-in voor WordPress als zip (openbaar: ook de webbouwer moet hem kunnen downloaden).
  // Altijd gebouwd uit de bron in wordpress-plugin/qbicle, dus nooit een oude zip. De bestandsnaam draagt de versie.
  let wpZip: { data: Uint8Array; versie: string } | undefined;
  app.get(WP_PLUGIN_DOWNLOAD, (c) => {
    const map = join(here, '../../../wordpress-plugin/qbicle');
    wpZip ??= { data: wpPluginZip(map), versie: wpPluginVersie(map) };
    return c.body(wpZip.data as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="qbicle-wordpress-${wpZip.versie}.zip"`,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
  });

  app.get('/static/:name', (c) => {
    const f = files.get(c.req.param('name'));
    if (!f) return c.notFound();
    return c.body(f.body as Uint8Array<ArrayBuffer>, 200, {
      'content-type': f.type,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
  });

  app.use('*', async (c, next) => {
    c.set('session', await authenticate(p, getCookie(c, cookieName)));
    await next();
    c.header('Content-Security-Policy', CSP);
    c.header('X-Content-Type-Options', 'nosniff');
    if (!c.res.headers.has('referrer-policy')) c.header('Referrer-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    c.header('Permissions-Policy', PERMISSIONS_POLICY);
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    // Alleen via https: de browser onthoudt een jaar lang dat Qbicle nooit via http mag.
    if (opts.secureCookies) c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (!c.res.headers.has('cache-control')) c.header('Cache-Control', 'no-store');
  });

  // Qbicle Audit op een eigen subdomein (QBICLE_AUDIT_ORIGIN, bijv. https://audit.qbicle.nl):
  // daar alleen de Audit-ingang; op het gewone adres verwijst /audit door naar het subdomein.
  // Zo zien gewone klanten Audit nergens, en heeft Audit eigen inlogsessies.
  const auditHost = p.config.auditOrigin ? new URL(p.config.auditOrigin).host : null;
  if (auditHost) {
    app.use('*', async (c, next) => {
      const host = c.req.header('host');
      const pad = new URL(c.req.url).pathname;
      const gedeeld = pad.startsWith('/static/') || pad.startsWith('/betalen/test/') || pad.startsWith('/betaling/');
      if (host === auditHost) {
        if (!gedeeld && !pad.startsWith('/audit')) return c.redirect('/audit');
      } else if (pad === '/audit' || pad.startsWith('/audit/')) {
        return c.redirect(`${p.config.auditOrigin}${pad}`);
      } else {
        // De betaalprovider stuurt terug naar het gewone adres; een betaling van een Audit-deal
        // hoort op het subdomein (daar staat de sessie van de dealmaker).
        const m = pad.match(/^\/(?:betaling|betalen\/test)\/([0-9a-f-]{36})$/);
        if (m && (await one(p.pool, 'SELECT 1 FROM payment WHERE id = $1 AND audit_order_id IS NOT NULL', [m[1]]))) {
          return c.redirect(`${p.config.auditOrigin}${pad}`);
        }
      }
      await next();
    });
  }

  app.onError((err, c) => {
    if (err instanceof PartnerMfaNodig) {
      const terug = new URL(c.req.url).pathname;
      return c.redirect(`/p/${err.partnerId}/beveiliging?terug=${encodeURIComponent(terug)}`);
    }
    if (err instanceof PlatformError && (err.code === 'niet_gevonden' || err.code === 'geen_toegang')) {
      return c.html(<NietGevonden user={c.get('session')?.user} />, 404);
    }
    console.error(err);
    return c.html(
      <Layout title="Er ging iets mis">
        <section class="card narrow">
          <h1>Er ging iets mis</h1>
          <p>Probeer het over een paar minuten opnieuw.</p>
        </section>
      </Layout>,
      500,
    );
  });
  app.notFound((c) => c.html(<NietGevonden user={c.get('session')?.user} />, 404));

  const needUser = (c: Context<{ Variables: Vars }>) => c.get('session');
  const accounts = () => ({ microsoft: aanmeldStand(p, 'microsoft'), google: aanmeldStand(p, 'google') });

  // Openbaar ----------------------------------------------------------------------
  app.get('/', (c) => c.redirect(c.get('session') ? '/overzicht' : '/aanmelden'));

  // Gratis check zonder account (de API doet het werk, met limieten).
  app.get('/check', (c) => c.html(<GratisCheckPage user={c.get('session')?.user} domein={c.req.query('domein')?.slice(0, 253)} />));
  // Dezelfde gratis check, met de vraag over mail voorop (voor wie via "mailcheck" binnenkomt).
  app.get('/mailcheck', (c) => c.html(<GratisCheckPage user={c.get('session')?.user} domein={c.req.query('domein')?.slice(0, 253)} mail />));
  app.get('/check/:token', async (c) => {
    const token = c.req.param('token');
    try {
      const s = await getGratisCheck(p, token);
      return c.html(<GratisCheckResultaatPage user={c.get('session')?.user} s={s} token={token} basis={basisPakket(p.catalog)} />);
    } catch (err) {
      if (err instanceof PlatformError && (err.code === 'niet_gevonden' || err.code === 'verlopen')) return c.redirect('/check', 302);
      throw err;
    }
  });

  app.get('/aanmelden', async (c) => {
    const q = c.req.query();
    if (q.pakket === BASIS_PAKKET) {
      const check = q.check ? await getGratisCheck(p, q.check).catch(() => undefined) : undefined;
      return c.html(
        <BasisAanmeldenPage
          user={c.get('session')?.user}
          basis={basisPakket(p.catalog)}
          check={check && !check.bewaard ? { token: q.check!, domein: check.domein, urgentie: check.urgentie } : undefined}
          accounts={accounts()}
          melding={q.fout ?? q.melding}
        />,
      );
    }
    const product = q.product === 'corporate' ? 'corporate' : 'mkb';
    return c.html(
      <AanmeldenPage
        orgs={c.get('session') ? await listOrganizationChoices(p, c.get('session')!.user.id) : undefined}
        catalog={p.catalog}
        contact={loadContact()}
        product={product}
        plan={q.pakket}
        interval={q.interval === 'maand' ? 'maand' : 'jaar'}
        user={c.get('session')?.user}
        accounts={accounts()}
        melding={q.fout ?? q.melding}
      />,
    );
  });
  // Offerte op maat voor groepen en holdings (formulier + belknop; platform/offerte.ts).
  app.get('/offerte', (c) => {
    const pakket = c.req.query('pakket');
    const bron = pakket && /^[a-z0-9-]{1,30}$/.test(pakket) ? `pakketten-${pakket}` : 'pakketten';
    return c.html(<OffertePage contact={loadContact()} user={c.get('session')?.user} bron={bron.slice(0, 40)} geopend={Date.now()} />);
  });
  app.get('/offerte/verstuurd', (c) => c.html(<OfferteVerstuurdPage contact={loadContact()} user={c.get('session')?.user} />));
  // Lokale testpagina die doet alsof je bij Microsoft/Google inlogt. Bestaat alleen in testmodus.
  app.get('/aanmelden/test/:provider', (c) => {
    const provider = c.req.param('provider');
    if (!isOidcProvider(provider) || aanmeldStand(p, provider) !== 'test') return c.notFound();
    return c.html(<TestAccountPage provider={provider} state={c.req.query('state') ?? ''} modus={c.req.query('modus') ?? 'inloggen'} />);
  });
  app.get('/privacy', (c) => c.html(<PrivacyPage supplier={p.config.supplier} user={c.get('session')?.user} />));
  app.get('/bronnen', (c) => c.html(<BronnenPage user={c.get('session')?.user} shodan={shodanAan()} />));
  app.get('/voorwaarden', (c) => c.html(<VoorwaardenPage supplier={p.config.supplier} user={c.get('session')?.user} />));
  app.get('/aanmelden/check-je-mail', (c) => c.html(<CheckMailPage testMail={p.mailMode === 'console'} />));
  app.get('/inloggen', (c) => c.html(<InloggenPage accounts={accounts()} melding={c.req.query('fout') ?? c.req.query('melding')} />));
  app.get('/inloggen/check-je-mail', (c) => c.html(<CheckMailPage testMail={p.mailMode === 'console'} />));
  app.get('/uitnodiging', (c) => c.html(<UitnodigingPage user={c.get('session')?.user} />));
  app.get('/domein-bevestigen', (c) =>
    c.html(<TokenPage title="Domein bevestigen" api="/api/v1/domeinverificatie/bevestigen" next="/overzicht" />),
  );
  app.get('/datalek-adres-bevestigen', (c) =>
    c.html(<TokenPage title="Adres bevestigen voor de datalekcheck" api="/api/v1/datalek-adres/bevestigen" next="/datalek-adres-bevestigd" />),
  );
  app.get('/datalek-adres-bevestigd', (c) => c.html(<DatalekAdresBevestigdPage />));
  app.get('/inloggen/bevestigen', (c) => c.html(<TokenPage title="Inloggen" api="/api/v1/auth/inloggen" next="/overzicht" />));

  // Ingelogd ------------------------------------------------------------------------
  app.get('/overzicht', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    const orgs = await listOrganizationChoices(p, s.user.id);
    const verwijderd = c.req.query('verwijderd')?.slice(0, 120);
    const portalen = orgs.filter((o) => o.via === 'lid' && (o.kind === 'it-partner' || o.kind === 'adviseur') && partnerportaalAan(o.id));
    if (orgs.length === 1 && !verwijderd && !portalen.length) return c.redirect(`/o/${orgs[0]!.id}/overzicht`);
    return c.html(
      <KiesOrganisatiePage
        user={s.user}
        orgs={orgs}
        verwijderd={verwijderd}
        portalen={portalen.map((o) => ({ id: o.id, name: o.name }))}
        samenvoegen={samenvoegenAan(s.user.id)}
      />,
    );
  });

  // Twee organisaties met dezelfde naam samenvoegen (vlag QBICLE_ORG_SAMENVOEGEN).
  app.get('/organisaties/samenvoegen', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    if (!samenvoegenAan(s.user.id)) return c.redirect('/overzicht');
    const info = await organizationMergeInfo(p, s.user.id, c.req.query('van') ?? '', c.req.query('naar') ?? '');
    return c.html(<OrganisatiesSamenvoegenPage user={s.user} info={info} />);
  });

  // Partnerportaal (vlag QBICLE_PARTNERPORTAAL) ------------------------------------------
  /** Alleen een pad binnen de app als terugadres (geen open redirect). */
  const veiligTerug = (x: string | undefined, standaard: string) => (x && /^\/[a-zA-Z0-9/_-]*$/.test(x) && !x.startsWith('//') ? x : standaard);

  /**
   * Gemeenschappelijk voor elke portaalpagina: ingelogd, lid van de partner, sterke sessie.
   * Geeft een redirect terug als dat nog niet zo is.
   */
  const portaalPagina = async (c: Context<{ Variables: Vars }>, pad: string) => {
    const s = needUser(c);
    if (!s) return { redirect: c.redirect('/inloggen') } as const;
    const t = await portaalToegang(p, s, c.req.param('partner') ?? '');
    if (!t.mfa.sessieSterk) {
      const terug = `/p/${t.partner.id}${pad}`;
      return { redirect: c.redirect(`/p/${t.partner.id}/beveiliging${pad ? `?terug=${encodeURIComponent(terug)}` : ''}`) } as const;
    }
    return { s, t } as const;
  };

  app.get('/p/:partner', async (c) => {
    const r = await portaalPagina(c, '');
    if ('redirect' in r) return r.redirect;
    const pp = await getPartnerPortaal(p, r.s, r.t.partner.id);
    const q = c.req.query();
    const zoek = {
      zoek: (q.zoek ?? '').slice(0, 120),
      filter: isKlantFilter(q.filter) ? q.filter : 'alle',
      soort: /^[a-z0-9-]{1,40}$/.test(q.soort ?? '') ? q.soort! : 'alle',
      sortering: isKlantSortering(q.sortering) ? q.sortering : 'urgentie',
    } as const;
    return c.html(<PartnerPortaalPage user={r.s.user} pp={pp} zoek={zoek} />);
  });

  app.get('/p/:partner/te-doen', async (c) => {
    const r = await portaalPagina(c, '/te-doen');
    if ('redirect' in r) return r.redirect;
    return c.html(<TeDoenPage user={r.s.user} td={await getTeDoen(p, r.s, r.t.partner.id)} />);
  });

  app.get('/p/:partner/abonnementen', async (c) => {
    const r = await portaalPagina(c, '/abonnementen');
    if ('redirect' in r) return r.redirect;
    const q = c.req.query();
    const zoek = {
      zoek: (q.zoek ?? '').slice(0, 120),
      pakket: /^[a-z0-9-]{1,40}$/.test(q.pakket ?? '') ? q.pakket! : 'alle',
      status: isAboStatusFilter(q.status) ? q.status : 'alle',
      betaalwijze: isAboBetaalwijze(q.betaalwijze) ? q.betaalwijze : 'alle',
      sortering: isAboSortering(q.sortering) ? q.sortering : 'naam',
    } as const;
    return c.html(<AbonnementenPage user={r.s.user} pp={await getPartnerPortaal(p, r.s, r.t.partner.id)} zoek={zoek} />);
  });

  // Logboek van het partnerteam: alle rollen, met dezelfde filters voor scherm en csv.
  const logFilter = (q: Record<string, string>) => ({
    zoek: (q.zoek ?? '').slice(0, 120),
    klant: isUuid(q.klant ?? '') ? q.klant : 'alle',
    wie: (q.wie ?? '').length > 0 && (q.wie ?? '').length <= 254 ? q.wie : 'alle',
    soort: isPartnerLogSoort(q.soort) ? q.soort : ('alle' as const),
    periode: isPartnerLogPeriode(q.periode) ? (Number(q.periode) as PartnerLogPeriode) : 365,
    sortering: leesLogSortering(q),
  });
  app.get('/p/:partner/logboek', async (c) => {
    const r = await portaalPagina(c, '/logboek');
    if ('redirect' in r) return r.redirect;
    const f = logFilter(c.req.query());
    const qs = partnerLogFilterQuery(f);
    const pagina = Number(c.req.query('pagina')) || 1;
    return c.html(<PartnerLogboekPage user={r.s.user} l={await getPartnerLogboek(p, r.s, r.t.partner.id, f)} f={f} query={qs} pagina={pagina} />);
  });
  app.get('/p/:partner/logboek.csv', async (c) => {
    const r = await portaalPagina(c, '/logboek');
    if ('redirect' in r) return r.redirect;
    const l = await getPartnerLogboek(p, r.s, r.t.partner.id, logFilter(c.req.query()));
    const dag = new Date().toISOString().slice(0, 10);
    return c.body(partnerLogboekCsv(l), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="qbicle-partnerlogboek-${dag}.csv"`,
      'cache-control': 'no-store',
    });
  });

  // Commissie en Account: alleen de eigenaar van de partner (een IT-beheerder doet techniek, geen geld).
  app.get('/p/:partner/commissie', async (c) => {
    const r = await portaalPagina(c, '/commissie');
    if ('redirect' in r) return r.redirect;
    if (r.t.rol !== 'eigenaar') return c.redirect(`/p/${r.t.partner.id}`);
    return c.html(<CommissiePage user={r.s.user} c={await getPartnerCommissie(p, r.s, r.t.partner.id)} />);
  });

  for (const [pad, Pagina] of [
    ['/account', PartnerAccountPage],
    ['/account/gebruikers', PartnerGebruikersPage],
    ['/account/overeenkomst', PartnerOvereenkomstPage],
  ] as const) {
    app.get(`/p/:partner${pad}`, async (c) => {
      const r = await portaalPagina(c, pad);
      if ('redirect' in r) return r.redirect;
      if (r.t.rol !== 'eigenaar') return c.redirect(`/p/${r.t.partner.id}`);
      return c.html(<Pagina user={r.s.user} a={await getPartnerAccount(p, r.s, r.t.partner.id)} q={c.req.query()} />);
    });
  }

  app.get('/p/:partner/commissie/facturen/:file', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    const id = c.req.param('file').replace(/\.pdf$/, '');
    const f = await getCommissiefactuurBestand(p, s, c.req.param('partner'), id);
    return c.body(new Uint8Array(f.bestand) as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${f.bestandsnaam.replace(/["\\]/g, '_')}"`,
      'x-content-type-options': 'nosniff',
    });
  });

  app.get('/p/:partner/klant-toevoegen', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    const t = await portaalToegang(p, s, c.req.param('partner'));
    if (!t.mfa.sessieSterk) return c.redirect(`/p/${t.partner.id}/beveiliging?terug=${encodeURIComponent(`/p/${t.partner.id}/klant-toevoegen`)}`);
    if (t.rol === 'lezer') return c.redirect(`/p/${t.partner.id}`);
    const gratisBasis = { gebruikt: await telGratisBasisklanten(p.pool, t.partner.id), max: basisPakket(p.catalog).maxPerPartner };
    return c.html(<KlantToevoegenPage user={s.user} partner={{ ...t.partner, rol: t.rol }} catalog={p.catalog} gratisBasis={gratisBasis} />);
  });

  app.get('/p/:partner/beveiliging', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    const t = await portaalToegang(p, s, c.req.param('partner'));
    const terug = veiligTerug(c.req.query('terug'), `/p/${t.partner.id}`);
    if (t.mfa.sessieSterk) return c.redirect(terug);
    const open = t.mfa.ingesteld ? null : await openstaandeMfaSleutel(p, s);
    const instellen = open
      ? { sleutel: open.sleutel, qrSvg: await QRCode.toString(open.uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0B2A3B', light: '#FFFFFF' } }) }
      : null;
    return c.html(<PartnerMfaPage user={s.user} partner={{ ...t.partner, rol: t.rol }} ingesteld={t.mfa.ingesteld} instellen={instellen} terug={terug} />);
  });

  const withOrg = async (c: Context<{ Variables: Vars }>, arg: string | { telAlsGebruik?: boolean; orgId?: string } = {}) => {
    const opts = typeof arg === 'string' ? { orgId: arg } : arg;
    const s = needUser(c);
    if (!s) return undefined;
    const org = await getOrganization(p, s.user.id, opts.orgId ?? c.req.param('org') ?? '');
    // Een Audit-account (koperbedrijf) hoort niet in de gewone klantomgeving.
    if (org.kind === 'audit') throw new PlatformError('niet_gevonden', 'Deze organisatie bestaat niet.');
    if (org.access.via === 'partner') {
      const partnerId = await partnerSessieNodig(p, s, org.id);
      if (partnerId) throw new PartnerMfaNodig(partnerId);
    }
    // Voor "Kies een organisatie": de laatst geopende staat bovenaan. De verwijderpagina telt
    // niet mee, anders lijkt een lege organisatie ineens de actieve.
    if (opts.telAlsGebruik !== false) await markOrganizationUsed(p, s.user.id, org.id).catch(() => undefined);
    const systemen = await nis2VoorMenu(p, org.id).then((n) => n.systemenInMenu, () => false);
    return { s, org: { id: org.id, name: org.name, systemen }, user: s.user, access: org.access };
  };

  app.get('/o/:org/overzicht', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const [d, b, access] = await Promise.all([
      getDashboard(p, ctx.s.user.id, ctx.org.id, undefined, { metDmarcKaart: true }),
      getBilling(p, ctx.s.user.id, ctx.org.id).catch(() => null),
      resolveAccess(p.pool, ctx.s.user.id, ctx.org.id),
    ]);
    const demo = demoDataAllowed() && Boolean(access && can(access, 'org:wijzigen'));
    const standen = await zichtbareStanden(ctx.org.id, koppelingen.lijst(ctx.org.id));
    const gekoppeld = standen.filter((k) => k.status === 'actief' || k.status === 'let_op').map((k) => k.id);
    const extra = [
      koppelingenSectie(standen, await huidigPakket(ctx.org.id), `/o/${ctx.org.id}`, await pakketgrens(p, ctx.org.id, 'koppelingen')),
      systemenSectie(await listSystemen(p, ctx.s.user.id, ctx.org.id), `/o/${ctx.org.id}`),
    ];
    const checklist = await getChecklist(p, ctx.s.user.id, ctx.org.id, d.actions);
    const bewaking = await getBewaking(p, ctx.s.user.id, ctx.org.id, { koppelingen: gekoppeld });
    const it = await getJeItPartners(p, ctx.s.user.id, ctx.org.id).catch(() => null);
    const itPartner = it?.partners.length
      ? { kaart: <JeItPartnerKaart it={it} orgId={ctx.org.id} />, bovenaan: it.magBevestigen && it.partners.some((x) => !x.bevestigdOp) }
      : undefined;
    const magWijzigen = Boolean(access && can(access, 'org:wijzigen'));
    // Websites waarop de scan zelf gehoste WordPress zag: dan meteen de stap "Verbind WordPress".
    const wpSites = d.assets.filter((a) => a.type === 'website' && a.platform?.status === 'herkend' && a.platform.naam === 'WordPress');
    const [leden, uitnodigingen, contacten, keuzes, wpGekoppeld, wpGrens, profiel, kern, nis2] = await Promise.all([
      listMembers(p, ctx.s.user.id, ctx.org.id).catch(() => []),
      magWijzigen ? listInvitations(p, ctx.s.user.id, ctx.org.id).catch(() => []) : Promise.resolve([]),
      listContacts(p, ctx.s.user.id, ctx.org.id).catch(() => []),
      getStartgidsKeuzes(p, ctx.s.user.id, ctx.org.id),
      wpSites.length ? wpGekoppeldeWebsites(p, ctx.s.user.id, ctx.org.id) : Promise.resolve(new Set<string>()),
      wpSites.length ? pakketgrens(p, ctx.org.id, 'wordpress') : Promise.resolve(null),
      getBedrijfsprofiel(p, ctx.s.user.id, ctx.org.id),
      getBedrijfskern(p, ctx.s.user.id, ctx.org.id),
      getNis2(p, ctx.s.user.id, ctx.org.id),
    ]);
    const gids = bouwStartgids({
      base: `/o/${ctx.org.id}`,
      d,
      gekoppeld,
      actiesGedaan: checklist.summary.done,
      leden: leden.length,
      uitnodigingen: uitnodigingen.length,
      lekContact: contacten.some((x) => x.kind === 'security'),
      bedrijfsprofiel: profielCompleet(profiel),
      nis2: { vragen: nis2.checkVragen, gekozen: nis2.keuze !== null, zin: nis2.indicatie.zin },
      handmatig: keuzes,
      scanAdressen,
      wordpress: wpGrens ? [] : wpSites.map((a) => ({ assetId: a.id, site: a.label, gekoppeld: wpGekoppeld.has(a.id) })),
      ...(kern.aan ? { bedrijfskern: { voorstel: kern.kandidaten.filter((k) => k.voorstel).map((k) => k.titel), bevestigd: kern.bevestigd } } : {}),
    });
    return c.html(
      <DashboardPage
        gids={gids.verbergen ? undefined : gids}
        magWijzigen={magWijzigen}
        user={ctx.user}
        org={ctx.org}
        d={d}
        b={b}
        demo={demo}
        extra={extra}
        gekoppeld={gekoppeld}
        checklist={checklist}
        bewaking={<BewakingKaart b={bewaking} base={`/o/${ctx.org.id}`} />}
        bewakingData={bewaking}
        itPartner={itPartner}
        alBekend={c.req.query('al-bekend') !== undefined}
      />,
    );
  });

  app.get('/o/:org/bewaking', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const gekoppeld = koppelingen.lijst(ctx.org.id).filter((k) => k.status === 'actief' || k.status === 'let_op').map((k) => k.id);
    const b = await getBewaking(p, ctx.s.user.id, ctx.org.id, { koppelingen: gekoppeld });
    const kanalen = await listMeldkanalen(p, ctx.s.user.id, ctx.org.id);
    return c.html(<BewakingPage user={ctx.user} org={ctx.org} b={b} kanalen={kanalen} />);
  });

  app.get('/o/:org/acties', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    return c.html(
      <ActiesPage
        user={ctx.user}
        org={ctx.org}
        c={await getChecklist(p, ctx.s.user.id, ctx.org.id, undefined, { metDmarcKaart: true })}
        indeling={leesIndeling(c.req.query('indeling'))}
        filter={leesActiesFilter({ onderdeel: c.req.query('onderdeel'), urgentie: c.req.query('urgentie'), wie: c.req.query('wie') })}
      />,
    );
  });

  const logboekQuery = (c: { req: { query: (k: string) => string | undefined } }) => ({
    soort: c.req.query('soort'),
    zoek: c.req.query('zoek'),
    wie: c.req.query('wie'),
    periode: c.req.query('periode'),
    volgorde: c.req.query('volgorde'),
  });

  app.get('/o/:org/logboek', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const aantal = Number(c.req.query('aantal') ?? '') || undefined;
    const l = await getLogboek(p, ctx.s.user.id, ctx.org.id, { ...logboekQuery(c), aantal });
    return c.html(<LogboekPage user={ctx.user} org={ctx.org} l={l} />);
  });

  app.get('/o/:org/logboek/export.csv', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    // Dezelfde filters als op de pagina: wat je ziet, is wat je exporteert.
    const l = await getLogboek(p, ctx.s.user.id, ctx.org.id, { ...logboekQuery(c), alles: true });
    return c.body(logboekCsv(l), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="qbicle-logboek${l.soort ? '-' + l.soort : ''}.csv"`,
    });
  });

  app.get('/o/:org/bewaking', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const gekoppeld = koppelingen.lijst(ctx.org.id).filter((k) => k.status === 'actief' || k.status === 'let_op').map((k) => k.id);
    const b = await getBewaking(p, ctx.s.user.id, ctx.org.id, { koppelingen: gekoppeld });
    const kanalen = await listMeldkanalen(p, ctx.s.user.id, ctx.org.id);
    return c.html(<BewakingPage user={ctx.user} org={ctx.org} b={b} kanalen={kanalen} />);
  });

  /** Alles wat Assets › Domeinen nodig heeft voor het domeinbeheer (was de losse pagina Domeinen). */
  async function domeinBeheer(c: Context, ctx: NonNullable<Awaited<ReturnType<typeof withOrg>>>) {
    const [domains, scans] = await Promise.all([listDomains(p, ctx.s.user.id, ctx.org.id), domainScanInfo(p, ctx.s.user.id, ctx.org.id)]);
    const overview = await domainOverview(p, ctx.s.user.id, ctx.org.id, domains);
    const q = c.req.query();
    const added = q.toegevoegd !== undefined ? { aantal: Number(q.toegevoegd) || 0, bestaatAl: Number(q.bestaat) || 0, ongeldig: (q.ongeldig ?? '').slice(0, 300) } : undefined;
    // Domeinen die niet zijn toegevoegd omdat ze al ergens anders staan: per domein waar, en wat je kunt doen.
    const namen = (v: string | undefined) => [...new Set((v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9.-]{3,253}$/.test(x)))].slice(0, 20);
    const elders = await Promise.all(
      namen(q.elders).map(async (domein) => ({ domein, waar: await vindDomeinBijGebruiker(p.pool, domein, ctx.org.id, ctx.s.user.id) })),
    );
    return {
      user: ctx.user,
      org: ctx.org,
      domains,
      magBeheren: can(ctx.access, 'domeinen:beheren'),
      magScannen: can(ctx.access, 'scans:starten'),
      scans,
      sent: q.mail === 'verstuurd',
      testMail: p.mailMode === 'console',
      verwijderd: q.verwijderd?.slice(0, 300),
      overview,
      added,
      elders,
      bevestigdElders: namen(q.bevestigd),
      verplaatst: q.verplaatst?.slice(0, 300),
    };
  }

  app.get('/o/:org/assets', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const d = await getDashboard(p, ctx.s.user.id, ctx.org.id);
    const gekoppeld = koppelingen
      .lijst(ctx.org.id)
      .filter((k) => k.status === 'actief' || k.status === 'let_op')
      .map((k) => k.id);
    // Gedeeld lijstpatroon: ?onderdeel= (oud: ?soort=), ?status=, ?zoek=, ?sortering=, ?indeling=.
    const filter = leesAssetFilter(c.req.query());
    const soort = filter.onderdeel;
    const magDomeinToevoegen = can(ctx.access, 'domeinen:beheren');
    // Assets › Domeinen is de plek voor domeinbeheer: toevoegen, bevestigen, scannen en suggesties.
    const domeinen = soort === 'domeinen' ? await domeinBeheer(c, ctx) : undefined;
    let mail;
    if (soort === 'mail') {
      const gw = koppelingen.get(ctx.org.id, 'google-workspace');
      mail = {
        nagemaakt: await nagemaakteDomeinen(p, ctx.s.user.id, ctx.org.id),
        oordelen: await nagemaaktBeoordelingen(p, ctx.s.user.id, ctx.org.id),
        google: { gekoppeld: gw.status === 'actief' || gw.status === 'let_op', regels: gw.mailbescherming },
      };
    }
    return c.html(
      <AssetsPage
        user={ctx.user}
        org={ctx.org}
        d={d}
        filter={filter}
        gekoppeld={gekoppeld}
        mail={mail}
        magDomeinToevoegen={magDomeinToevoegen}
        domeinMeldingen={domeinen ? <DomeinenBeheer {...domeinen} deel="meldingen" /> : undefined}
        domeinBeheer={domeinen ? <DomeinenBeheer {...domeinen} deel="beheer" /> : undefined}
      >
        {soort ? null : <CloudAssetsSectie orgId={ctx.org.id} standen={koppelingen.lijst(ctx.org.id)} />}
      </AssetsPage>,
    );
  });

  app.get('/o/:org/dekking', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const d = await getDashboard(p, ctx.s.user.id, ctx.org.id);
    const gekoppeld = koppelingen
      .lijst(ctx.org.id)
      .filter((k) => k.status === 'actief' || k.status === 'let_op')
      .map((k) => k.id);
    return c.html(<DekkingPage user={ctx.user} org={ctx.org} d={d} gekoppeld={gekoppeld} />);
  });

  app.get('/o/:org/assets/:asset', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const [a, opl] = await Promise.all([
      getAssetDetail(p, ctx.s.user.id, ctx.org.id, c.req.param('asset')),
      getAssetOplossingen(p, ctx.s.user.id, ctx.org.id, c.req.param('asset'), { metDmarcKaart: true }),
    ]);
    if (!can(ctx.access, 'scans:starten')) for (const o of opl.perBevinding.values()) o.kanHercontrole = false;
    // Nagemaakte domeinen: de keuze "van ons / niet van ons" staat ook bij de bevinding zelf.
    let nagemaakt: Map<string, { x: NagemaaktDomein; oordeel?: NagemaaktBeoordeling }> | undefined;
    if (a.open.some((f) => nagemaaktDomeinUitTitel(f.title))) {
      const [lijst, oordelen] = await Promise.all([nagemaakteDomeinen(p, ctx.s.user.id, ctx.org.id), nagemaaktBeoordelingen(p, ctx.s.user.id, ctx.org.id)]);
      nagemaakt = new Map();
      for (const o of lijst) if (o.assetId === a.asset.id) for (const x of o.nagemaakt) nagemaakt.set(x.domein, { x, oordeel: oordelen.get(x.domein) });
    }
    // Qbicle-plug-in voor WordPress (bèta): alleen bij websites op WordPress, of als er al een koppeling is.
    let wp: { k: WpKoppeling; magBeheren: boolean; grens: Awaited<ReturnType<typeof pakketgrens>> } | undefined;
    if (a.asset.type === 'website') {
      const k = await wpKoppeling(p, ctx.s.user.id, ctx.org.id, a.asset.id);
      const opWordPress = Boolean(a.wordpress) || Boolean(a.webProfiel?.onderdelen.some((o) => o.key === 'wordpress'));
      if (opWordPress || k.status !== 'geen') wp = { k, magBeheren: can(ctx.access, 'domeinen:beheren'), grens: await pakketgrens(p, ctx.org.id, 'wordpress') };
    }
    // Partners die helpen met websites of vindbaarheid: alleen nodig als er iets na te kijken is.
    const webPartners = a.vindbaarheid?.punten.some((x) => x.stand === 'aandacht') ? await webPartnersVanKlant(p.pool, ctx.org.id) : undefined;
    return c.html(<AssetPage user={ctx.user} org={ctx.org} a={a} opl={opl} uitleg={c.req.query('uitleg')} tab={c.req.query('tab') ?? (c.req.query('pg') ? 'persoonsgegevens' : undefined)} nagemaakt={nagemaakt} wp={wp} webPartners={webPartners} />);
  });

  // Toegankelijkheidsrapport van één website: webpagina en pdf (zelfde inhoud).
  app.get('/o/:org/assets/:asset/toegankelijkheid', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const a = await getAssetDetail(p, ctx.s.user.id, ctx.org.id, c.req.param('asset'));
    const terug = `/o/${ctx.org.id}/assets/${a.asset.id}?tab=toegankelijkheid`;
    if (!a.toegankelijkheid) return c.redirect(terug);
    return c.html(
      <ToegankelijkheidRapportPage user={ctx.user} org={ctx.org} site={a.asset.label} terug={terug} pdf={`/o/${ctx.org.id}/assets/${a.asset.id}/toegankelijkheid.pdf`} r={a.toegankelijkheid} />,
    );
  });
  app.get('/o/:org/assets/:asset/toegankelijkheid.pdf', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const a = await getAssetDetail(p, ctx.s.user.id, ctx.org.id, c.req.param('asset'));
    if (!a.toegankelijkheid) return c.redirect(`/o/${ctx.org.id}/assets/${a.asset.id}?tab=toegankelijkheid`);
    const naam = a.asset.label.replace(/^https?:\/\//, '').replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-|-$/g, '') || 'website';
    const dag = new Date(a.toegankelijkheid.gezienOp).toISOString().slice(0, 10);
    return c.body(a11yPdf(a.asset.label, a.toegankelijkheid) as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="Qbicle-toegankelijkheid-${naam}-${dag}.pdf"`,
      'cache-control': 'private, no-store',
    });
  });

  // Domeinen staan onder Assets (Erik 2-12-2026). Oude links, bladwijzers en mails blijven werken:
  // alles gaat door naar Assets › Domeinen, met de meldingen (?toegevoegd=, ?mail=, ...) erbij.
  app.get('/o/:org/domeinen', (c) => {
    const q = new URL(c.req.url).searchParams;
    q.delete('onderdeel');
    const rest = q.toString();
    return c.redirect(`/o/${encodeURIComponent(c.req.param('org'))}/assets?onderdeel=domeinen${rest ? `&${rest}` : ''}`, 301);
  });

  app.get('/o/:org/domeinen/:dom/beheren', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const access = await resolveAccess(p.pool, ctx.s.user.id, ctx.org.id);
    if (!access || !can(access, 'domeinen:beheren')) return c.redirect(`/o/${ctx.org.id}/assets?onderdeel=domeinen`);
    const [impact, domains] = await Promise.all([domainImpact(p, ctx.s.user.id, ctx.org.id, c.req.param('dom')), listDomains(p, ctx.s.user.id, ctx.org.id)]);
    const overview = await domainOverview(p, ctx.s.user.id, ctx.org.id, domains);
    return c.html(<DomeinBeherenPage user={ctx.user} org={ctx.org} impact={impact} overview={overview} />);
  });

  app.get('/o/:org/domeinen/:dom/waar', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const r = await findDnsHost(p, ctx.s.user.id, ctx.org.id, c.req.param('dom'));
    return c.html(<WaarStaatDomeinPage user={ctx.user} org={ctx.org} domainId={c.req.param('dom')} r={r} />);
  });

  app.get('/o/:org/scans/:scan', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const [s, access] = await Promise.all([getScan(p, ctx.s.user.id, ctx.org.id, c.req.param('scan')), resolveAccess(p.pool, ctx.s.user.id, ctx.org.id)]);
    return c.html(<ScanPage user={ctx.user} org={ctx.org} s={s} magScannen={Boolean(access && can(access, 'scans:starten'))} />);
  });

  app.get('/o/:org/account', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const uid = ctx.s.user.id;
    const magFacturen = can(ctx.access, 'abonnement:lezen');
    const [details, contacts, members, invitations, b, geblokkeerd, profiel] = await Promise.all([
      magFacturen ? getBillingDetails(p, uid, ctx.org.id) : null,
      listContacts(p, uid, ctx.org.id),
      listMembers(p, uid, ctx.org.id),
      can(ctx.access, 'leden:uitnodigen') ? listInvitations(p, uid, ctx.org.id) : null,
      magFacturen ? getBilling(p, uid, ctx.org.id) : null,
      can(ctx.access, 'leden:beheren') && ctx.access.via === 'lid' ? listGeblokkeerd(p, uid, ctx.org.id) : null,
      getBedrijfsprofiel(p, uid, ctx.org.id),
    ]);
    // Alleen een lege organisatie kan de eigenaar zelf verwijderen; anders tonen we de knop niet.
    const magVerwijderen =
      ctx.access.role === 'eigenaar' && ctx.access.via === 'lid' ? (await organizationDeleteInfo(p, uid, ctx.org.id)).blokkades.length === 0 : false;
    const pakket = b?.toegang !== 'geen_abonnement' ? b?.abonnement?.pakket : null;
    return c.html(
      <AccountPage
        user={{ email: ctx.user.email, id: uid }}
        org={ctx.org}
        a={{
          access: ctx.access,
          details,
          contacts,
          members,
          invitations,
          geblokkeerd,
          maxGebruikers: pakket ? pakket.limieten.gebruikers : null,
          pakketNaam: pakket ? pakket.naam : null,
          magVerwijderen,
          profiel,
          nis2: await getNis2(p, uid, ctx.org.id),
        }}
      />,
    );
  });

  app.get('/o/:org/verwijderen', async (c) => {
    const ctx = await withOrg(c, { telAlsGebruik: false });
    if (!ctx) return c.redirect('/inloggen');
    const info = await organizationDeleteInfo(p, ctx.s.user.id, ctx.org.id);
    return c.html(<OrganisatieVerwijderenPage user={ctx.user} org={ctx.org} info={info} />);
  });

  // Start je proef: na het aanmelden eerst een betaalmethode (Erik, 1-12-2026).
  app.get('/o/:org/proef', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const k = await getProefKeuze(p, ctx.s.user.id, ctx.org.id, { plan: c.req.query('pakket') ?? null, interval: c.req.query('interval') ?? null });
    if (!k) return c.redirect(`/o/${ctx.org.id}/abonnement`);
    return c.html(<ProefStartenPage user={ctx.user} org={ctx.org} k={k} magBeheren={can(ctx.access, 'abonnement:beheren')} testmodus={p.payments.testmodus} />);
  });

  app.get('/o/:org/welkom', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    // Pakket gekozen bij het aanmelden, nog geen betaalmethode: eerst de proef starten.
    if (await getProefKeuze(p, ctx.s.user.id, ctx.org.id)) return c.redirect(`/o/${ctx.org.id}/proef`);
    const [b, check, basis] = await Promise.all([
      getBilling(p, ctx.s.user.id, ctx.org.id),
      gratisCheckVanOrganisatie(p, ctx.org.id),
      basisGrens(p, p.pool, ctx.org.id),
    ]);
    return c.html(<WelkomPage user={ctx.user} org={ctx.org} b={b} catalog={p.catalog} check={check} basis={basis} />);
  });

  app.get('/o/:org/abonnement', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const b = await getBilling(p, ctx.s.user.id, ctx.org.id);
    const invoices = await listInvoices(p, ctx.s.user.id, ctx.org.id);
    const h = await getBillingHistory(p, ctx.s.user.id, ctx.org.id);
    return c.html(<AbonnementPage user={ctx.user} org={ctx.org} b={b} catalog={p.catalog} invoices={invoices} actieNodig={h.actieNodig} />);
  });

  app.get('/o/:org/abonnement/wijzigen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const b = await getBilling(p, ctx.s.user.id, ctx.org.id);
    let w;
    try {
      w = await previewPlanChange(p, ctx.s.user.id, ctx.org.id, { plan: c.req.query('pakket') ?? '', interval: c.req.query('interval') ?? '' });
    } catch (err) {
      if (err instanceof PlatformError && err.code === 'ongeldige_invoer') return c.redirect(`/o/${ctx.org.id}/abonnement#wijzigen`);
      throw err;
    }
    // Eerste pakket vanuit het basisaccount: met betaalmethode vooraf via "Start je proef".
    if (!b.abonnement && (await proefMetBetaalmethodeNodig(p, ctx.org.id))) {
      return c.redirect(`/o/${ctx.org.id}/proef?pakket=${encodeURIComponent(w.naar.plan.id)}&interval=${w.naar.interval}`);
    }
    const proefTot = b.toegang === 'proef' ? (b.abonnement?.trialEndsAt ?? null) : null;
    // Start is er alleen als jaarabonnement (Erik 2-12-2026): vroeg iemand maandelijks, zeg dat dan.
    const alleenJaarGevraagd = c.req.query('interval') === 'maand' && w.naar.plan.alleenJaar === true;
    return c.html(
      <WijzigenPage
        user={ctx.user}
        org={ctx.org}
        w={w}
        magBeheren={b.magWijzigen}
        proefTot={proefTot}
        alleenJaarGevraagd={alleenJaarGevraagd}
      />,
    );
  });

  app.get('/o/:org/abonnement/afrekenen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const [b, details] = await Promise.all([getBilling(p, ctx.s.user.id, ctx.org.id), getBillingDetails(p, ctx.s.user.id, ctx.org.id)]);
    return c.html(<AfrekenenPage user={ctx.user} org={ctx.org} b={b} details={details} catalog={p.catalog} herberekend={c.req.query('herberekend') === '1'} />);
  });

  app.get('/o/:org/abonnement/opzeggen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const b = await getBilling(p, ctx.s.user.id, ctx.org.id);
    return c.html(<OpzeggenPage user={ctx.user} org={ctx.org} b={b} catalog={p.catalog} />);
  });

  app.get('/o/:org/facturen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const q = { zoek: c.req.query('zoek') ?? '', status: c.req.query('status') ?? '', jaar: /^\d{4}$/.test(c.req.query('jaar') ?? '') ? c.req.query('jaar')! : '' };
    const h = await getBillingHistory(p, ctx.s.user.id, ctx.org.id, q);
    return c.html(<FacturenPage user={ctx.user} org={ctx.org} h={h} q={q} magBetalen={can(ctx.access, 'abonnement:beheren')} />);
  });

  app.get('/o/:org/facturen/export.csv', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const jaar = /^\d{4}$/.test(c.req.query('jaar') ?? '') ? c.req.query('jaar')! : '';
    const h = await getBillingHistory(p, ctx.s.user.id, ctx.org.id, { jaar });
    return c.body(facturenCsv(h), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="qbicle-facturen${jaar ? '-' + jaar : ''}.csv"`,
    });
  });

  app.get('/o/:org/facturen/:inv/pdf', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const inv = await getInvoice(p, ctx.s.user.id, ctx.org.id, c.req.param('inv'));
    const pay = await getPayment(p, ctx.s.user.id, inv.paymentId);
    const pdf = invoicePdf(inv, { status: pay.status === 'betaald' ? 'Betaald' : 'Open', test: isTestProvider(pay.provider) });
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${inv.number}.pdf"`,
    });
  });

  app.get('/o/:org/facturen/:inv', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const inv = await getInvoice(p, ctx.s.user.id, ctx.org.id, c.req.param('inv'));
    return c.html(<FactuurPage user={ctx.user} org={ctx.org} inv={inv} />);
  });

  // Apparaten via de Qbicle Connector (bèta, alleen met QBICLE_CONNECTOR=aan) ---------
  app.get('/o/:org/apparaten', async (c) => {
    if (!connectorAan()) return c.html(<NietGevonden user={c.get('session')?.user} />, 404);
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const grens = await pakketgrens(p, ctx.org.id, 'servers');
    if (grens) return c.html(<NietInPakketPage user={ctx.user} org={ctx.org} titel="Apparaten op kantoor" grens={grens} />);
    return c.html(<ApparatenPage user={ctx.user} org={ctx.org} o={await listNetwerken(p, ctx.s.user.id, ctx.org.id)} />);
  });
  // Waar draait je bedrijf op? (QBICLE_SCORE_CONTEXT) ------------------------------------
  app.get('/o/:org/waar-draait-je-bedrijf-op', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const kern = await getBedrijfskern(p, ctx.s.user.id, ctx.org.id);
    if (!kern.aan) return c.redirect(`/o/${ctx.org.id}/overzicht`);
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'bevindingen:accepteren').then(
      () => true,
      () => false,
    );
    return c.html(<BedrijfskernPage user={ctx.user} org={ctx.org} kern={kern} magWijzigen={magWijzigen} opgeslagen={c.req.query('opgeslagen') !== undefined} />);
  });
  // Register bedrijfskritische systemen ----------------------------------------------
  app.get('/o/:org/systemen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    return c.html(<SystemenPage user={ctx.user} org={ctx.org} reg={await listSystemen(p, ctx.s.user.id, ctx.org.id)} />);
  });
  app.get('/o/:org/systemen/nieuw', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const reg = await listSystemen(p, ctx.s.user.id, ctx.org.id);
    if (!reg.magWijzigen || (reg.limiet !== null && reg.systemen.length >= reg.limiet)) return c.redirect(`/o/${ctx.org.id}/systemen`);
    return c.html(<SysteemFormPage user={ctx.user} org={ctx.org} magWijzigen />);
  });
  app.get('/o/:org/systemen/:sys', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const s = await getSysteem(p, ctx.s.user.id, ctx.org.id, c.req.param('sys'));
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
    return c.html(<SysteemFormPage user={ctx.user} org={ctx.org} s={s} magWijzigen={magWijzigen} />);
  });

  // Open poorten: poortscan met scanopdracht (feature-vlag QBICLE_POORTSCAN) -----------
  const magBeheren = (userId: string, org: string) =>
    authorize(p.pool, userId, org, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
  const domeinVoorbeeld = async (org: string) =>
    (await sterkBevestigdeDomeinen(p.pool, org))[0] ?? 'jouwdomein.nl';
  app.get('/o/:org/poortscan', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!poortscanAan()) return c.html(<PoortscanUitPage user={ctx.user} org={ctx.org} />);
    const grens = await pakketgrens(p, ctx.org.id, 'servers');
    if (grens) return c.html(<NietInPakketPage user={ctx.user} org={ctx.org} titel="Open poorten" grens={grens} />);
    return c.html(
      <PoortscanPage user={ctx.user} org={ctx.org} opdrachten={await listScanopdrachten(p, ctx.s.user.id, ctx.org.id)} magBeheren={await magBeheren(ctx.s.user.id, ctx.org.id)} />,
    );
  });
  app.get('/o/:org/poortscan/nieuw', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!poortscanAan() || !(await magBeheren(ctx.s.user.id, ctx.org.id))) return c.redirect(`/o/${ctx.org.id}/poortscan`);
    const dag = (d: Date) => d.toISOString().slice(0, 10);
    const later = new Date();
    later.setMonth(later.getMonth() + 3);
    return c.html(<NieuweScanopdrachtPage user={ctx.user} org={ctx.org} vandaag={dag(new Date())} overDrieMaanden={dag(later)} />);
  });
  app.get('/o/:org/poortscan/:id', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!poortscanAan()) return c.redirect(`/o/${ctx.org.id}/poortscan`);
    const o = await getScanopdracht(p, ctx.s.user.id, ctx.org.id, c.req.param('id'));
    return c.html(<ScanopdrachtPage user={ctx.user} org={ctx.org} o={o} domeinVoorbeeld={await domeinVoorbeeld(ctx.org.id)} />);
  });
  // Internetaansluiting herkennen (feature-vlag QBICLE_AANSLUITING) --------------------
  app.get('/o/:org/aansluiting', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!aansluitingAan()) return c.html(<AansluitingUitPage user={ctx.user} org={ctx.org} />);
    const grens = await pakketgrens(p, ctx.org.id, 'servers');
    if (grens) return c.html(<NietInPakketPage user={ctx.user} org={ctx.org} titel="Internetaansluiting" grens={grens} />);
    const k = await getKantooraansluiting(p, ctx.s.user.id, ctx.org.id);
    const ip = clientIp(c, opts.trustProxy);
    const w = weergave({
      bevestiging: k ? { herkenning: k.herkenning, bevestigdAt: k.bevestigdAt, geldig: k.geldig } : null,
      // "Van buiten" (Shodan, PR 109) en "van binnen" (routerkoppeling/Connector) worden hier
      // aangesloten zodra die er zijn; tot dan eerlijk "niet gecontroleerd".
      buiten: null,
      binnen: null,
      bereikbaar: k?.bereikbaar ?? null,
      modemKeuze: k?.modemKeuze ?? null,
      links: { buiten: null, binnen: `/o/${ctx.org.id}/koppelingen` },
    });
    return c.html(
      <AansluitingPage
        user={ctx.user}
        org={ctx.org}
        w={w}
        k={k}
        magBeheren={ctx.access.via === 'lid' && (await magBeheren(ctx.s.user.id, ctx.org.id))}
        verbonden={ip ? normaalIp(ip) : null}
        bereikbaarAan={bereikbaarheidAan()}
      />,
    );
  });
  // Link uit de mail aan het RIPE-contact: geen inlog nodig.
  app.get('/scanadres-bevestigen', (c) => {
    c.header('Referrer-Policy', 'no-referrer');
    return c.html(<TokenPage title="Adres bevestigen voor een scan" api="/api/v1/poortscan/adres-bevestigen" next="/scanadres-bevestigd" />);
  });
  app.get('/scanadres-bevestigd', (c) => c.html(<ScanadresBevestigdPage />));

  // Van buiten gezien: Shodan-waarnemingen (feature-vlag QBICLE_SHODAN) ----------------
  app.get('/o/:org/shodan', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!shodanAan()) return c.html(<ShodanUitPage user={ctx.user} org={ctx.org} />);
    const grens = await pakketgrens(p, ctx.org.id, 'servers');
    if (grens) return c.html(<NietInPakketPage user={ctx.user} org={ctx.org} titel="Van buiten gezien" grens={grens} />);
    const o = await shodanOverzicht(p, ctx.s.user.id, ctx.org.id);
    const suggesties = o.magBeheren && o.heeftSterkDomein && o.adressen.length === 0 ? await shodanSuggesties(p, ctx.s.user.id, ctx.org.id) : [];
    return c.html(<ShodanPage user={ctx.user} org={ctx.org} o={o} suggesties={suggesties} />);
  });
  app.get('/o/:org/shodan/rapport.pdf', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!shodanAan()) return c.redirect(`/o/${ctx.org.id}/shodan`);
    const pdf = shodanPdf(await shodanRapport(p, ctx.s.user.id, ctx.org.id));
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="Qbicle-van-buiten-gezien.pdf"`,
      'cache-control': 'private, no-store',
    });
  });

  // Koppelingen (testmodus) ------------------------------------------------------------
  const koppelingen = teststandVoor(p);
  /** Search Console (echte koppeling): alleen eigendommen van domeinen met actueel DNS-bewijs tonen. */
  async function zichtbareStanden(org: string, standen: KoppelingStand[]): Promise<KoppelingStand[]> {
    if (!echteKoppelingAan('google-search-console', org) || !standen.some((x) => x.searchConsole)) return standen;
    const domeinen = await actueelDnsBewezenDomeinen(p.pool, org);
    return standen.map((x) => searchConsoleZichtbaar(x, domeinen));
  }
  const huidigPakket = async (org: string) =>
    (await one<{ plan: string }>(
      p.pool,
      `SELECT plan FROM subscription WHERE organization_id = $1 AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd') LIMIT 1`,
      [org],
    ))?.plan ?? null;

  app.get('/o/:org/koppelingen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const standen = await zichtbareStanden(ctx.org.id, koppelingen.lijst(ctx.org.id));
    const actief = new Set<string>(standen.filter((s) => s.status === 'actief' || s.status === 'let_op').map((s) => s.id));
    const partijen = await listCloudPartijen(p, ctx.s.user.id, ctx.org.id, actief);
    const info = await listMeldkanalen(p, ctx.s.user.id, ctx.org.id);
    return c.html(
      <KoppelingenPage
        user={ctx.user}
        org={ctx.org}
        standen={standen}
        plan={await huidigPakket(ctx.org.id)}
        grens={await pakketgrens(p, ctx.org.id, 'koppelingen')}
        partijen={partijen}
        meldingen={
          <>
            {aansluitingAan() ? <AansluitingKaart orgId={ctx.org.id} /> : null}
            <MeldingenKaart orgId={ctx.org.id} info={info} />
          </>
        }
      />,
    );
  });

  // Meldingen en tickets: één plek voor alle integraties die iets naar de klant sturen.
  // Staat vóór /koppelingen/:koppeling, anders telt "meldingen" als koppeling.
  app.get('/o/:org/koppelingen/meldingen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    // Al eerder op "Dit wil ik" geklikt (staat in het logboek): dan tonen we "Genoteerd" in plaats van de knop.
    const interesse = await p.pool.query<{ subject: string }>(
      `SELECT DISTINCT subject FROM audit_log WHERE organization_id = $1 AND action = 'integratie.interesse'`,
      [ctx.org.id],
    );
    return c.html(
      <MeldkanalenPage
        user={ctx.user}
        org={ctx.org}
        info={await listMeldkanalen(p, ctx.s.user.id, ctx.org.id)}
        grens={await pakketgrens(p, ctx.org.id, 'meldkanalen')}
        interesse={interesse.rows.map((r) => r.subject)}
      />,
    );
  });

  // Ontvanger van een e-mailkanaal: eerst een pagina met een knop, zodat linkscanners in mailprogramma's
  // niet per ongeluk bevestigen of afmelden.
  for (const soort of ['bevestigen', 'afmelden'] as const) {
    app.get(`/meldingen/${soort}/:token`, (c) => {
      c.header('X-Robots-Tag', 'noindex');
      c.header('Referrer-Policy', 'no-referrer');
      return c.html(<OntvangerPage soort={soort} token={c.req.param('token')} klaar={c.req.query('klaar') ?? null} />);
    });
  }

  // Wizard "Cloud koppelen": stap 1 kiest de cloud, daarna de koppelpagina van die cloud.
  app.get('/o/:org/koppelingen/cloud', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const standen = await zichtbareStanden(ctx.org.id, koppelingen.lijst(ctx.org.id));
    const actief = new Set(standen.filter((x) => x.status === 'actief' || x.status === 'let_op').map((x) => x.id));
    const o = await listCloudPartijen(p, ctx.user.id, ctx.org.id, actief).catch(() => null);
    const anders = o ? { herkend: o.suggesties.length, nietGecontroleerd: o.geregistreerd.filter((g) => g.controle !== 'via_koppeling').length } : undefined;
    return c.html(<CloudKiezenPage user={ctx.user} org={ctx.org} standen={standen} plan={await huidigPakket(ctx.org.id)} grens={await pakketgrens(p, ctx.org.id, 'koppelingen')} anders={anders} />);
  });

  // Azure: Microsoft stuurt de beheerder na toestemming hierheen terug, met de tenant-ID.
  // state = organisatie + HMAC, zodat niemand een tenant aan een andere organisatie kan hangen.
  type MsDoel = 'azure' | 'microsoft365' | 'microsoft365-apps';
  const STATE_LABEL: Record<MsDoel, string> = { azure: 'azure', microsoft365: 'm365', 'microsoft365-apps': 'm365-apps' };
  const azureState = (org: string, doel: MsDoel = 'azure') => `${org}.${createHmac('sha256', koppelGeheim()).update(`${STATE_LABEL[doel]}-state:${org}`).digest('base64url').slice(0, 32)}`;
  const azureStateOk = (state: string, doel: MsDoel = 'azure') => {
    const org = state.split('.')[0] ?? '';
    const a = Buffer.from(azureState(org, doel));
    const b = Buffer.from(state);
    return a.length === b.length && timingSafeEqual(a, b) ? org : null;
  };
  app.get('/koppelingen/azure/terug', async (c) => {
    const org = azureStateOk(c.req.query('state') ?? '');
    const ctx = org ? await withOrg(c, org) : null;
    if (!ctx) return c.redirect('/inloggen');
    const echt = echteKoppelingAan('azure', ctx.org.id);
    const tenant = c.req.query('tenant') ?? '';
    // Testmodus: de knop wijst direct hierheen met een nep-tenant. Met de vlag aan alleen een echte terugkeer van Microsoft.
    if ((echt && c.req.query('test')) || c.req.query('admin_consent') !== 'True' || !/^[0-9a-f-]{36}$/i.test(tenant)) {
      return c.redirect(`/o/${ctx.org.id}/koppelingen/azure?toestemming=mislukt`);
    }
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
    if (magWijzigen) {
      try {
        koppelingen.cloudGegevens(ctx.org.id, 'azure', { tenant }, ctx.user.email);
      } catch (err) {
        if (!(err instanceof KoppelingFout)) throw err;
      }
    }
    return c.redirect(`/o/${ctx.org.id}/koppelingen/azure`);
  });

  // Microsoft 365: zelfde patroon als Azure, eigen app (QBICLE_M365_CLIENT_ID) en eigen state.
  // De tenant-ID komt alleen via deze terugkeer binnen, nooit ingetypt (tenantverificatie, deel 1).
  app.get('/koppelingen/microsoft365/terug', async (c) => {
    const org = azureStateOk(c.req.query('state') ?? '', 'microsoft365');
    const ctx = org ? await withOrg(c, org) : null;
    if (!ctx) return c.redirect('/inloggen');
    const echt = echteKoppelingAan('microsoft365', ctx.org.id);
    const tenant = c.req.query('tenant') ?? '';
    if ((echt && c.req.query('test')) || c.req.query('admin_consent') !== 'True' || !/^[0-9a-f-]{36}$/i.test(tenant)) {
      return c.redirect(`/o/${ctx.org.id}/koppelingen/microsoft365?toestemming=mislukt`);
    }
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
    if (magWijzigen) {
      try {
        koppelingen.cloudGegevens(ctx.org.id, 'microsoft365', { tenant }, ctx.user.email);
      } catch (err) {
        if (!(err instanceof KoppelingFout)) throw err;
      }
    }
    return c.redirect(`/o/${ctx.org.id}/koppelingen/microsoft365`);
  });

  // Apps met toegang: aparte toestemming voor de app "Qbicle Apps met toegang" (alleen Directory.Read.All).
  // Eigen state; de tenant moet dezelfde zijn als die van de M365-koppeling. Vastgelegd in het audit-log.
  app.get('/koppelingen/microsoft365-apps/terug', async (c) => {
    const org = azureStateOk(c.req.query('state') ?? '', 'microsoft365-apps');
    const ctx = org ? await withOrg(c, org) : null;
    if (!ctx) return c.redirect('/inloggen');
    const terug = `/o/${ctx.org.id}/koppelingen/microsoft365`;
    const echt = echteKoppelingAan('microsoft365', ctx.org.id);
    const tenant = c.req.query('tenant') ?? '';
    if (!appsToegangAan(ctx.org.id) || (echt && c.req.query('test')) || c.req.query('admin_consent') !== 'True' || !/^[0-9a-f-]{36}$/i.test(tenant)) {
      return c.redirect(`${terug}?apps=mislukt`);
    }
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
    if (!magWijzigen) return c.redirect(`${terug}?apps=mislukt`);
    try {
      koppelingen.appsToestemmingGegeven(ctx.org.id, tenant, ctx.user.email);
    } catch (err) {
      if (!(err instanceof KoppelingFout)) throw err;
      return c.redirect(`${terug}?apps=mislukt`);
    }
    await auditLog(p.pool, { userId: ctx.s.user.id, email: ctx.s.user.email }, { organizationId: ctx.org.id, action: 'koppeling.apps_toegang_toestemming', subject: 'microsoft365', detail: { recht: 'Directory.Read.All' } });
    return c.redirect(terug);
  });

  const appsLink = (org: string, echt: boolean) => {
    const state = azureState(org, 'microsoft365-apps');
    const link = echt ? azureToestemmingsLink(process.env.QBICLE_M365_APPS_CLIENT_ID, `${p.config.appOrigin}/koppelingen/microsoft365-apps/terug`, state) : null;
    const tenant = koppelingen.get(org, 'microsoft365').cloud?.tenant ?? '11111111-2222-4333-8444-555555555555';
    return link ?? `/koppelingen/microsoft365-apps/terug?test=1&admin_consent=True&tenant=${tenant}&state=${encodeURIComponent(state)}`;
  };
  /** Wat de koppelpagina van een cloud extra nodig heeft (code, links). Geen geheimen. */
  const cloudInfo = (k: string, org: string, soort: string | undefined): CloudKoppelInfo | undefined => {
    if (k === 'aws') {
      const externeId = externeIdVoor(org, koppelGeheim());
      const qb = qbicleAws();
      return {
        awsSoort: soort === 'organisatie' ? 'organisatie' : 'account',
        externeId,
        qbicleAccount: qb.rolArn ? (parseRolArn(qb.rolArn)?.account ?? null) : null,
        snelleLink: soort === 'organisatie' ? null : awsSnelleLink(process.env.QBICLE_AWS_SJABLOON_URL, externeId),
      };
    }
    if (k === 'azure') {
      const state = azureState(org);
      const echt = echteKoppelingAan('azure', org);
      const link = echt ? azureToestemmingsLink(process.env.QBICLE_AZURE_CLIENT_ID, `${p.config.appOrigin}/koppelingen/azure/terug`, state) : null;
      return {
        toestemmingsLink: link ?? `/koppelingen/azure/terug?test=1&admin_consent=True&tenant=00000000-0000-4000-8000-000000000000&state=${encodeURIComponent(state)}`,
        tenant: koppelingen.get(org, 'azure').cloud?.tenant ?? null,
      };
    }
    if (k === 'microsoft365') {
      const state = azureState(org, 'microsoft365');
      const echt = echteKoppelingAan('microsoft365', org);
      const link = echt ? azureToestemmingsLink(process.env.QBICLE_M365_CLIENT_ID, `${p.config.appOrigin}/koppelingen/microsoft365/terug`, state) : null;
      return {
        toestemmingsLink: link ?? `/koppelingen/microsoft365/terug?test=1&admin_consent=True&tenant=11111111-2222-4333-8444-555555555555&state=${encodeURIComponent(state)}`,
        tenant: koppelingen.get(org, 'microsoft365').cloud?.tenant ?? null,
        ...(appsToegangAan(org) ? { appsToestemmingsLink: appsLink(org, echt) } : {}),
      };
    }
    if (k === 'google-search-console' && echteKoppelingAan(k, org)) return { serviceAccount: searchConsoleServiceAccount() };
    return undefined;
  };

  app.get('/o/:org/koppelingen/:koppeling', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const k = vindKoppeling(c.req.param('koppeling'));
    if (!k) return c.html(<NietGevonden user={ctx.user} />, 404);
    const magWijzigen = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'domeinen:beheren').then(
      () => true,
      () => false,
    );
    // Persoonlijk maken met het domein van de klant (alleen als de koppeling daarom vraagt).
    const domeinen = k.verdieping?.domeinIntro ? (await listDomains(p, ctx.s.user.id, ctx.org.id)).filter((d) => d.verified).map((d) => d.name) : undefined;
    return c.html(
      <KoppelingDetailPage
        user={ctx.user}
        org={ctx.org}
        k={k}
        s={(await zichtbareStanden(ctx.org.id, [koppelingen.get(ctx.org.id, k.id)]))[0]!}
        plan={await huidigPakket(ctx.org.id)}
        grens={k.beschikbaarheid === 'binnenkort' ? null : await pakketgrens(p, ctx.org.id, 'koppelingen')}
        magWijzigen={magWijzigen}
        domeinen={domeinen}
        beta={echteKoppelingAan(k.id, ctx.org.id)}
        cloud={(() => {
          const info = cloudInfo(k.id, ctx.org.id, c.req.query('soort'));
          return info && c.req.query('toestemming') === 'mislukt' ? { ...info, toestemmingMislukt: true } : info && c.req.query('apps') === 'mislukt' ? { ...info, appsMislukt: true } : info;
        })()}
      />,
    );
  });

  // Openbaar stappenplan voor de IT-beheerder. Geen inlog, geen klantgegevens; niet indexeren.
  app.get('/it/:token', (c) => {
    c.header('X-Robots-Tag', 'noindex');
    c.header('Referrer-Policy', 'no-referrer');
    try {
      const { koppeling, verlooptOp } = koppelingen.openDeelLink(c.req.param('token'));
      return c.html(<ItStappenplanPage k={koppeling} verlooptOp={verlooptOp} />);
    } catch (err) {
      if (!(err instanceof KoppelingFout)) throw err;
      return c.html(
        <Layout title="Link niet geldig" minimal>
          <section class="card narrow">
            <h1>{err.code === 'verlopen' ? 'Deze link is verlopen' : 'Deze link werkt niet'}</h1>
            <p>Vraag degene die je de link stuurde om een nieuwe te maken in Qbicle.</p>
          </section>
        </Layout>,
        err.code === 'verlopen' ? 410 : 404,
      );
    }
  });

  // Meldingen (belletje) -----------------------------------------------------------------
  const koppelingMeldingen = (org: string): KoppelingMeldingInput[] =>
    koppelingen
      .lijst(org)
      .filter((k) => k.status === 'fout' || k.status === 'let_op')
      .map((k) => ({ id: k.id, naam: KOPPELINGEN.find((x) => x.id === k.id)?.naam ?? k.id, status: k.status as 'fout' | 'let_op', melding: k.melding, sinds: k.laatsteRonde ?? k.gekoppeldOp }));

  app.get('/o/:org/meldingen', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const m = await getMeldingen(p, ctx.s.user.id, ctx.org.id, koppelingMeldingen(ctx.org.id));
    return c.html(<MeldingenPage user={ctx.user} org={ctx.org} m={m} />);
  });

  // Datalekken (vlag QBICLE_DATALEK, standaard uit) -----------------------------------------
  app.get('/o/:org/datalekken', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const inPakket = await datalekcheckInPakket(p, p.pool, ctx.org.id);
    if (!(await datalekZichtbaar(p.pool, ctx.org.id)) || !inPakket.ok) {
      // Nog niet aan, of niet in het pakket (Erik 2-12-2026: alleen Business en Corporate). Gratis onderdelen wel.
      const aankondiging = datalekAankondiging();
      const domeinen = aankondiging && inPakket.ok ? await datalekBewijs(p.pool, ctx.org.id) : [];
      const planning = aankondiging && inPakket.ok ? await getDatalekInstelling(p, ctx.s.user.id, ctx.org.id) : null;
      const gratis = datalekGratisAan() ? { lekken: await recenteLekken(p.pool) } : null;
      const grens = inPakket.ok ? null : { zin: inPakket.zin!, ...(inPakket.upgrade ? { upgrade: inPakket.upgrade } : {}) };
      return c.html(<DatalekkenUitPage user={ctx.user} org={ctx.org} aankondiging={aankondiging} domeinen={domeinen} planning={planning} gratis={gratis} grens={grens} />);
    }
    const o = await getDatalekken(p, ctx.s.user.id, ctx.org.id, datalekBronFromEnv());
    const mag = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'bevindingen:accepteren').then(() => true, () => false);
    const planning = await getDatalekInstelling(p, ctx.s.user.id, ctx.org.id);
    return c.html(<DatalekkenPage user={ctx.user} org={ctx.org} o={o} magAfhandelen={mag} lancering={o.stand === 'test' ? datalekLancering() : null} planning={planning} gratis={datalekGratisAan() ? { lekken: await recenteLekken(p.pool) } : null} losseAdressen={await getLosseAdressen(p, ctx.s.user.id, ctx.org.id)} bronRegels={(await datalekBewijs(p.pool, ctx.org.id)).filter((d) => d.bronRegel)} />);
  });

  // Back-up-bewijs (vlag QBICLE_BACKUP, standaard uit) -----------------------------------------
  app.get('/o/:org/backup', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!backupAan(ctx.org.id)) return c.html(<BackupUitPage user={ctx.user} org={ctx.org} />);
    const o = await getBackupOverzicht(p, ctx.s.user.id, ctx.org.id);
    const mag = await magBackupAdresZien(p, ctx.s.user.id, ctx.org.id);
    const adres = mag ? await backupAdres(p, ctx.s.user.id, ctx.org.id).catch(() => null) : null;
    return c.html(<BackupPage user={ctx.user} org={ctx.org} o={o} adres={adres} magAdresZien={mag} />);
  });

  // Mail namens jou (vlag QBICLE_DMARC, standaard uit; docs/mail-namens-jou.md) ----------------
  app.get('/o/:org/mail-namens-jou', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    if (!dmarcAan()) return c.html(<MailNamensJouUitPage user={ctx.user} org={ctx.org} />);
    const o = await getMailNamensJou(p, ctx.s.user.id, ctx.org.id);
    const mag = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'bevindingen:accepteren').then(() => true, () => false);
    return c.html(<MailNamensJouPage user={ctx.user} org={ctx.org} o={o} magBeoordelen={mag} />);
  });

  // Mijn stand: pagina met één knop, en de pdf zelf (kleine versie van het deelbare bewijs) -------
  app.get('/o/:org/stand', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const s = await getStand(p, ctx.s.user.id, ctx.org.id);
    const mag = await authorize(p.pool, ctx.s.user.id, ctx.org.id, 'bevindingen:accepteren').then(() => true, () => false);
    return c.html(<StandPage user={ctx.user} org={ctx.org} s={s} magOpgeven={mag} />);
  });
  app.get('/o/:org/stand.pdf', async (c) => {
    const ctx = await withOrg(c);
    if (!ctx) return c.redirect('/inloggen');
    const s = await getStand(p, ctx.s.user.id, ctx.org.id);
    await auditLog(p.pool, { userId: ctx.s.user.id, email: ctx.s.user.email }, { organizationId: ctx.org.id, action: 'stand.gedownload', subject: ctx.org.id });
    const naam = s.organisatie.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'organisatie';
    const dag = new Date().toISOString().slice(0, 10);
    return c.body(standPdf(s) as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="Qbicle-stand-${naam}-${dag}.pdf"`,
      'cache-control': 'no-store',
    });
  });

  // Weekmail afmelden: GET toont een knop (linkscanners klikken niet); POST is afmelden met één klik
  // vanuit het mailprogramma (RFC 8058, List-Unsubscribe-Post). De code in de link is de toegang.
  app.get('/weekmail/afmelden/:token', (c) => {
    c.header('X-Robots-Tag', 'noindex');
    c.header('Referrer-Policy', 'no-referrer');
    return c.html(<WeekmailAfmeldPage token={c.req.param('token')} klaar={c.req.query('klaar') ?? null} />);
  });
  app.post('/weekmail/afmelden/:token', async (c) => {
    const r = await weekmailAfmelden(p, c.req.param('token'));
    return c.text(r ? 'Afgemeld.' : 'Link niet (meer) geldig.', r ? 200 : 404);
  });

  // Systeemstatus (openbaar, zonder klantgegevens) ----------------------------------------
  let usageConfig: UsageConfig | undefined;
  let statusCache: { at: number; s: SysteemStatus } | undefined;
  const huidigeStatus = async (): Promise<SysteemStatus> => {
    if (statusCache && Date.now() - statusCache.at < 30_000) return statusCache.s;
    usageConfig ??= loadUsageConfig();
    const s = await systeemStatus({ pool: p.pool, config: usageConfig });
    statusCache = { at: Date.now(), s };
    return s;
  };
  // Optioneel: de organisatie uit ?org= voor de kop (alleen als je er lid van bent).
  const optioneleOrg = async (c: Context<{ Variables: Vars }>) => {
    const s = c.get('session');
    const id = c.req.query('org');
    if (!s || !id || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const org = await getOrganization(p, s.user.id, id).catch(() => null);
    return org ? { id: org.id, name: org.name } : undefined;
  };
  // Idem voor het partnerportaal (?partner=), alleen als je er lid van bent en er geen ?org= is.
  const optionelePartner = async (c: Context<{ Variables: Vars }>) => {
    const s = c.get('session');
    const id = c.req.query('partner');
    if (!s || c.req.query('org') || !id || !/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const t = await portaalToegang(p, s, id).catch(() => null);
    return t ? { id: t.partner.id, name: t.partner.naam, eigenaar: t.rol === 'eigenaar' } : undefined;
  };
  app.get('/status', async (c) => {
    const s = c.get('session');
    return c.html(<StatusPage s={await huidigeStatus()} user={s?.user} org={await optioneleOrg(c)} partner={await optionelePartner(c)} />);
  });
  app.get('/status.json', async (c) => {
    c.header('Cache-Control', 'public, max-age=30');
    return c.json(statusJson(await huidigeStatus()));
  });

  // Helpcentrum (openbaar; vragen stellen alleen ingelogd) ------------------------------------
  app.get('/help', async (c) => {
    const q = c.req.query('q')?.trim().slice(0, 120);
    const uitslag = q ? zoekHelp(q) : undefined;
    const user = c.get('session')?.user;
    // Helpagent, leercyclus: een zoekvraag zonder goed artikel wordt (geschoond, zonder organisatie of
    // gebruiker) een les voor de kennisbank. Alleen van ingelogde gebruikers, zodat het openbare
    // zoekveld de lijst niet kan volspammen.
    if (q && uitslag && !uitslag.zeker && user) {
      await registreerLeervraag(p.pool, { bron: 'zoeken', vraag: q, reden: uitslag.treffers.length ? 'zwak' : 'geen' }).catch(() => false);
    }
    return c.html(<HelpPage user={user} org={await optioneleOrg(c)} partner={await optionelePartner(c)} q={q || undefined} uitslag={uitslag} />);
  });
  app.get('/help/contact', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    const orgs = (await listOrganizationChoices(p, s.user.id)).map((o) => ({ id: o.id, name: o.name }));
    const verstuurd = c.req.query('verstuurd');
    const ref = c.req.header('referer');
    let van: string | undefined;
    try {
      van = ref ? new URL(ref).pathname : undefined;
    } catch {
      van = undefined;
    }
    return c.html(
      <HelpContactPage
        user={s.user}
        org={await optioneleOrg(c)}
        partner={await optionelePartner(c)}
        orgs={orgs}
        van={van && !van.startsWith('/help/contact') ? van : undefined}
        verstuurd={verstuurd && /^\d{1,9}$/.test(verstuurd) ? verstuurd : undefined}
      />,
    );
  });
  app.get('/help/:slug', async (c) => {
    const a = helpArtikel(c.req.param('slug'));
    if (!a) return c.html(<NietGevonden user={c.get('session')?.user} />, 404);
    return c.html(<HelpArtikelPage a={a} user={c.get('session')?.user} org={await optioneleOrg(c)} partner={await optionelePartner(c)} />);
  });

  // Betalen ----------------------------------------------------------------------------
  app.get('/betalen/test/:pay', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    if (p.payments.name !== 'nep') return c.notFound();
    const pay = await getPayment(p, s.user.id, c.req.param('pay'));
    const org = await getOrganization(p, s.user.id, pay.organizationId);
    return c.html(<TestBetaalPage user={s.user} org={{ id: org.id, name: org.name }} pay={pay} />);
  });

  app.get('/betaling/:pay', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/inloggen');
    let pay = await getPayment(p, s.user.id, c.req.param('pay'));
    if (pay.status === 'open') pay = { ...(await syncPayment(p, pay.id, { userId: s.user.id })), organizationId: pay.organizationId };
    if (pay.auditOrderId) {
      // Qbicle Audit: eigen betaalpagina, zonder de menu's van de gewone klantomgeving.
      const dealId = await dealVoorBetaling(p, s.user.id, pay.id);
      return c.html(<AuditBetalingPage user={s.user} status={pay.status} dealId={dealId} bedrag={euro(pay.amountInclCents)} />);
    }
    const org = await getOrganization(p, s.user.id, pay.organizationId);
    if (pay.purpose === 'bevestiging') {
      const b = await getBilling(p, s.user.id, org.id);
      const proef = b.abonnement?.status === 'proef' ? b.abonnement : null;
      return c.html(<ProefBevestigdPage user={s.user} org={{ id: org.id, name: org.name }} pay={pay} proefTot={proef?.trialEndsAt ?? null} pakket={proef?.pakket?.naam ?? null} />);
    }
    const invoice = pay.status === 'betaald' ? (await listInvoices(p, s.user.id, org.id)).find((i) => i.paymentId === pay.id) : undefined;
    return c.html(<BetalingPage user={s.user} org={{ id: org.id, name: org.name }} pay={pay} invoice={invoice} />);
  });

  // Qbicle Audit: eigen ingang ------------------------------------------------------------
  app.get('/audit', async (c) => {
    const s = needUser(c);
    if (!s) return c.html(<AuditStartPage packages={p.catalog.auditPackages} btwPercentage={p.catalog.btwPercentage} />);
    const [deals, accounts] = await Promise.all([listDeals(p, s.user.id), listAuditAccounts(p, s.user.id)]);
    if (deals.length === 0 && accounts.length === 0) return c.html(<AuditStartPage packages={p.catalog.auditPackages} btwPercentage={p.catalog.btwPercentage} />);
    return c.html(<AuditDealsPage user={s.user} deals={deals} heeftAccount={accounts.length > 0} />);
  });
  app.get('/audit/inloggen', (c) => c.html(<AuditInloggenPage />));
  app.get('/audit/check-je-mail', (c) => c.html(<AuditCheckMailPage testMail={p.mailMode === 'console'} />));
  app.get('/audit/inloggen/bevestigen', (c) => c.html(<AuditTokenPage title="Inloggen" api="/api/v1/auth/inloggen" next="/audit" />));
  app.get('/audit/uitnodiging', (c) => c.html(<AuditTokenPage title="Uitnodiging openen" api="/api/v1/audit/uitnodiging" next="/audit" bewaarToken="audit-uitnodiging" />));
  app.get('/audit/nieuw', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    return c.html(<AuditNieuwPage user={s.user} accounts={await listAuditAccounts(p, s.user.id)} packages={p.catalog.auditPackages} />);
  });
  app.get('/audit/d/:deal', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (!toegang.ndaGeaccepteerd) return c.html(<AuditNdaPage user={s.user} deal={deal} />);
    // De verkoper ziet alleen de vragenlijst, niet het rapport van de koperskant.
    if (toegang.rol === 'verkoper') return c.redirect(`/audit/d/${deal.id}/vragenlijst`);
    const [voortgang, betaling] = await Promise.all([getDealVoortgang(p, s.user.id, deal.id), getDealBetaling(p, s.user.id, deal.id)]);
    const rapport = deal.status === 'opgeleverd' ? await getDealRapport(p, s.user.id, deal.id) : null;
    return c.html(
      <AuditDealPage user={s.user} deal={deal} toegang={toegang} voortgang={voortgang} rapport={rapport} betaalpagina={betaling?.status === 'open' ? betaling.checkoutUrl : null} factuur={betaling?.invoiceId ? `/audit/d/${deal.id}/factuur.pdf` : null} />,
    );
  });
  app.get('/audit/d/:deal/rapport.pdf', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (!toegang.ndaGeaccepteerd || toegang.rol === 'verkoper') return c.redirect(`/audit/d/${deal.id}`);
    const pdf = dealPdf(deal, await getDealRapport(p, s.user.id, deal.id));
    const naam = deal.codenaam.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'deal';
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="Qbicle-Audit-${naam}.pdf"` });
  });
  app.get('/audit/d/:deal/factuur.pdf', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (toegang.rol === 'verkoper') return c.redirect(`/audit/d/${deal.id}`);
    const b = await getDealBetaling(p, s.user.id, deal.id);
    if (!b?.invoiceId) return c.html(<NietGevonden user={s.user} />, 404);
    const inv = await getInvoice(p, s.user.id, deal.organizationId, b.invoiceId);
    const pay = await getPayment(p, s.user.id, inv.paymentId);
    const pdf = invoicePdf(inv, { status: pay.status === 'betaald' ? 'Betaald' : 'Open', test: isTestProvider(pay.provider) });
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${inv.number}.pdf"` });
  });
  app.get('/audit/d/:deal/vragenlijst', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (!auditKluisAan(deal.organizationId)) return c.html(<NietGevonden user={s.user} />, 404);
    if (!toegang.ndaGeaccepteerd) return c.redirect(`/audit/d/${deal.id}`);
    return c.html(<AuditVragenlijstPage user={s.user} deal={deal} toegang={toegang} v={await getDealVragenlijst(p, s.user.id, deal.id)} />);
  });
  // Bewijs in de kluis: documenten, koppeling alleen-lezen en bibliotheken.
  app.get('/audit/d/:deal/bewijs', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (!auditKluisAan(deal.organizationId)) return c.html(<NietGevonden user={s.user} />, 404);
    if (!toegang.ndaGeaccepteerd) return c.redirect(`/audit/d/${deal.id}`);
    const [bewijs, v] = await Promise.all([getDealBewijs(p, s.user.id, deal.id), getDealVragenlijst(p, s.user.id, deal.id)]);
    const m365 = kluisKoppelModus('microsoft365');
    const state = kluisM365State(deal.id, s.user.id);
    const terug = `${p.config.auditOrigin ?? p.config.appOrigin}/audit/koppeling/microsoft365/terug`;
    const m365Link =
      m365 === 'echt'
        ? azureToestemmingsLink(process.env.QBICLE_AUDIT_M365_CLIENT_ID, terug, state)
        : m365 === 'test'
          ? `/audit/koppeling/microsoft365/terug?test=1&admin_consent=True&tenant=11111111-2222-4333-8444-555555555555&state=${encodeURIComponent(state)}`
          : null;
    const koppeling = c.req.query('koppeling');
    const google = kluisKoppelModus('google');
    // Bij een echte koppeling eerst eigendomsbewijs: een TXT-record per domein.
    const domeinBewijs =
      m365 === 'echt' || google === 'echt'
        ? await (async () => {
            const bewezen = new Set(await bewezenDealDomeinen(p, deal.id, deal.domeinen));
            return deal.domeinen.map((d) => ({ domein: d, ...kluisDomeinRecord(deal.id, d), bewezen: bewezen.has(d) }));
          })()
        : null;
    return c.html(
      <AuditBewijsPage
        userId={s.user.id}
        domeinBewijs={domeinBewijs}
        user={s.user}
        deal={deal}
        toegang={toegang}
        bewijs={bewijs}
        maatwerk={v.invoer.apps.filter((a) => a.soort === 'maatwerk' || a.soort === 'standaard-aangepast').map((a) => a.naam)}
        m365={{ modus: m365, link: m365Link }}
        google={{ modus: google, clientId: kluisGoogleClientId() }}
        melding={
          koppeling === 'bewijs'
            ? 'Microsoft gaf toestemming, maar we lezen pas als het TXT-record op een domein van het bedrijf staat. Zet het record en probeer het opnieuw.'
            : koppeling === 'mislukt'
              ? 'De toestemming in Microsoft is niet gelukt of afgebroken. Probeer het opnieuw met een beheerdersaccount.'
              : null
        }
      />,
    );
  });
  app.get('/audit/d/:deal/documenten/:doc', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const d = await downloadDealDocument(p, { userId: s.user.id, email: s.user.email, ip: clientIp(c, opts.trustProxy) }, c.req.param('deal'), c.req.param('doc'));
    return c.body(new Uint8Array(d.bestand) as Uint8Array<ArrayBuffer>, 200, {
      'content-type': d.mime,
      'content-disposition': `attachment; filename="${d.naam.replace(/"/g, '')}"`,
      'x-content-type-options': 'nosniff',
    });
  });
  // Terugkeer na de toestemming van een Microsoft-beheerder van de verkoper. De tenant komt alleen
  // via deze terugkeer binnen; de state is gebonden aan deal en gebruiker.
  app.get('/audit/koppeling/microsoft365/terug', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const dealId = kluisM365StateOk(c.req.query('state') ?? '', s.user.id);
    if (!dealId) return c.redirect('/audit');
    const modus = kluisKoppelModus('microsoft365');
    const tenant = c.req.query('tenant') ?? '';
    if (modus === 'uit' || (modus === 'echt' && c.req.query('test')) || c.req.query('admin_consent') !== 'True' || !/^[0-9a-f-]{36}$/i.test(tenant)) {
      return c.redirect(`/audit/d/${dealId}/bewijs?koppeling=mislukt`);
    }
    try {
      await verbindDealM365(p, { userId: s.user.id, email: s.user.email, ip: clientIp(c, opts.trustProxy) }, dealId, tenant, { modus });
    } catch (err) {
      if (!(err instanceof PlatformError)) throw err;
      return c.redirect(`/audit/d/${dealId}/bewijs?koppeling=${err.message.includes('TXT-record') ? 'bewijs' : 'mislukt'}`);
    }
    return c.redirect(`/audit/d/${dealId}/bewijs#koppeling`);
  });
  app.get('/audit/d/:deal/deelnemers', async (c) => {
    const s = needUser(c);
    if (!s) return c.redirect('/audit/inloggen');
    const { deal, toegang } = await getDeal(p, s.user.id, c.req.param('deal'));
    if (!toegang.ndaGeaccepteerd || toegang.rol === 'verkoper') return c.redirect(`/audit/d/${deal.id}`);
    return c.html(<AuditDeelnemersPage user={s.user} deal={deal} toegang={toegang} deelnemers={await listDealMembers(p, s.user.id, deal.id)} />);
  });

  return app;
}

function NietGevonden(props: { user?: { email: string } | undefined }) {
  return (
    <Layout title="Niet gevonden" user={props.user}>
      <section class="card narrow">
        <h1>Deze pagina bestaat niet</h1>
        <p>
          Of je hebt er geen toegang toe. <a href="/">Terug naar de start</a>.
        </p>
      </section>
    </Layout>
  );
}
