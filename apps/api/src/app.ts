import {
  bevestigKantooradres,
  controleerKantoorBereikbaarheid,
  getKantooraansluiting,
  kiesModem,
  trekKantooradresIn,
  listNetwerken,
  maakNetwerk,
  getNetwerk,
  nieuweNetwerkCode,
  verwijderNetwerk,
  geefScanopdracht,
  trekNetwerkScanopdrachtIn,
  koppelConnector,
  ontvangConnectorOverzicht,
  finishOidc,
  isOidcProvider,
  oidcMode,
  startOidc,
  audit,
  getChecklist,
  updateTask,
  USER_TASK_STATUSES,
  UITSTEL_REDENEN,
  UITSTEL_DAGEN,
  type UitstelDagen,
  cancelSubscription,
  checkoutSubscription,
  completeSignup,
  runGratisCheck,
  getBilling,
  getBillingDetails,
  getInvoice,
  getPayment,
  listInvoices,
  publicCatalog,
  registerSignup,
  settleTestPayment,
  startSubscription,
  syncPayment,
  handlePaymentWebhook,
  updateBillingDetails,
  setVatDetails,
  recheckVatNumber,
  listContacts,
  changePlan,
  retryPayment,
  getBillingHistory,
  previewPlanChange,
  cancelScheduledChange,
  resumeSubscription,
  revokeMandate,
  requestInvoicePayment,
  removeContact,
  setContact,
  getMeldingen,
  countOngelezen,
  markeerGelezen,
  setMeldingenMail,
  type KoppelingMeldingInput,
  hit,
  actueelDnsBewezenDomeinen,
  LIMITS,
  BILLING_INTERVALS,
  acceptInvitation,
  addDomain,
  authenticate,
  changeMemberRole,
  confirmEmailVerification,
  createClientForPartner,
  createOrganization,
  deleteOrganization,
  mergeOrganizations,
  moveDomain,
  getDomain,
  getOrganization,
  grantPartnerAccess,
  inviteMember,
  listAudit,
  listClients,
  listDomains,
  listInvitations,
  listMembers,
  listOrganizationsForUser,
  listPartners,
  login,
  logout,
  logoutEverywhere,
  authorize,
  eisFunctie,
  heeftFunctie,
  type PakketFunctie,
  one,
  addSysteem,
  maakScanopdracht,
  listScanopdrachten,
  getScanopdracht,
  controleerBewijs,
  bevestigScanadres,
  bevestigEigenServer,
  tekenScanopdracht,
  trekScanopdrachtIn,
  poortscanLog,
  listSystemen,
  listCloudPartijen,
  addCloudPartij,
  removeCloudPartij,
  wijsCloudPartijAf,
  removeSysteem,
  updateSysteem,
  JA_NEE,
  SYSTEEM_DATALOCATIE,
  SYSTEEM_GEGEVENS,
  SYSTEEM_HOSTING,
  SYSTEEM_IMPACT,
  SYSTEEM_INLOGGEN,
  SYSTEEM_SOORTEN,
  SYSTEEM_TERUGVAL,
  SYSTEEM_UPDATES,
  ORG_KINDS,
  PARTNER_ACCESS,
  MailError,
  PlatformError,
  removeDomain,
  renameDomain,
  domainImpact,
  removeMember,
  renameOrganization,
  requestLoginLink,
  requestScan,
  requestRecheck,
  getRecheck,
  getScan,
  revokeInvitation,
  revokePartnerAccess,
  auditViaPartner,
  controleerMfaCode,
  getPartnerPortaal,
  klantToevoegen,
  partnerSessieNodig,
  startMfaInstellen,
  getPartnerCommissie,
  dienCommissiefactuurIn,
  ROLES,
  startEmailVerification,
  verifyDomainByDns,
  type Actor,
  type Platform,
  type Session,
  registerAuditSignup,
  createAuditAccount,
  createDeal,
  acceptDealNda,
  inviteToDeal,
  saveDealKoperPlan,
  uploadDealDocument,
  deleteDealDocument,
  uploadDealBibliotheek,
  magBewijsToevoegen,
  deleteDealBibliotheek,
  verbindDealGoogle,
  stopDealKoppeling,
  saveDealVragenlijst,
  acceptDealInvite,
  removeFromDeal,
  deleteDeal,
  getDealVoortgang,
  DEAL_ROLLEN,
} from '@qbicle/platform';
import { bodyLimit } from 'hono/body-limit';
import { createNodeNet, type Net } from '@qbicle/scanner';
import { setStartgidsStap, setWebsitePlatform, startProefMetBetaalmethode, zetBedrijfsprofiel, zetBedrijfskern, zetKritiek, zetNis2 } from '@qbicle/platform';
import { blokkeerLid, deblokkeerLid, listGeblokkeerd, verwijderGeblokkeerdLid } from '@qbicle/platform';
import { vraagOfferteAan } from '@qbicle/platform';
import { accepteerPartnervoorwaarden, bevestigItPartner, getJeItPartners, getPartnerAccount, getTeDoen, slaPartnerProfielOp } from '@qbicle/platform';
import { backupAan, backupAdres, getBackupOverzicht, magBackupAdresZien, registreerBackup } from '@qbicle/platform';
import { voegDkimSelectorToe } from '@qbicle/platform';
import { beoordeelAfzender, brevoBronKlopt, dmarcAan, geheimKlopt, getMailNamensJou, ontvangstAan, registreerDmarc, verwerkInkomend } from '@qbicle/platform';
import { GRENZEN as ONTVANGST_GRENZEN, leesBrevoWebhook, leesMime, OntvangstFout, type InkomendBericht } from '@qbicle/ontvangst';
import { eisDatalekcheck, bevestigDatalekAdres, getLosseAdressen, verwijderDatalekAdres, voegDatalekAdresToe, datalekAankondiging, datalekGratisAan, geldigHashBegin, nepPwnedFetch, pwnedPasswordsBereik, datalekZichtbaar, datalekBronFromEnv, getDatalekInstelling, getDatalekken, handelDatalekAf, setDatalekInstelling, vraagDatalekControleAan, DATALEK_RITMES, setWeekmail, setZelfopgave, weekmailAfmelden } from '@qbicle/platform';
import { addDomains, addMeldkanaal, removeMeldkanaal, wijzigMeldkanaal, testMeldkanaal, bevestigEmailKanaal, afmeldenEmailKanaal, KwetsbaarhedenTeller, beoordeelNagemaakt, beoordeelSignaal, herzieNagemaakt, wijsSuggestieAf, demoDataAllowed, findDnsHost, getAssetDetail, getDashboard, removeDemoData, seedDemoData, wpKoppeling, maakWpKoppelcode, trekWpKoppelingIn, koppelWpPlugin, ontvangWpOverzicht, zetWpBewaartermijnen } from '@qbicle/platform';
import { createTicket, recordUsage, TICKET_CATEGORIES } from '@qbicle/ops';
import { laadKennisbank, leerOverzicht } from '@qbicle/assistent';
import { assistentStatus, geefFeedback, legUit, naarSupport, recenteGesprekken, stelVraag, wisGesprekken, zetAssistent, type Assistent } from '@qbicle/assistent';
import {
  awsAccountSjabloon,
  awsOrganisatieSjabloon,
  AwsFout,
  AzureFout,
  beoordeelCloudflare,
  CloudflareFout,
  controleerAwsRol,
  controleerAzure,
  controleerSearchConsole,
  GoogleClient,
  GoogleFout,
  GraphClient,
  SEARCH_CONSOLE_SCOPES,
  searchConsoleFoutMelding,
  searchConsoleSleutel,
  searchConsoleZichtbaar,
  GraphFout,
  leesM365VoorOrganisatie,
  appsToegangAan,
  beoordeelAppsToegang,
  leesM365Accounts,
  leesM365AppsToegang,
  testAppsToegang,
  controleerKlantArn,
  echteKoppelingAan,
  externeIdVoor,
  koppelGeheim,
  KoppelingFout,
  KOPPELINGEN,
  laatsteVier,
  leesCloudflare,
  lijktCloudflareToken,
  PARTIJ_SOORTEN,
  qbicleAws,
  qbicleSleutels,
  teststandVoor,
  TokenCloudFout,
  vindIntegratie,
  vindKoppeling,
  verifieerCloudflareToken,
  vindTokenCloud,
  type KoppelingId,
} from '@qbicle/koppelingen';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { BEWIJS_METHODES, FREQUENTIES } from '@qbicle/poortscan';
import { SHODAN_METHODES, shodanMonitorAan, shodanWebhookUrl } from '@qbicle/shodan';
import { timingSafeEqual } from 'node:crypto';
import { bevestigShodanEigenAdres, controleerShodanBewijs, porShodanAdres, shodanOverzicht, verwijderShodanAdres, voegShodanAdressenToe } from '@qbicle/platform';

/**
 * Basis-API van Qbicle (JSON, /api/v1). Bewust los van een webframework
 * gehouden: deze Hono-app draait los (src/server.ts) en kan later één-op-één
 * achter Next.js-routes hangen.
 *
 * Beveiliging:
 * - Sessie in een cookie: __Host-, HttpOnly, Secure, SameSite=Lax.
 * - Elke wijzigende aanvraag (POST/PATCH/DELETE) moet JSON zijn en een Origin
 *   hebben die gelijk is aan de app (bescherming tegen CSRF).
 * - Alle invoer wordt gevalideerd; fouten verklappen niets over andere organisaties.
 */

export interface ApiOptions {
  /** Cookie alleen via https (uit te zetten voor lokaal testen zonder https). */
  secureCookies: boolean;
  /** Achter een vertrouwde proxy: neem het IP uit X-Forwarded-For. */
  trustProxy: boolean;
  /**
   * Publieke kwetsbaarhedenteller voor de website. Weggelaten: één teller die zelf
   * ophaalt (uit met QBICLE_TELLER_UIT=1). false: endpoint geeft 503.
   */
  teller?: KwetsbaarhedenTeller | false;
  /** Netwerk voor de gratis check (tests geven een nep-netwerk). Weggelaten: het echte netwerk. */
  gratisCheckNet?: Net;
}

type Vars = { session: Session | undefined; actor: Actor };
type Env = { Variables: Vars };

export const SESSION_COOKIE = '__Host-qbicle_sessie';
const DEV_SESSION_COOKIE = 'qbicle_sessie';
/** Koppelt een aanmelding bij Microsoft/Google aan deze browser (state, 10 minuten). */
export const OIDC_COOKIE = '__Host-qbicle_aanmelden';
const DEV_OIDC_COOKIE = 'qbicle_aanmelden';

const id = z.uuid();
const email = z.string().max(254);
const role = z.enum(ROLES);

/** Vinkje uit een formulier ('on') of een echte boolean. */
const vink = z.preprocess((v) => v === true || v === 'on' || v === 'true', z.boolean());

const schemas = {
  loginLink: z.object({ email }),
  token: z.object({ token: z.string().max(200) }),
  createOrg: z.object({ name: z.string().max(200), kind: z.enum(ORG_KINDS).default('klant') }),
  renameOrg: z.object({ name: z.string().max(200) }),
  changeRole: z.object({ role }),
  invite: z.object({ email, role: role.default('lezer') }),
  startgidsStap: z.object({ status: z.enum(['gedaan', 'overgeslagen', '']).nullish() }),
  meldingGelezen: z.object({ sleutel: z.string().max(200).optional() }),
  meldingenMail: z.object({ aan: z.union([z.boolean(), z.enum(['ja', 'nee'])]) }),
  supportVraag: z.object({
    onderwerp: z.string().trim().min(1).max(200),
    bericht: z.string().trim().min(1).max(5000),
    organisatie: z.string().max(40).optional(),
    categorie: z.enum(TICKET_CATEGORIES).optional(),
    pagina: z.string().max(300).optional(),
  }),
  contact: z.object({ naam: z.string().max(200).nullish(), email: z.string().max(320).nullish(), telefoon: z.string().max(40).nullish() }),
  createClient: z.object({ name: z.string().max(200) }),
  grantPartner: z.object({ partnerOrganizationId: id, access: z.enum(PARTNER_ACCESS).default('lezer'), abonnement: vink.optional() }),
  klantToevoegen: z.object({
    naam: z.string().max(200),
    pakket: z.string().max(40).nullish(),
    interval: z.enum(['maand', 'jaar']).nullish(),
    eigenaarEmail: z.string().max(254).nullish(),
  }),
  mfaCode: z.object({ code: z.string().max(12) }),
  partnerProfiel: z.object({
    kvk: z.string().max(20).nullish(),
    btwNummer: z.string().max(30).nullish(),
    adres: z.string().max(200).nullish(),
    postcode: z.string().max(10).nullish(),
    plaats: z.string().max(100).nullish(),
    website: z.string().max(200).nullish(),
    contactNaam: z.string().max(120).nullish(),
    contactEmail: z.string().max(254).nullish(),
    contactTelefoon: z.string().max(30).nullish(),
    iban: z.string().max(42).nullish(),
    ibanNaam: z.string().max(120).nullish(),
    factuurEmail: z.string().max(254).nullish(),
  }),
  partnerBevestigen: z.object({ ja: z.enum(['ja', 'nee']) }),
  commissiefactuur: z.object({
    factuurnummer: z.string().max(60),
    // Base64 van een pdf van hooguit 5 MB (de controle zelf zit in het platform).
    bestand: z.string().max(7_100_000),
    bestandnaam: z.string().max(200).nullish(),
  }),
  addDomain: z.object({ name: z.string().max(300) }),
  gratisCheck: z.object({ domein: z.string().max(300) }),
  emailVerify: z.object({ address: z.string().max(320), eigenAdres: z.string().max(320).optional() }),
  scan: z.object({ maxLevel: z.union([z.literal(0), z.literal(1)]).optional() }),
  signup: z.object({
    // Leeg bij registreren met Microsoft of Google: het adres komt dan van dat account.
    email: email.optional().default(''),
    organisatie: z.string().max(200),
    akkoord: z.union([z.boolean(), z.string().max(10)]).optional(),
    provider: z.enum(['microsoft', 'google', 'email', '']).optional(),
    pakket: z.string().max(40),
    interval: z.enum(BILLING_INTERVALS).default('jaar'),
    // Token van een gratis check ("Bewaar je stand"); ongeldig of verlopen = gewoon zonder.
    check: z.string().max(80).optional(),
    // Land en btw-nummer vragen we niet meer bij registreren, maar pas bij het afrekenen.
  }),
  checkout: z.object({ land: z.string().max(2).nullish(), btwNummer: z.string().max(30).nullish() }),
  proef: z.object({ pakket: z.string().max(40).nullish(), interval: z.enum(['maand', 'jaar']).nullish() }),
  subscription: z.object({ pakket: z.string().max(40), interval: z.enum(BILLING_INTERVALS) }),
  cancel: z.object({ reden: z.string().max(40).nullish(), toelichting: z.string().max(1000).nullish() }),
  invoiceRequest: z.object({ toelichting: z.string().max(600) }),
  // Offerte op maat (groep of holding). Velden los gecontroleerd in platform/offerte.ts; hier alleen de grenzen.
  offerte: z.object({
    naam: z.string().max(300).optional(),
    bedrijf: z.string().max(300).optional(),
    email: z.string().max(300).optional(),
    telefoon: z.string().max(60).optional(),
    domeinen: z.union([z.string().max(10), z.number()]).optional(),
    werkmaatschappijen: z.union([z.string().max(10), z.number()]).optional(),
    voorkeur: z.string().max(20).optional(),
    toelichting: z.string().max(4000).optional(),
    akkoord: z.union([z.boolean(), z.string().max(10)]).optional(),
    website: z.string().max(300).optional(),
    geopend: z.union([z.string().max(20), z.number()]).optional(),
    bron: z.string().max(40).optional(),
    taal: z.string().max(5).optional(),
  }),
  auditSignup: z.object({ email, organisatie: z.string().max(200), pakket: z.string().max(40), land: z.string().max(2).nullish(), btwNummer: z.string().max(30).nullish() }),
  auditAccount: z.object({ organisatie: z.string().max(200), land: z.string().max(2).nullish(), btwNummer: z.string().max(30).nullish() }),
  deal: z.object({
    account: id,
    pakket: z.string().max(40),
    codenaam: z.string().max(80),
    doelbedrijf: z.string().max(200),
    domeinen: z.array(z.string().max(300)).max(100),
    nda: z.union([z.boolean(), z.literal('on')]).optional().transform((v) => v === true || v === 'on'),
    bewaardagen: z.coerce.number().int().optional(),
  }),
  dealInvite: z.object({ email, rol: z.enum(DEAL_ROLLEN) }),
  // Platte velden uit het formulier; dealvragenlijst.ts houdt alleen bekende velden met geldige waarden over.
  // Bewijs in de kluis: documenten (≤5 MB) en lijsten met bibliotheken (≤3 MB), als base64.
  dealDocument: z.object({ onderwerp: z.string().max(40), bestand: z.string().max(7_100_000), bestandnaam: z.string().max(200).nullish() }),
  dealBibliotheek: z.object({ applicatie: z.string().max(80), bestand: z.string().max(4_200_000), bestandnaam: z.string().max(200).nullish(), osv: vink.optional() }),
  dealGoogle: z.object({ beheerder: z.string().max(254) }),
  dealVragenlijst: z.record(z.string().max(40), z.union([z.string().max(300), z.number()])).refine((o) => Object.keys(o).length <= 200),
  dealDelete: z.object({ bevestiging: z.string().max(80) }),
  billingDetails: z.object({
    naam: z.string().max(200).nullish(),
    email: z.string().max(254).nullish(),
    adres: z.string().max(400).nullish(),
    postcode: z.string().max(16).nullish(),
    plaats: z.string().max(100).nullish(),
    land: z.string().max(2).nullish(),
    kvk: z.string().max(20).nullish(),
    btwNummer: z.string().max(30).nullish(),
    referentie: z.string().max(100).nullish(),
  }),
  actie: z.object({
    status: z.enum(USER_TASK_STATUSES).optional(),
    note: z.string().max(2000).nullish(),
    reason: z.string().max(2000).nullish(),
    reasonKind: z.enum(UITSTEL_REDENEN).optional(),
    // Uit een formulier komt "90" als tekst.
    days: z.coerce.number().int().refine((n): n is UitstelDagen => (UITSTEL_DAGEN as readonly number[]).includes(n), 'Kies 30, 90 of 180 dagen.').optional(),
    // Een leeg keuzeveld in een formulier is "niemand".
    assignedTo: z.enum(['zelf', 'it-partner', 'webbouwer', 'hosting', '']).nullish(),
    assigneeName: z.string().max(200).nullish(),
    terugReden: z.string().max(500).nullish(),
  }),
  signaalOordeel: z.object({ oordeel: z.enum(['verwacht', 'niet_herkend']) }),
  cloudPartij: z.object({
    partijId: z.string().max(40).optional(),
    eigenNaam: z.string().max(120).optional(),
    soort: z.string().max(20).optional(),
    waarvoor: z.string().max(200).optional(),
    herkend: z.string().max(5).optional(),
  }),
  cloudPartijAfwijzen: z.object({ partijId: z.string().max(40) }),
  meldkanaal: z.object({
    soort: z.enum(['teams', 'slack', 'webhook', 'email']),
    naam: z.string().trim().max(80).optional(),
    adres: z.string().trim().min(6).max(2000),
    drempel: z.enum(['crit', 'warn']).optional(),
  }),
  ontvangerToken: z.object({ token: z.string().trim().min(20).max(64) }),
  datalekAdres: z.object({ adres: z.string().trim().min(3).max(320) }),
  datalekInstelling: z.object({ ritme: z.enum(DATALEK_RITMES as [string, ...string[]]), bijNieuwLek: vink }),
  datalekAanvraag: z.object({ domein: id }),
  dkimSelector: z.object({ selector: z.string().min(1).max(200) }),
  dmarcOordeel: z.object({ domainId: z.string().uuid(), sleutel: z.string().min(1).max(300), oordeel: z.enum(['van_ons', 'niet_van_ons', 'terug']) }),
  zelfopgave: z.object({ vraag: z.string().max(20), antwoord: z.string().max(10), toelichting: z.string().max(300).optional() }),
  meldkanaalWijzig: z.object({
    gepauzeerd: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).optional(),
    drempel: z.enum(['crit', 'warn']).optional(),
  }),
  testPayment: z.object({ uitkomst: z.enum(['betaald', 'mislukt', 'geannuleerd']) }),
  scanopdracht: z.object({
    naam: z.string().max(120),
    adressen: z.string().max(4000),
    frequentie: z.enum(FREQUENTIES),
    profiel: z.enum(['basis', 'uitgebreid']).default('basis'),
    vanaf: z.string().max(10),
    tot: z.string().max(10),
    uurVan: z.coerce.number().int().min(0).max(23),
    uurTot: z.coerce.number().int().min(0).max(23),
  }),
  scanbewijs: z.object({ methode: z.enum(BEWIJS_METHODES), mailNaar: z.string().max(320).optional() }),
  eigenServer: z.object({ bevestigd: vink }),
  shodanToevoegen: z.object({ adressen: z.string().trim().min(1).max(4000), bevestigd: vink }),
  shodanBewijs: z.object({ methode: z.enum(SHODAN_METHODES) }),
  kantooradres: z.object({ vastAlleenWij: vink.optional() }),
  modemKeuze: z.object({ keuze: z.string().min(1).max(40) }),
  scanTekenen: z.object({
    naam: z.string().max(200),
    functie: z.string().max(200),
    bevoegd: vink.default(false),
    impactGelezen: vink.default(false),
    akkoord: vink.default(false),
  }),
  systeem: z.object({
    naam: z.string().max(120),
    leverancier: z.string().max(120).nullish(),
    soort: z.enum(SYSTEEM_SOORTEN),
    hosting: z.enum(SYSTEEM_HOSTING).optional(),
    adres: z.string().max(300).nullish(),
    eigenaar: z.string().max(120).nullish(),
    impactUitval: z.enum(SYSTEEM_IMPACT),
    gegevens: z.array(z.enum(SYSTEEM_GEGEVENS)).max(4).optional(),
    inloggen: z.enum(SYSTEEM_INLOGGEN).optional(),
    updates: z.enum(SYSTEEM_UPDATES).optional(),
    verwerkersovereenkomst: z.enum(JA_NEE).optional(),
    datalocatie: z.enum(SYSTEEM_DATALOCATIE).optional(),
    terugval: z.enum(SYSTEEM_TERUGVAL).optional(),
    notities: z.string().max(1000).nullish(),
  }),
  testKoppeling: z.object({ uitkomst: z.enum(['gelukt', 'te_veel_rechten', 'mislukt']).default('gelukt') }),
  betaToestemming: z.object({ versie: z.string().min(1).max(100), akkoord: z.union([z.literal(true), z.literal('on'), z.literal('ja')]) }),
  awsControleren: z.object({ rolArn: z.string().max(300), soort: z.enum(['account', 'organisatie']).default('account') }),
  cloudflareControleren: z.object({ token: z.string().max(200) }),
  tokenControleren: z.object({ token: z.string().max(200) }),
};

export function clientIp(c: Context, trustProxy: boolean): string | null {
  if (trustProxy) {
    // Alleen het laatste adres komt van onze eigen proxy; de rest stuurt de bezoeker zelf mee.
    const last = c.req.header('x-forwarded-for')?.split(',').pop()?.trim();
    if (last) return last;
  }
  // @hono/node-server zet het adres van de verbinding in env.incoming.
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? null;
}

/** JSON van de WordPress-plug-in, hooguit 256 kB (een site met 500 plug-ins past daar ruim in). */
async function wpJson(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > 256_000) throw new PlatformError('ongeldige_invoer', 'Het overzicht is te groot.');
  try {
    const v = JSON.parse(text || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new PlatformError('ongeldige_invoer', 'De aanvraag is geen geldige JSON.');
  }
}

/**
 * Hooguit een paar grote uploads tegelijk per proces (lezen, base64, uitpakken kosten geheugen en CPU),
 * en per gebruiker en per deal één tegelijk; elke poging telt mee in een limiet per uur. Duurt een aanvraag langer dan UPLOAD_PLEK_MS (bijvoorbeeld heel
 * langzaam versturen), dan breken we de verbinding af; de plek komt pas vrij als de aanvraag echt
 * klaar is. Alleen als vangnet komt de plek in de procesteller na UPLOAD_VANGNET_MS toch vrij.
 * Rechten worden vóór het nemen van een plek gecontroleerd.
 */
const MAX_UPLOADS_TEGELIJK = 3;
const UPLOAD_PLEK_MS = 30_000;
const UPLOAD_VANGNET_MS = 120_000;
let uploadsBezig = 0;
const uploadsPerGebruiker = new Set<string>();
const uploadsPerDeal = new Set<string>();
export function neemUploadPlek(userId: string, dealId: string, afbreken: () => void, ms = { plek: UPLOAD_PLEK_MS, vangnet: UPLOAD_VANGNET_MS }): (() => void) | null {
  // Eén tegelijk per gebruiker én per deal: één deal (met zelf uitgenodigde accounts) krijgt nooit alle plekken.
  if (uploadsBezig >= MAX_UPLOADS_TEGELIJK || uploadsPerGebruiker.has(userId) || uploadsPerDeal.has(dealId)) return null;
  uploadsBezig++;
  uploadsPerGebruiker.add(userId);
  uploadsPerDeal.add(dealId);
  let telVrij = false;
  const procesVrij = () => {
    if (telVrij) return;
    telVrij = true;
    uploadsBezig--;
  };
  const teLang = setTimeout(afbreken, ms.plek);
  const vangnet = setTimeout(procesVrij, ms.vangnet);
  teLang.unref?.();
  vangnet.unref?.();
  return () => {
    clearTimeout(teLang);
    clearTimeout(vangnet);
    procesVrij();
    uploadsPerGebruiker.delete(userId);
    uploadsPerDeal.delete(dealId);
  };
}

/**
 * Minimumsnelheid: is er na UPLOAD_TRAAG_MS minder dan UPLOAD_TRAAG_BYTES binnen (en loopt de aanvraag nog),
 * dan breken we af. Zo houdt wie bijna niets verstuurt een plek geen 30 seconden vast.
 */
const UPLOAD_TRAAG_MS = 10_000;
const UPLOAD_TRAAG_BYTES = 100_000;
export function minimumSnelheid(
  incoming: { complete?: boolean; socket?: { bytesRead?: number } } | undefined,
  afbreken: () => void,
  ms = UPLOAD_TRAAG_MS,
  minBytes = UPLOAD_TRAAG_BYTES,
) {
  const start = incoming?.socket?.bytesRead ?? 0;
  const t = setTimeout(() => {
    // Al helemaal binnen (bijvoorbeeld een kleine lijst die nog bij OSV wordt getoetst): niet afbreken.
    if (incoming?.socket && !incoming.complete && (incoming.socket.bytesRead ?? 0) - start < minBytes) afbreken();
  }, ms);
  t.unref?.();
  return t;
}

/** Grens op de grootte van de aanvraag, vóórdat we iets in het geheugen lezen. */
const grens = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ fout: 'te_groot', bericht: 'Het bestand is te groot.' }, 413) });

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown = {};
  const text = await c.req.text();
  if (text) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new PlatformError('ongeldige_invoer', 'De aanvraag is geen geldige JSON.');
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join('.') || 'invoer';
    throw new PlatformError('ongeldige_invoer', `Ongeldige waarde voor ${field}.`);
  }
  return parsed.data;
}

function param(c: Context, name: string): string {
  const v = c.req.param(name);
  if (!v || !id.safeParse(v).success) throw new PlatformError('niet_gevonden', 'Dit onderdeel bestaat niet of je hebt er geen toegang toe.');
  return v;
}

/** Paden die de WordPress-plug-in aanroept: zonder Origin-header en zonder cookie. */
/** Ook de Qbicle Connector (server naar server, geen cookie; bewijs is de koppelcode of de sleutel). */
const WP_PLUGIN_PADEN = new Set(['/api/v1/wp/koppelen', '/api/v1/wp/overzicht', '/api/v1/connector/koppelen', '/api/v1/connector/overzicht']);
/**
 * Webhook van de betaalprovider (Mollie): server naar server, als formulier (id=tr_...), zonder
 * Origin of cookie. Veilig omdat we de inhoud niet vertrouwen: we halen de betaling zelf op bij Mollie.
 */
const BETAAL_WEBHOOK_PAD = '/api/v1/betalingen/webhook';
/**
 * Seintje van Shodan Monitor (vlag QBICLE_SHODAN_MONITOR): server naar server, met een geheim in het
 * pad. Ook hier vertrouwen we de inhoud niet: we zetten alleen het adres vooraan in de rij.
 */
const SHODAN_MONITOR_PAD = /^\/api\/v1\/shodan\/monitor\/[A-Za-z0-9_-]{24,}$/;
/** Ontvangstadres: Brevo (of onze eigen mailserver) stuurt zonder Origin; het geheim is het bewijs. */
const ONTVANGST_PADEN = new Set(['/api/v1/ontvangst/brevo', '/api/v1/ontvangst/mime']);

export function createApi(p: Platform & { assistent?: Assistent | null }, opts: ApiOptions): Hono<Env> {
  // Verwerkers voor het ontvangstadres (doen niets zolang hun eigen vlag uit staat).
  registreerDmarc();
  registreerBackup();
  const app = new Hono<Env>();
  const cookieName = opts.secureCookies ? SESSION_COOKIE : DEV_SESSION_COOKIE;
  const oidcCookieName = opts.secureCookies ? OIDC_COOKIE : DEV_OIDC_COOKIE;
  // Lax: de cookie gaat mee als Microsoft/Google de browser terugstuurt (gewone link, GET).
  const setOidcCookie = (c: Context, state: string) =>
    setCookie(c, oidcCookieName, state, { httpOnly: true, secure: opts.secureCookies, sameSite: 'Lax', path: '/', maxAge: 600 });
  // Qbicle Audit kan op een eigen subdomein draaien (audit.qbicle.nl): die herkomst is ook van ons.
  const allowedOrigins = new Set([new URL(p.config.appOrigin).origin, ...(p.config.auditOrigin ? [new URL(p.config.auditOrigin).origin] : [])]);

  // Publieke routes (/api/v1/publiek/*) mag de website vanaf een ander domein lezen.
  const striktHeaders = secureHeaders({ crossOriginResourcePolicy: 'same-origin' });
  const publiekHeaders = secureHeaders({ crossOriginResourcePolicy: 'cross-origin' });
  app.use('*', (c, next) => (c.req.path.startsWith('/api/v1/publiek/') ? publiekHeaders(c, next) : striktHeaders(c, next)));
  app.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.has('cache-control')) c.header('Cache-Control', 'no-store');
  });

  // CSRF: wijzigende aanvragen alleen als JSON en vanaf onze eigen app.
  // Uitzondering: de WordPress-plug-in (server naar server, geen cookie; bewijs is de code of de sleutel),
  // de betaalwebhook en het ontvangstadres (geheim in de URL).
  app.use('*', async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !WP_PLUGIN_PADEN.has(c.req.path) && c.req.path !== BETAAL_WEBHOOK_PAD && !SHODAN_MONITOR_PAD.test(c.req.path) && !ONTVANGST_PADEN.has(c.req.path)) {
      const origin = c.req.header('origin');
      if (!origin || !allowedOrigins.has(origin)) {
        return c.json({ fout: 'geen_toegang', bericht: 'Aanvraag van een onbekende herkomst geweigerd.' }, 403);
      }
      const ct = c.req.header('content-type') ?? '';
      if (!ct.toLowerCase().startsWith('application/json')) {
        return c.json({ fout: 'ongeldige_invoer', bericht: 'Stuur de aanvraag als application/json.' }, 415);
      }
    }
    await next();
  });

  app.use('*', async (c, next) => {
    const session = await authenticate(p, getCookie(c, cookieName));
    c.set('session', session);
    c.set('actor', {
      userId: session?.user.id ?? null,
      email: session?.user.email,
      ip: clientIp(c, opts.trustProxy),
      userAgent: c.req.header('user-agent') ?? null,
    });
    await next();
  });

  const requireUser: MiddlewareHandler<Env> = async (c, next) => {
    if (!c.get('session')) throw new PlatformError('niet_ingelogd', 'Log eerst in.');
    await next();
  };
  const user = (c: Context<Env>) => {
    const s = c.get('session')!;
    return { ...c.get('actor'), userId: s.user.id, email: s.user.email };
  };
  // Onderdelen die niet in elk pakket zitten (Qbicle Start, basisaccount; zie platform/pakketfuncties.ts).
  // Eerst lezen-recht, zodat een buitenstaander niets over het pakket van een ander te weten komt.
  const inPakket =
    (f: PakketFunctie): MiddlewareHandler<Env> =>
    async (c, next) => {
      const org = c.req.param('org') ?? '';
      await authorize(p.pool, user(c).userId, org, 'org:lezen');
      await eisFunctie(p, org, f);
      await next();
    };

  app.onError((err, c) => {
    if (err instanceof PlatformError) {
      return c.json({ fout: err.code, bericht: err.message, ...(err.upgrade ? { upgrade: err.upgrade } : {}) }, err.status as 400);
    }
    if (err instanceof MailError) {
      // Niet stil slikken: de gebruiker ziet dat er geen mail is gekomen, de reden staat in de
      // log en in de cockpit (mail_event + foutenlijst via LoggingMailer).
      console.error(`Mail niet verstuurd: ${err.message}`);
      return c.json(
        { fout: 'mail_mislukt', bericht: 'De mail kon niet worden verstuurd. Probeer het over een paar minuten opnieuw; lukt het dan nog niet, neem contact met ons op.' },
        502,
      );
    }
    console.error(err);
    return c.json({ fout: 'serverfout', bericht: 'Er ging iets mis. Probeer het later opnieuw.' }, 500);
  });
  app.notFound((c) => c.json({ fout: 'niet_gevonden', bericht: 'Onbekend adres.' }, 404));

  const v1 = new Hono<Env>();

  // Partnerportaal (vlag QBICLE_PARTNERPORTAAL): wie via een IT-partner bij een klant komt, heeft
  // eerst een sterke sessie nodig (tweestapsverificatie). Uit: alles zoals voorheen.
  const eisPartnerMfa: MiddlewareHandler<Env> = async (c, next) => {
    const s = c.get('session');
    const org = c.req.param('org');
    if (s && org && id.safeParse(org).success && (await partnerSessieNodig(p, s, org))) {
      throw new PlatformError('geen_toegang', 'Bevestig eerst met de code uit je authenticator-app. Ga naar het partnerportaal.');
    }
    await next();
  };
  v1.use('/organisaties/:org', eisPartnerMfa);
  v1.use('/organisaties/:org/*', eisPartnerMfa);

  // Gebruiksmeting: geslaagde API-aanroepen per klant, per dag en per route (cockpit).
  // Alleen na een geslaagd antwoord, zodat niemand de teller van een andere klant kan ophogen.
  v1.use('/organisaties/:org/*', async (c, next) => {
    await next();
    const org = c.req.param('org');
    if (c.res.status < 400 && org && id.safeParse(org).success) {
      const feature = `${c.req.method} ${c.req.routePath.replace(/^\/api\/v1/, '')}`.slice(0, 80);
      recordUsage(p.pool, { organizationId: org, metric: 'api', feature }).catch((err) => console.error('Meting mislukt:', err));
    }
  });

  v1.get('/gezond', (c) => c.json({ ok: true }));

  // Publieke kwetsbaarhedenteller (website) ------------------------------------------
  // Geen klantgegevens, geen cookies nodig. Bezoekers krijgen een gecachete stand; de
  // server haalt de bronnen zelf op (NCSC-NL, NVD, CISA KEV), nooit de bezoeker.
  const teller =
    opts.teller === false ? null : (opts.teller ?? (process.env.QBICLE_TELLER_UIT === '1' ? null : new KwetsbaarhedenTeller({
      nvdApiKey: process.env.QBICLE_NVD_API_KEY || undefined,
      log: (m) => console.warn(m),
    })));
  v1.get('/publiek/kwetsbaarheden-per-uur', async (c) => {
    c.header('Access-Control-Allow-Origin', '*');
    const antwoord = teller ? await teller.antwoord() : null;
    if (!antwoord) {
      c.header('Cache-Control', 'public, max-age=60');
      return c.json({ fout: 'niet_beschikbaar', bericht: 'De teller is even niet beschikbaar.' }, 503);
    }
    c.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    return c.json(antwoord);
  });

  // Inloggen ------------------------------------------------------------------
  v1.post('/auth/inloglink', async (c) => {
    const { email } = await body(c, schemas.loginLink);
    await requestLoginLink(p, email, c.get('actor'));
    return c.json({ bericht: 'Als dit adres bij ons bekend is of nieuw is, staat er binnen een minuut een inloglink in je mail.' }, 202);
  });

  v1.post('/auth/inloggen', async (c) => {
    const { token } = await body(c, schemas.token);
    const result = await login(p, token, c.get('actor'));
    setCookie(c, cookieName, result.sessionToken, {
      httpOnly: true,
      secure: opts.secureCookies,
      sameSite: 'Lax',
      path: '/',
      expires: result.session.expiresAt,
    });
    // Openstaande registratie voor dit adres? Dan nu de organisatie en de proef aanmaken.
    const u = result.session.user;
    const registratie = await completeSignup(p, { ...c.get('actor'), userId: u.id, email: u.email });
    return c.json({ gebruiker: u, nieuw: result.isNewUser, registratie: registratie ?? null });
  });

  // Inloggen met Microsoft of Google: stap 1 (doorsturen) en stap 2 (terugkomen).
  v1.post('/auth/:provider/start', async (c) => {
    const provider = c.req.param('provider');
    if (!isOidcProvider(provider)) throw new PlatformError('niet_gevonden', 'Onbekend adres.');
    const r = await startOidc(p, { provider, mode: 'inloggen' }, c.get('actor'));
    setOidcCookie(c, r.state);
    return c.json({ doorsturen: r.url });
  });

  v1.get('/auth/:provider/terug', async (c) => {
    const provider = c.req.param('provider');
    if (!isOidcProvider(provider)) return c.redirect('/inloggen', 302);
    const state = c.req.query('state') ?? '';
    const cookieState = getCookie(c, oidcCookieName);
    deleteCookie(c, oidcCookieName, { path: '/', secure: opts.secureCookies });
    const terug = async (fout: string) => {
      const mode = await oidcMode(p, state).catch(() => undefined);
      return c.redirect(`${mode === 'registreren' ? '/aanmelden' : '/inloggen'}?fout=${fout}`, 302);
    };
    // Geannuleerd of geweigerd bij Microsoft/Google.
    if (c.req.query('error')) return terug('geannuleerd');
    const code = c.req.query('code') ?? '';
    const test =
      code === 'test'
        ? { email: c.req.query('test_email') ?? '', verified: c.req.query('test_geverifieerd') === 'aan', name: c.req.query('test_naam') || 'Test Gebruiker' }
        : undefined;
    let r: Awaited<ReturnType<typeof finishOidc>>;
    try {
      if (!code || code.length > 4000) throw new PlatformError('verlopen', 'Aanmelden is niet gelukt.');
      r = await finishOidc(p, { provider, code, state, cookieState, test }, c.get('actor'));
    } catch (err) {
      if (err instanceof PlatformError) {
        if (err.code === 'te_veel_verzoeken') return terug('te-veel');
        if (err.code === 'ongeldige_invoer' && /e-mailadres/.test(err.message)) return terug('geen-adres');
        return terug('verlopen');
      }
      if (err instanceof MailError) return terug('mail');
      throw err;
    }
    if (r.soort === 'geen_account') return c.redirect('/aanmelden?melding=geen-account', 302);
    if (r.soort === 'check_mail') return c.redirect(r.mode === 'registreren' ? '/aanmelden/check-je-mail' : '/inloggen/check-je-mail', 302);
    setCookie(c, cookieName, r.sessionToken, { httpOnly: true, secure: opts.secureCookies, sameSite: 'Lax', path: '/', expires: r.session.expiresAt });
    const reg = r.registratie;
    if (reg) {
      const dest = reg.product === 'audit' ? 'audit/bestellen' : reg.bestaand ? 'overzicht?al-bekend' : 'welkom';
      return c.redirect(`/o/${reg.organizationId}/${dest}`, 302);
    }
    return c.redirect('/overzicht', 302);
  });

  v1.post('/auth/uitloggen', requireUser, async (c) => {
    await logout(p, c.get('session')!, c.get('actor'));
    deleteCookie(c, cookieName, { path: '/', secure: opts.secureCookies });
    return c.body(null, 204);
  });

  v1.post('/auth/overal-uitloggen', requireUser, async (c) => {
    const u = user(c);
    const n = await logoutEverywhere(p, u.userId, u);
    deleteCookie(c, cookieName, { path: '/', secure: opts.secureCookies });
    return c.json({ sessiesBeeindigd: n });
  });

  v1.get('/ik', requireUser, async (c) => {
    const s = c.get('session')!;
    return c.json({ gebruiker: s.user, organisaties: await listOrganizationsForUser(p, s.user.id) });
  });

  // Organisaties ----------------------------------------------------------------
  v1.post('/organisaties', requireUser, async (c) => {
    const input = await body(c, schemas.createOrg);
    return c.json(await createOrganization(p, user(c), input), 201);
  });
  v1.get('/organisaties/:org', requireUser, async (c) => c.json(await getOrganization(p, user(c).userId, param(c, 'org'))));
  v1.patch('/organisaties/:org', requireUser, async (c) => {
    const { name } = await body(c, schemas.renameOrg);
    return c.json(await renameOrganization(p, user(c), param(c, 'org'), name));
  });

  // Bedrijfsprofiel: branche en aantal medewerkers (optioneel).
  v1.put('/organisaties/:org/bedrijfsprofiel', requireUser, async (c) => {
    const input = await body(c, z.object({ branche: z.string().max(40).optional(), medewerkers: z.string().max(10).optional() }));
    return c.json(await zetBedrijfsprofiel(p, user(c), param(c, 'org'), input));
  });

  // NIS2 / Cyberbeveiligingswet: de klant zegt zelf of het geldt (optioneel).
  v1.put('/organisaties/:org/nis2', requireUser, async (c) => {
    const input = await body(c, z.object({ keuze: z.string().max(20) }));
    return c.json(await zetNis2(p, user(c), param(c, 'org'), input.keuze));
  });

  // Lege organisatie verwijderen: alleen de eigenaar, alleen zonder gegevens, betaalgeschiedenis
  // of andere gebruikers, en alleen met een expliciete bevestiging (zie orgbeheer.ts).
  v1.delete('/organisaties/:org', requireUser, async (c) => {
    const input = await body(c, z.object({ bevestigd: z.union([z.literal('ja'), z.literal(true)]).optional(), bevestiging: z.string().max(300).optional() }));
    const r = await deleteOrganization(p, user(c), param(c, 'org'), { bevestigd: input.bevestigd !== undefined, naam: input.bevestiging });
    return c.json({ verwijderd: r.name });
  });

  // Twee organisaties met dezelfde naam samenvoegen (vlag QBICLE_ORG_SAMENVOEGEN): alles van
  // :org gaat naar `naar`, daarna verdwijnt de lege kopie. Alleen met bevestiging (orgbeheer.ts).
  v1.post('/organisaties/:org/samenvoegen', requireUser, async (c) => {
    const input = await body(
      c,
      z.object({ naar: z.string().max(40), bevestigd: z.union([z.literal('ja'), z.literal(true)]).optional(), toegang: z.string().max(64) }),
    );
    const r = await mergeOrganizations(p, user(c), param(c, 'org'), input.naar, { bevestigd: input.bevestigd !== undefined, toegang: input.toegang });
    return c.json(r);
  });

  // Leden en uitnodigingen ----------------------------------------------------------
  v1.get('/organisaties/:org/leden', requireUser, async (c) => c.json(await listMembers(p, user(c).userId, param(c, 'org'))));
  v1.patch('/organisaties/:org/leden/:user', requireUser, async (c) => {
    const { role } = await body(c, schemas.changeRole);
    await changeMemberRole(p, user(c), param(c, 'org'), param(c, 'user'), role);
    return c.body(null, 204);
  });
  v1.delete('/organisaties/:org/leden/:user', requireUser, async (c) => {
    await removeMember(p, user(c), param(c, 'org'), param(c, 'user'));
    return c.body(null, 204);
  });
  // Contactpersonen (geen gebruikers: wie we bereiken bij een lek of een factuurvraag).
  v1.get('/organisaties/:org/contactpersonen', requireUser, async (c) => c.json(await listContacts(p, user(c).userId, param(c, 'org'))));
  v1.put('/organisaties/:org/contactpersonen/:soort', requireUser, async (c) => {
    const input = await body(c, schemas.contact);
    return c.json(await setContact(p, user(c), param(c, 'org'), c.req.param('soort') ?? '', input));
  });
  // Aan de slag: "Klaar", "Gebruiken we niet", "Niet meer tonen" of terugzetten (lege status).
  v1.put('/organisaties/:org/startgids/:stap', requireUser, async (c) => {
    const input = await body(c, schemas.startgidsStap);
    await setStartgidsStap(p, user(c), param(c, 'org'), c.req.param('stap') ?? '', input.status ? input.status : null);
    return c.body(null, 204);
  });
  v1.delete('/organisaties/:org/contactpersonen/:soort', requireUser, async (c) => {
    await removeContact(p, user(c), param(c, 'org'), c.req.param('soort') ?? '');
    return c.body(null, 204);
  });

  // Blokkeren in plaats van verwijderen: direct geen toegang, wel terug te zetten.
  v1.get('/organisaties/:org/geblokkeerd', requireUser, async (c) => c.json(await listGeblokkeerd(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/leden/:user/blokkeren', requireUser, async (c) => {
    await blokkeerLid(p, user(c), param(c, 'org'), param(c, 'user'));
    return c.json({ ok: true });
  });
  v1.post('/organisaties/:org/geblokkeerd/:user/terugzetten', requireUser, async (c) => {
    await deblokkeerLid(p, user(c), param(c, 'org'), param(c, 'user'));
    return c.json({ ok: true });
  });
  v1.delete('/organisaties/:org/geblokkeerd/:user', requireUser, async (c) => {
    await verwijderGeblokkeerdLid(p, user(c), param(c, 'org'), param(c, 'user'));
    return c.body(null, 204);
  });
  v1.get('/organisaties/:org/uitnodigingen', requireUser, async (c) => c.json(await listInvitations(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/uitnodigingen', requireUser, async (c) => {
    const input = await body(c, schemas.invite);
    return c.json(await inviteMember(p, user(c), param(c, 'org'), input), 201);
  });
  v1.delete('/organisaties/:org/uitnodigingen/:inv', requireUser, async (c) => {
    await revokeInvitation(p, user(c), param(c, 'org'), param(c, 'inv'));
    return c.body(null, 204);
  });
  v1.post('/uitnodigingen/accepteren', requireUser, async (c) => {
    const { token } = await body(c, schemas.token);
    return c.json(await acceptInvitation(p, user(c), token));
  });

  // Tweestapsverificatie (authenticator-app) -----------------------------------------
  v1.post('/mfa/instellen', requireUser, async (c) => c.json(await startMfaInstellen(p, c.get('session')!)));
  v1.post('/mfa/code', requireUser, async (c) => {
    const { code } = await body(c, schemas.mfaCode);
    return c.json(await controleerMfaCode(p, user(c), c.get('session')!, code));
  });

  // Partnerportaal ----------------------------------------------------------------------
  v1.get('/partners/:partner/portaal', requireUser, async (c) => c.json(await getPartnerPortaal(p, c.get('session')!, param(c, 'partner'))));
  v1.post('/partners/:partner/klanten', requireUser, async (c) => {
    const input = await body(c, schemas.klantToevoegen);
    return c.json(await klantToevoegen(p, user(c), c.get('session')!, param(c, 'partner'), input), 201);
  });

  // Partneromgeving: account (alleen eigenaar), te doen, voorwaarden.
  v1.get('/partners/:partner/account', requireUser, async (c) => c.json(await getPartnerAccount(p, c.get('session')!, param(c, 'partner'))));
  v1.put('/partners/:partner/account', requireUser, async (c) => {
    const input = await body(c, schemas.partnerProfiel);
    return c.json(await slaPartnerProfielOp(p, user(c), c.get('session')!, param(c, 'partner'), input));
  });
  v1.post('/partners/:partner/voorwaarden', requireUser, async (c) =>
    c.json(await accepteerPartnervoorwaarden(p, user(c), c.get('session')!, param(c, 'partner'))),
  );
  v1.get('/partners/:partner/te-doen', requireUser, async (c) => c.json(await getTeDoen(p, c.get('session')!, param(c, 'partner'))));

  v1.get('/partners/:partner/commissie', requireUser, async (c) => {
    const r = await getPartnerCommissie(p, c.get('session')!, param(c, 'partner'));
    return c.json(r);
  });
  v1.post('/partners/:partner/commissie/facturen', requireUser, async (c) => {
    const input = await body(c, schemas.commissiefactuur);
    return c.json(
      await dienCommissiefactuurIn(p, user(c), c.get('session')!, param(c, 'partner'), {
        factuurnummer: input.factuurnummer,
        bestandBase64: input.bestand,
        bestandsnaam: input.bestandnaam ?? null,
      }),
      201,
    );
  });

  // IT-partners en klanten ------------------------------------------------------------
  v1.get('/organisaties/:org/klanten', requireUser, async (c) => c.json(await listClients(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/klanten', requireUser, async (c) => {
    const input = await body(c, schemas.createClient);
    return c.json(await createClientForPartner(p, user(c), param(c, 'org'), input), 201);
  });
  v1.get('/organisaties/:org/partners', requireUser, async (c) => c.json(await listPartners(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/partners', requireUser, async (c) => {
    const input = await body(c, schemas.grantPartner);
    return c.json(
      await grantPartnerAccess(p, user(c), param(c, 'org'), { partnerOrgId: input.partnerOrganizationId, access: input.access, abonnement: input.abonnement ?? false }),
      201,
    );
  });
  // Je IT-partner: de klant ziet wie zijn IT-partner is en bevestigt de koppeling (alleen eigenaar).
  v1.get('/organisaties/:org/it-partner', requireUser, async (c) => c.json(await getJeItPartners(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/partners/:partner/bevestigen', requireUser, async (c) => {
    const { ja } = await body(c, schemas.partnerBevestigen);
    await bevestigItPartner(p, user(c), param(c, 'org'), param(c, 'partner'), ja === 'ja');
    return c.json({ ok: true });
  });
  v1.delete('/organisaties/:org/partners/:partner', requireUser, async (c) => {
    await revokePartnerAccess(p, user(c), param(c, 'org'), param(c, 'partner'));
    return c.body(null, 204);
  });

  // Domeinen en verificatie -----------------------------------------------------------
  v1.get('/organisaties/:org/domeinen', requireUser, async (c) => c.json(await listDomains(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/domeinen', requireUser, async (c) => {
    const input = await body(c, schemas.addDomain);
    return c.json(await addDomain(p, user(c), param(c, 'org'), input), 201);
  });
  v1.post('/organisaties/:org/domeinen/lijst', requireUser, async (c) => {
    const input = await body(c, z.object({ domeinen: z.union([z.string().max(5000), z.array(z.string().max(300)).max(100)]) }));
    const resultaten = await addDomains(p, user(c), param(c, 'org'), input.domeinen);
    const ongeldig = resultaten.filter((r) => r.status === 'ongeldig').map((r) => r.invoer);
    return c.json({
      aantal: resultaten.filter((r) => r.status === 'toegevoegd').length,
      bestaatAl: resultaten.filter((r) => r.status === 'bestaat_al').length,
      ongeldigTekst: ongeldig.join(', '),
      // Nooit stil overslaan: per domein waarom het niet is toegevoegd.
      eldersTekst: resultaten.filter((r) => r.status === 'in_eigen_organisatie').map((r) => r.domein).join(','),
      bevestigdTekst: resultaten.filter((r) => r.status === 'elders_bevestigd').map((r) => r.domein).join(','),
      resultaten,
    }, 201);
  });
  v1.post('/organisaties/:org/domeinen/verplaatsen', requireUser, async (c) => {
    const input = await body(c, z.object({ domeinId: z.string().max(64), bevestigd: z.string().max(10).optional() }));
    if (!input.bevestigd) throw new PlatformError('ongeldige_invoer', 'Vink aan dat je het domein wilt verplaatsen.');
    return c.json(await moveDomain(p, user(c), param(c, 'org'), input.domeinId));
  });
  v1.post('/organisaties/:org/domeinen/suggesties/afwijzen', requireUser, async (c) => {
    const input = await body(c, z.object({ domein: z.string().min(3).max(300) }));
    await wijsSuggestieAf(p, user(c), param(c, 'org'), input.domein);
    return c.json({ ok: true });
  });
  // Nagemaakte domeinen: "van ons" (komt onbevestigd bij de eigen domeinen) of "niet van ons".
  v1.post('/organisaties/:org/nagemaakt/beoordelen', requireUser, async (c) => {
    const input = await body(c, z.object({ domein: z.string().min(3).max(300), oordeel: z.enum(['van_ons', 'niet_van_ons']) }));
    return c.json(await beoordeelNagemaakt(p, user(c), param(c, 'org'), input));
  });
  v1.post('/organisaties/:org/nagemaakt/herzien', requireUser, async (c) => {
    const input = await body(c, z.object({ domein: z.string().min(3).max(300) }));
    await herzieNagemaakt(p, user(c), param(c, 'org'), input);
    return c.json({ ok: true });
  });
  v1.get('/organisaties/:org/domeinen/:dom', requireUser, async (c) =>
    c.json(await getDomain(p, user(c).userId, param(c, 'org'), param(c, 'dom'))),
  );
  v1.delete('/organisaties/:org/domeinen/:dom', requireUser, async (c) => {
    const input = await body(c, z.object({ bevestiging: z.string().max(300) }));
    return c.json(await removeDomain(p, user(c), param(c, 'org'), param(c, 'dom'), input));
  });
  v1.patch('/organisaties/:org/domeinen/:dom', requireUser, async (c) => {
    const input = await body(c, z.object({ naam: z.string().min(1).max(300) }));
    return c.json(await renameDomain(p, user(c), param(c, 'org'), param(c, 'dom'), { name: input.naam }));
  });
  v1.get('/organisaties/:org/domeinen/:dom/gevolgen', requireUser, async (c) =>
    c.json(await domainImpact(p, user(c).userId, param(c, 'org'), param(c, 'dom'))),
  );
  v1.get('/organisaties/:org/domeinen/:dom/dns-beheer', requireUser, async (c) =>
    c.json(await findDnsHost(p, user(c).userId, param(c, 'org'), param(c, 'dom'))),
  );
  v1.post('/organisaties/:org/domeinen/:dom/verificatie/dns', requireUser, async (c) =>
    c.json(await verifyDomainByDns(p, user(c), param(c, 'org'), param(c, 'dom'))),
  );
  v1.post('/organisaties/:org/domeinen/:dom/verificatie/email', requireUser, async (c) => {
    const input = await body(c, schemas.emailVerify);
    // De web-app stuurt "ander" plus het zelf ingevulde adres.
    const address = input.address === 'ander' ? (input.eigenAdres ?? '') : input.address;
    await startEmailVerification(p, user(c), param(c, 'org'), param(c, 'dom'), address);
    return c.json({ bericht: `We hebben een bevestigingslink gestuurd naar ${address.trim().toLowerCase()}.` }, 202);
  });
  // Zonder inloggen: wie de beheermailbox leest, bevestigt.
  v1.post('/domeinverificatie/bevestigen', async (c) => {
    const { token } = await body(c, schemas.token);
    return c.json(await confirmEmailVerification(p, token, c.get('actor')));
  });

  // Scans -------------------------------------------------------------------------
  v1.post('/organisaties/:org/domeinen/:dom/scans', requireUser, async (c) => {
    const input = await body(c, schemas.scan);
    const opts = input.maxLevel === undefined ? {} : { maxLevel: input.maxLevel };
    return c.json(await requestScan(p, user(c), param(c, 'org'), param(c, 'dom'), opts), 202);
  });

  // "Ik heb het gedaan, controleer nu": alleen de check van deze ene bevinding opnieuw.
  v1.post('/organisaties/:org/bevindingen/:finding/hercontrole', requireUser, async (c) =>
    c.json(await requestRecheck(p, user(c), param(c, 'org'), param(c, 'finding')), 202),
  );
  v1.get('/organisaties/:org/hercontroles/:scan', requireUser, async (c) => c.json(await getRecheck(p, user(c).userId, param(c, 'org'), param(c, 'scan'))));

  // Live voortgang van één scan (de scanpagina vraagt dit elke paar seconden op).
  v1.get('/organisaties/:org/scans/:scan', requireUser, async (c) => c.json(await getScan(p, user(c).userId, param(c, 'org'), param(c, 'scan'))));

  // Checklist: acties afvinken (zie packages/platform/src/acties.ts).
  v1.get('/organisaties/:org/acties', requireUser, async (c) => c.json(await getChecklist(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/acties/:actie', requireUser, async (c) => {
    const key = c.req.param('actie');
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(key)) throw new PlatformError('niet_gevonden', 'Deze actie bestaat niet.');
    const { assignedTo, ...rest } = await body(c, schemas.actie);
    await updateTask(p, user(c), param(c, 'org'), key, { ...rest, ...(assignedTo === undefined ? {} : { assignedTo: assignedTo || null }) });
    return c.json({ ok: true });
  });

  // Dashboard -------------------------------------------------------------------------
  v1.get('/organisaties/:org/dashboard', requireUser, async (c) => c.json(await getDashboard(p, user(c).userId, param(c, 'org'))));
  v1.get('/organisaties/:org/assets/:asset', requireUser, async (c) =>
    c.json(await getAssetDetail(p, user(c).userId, param(c, 'org'), param(c, 'asset'))),
  );
  // "Deze site draait op Wix. Klopt dat?" De keuze van de klant gaat voor op de herkenning.
  v1.post('/organisaties/:org/assets/:asset/platform', requireUser, async (c) => {
    const input = await body(c, z.object({ actie: z.enum(['klopt', 'keuze']), keuze: z.string().max(40).optional() }));
    const k = input.actie === 'klopt' ? { klopt: true as const } : input.keuze === 'herkennen' ? { herkennen: true as const } : { keuze: input.keuze ?? '' };
    return c.json(await setWebsitePlatform(p, user(c), param(c, 'org'), param(c, 'asset'), k));
  });
  // Bedrijfscontext: de klant zegt of een asset bedrijfskritisch is (scoremodel v0.9).
  v1.post('/organisaties/:org/assets/:asset/kritiek', requireUser, async (c) => {
    const input = await body(c, z.object({ kritiek: z.enum(['ja', 'nee', 'automatisch']) }));
    await zetKritiek(p, user(c), param(c, 'org'), param(c, 'asset'), input.kritiek === 'automatisch' ? null : input.kritiek);
    return c.json({ ok: true });
  });
  // "Waar draait je bedrijf op?" in één keer: aangevinkt telt zwaarder, de rest niet.
  v1.put('/organisaties/:org/bedrijfskern', requireUser, async (c) => {
    const input = await body(c, z.object({ ja: z.array(z.string()).max(200).default([]), getoond: z.array(z.string()).max(200).default([]) }));
    return c.json(await zetBedrijfskern(p, user(c), param(c, 'org'), { ja: input.ja, nee: input.getoond.filter((id) => !input.ja.includes(id)) }));
  });
  // WordPress-plug-in ---------------------------------------------------------------
  v1.get('/organisaties/:org/assets/:asset/wordpress', requireUser, async (c) =>
    c.json(await wpKoppeling(p, user(c).userId, param(c, 'org'), param(c, 'asset'))),
  );
  v1.post('/organisaties/:org/assets/:asset/wordpress/koppelcode', requireUser, async (c) =>
    c.json(await maakWpKoppelcode(p, user(c), param(c, 'org'), param(c, 'asset')), 201),
  );
  v1.put('/organisaties/:org/assets/:asset/wordpress/bewaartermijnen', requireUser, async (c) =>
    c.json(await zetWpBewaartermijnen(p, user(c), param(c, 'org'), param(c, 'asset'), await body(c, z.record(z.string(), z.unknown())))),
  );
  v1.delete('/organisaties/:org/assets/:asset/wordpress', requireUser, async (c) => {
    await trekWpKoppelingIn(p, user(c), param(c, 'org'), param(c, 'asset'));
    return c.json({ ok: true });
  });
  v1.post('/wp/koppelen', async (c) => {
    const raw = await wpJson(c);
    return c.json(await koppelWpPlugin(p, { code: raw.code, site: raw.site, pluginVersie: raw.pluginVersie }, c.get('actor').ip ?? null), 201);
  });
  v1.post('/wp/overzicht', async (c) => {
    const sleutel = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    return c.json(await ontvangWpOverzicht(p, sleutel, await wpJson(c)));
  });

  // Qbicle Connector (bèta, achter de vlag QBICLE_CONNECTOR=aan) -----------------------
  v1.get('/organisaties/:org/netwerken', requireUser, async (c) => c.json(await listNetwerken(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/netwerken', requireUser, inPakket('servers'), async (c) =>
    c.json(await maakNetwerk(p, user(c), param(c, 'org'), await body(c, z.object({ naam: z.string().max(200) }))), 201),
  );
  v1.get('/organisaties/:org/netwerken/:net', requireUser, async (c) => c.json(await getNetwerk(p, user(c).userId, param(c, 'org'), param(c, 'net'))));
  v1.post('/organisaties/:org/netwerken/:net/koppelcode', requireUser, inPakket('servers'), async (c) =>
    c.json(await nieuweNetwerkCode(p, user(c), param(c, 'org'), param(c, 'net')), 201),
  );
  v1.delete('/organisaties/:org/netwerken/:net', requireUser, async (c) => {
    await verwijderNetwerk(p, user(c), param(c, 'org'), param(c, 'net'));
    return c.json({ ok: true });
  });
  v1.post('/organisaties/:org/netwerken/:net/scanopdracht', requireUser, async (c) =>
    c.json(await geefScanopdracht(p, user(c), param(c, 'org'), param(c, 'net'), await body(c, z.object({ akkoord: z.union([z.boolean(), z.literal('on')]) })).then((b) => ({ akkoord: b.akkoord === true || b.akkoord === 'on' })))),
  );
  v1.delete('/organisaties/:org/netwerken/:net/scanopdracht', requireUser, async (c) => {
    await trekNetwerkScanopdrachtIn(p, user(c), param(c, 'org'), param(c, 'net'));
    return c.json({ ok: true });
  });
  v1.post('/connector/koppelen', async (c) => {
    const raw = await wpJson(c);
    return c.json(
      await koppelConnector(p, { code: raw.code, subnet: raw.subnet, gateway: raw.gateway, connectorVersie: raw.connectorVersie }, c.get('actor').ip ?? null),
      201,
    );
  });
  v1.post('/connector/overzicht', async (c) => {
    const sleutel = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    return c.json(await ontvangConnectorOverzicht(p, sleutel, await wpJson(c)));
  });

  v1.post('/organisaties/:org/demodata', requireUser, async (c) => {
    if (!demoDataAllowed()) return c.json({ fout: 'niet_gevonden', bericht: 'Deze pagina bestaat niet.' }, 404);
    return c.json(await seedDemoData(p, user(c), param(c, 'org')), 201);
  });
  v1.delete('/organisaties/:org/demodata', requireUser, async (c) => {
    if (!demoDataAllowed()) return c.json({ fout: 'niet_gevonden', bericht: 'Deze pagina bestaat niet.' }, 404);
    return c.json(await removeDemoData(p, user(c), param(c, 'org')));
  });

  // Pakketten, registratie en abonnement ---------------------------------------------
  v1.get('/abonnementen', (c) => c.json(publicCatalog(p.catalog)));

  v1.post('/registratie', async (c) => {
    const input = await body(c, schemas.signup);
    // Met Microsoft of Google: eerst het vinkje en het pakket controleren, dan doorsturen.
    if (input.provider === 'microsoft' || input.provider === 'google') {
      const r = await startOidc(
        p,
        {
          provider: input.provider,
          mode: 'registreren',
          signup: { organizationName: input.organisatie, plan: input.pakket, interval: input.interval, akkoord: input.akkoord, check: input.check },
        },
        c.get('actor'),
      );
      setOidcCookie(c, r.state);
      return c.json({ doorsturen: r.url });
    }
    await registerSignup(
      p,
      {
        email: input.email,
        organizationName: input.organisatie,
        plan: input.pakket,
        interval: input.interval,
        akkoord: input.akkoord,
        check: input.check,
      },
      c.get('actor'),
    );
    return c.json({ bericht: 'Check je mail: daar staat een link om je account te bevestigen en in te loggen.' }, 202);
  });

  // Gratis check zonder account (openbaar, met limieten; zie platform/gratischeck.ts) -----------
  let gratisNet = opts.gratisCheckNet;
  v1.post('/gratis-check', async (c) => {
    const { domein } = await body(c, schemas.gratisCheck);
    gratisNet ??= createNodeNet({ timeoutMs: 8000, infoUrl: process.env.QBICLE_SCANNER_INFO_URL || undefined });
    const r = await runGratisCheck(p, { domein }, c.get('actor'), { net: gratisNet });
    return c.json({ resultaat: `/check/${r.token}`, domein: r.samenvatting.domein, hergebruikt: r.hergebruikt });
  });

  // Offerte op maat voor groepen en holdings (openbaar; zie platform/offerte.ts) ----------------
  v1.post('/offerte-aanvraag', async (c) => {
    const input = await body(c, schemas.offerte);
    await vraagOfferteAan(p, input, c.get('actor'));
    return c.json({ bericht: 'Bedankt, we hebben je aanvraag ontvangen.' }, 202);
  });

  // Qbicle Audit (apart M&A-product) ---------------------------------------------------
  v1.post('/audit/registratie', async (c) => {
    const input = await body(c, schemas.auditSignup);
    await registerAuditSignup(p, { email: input.email, organizationName: input.organisatie, package: input.pakket, country: input.land ?? null, vatNumber: input.btwNummer ?? null }, c.get('actor'));
    return c.json({ bericht: 'Check je mail: daar staat een link om in te loggen bij Qbicle Audit.' }, 202);
  });
  v1.post('/audit/inloglink', async (c) => {
    const { email } = await body(c, schemas.loginLink);
    await requestLoginLink(p, email, c.get('actor'), { audit: { origin: p.config.auditOrigin || p.config.appOrigin } });
    return c.json({ bericht: 'Als dit adres bij ons bekend is of nieuw is, staat er binnen een minuut een inloglink in je mail.' }, 202);
  });
  v1.post('/audit/accounts', requireUser, async (c) => {
    const input = await body(c, schemas.auditAccount);
    return c.json(await createAuditAccount(p, user(c), { name: input.organisatie, country: input.land ?? null, vatNumber: input.btwNummer ?? null }), 201);
  });
  v1.post('/audit/deals', requireUser, async (c) => {
    const input = await body(c, schemas.deal);
    const r = await createDeal(p, user(c), {
      organizationId: input.account,
      package: input.pakket,
      codenaam: input.codenaam,
      doelNaam: input.doelbedrijf,
      domeinen: input.domeinen,
      ndaAkkoord: input.nda,
      ...(input.bewaardagen ? { bewaarDagen: input.bewaardagen } : {}),
    });
    return c.json({ deal: r.dealId, betaling: r.payment, betaalpagina: r.checkoutUrl }, 201);
  });
  v1.post('/audit/deals/:deal/nda', requireUser, async (c) => {
    await acceptDealNda(p, user(c), param(c, 'deal'));
    return c.body(null, 204);
  });
  v1.get('/audit/deals/:deal/voortgang', requireUser, async (c) => c.json(await getDealVoortgang(p, user(c).userId, param(c, 'deal'))));
  v1.post('/audit/deals/:deal/deelnemers', requireUser, async (c) => {
    const input = await body(c, schemas.dealInvite);
    await inviteToDeal(p, user(c), param(c, 'deal'), { email: input.email, rol: input.rol });
    return c.json({ bericht: 'Uitnodiging verstuurd.' }, 201);
  });
  v1.delete('/audit/deals/:deal/deelnemers/:user', requireUser, async (c) => {
    await removeFromDeal(p, user(c), param(c, 'deal'), { userId: param(c, 'user') });
    return c.body(null, 204);
  });
  v1.delete('/audit/deals/:deal/uitnodigingen/:inv', requireUser, async (c) => {
    await removeFromDeal(p, user(c), param(c, 'deal'), { inviteId: param(c, 'inv') });
    return c.body(null, 204);
  });
  v1.post('/audit/deals/:deal/vragenlijst', requireUser, async (c) => {
    const input = await body(c, schemas.dealVragenlijst);
    const indienen = input.actie === 'indienen';
    await saveDealVragenlijst(p, user(c), param(c, 'deal'), input, { indienen });
    return c.json({ bericht: indienen ? 'Ingediend. De koperskant ziet je antwoorden nu in het rapport.' : 'Opgeslagen.' });
  });
  v1.post('/audit/deals/:deal/koperplan', requireUser, async (c) => {
    await saveDealKoperPlan(p, user(c), param(c, 'deal'), await body(c, schemas.dealVragenlijst));
    return c.json({ bericht: 'Opgeslagen.' });
  });
  // Uploads naar de kluis: eerst goedkoop de rechten (deal, rol, vlag), dan een plek, dan pas inlezen.
  /** Eerst de rechten (deal, rol, NDA, betaald), dan de limiet, dan pas een plek en inlezen. */
  const uploadPlek: MiddlewareHandler<Env> = async (c, next) => {
    const kant = await magBewijsToevoegen(p, user(c).userId, param(c, 'deal'));
    // Te lang of te traag: verbinding dicht, zodat het lezen stopt en het geheugen vrijkomt (alleen onder de echte server).
    const incoming = (c.env as { incoming?: { destroy?: (e?: Error) => void; complete?: boolean; socket?: { bytesRead?: number } } } | undefined)?.incoming;
    const afbreken = (reden: string) => incoming?.destroy?.(new Error(reden));
    // Elke poging telt mee vóór het lezen, zodat steeds opnieuw beginnen na het afbreken ook ophoudt.
    await hit(p.pool, LIMITS.auditUploadPerGebruiker, user(c).userId);
    await hit(p.pool, LIMITS.auditUploadPerDeal, param(c, 'deal'));
    // Eén plek per deal per kant: een verkoper die traag uploadt, houdt de koperskant niet tegen (en andersom).
    const geefVrij = neemUploadPlek(user(c).userId, `${param(c, 'deal')}:${kant}`, () => {
      if (!incoming?.complete) afbreken('upload te langzaam');
    });
    if (!geefVrij) return c.json({ fout: 'druk', bericht: 'Er loopt al een upload, of het is even druk. Probeer het over een minuut opnieuw.' }, 503);
    const traag = minimumSnelheid(incoming, () => afbreken('upload te traag'));
    try {
      await next();
    } finally {
      clearTimeout(traag);
      geefVrij();
    }
  };
  v1.post('/audit/deals/:deal/documenten', requireUser, uploadPlek, grens(7_200_000), async (c) => {
    const input = await body(c, schemas.dealDocument);
    const r = await uploadDealDocument(p, user(c), param(c, 'deal'), { onderwerp: input.onderwerp, bestand: input.bestand, bestandnaam: input.bestandnaam ?? null });
    return c.json({ id: r.id, bericht: 'Document in de kluis gezet.' }, 201);
  });
  v1.delete('/audit/deals/:deal/documenten/:doc', requireUser, async (c) => {
    await deleteDealDocument(p, user(c), param(c, 'deal'), param(c, 'doc'));
    return c.body(null, 204);
  });
  v1.post('/audit/deals/:deal/bibliotheken', requireUser, uploadPlek, grens(4_300_000), async (c) => {
    const input = await body(c, schemas.dealBibliotheek);
    const r = await uploadDealBibliotheek(p, user(c), param(c, 'deal'), { applicatie: input.applicatie, bestand: input.bestand, bestandnaam: input.bestandnaam ?? null, osv: Boolean(input.osv) });
    return c.json({ id: r.id, bericht: `Gelezen: ${r.oordeel.zin}` }, 201);
  });
  v1.delete('/audit/deals/:deal/bibliotheken/:id', requireUser, async (c) => {
    await deleteDealBibliotheek(p, user(c), param(c, 'deal'), param(c, 'id'));
    return c.body(null, 204);
  });
  v1.post('/audit/deals/:deal/koppelingen/google', requireUser, async (c) => {
    const { beheerder } = await body(c, schemas.dealGoogle);
    const k = await verbindDealGoogle(p, user(c), param(c, 'deal'), beheerder);
    return c.json({ status: k.status, bericht: k.status === 'gelezen' ? 'Google Workspace gelezen (alleen-lezen).' : (k.melding ?? 'Lezen is niet gelukt.') }, k.status === 'gelezen' ? 200 : 422);
  });
  v1.delete('/audit/deals/:deal/koppelingen/:bron', requireUser, async (c) => {
    const bron = c.req.param('bron');
    if (bron !== 'microsoft365' && bron !== 'google') throw new PlatformError('ongeldige_invoer', 'Onbekende koppeling.');
    await stopDealKoppeling(p, user(c), param(c, 'deal'), bron);
    return c.body(null, 204);
  });
  v1.post('/audit/deals/:deal/verwijderen', requireUser, async (c) => {
    const { bevestiging } = await body(c, schemas.dealDelete);
    if (bevestiging.trim().toLowerCase() !== 'verwijder') throw new PlatformError('ongeldige_invoer', 'Typ "verwijder" om te bevestigen.');
    await deleteDeal(p, user(c), param(c, 'deal'));
    return c.body(null, 204);
  });
  v1.post('/audit/uitnodiging', requireUser, async (c) => {
    const { token } = await body(c, schemas.token);
    return c.json(await acceptDealInvite(p, user(c), token));
  });

  v1.get('/organisaties/:org/abonnement', requireUser, async (c) => c.json(await getBilling(p, user(c).userId, param(c, 'org'))));
  v1.put('/organisaties/:org/abonnement', requireUser, async (c) => {
    const input = await body(c, schemas.subscription);
    const r = await changePlan(p, user(c), param(c, 'org'), { plan: input.pakket, interval: input.interval });
    await auditViaPartner(p, user(c), param(c, 'org'), 'abonnement.gewijzigd', { naar: input.pakket, interval: input.interval, soort: r.preview.soort });
    return c.json({ ...r.subscription, wijziging: r.preview, betaling: r.payment ?? null, betaalpagina: r.checkoutUrl ?? null });
  });
  v1.get('/organisaties/:org/abonnement/voorbeeld', requireUser, async (c) =>
    c.json(await previewPlanChange(p, user(c).userId, param(c, 'org'), { plan: c.req.query('pakket') ?? '', interval: c.req.query('interval') ?? '' })),
  );
  v1.delete('/organisaties/:org/abonnement/geplande-wijziging', requireUser, async (c) => {
    const r = await cancelScheduledChange(p, user(c), param(c, 'org'));
    await auditViaPartner(p, user(c), param(c, 'org'), 'abonnement.gewijzigd', { geplandeWijzigingVervallen: true });
    return c.json(r);
  });
  v1.post('/organisaties/:org/abonnement/heractiveren', requireUser, async (c) => {
    const r = await resumeSubscription(p, user(c), param(c, 'org'));
    await auditViaPartner(p, user(c), param(c, 'org'), 'abonnement.gewijzigd', { opzeggingIngetrokken: true });
    return c.json(r);
  });
  v1.delete('/organisaties/:org/machtiging', requireUser, async (c) => {
    await revokeMandate(p, user(c), param(c, 'org'));
    return c.body(null, 204);
  });
  v1.post('/organisaties/:org/betaalwijze/factuur-aanvragen', requireUser, async (c) => {
    const { toelichting } = await body(c, schemas.invoiceRequest);
    await requestInvoicePayment(p, user(c), param(c, 'org'), toelichting);
    return c.body(null, 204);
  });
  v1.post('/organisaties/:org/abonnement/betalen', requireUser, async (c) => {
    const r = await checkoutSubscription(p, user(c), param(c, 'org'));
    return c.json({ betaling: r.payment, betaalpagina: r.checkoutUrl }, 201);
  });
  // Afrekenen: eerst land en btw-nummer bevestigen. Verandert het btw-tarief daardoor, dan
  // eerst terug naar de afrekenpagina met het nieuwe bedrag; anders meteen naar betalen.
  v1.post('/organisaties/:org/abonnement/afrekenen', requireUser, async (c) => {
    const input = await body(c, schemas.checkout);
    const org = param(c, 'org');
    const v = await setVatDetails(p, user(c), org, { land: input.land ?? null, btwNummer: input.btwNummer ?? null });
    if (v.tariefGewijzigd) return c.json({ herberekend: true, btw: v.btw, betaalpagina: `/o/${org}/abonnement/afrekenen?herberekend=1` });
    const r = await checkoutSubscription(p, user(c), org);
    return c.json({ herberekend: false, betaling: r.payment, betaalpagina: r.checkoutUrl }, 201);
  });
  // Proef met betaalmethode vooraf (Erik, 1-12-2026): bevestigingsbetaling, of meteen starten met een bestaande machtiging.
  v1.post('/organisaties/:org/proef', requireUser, async (c) => {
    const input = await body(c, schemas.proef);
    const org = param(c, 'org');
    const r = await startProefMetBetaalmethode(p, user(c), org, { plan: input.pakket ?? null, interval: input.interval ?? null });
    return c.json({ abonnement: r.abonnement, betaling: r.betaling ?? null, betaalpagina: r.betaalpagina ?? `/o/${org}/welkom` }, 201);
  });
  v1.post('/organisaties/:org/abonnement/opzeggen', requireUser, async (c) => {
    const input = await body(c, schemas.cancel);
    const r = await cancelSubscription(p, user(c), param(c, 'org'), input);
    await auditViaPartner(p, user(c), param(c, 'org'), 'abonnement.opgezegd', { reden: input.reden ?? null });
    return c.json(r);
  });

  v1.get('/organisaties/:org/factuurgegevens', requireUser, async (c) => c.json(await getBillingDetails(p, user(c).userId, param(c, 'org'))));
  v1.put('/organisaties/:org/factuurgegevens', requireUser, async (c) => {
    const input = await body(c, schemas.billingDetails);
    const clean = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? null]));
    return c.json(await updateBillingDetails(p, user(c), param(c, 'org'), clean));
  });
  v1.post('/organisaties/:org/btw-controle', requireUser, async (c) => c.json(await recheckVatNumber(p, user(c), param(c, 'org'))));
  v1.get('/organisaties/:org/facturen', requireUser, async (c) => c.json(await listInvoices(p, user(c).userId, param(c, 'org'))));
  v1.get('/organisaties/:org/facturen/:inv', requireUser, async (c) =>
    c.json(await getInvoice(p, user(c).userId, param(c, 'org'), param(c, 'inv'))),
  );

  // Betalingen ----------------------------------------------------------------------
  // Webhook van Mollie. Antwoord 200 ook bij een onbekend id (niets verklappen); bij een storing
  // 503, zodat Mollie het later opnieuw probeert.
  v1.post('/betalingen/webhook', async (c) => {
    if (p.payments.name === 'nep') return c.body(null, 404);
    const raw = (await c.req.text()).slice(0, 2000);
    const id = new URLSearchParams(raw).get('id') ?? '';
    try {
      await handlePaymentWebhook(p, id);
    } catch (err) {
      console.error(`Betaalwebhook niet verwerkt: ${err instanceof Error ? err.message : 'onbekende fout'}`);
      return c.body(null, 503);
    }
    return c.body(null, 200);
  });
  // Helpagent: geschoonde leervragen voor de wekelijkse conceptagent (.github/workflows/helpagent.yml).
  // Alleen met QBICLE_HELPAGENT_TOKEN (minstens 32 tekens); zonder token bestaat de route niet.
  // Bevat geen organisatie, gebruiker of inhoud van gesprekken: alleen geschoonde vraagteksten en aantallen.
  v1.get('/intern/helpagent/leervragen', async (c) => {
    const token = process.env.QBICLE_HELPAGENT_TOKEN?.trim() ?? '';
    if (token.length < 32) return c.body(null, 404);
    const verwacht = Buffer.from(token);
    const gekregen = Buffer.from(c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
    if (verwacht.length !== gekregen.length || !timingSafeEqual(verwacht, gekregen)) return c.body(null, 404);
    const weken = Math.max(1, Math.min(26, Number(c.req.query('weken')) || 1));
    c.header('Cache-Control', 'no-store');
    return c.json(await leerOverzicht(p.pool, p.assistent?.kennisbank ?? laadKennisbank(), { weken, max: 100 }));
  });
  // Shodan Monitor ---------------------------------------------------------------------
  // Antwoord 200 zodra het geheim klopt, ook als het adres bij niemand hoort (niets verklappen).
  v1.post('/shodan/monitor/:geheim', async (c) => {
    const url = shodanWebhookUrl();
    if (!shodanMonitorAan() || !url) return c.body(null, 404);
    const verwacht = Buffer.from(url.slice(url.lastIndexOf('/') + 1));
    const gekregen = Buffer.from(c.req.param('geheim') ?? '');
    if (verwacht.length !== gekregen.length || !timingSafeEqual(verwacht, gekregen)) return c.body(null, 404);
    const alertId = (c.req.header('shodan-alert-id') ?? '').trim();
    let ip = '';
    try {
      const body = JSON.parse((await c.req.text()).slice(0, 200_000)) as { ip_str?: unknown };
      ip = typeof body.ip_str === 'string' ? body.ip_str.trim() : '';
    } catch {
      return c.body(null, 200);
    }
    try {
      if (alertId && ip) await porShodanAdres(p.pool, alertId, ip);
    } catch (err) {
      console.error(`Shodan-seintje niet verwerkt: ${err instanceof Error ? err.message : 'onbekende fout'}`);
      return c.body(null, 503);
    }
    return c.body(null, 200);
  });
  // Ontvangstadres <dienst>-<token>@rapport.qbicle.nl (vlag QBICLE_ONTVANGST, standaard uit; docs/ontvangst.md).
  // Brevo Inbound Parsing stuurt per bericht een webhook. Het geheim staat in de URL (?geheim=) of in de
  // header x-qbicle-geheim. Antwoord 200 zodra het bericht gelezen is, ook als niets ervan voor ons was:
  // anders blijft Brevo het opnieuw proberen. Alleen bij een storing (database) 503.
  const ontvangst = async (c: Context<Env>, lees: (raw: Buffer, type: string) => InkomendBericht[]) => {
    if (!ontvangstAan()) return c.body(null, 404);
    if (!geheimKlopt(c.req.query('geheim') ?? c.req.header('x-qbicle-geheim'))) return c.body(null, 401);
    if (Number(c.req.header('content-length') ?? '0') > ONTVANGST_GRENZEN.berichtBytes + 1_000_000) return c.body(null, 413);
    const raw = Buffer.from(await c.req.arrayBuffer());
    if (raw.length > ONTVANGST_GRENZEN.berichtBytes + 1_000_000) return c.body(null, 413);
    let berichten: InkomendBericht[];
    try {
      berichten = lees(raw, c.req.header('content-type') ?? '');
    } catch (err) {
      return c.json({ ok: false, reden: err instanceof OntvangstFout ? err.message : 'Onleesbaar bericht.' }, 400);
    }
    const uitkomsten = [];
    try {
      for (const b of berichten) uitkomsten.push(...(await verwerkInkomend(p, b)));
    } catch (err) {
      console.error(`Ontvangst niet verwerkt: ${err instanceof Error ? err.message : 'onbekende fout'}`);
      return c.body(null, 503);
    }
    // Geen adressen of tokens terug: alleen de stand per bericht.
    return c.json({ ok: true, berichten: berichten.length, uitkomsten: uitkomsten.map((u) => u.status) });
  };
  v1.post('/ontvangst/brevo', (c) =>
    ontvangst(c, (raw) => {
      let json: unknown;
      const tekst = raw.toString('utf8');
      try {
        json = JSON.parse(tekst);
      } catch {
        throw new OntvangstFout('Geen geldige JSON.');
      }
      // Alleen met het eigen Brevo-geheim in de kopregel de 'brevo'-route: anders telt niets als gecontroleerd.
      return leesBrevoWebhook(json, { apiKey: process.env.BREVO_API_KEY, ruw: tekst, bronGecontroleerd: brevoBronKlopt(c.req.header('x-qbicle-brevo-geheim')) });
    }),
  );
  // Ruwe MIME (eigen mailserver of tests): de body is het volledige bericht.
  v1.post('/ontvangst/mime', (c) => ontvangst(c, (raw) => [leesMime(raw)]));

  // Status opvragen haalt ook de actuele stand bij de provider op (na terugkomen van de betaalpagina).
  v1.get('/betalingen/:pay', requireUser, async (c) => {
    const pay = await getPayment(p, user(c).userId, param(c, 'pay'));
    return c.json(pay.status === 'open' ? { ...(await syncPayment(p, pay.id, user(c))), organizationId: pay.organizationId } : pay);
  });
  // Alleen bij testbetalingen (nep-provider); bij Mollie bestaat dit adres niet.
  v1.post('/organisaties/:org/betalingen/:pay/opnieuw', requireUser, async (c) => {
    const r = await retryPayment(p, user(c), param(c, 'org'), param(c, 'pay'));
    return c.json({ betaling: r.payment, betaalpagina: r.checkoutUrl }, 201);
  });
  v1.get('/organisaties/:org/betalingen', requireUser, async (c) =>
    c.json(await getBillingHistory(p, user(c).userId, param(c, 'org'), { zoek: c.req.query('zoek'), status: c.req.query('status'), jaar: c.req.query('jaar') })),
  );
  v1.post('/betalingen/:pay/test-uitkomst', requireUser, async (c) => {
    const { uitkomst } = await body(c, schemas.testPayment);
    return c.json(await settleTestPayment(p, user(c), param(c, 'pay'), uitkomst));
  });

  // Audit-log ---------------------------------------------------------------------
  v1.get('/organisaties/:org/audit', requireUser, async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'audit:lezen');
    const before = c.req.query('voor');
    const limit = Number(c.req.query('aantal') ?? 50);
    const opts: { before?: string; limit?: number } = { limit: Number.isFinite(limit) ? limit : 50 };
    if (before && /^\d{1,18}$/.test(before)) opts.before = before;
    return c.json(await listAudit(p.pool, org, opts));
  });

  // Register bedrijfskritische systemen ----------------------------------------------
  v1.get('/organisaties/:org/systemen', requireUser, async (c) => c.json(await listSystemen(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/systemen', requireUser, async (c) => {
    const input = await body(c, schemas.systeem);
    return c.json(await addSysteem(p, user(c), param(c, 'org'), input), 201);
  });
  v1.put('/organisaties/:org/systemen/:sys', requireUser, async (c) => {
    const input = await body(c, schemas.systeem);
    return c.json(await updateSysteem(p, user(c), param(c, 'org'), param(c, 'sys'), input));
  });
  v1.delete('/organisaties/:org/systemen/:sys', requireUser, async (c) => {
    await removeSysteem(p, user(c), param(c, 'org'), param(c, 'sys'));
    return c.body(null, 204);
  });

  // Bewaking: een signaal beoordelen ("Dit klopt" of "Dit herken ik niet") -------------
  v1.post('/organisaties/:org/bewaking/:signaal', requireUser, async (c) => {
    const { oordeel } = await body(c, schemas.signaalOordeel);
    return c.json(await beoordeelSignaal(p, user(c), param(c, 'org'), param(c, 'signaal'), oordeel));
  });

  // Meldingen in Teams of Slack -------------------------------------------------------
  v1.post('/organisaties/:org/meldkanalen', requireUser, async (c) => {
    const input = await body(c, schemas.meldkanaal);
    return c.json(await addMeldkanaal(p, user(c), param(c, 'org'), input), 201);
  });
  v1.delete('/organisaties/:org/meldkanalen/:kanaal', requireUser, async (c) => {
    await removeMeldkanaal(p, user(c), param(c, 'org'), param(c, 'kanaal'));
    return c.body(null, 204);
  });
  v1.patch('/organisaties/:org/meldkanalen/:kanaal', requireUser, async (c) => {
    const input = await body(c, schemas.meldkanaalWijzig);
    return c.json(await wijzigMeldkanaal(p, user(c), param(c, 'org'), param(c, 'kanaal'), input));
  });
  v1.post('/organisaties/:org/meldkanalen/:kanaal/test', requireUser, async (c) => {
    return c.json(await testMeldkanaal(p, user(c), param(c, 'org'), param(c, 'kanaal')));
  });
  // Interesse in een integratie die nog komt (Jira, Linear, ...): telt mee bij het kiezen wat eerst komt.
  v1.post('/organisaties/:org/integraties/:integratie/interesse', requireUser, async (c) => {
    const org = param(c, 'org');
    // Integraties hebben een korte naam als id (azure-devops, jira), geen uuid: dus niet via param(),
    // dat alleen uuid's toelaat en hier altijd "bestaat niet" gaf.
    const ruw = c.req.param('integratie') ?? '';
    const i = /^[a-z0-9-]{1,40}$/.test(ruw) ? vindIntegratie(ruw) : undefined;
    if (!i || i.fase === 'nu') throw new PlatformError('niet_gevonden', 'Deze koppeling kennen we niet. Herlaad de pagina en probeer het opnieuw.');
    await authorize(p.pool, user(c).userId, org, 'org:lezen');
    await audit(p.pool, user(c), { organizationId: org, action: 'integratie.interesse', subject: i.id });
    return c.json({ ok: true, bericht: 'Genoteerd, we laten het je weten zodra het er is.' });
  });
  // Ontvanger van een e-mailkanaal: bevestigen of afmelden. Openbaar; de code uit de mail is de toegang.
  v1.post('/meldingen/bevestigen', async (c) => {
    const { token } = await body(c, schemas.ontvangerToken);
    const r = await bevestigEmailKanaal(p, token);
    if (!r) throw new PlatformError('niet_gevonden', 'Deze link is verlopen of al gebruikt.');
    return c.json(r);
  });
  v1.post('/meldingen/afmelden', async (c) => {
    const { token } = await body(c, schemas.ontvangerToken);
    const r = await afmeldenEmailKanaal(p, token);
    if (!r) throw new PlatformError('niet_gevonden', 'Je bent al afgemeld, of de link is niet geldig.');
    return c.json(r);
  });

  // Poortscan met scanopdracht (achter feature-vlag QBICLE_POORTSCAN) ----------------
  v1.get('/organisaties/:org/poortscan', requireUser, async (c) => c.json(await listScanopdrachten(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/poortscan', requireUser, inPakket('servers'), async (c) => {
    const input = await body(c, schemas.scanopdracht);
    return c.json(await maakScanopdracht(p, user(c), param(c, 'org'), input), 201);
  });
  v1.get('/organisaties/:org/poortscan/:id', requireUser, async (c) => c.json(await getScanopdracht(p, user(c).userId, param(c, 'org'), param(c, 'id'))));
  v1.post('/organisaties/:org/poortscan/:id/adressen/:doel/bewijs', requireUser, async (c) => {
    const input = await body(c, schemas.scanbewijs);
    const r = await controleerBewijs(p, user(c), param(c, 'org'), param(c, 'id'), param(c, 'doel'), input);
    if (r.ok === false) throw new PlatformError('ongeldige_invoer', r.melding);
    return c.json(r);
  });
  v1.post('/organisaties/:org/poortscan/:id/adressen/:doel/eigen-server', requireUser, async (c) => {
    const { bevestigd } = await body(c, schemas.eigenServer);
    await bevestigEigenServer(p, user(c), param(c, 'org'), param(c, 'id'), param(c, 'doel'), bevestigd);
    return c.body(null, 204);
  });
  v1.post('/organisaties/:org/poortscan/:id/tekenen', requireUser, async (c) => {
    const input = await body(c, schemas.scanTekenen);
    return c.json(await tekenScanopdracht(p, user(c), param(c, 'org'), param(c, 'id'), input));
  });
  v1.post('/organisaties/:org/poortscan/:id/intrekken', requireUser, async (c) => {
    await trekScanopdrachtIn(p, user(c), param(c, 'org'), param(c, 'id'));
    return c.body(null, 204);
  });
  v1.get('/organisaties/:org/poortscan-runs/:run/log', requireUser, async (c) => c.json(await poortscanLog(p, user(c).userId, param(c, 'org'), param(c, 'run'))));
  // Zonder inloggen: het RIPE-contact van het IP-bereik bevestigt.
  v1.post('/poortscan/adres-bevestigen', async (c) => {
    const { token } = await body(c, schemas.token);
    return c.json(await bevestigScanadres(p, token, c.get('actor')));
  });

  // Shodan: passieve waarnemingen over eigen, bewezen adressen (feature-vlag QBICLE_SHODAN) ----
  // Geen zoekfunctie en geen Shodan-sleutel hier: alleen de worker praat met Shodan.
  v1.get('/organisaties/:org/shodan', requireUser, async (c) => c.json(await shodanOverzicht(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/shodan/adressen', requireUser, inPakket('servers'), async (c) => {
    const input = await body(c, schemas.shodanToevoegen);
    return c.json(await voegShodanAdressenToe(p, user(c), param(c, 'org'), input), 201);
  });
  v1.post('/organisaties/:org/shodan/adressen/:id/bewijs', requireUser, async (c) => {
    const { methode } = await body(c, schemas.shodanBewijs);
    const r = await controleerShodanBewijs(p, user(c), param(c, 'org'), param(c, 'id'), methode);
    if (r.ok === false) throw new PlatformError('ongeldige_invoer', r.melding);
    return c.json(r);
  });
  v1.post('/organisaties/:org/shodan/adressen/:id/eigen-adres', requireUser, async (c) => {
    const { bevestigd } = await body(c, schemas.eigenServer);
    await bevestigShodanEigenAdres(p, user(c), param(c, 'org'), param(c, 'id'), bevestigd);
    return c.body(null, 204);
  });
  v1.post('/organisaties/:org/shodan/adressen/:id/verwijderen', requireUser, async (c) => {
    await verwijderShodanAdres(p, user(c), param(c, 'org'), param(c, 'id'));
    return c.body(null, 204);
  });

  // Internetaansluiting herkennen (achter feature-vlag QBICLE_AANSLUITING) ------------
  // Het adres komt altijd van de verbinding zelf (actor.ip), nooit uit de invoer.
  v1.get('/organisaties/:org/aansluiting', requireUser, async (c) => c.json(await getKantooraansluiting(p, user(c).userId, param(c, 'org'))));
  v1.post('/organisaties/:org/aansluiting/bevestigen', requireUser, inPakket('servers'), async (c) => {
    const input = await body(c, schemas.kantooradres);
    return c.json(await bevestigKantooradres(p, user(c), param(c, 'org'), { vastAlleenWij: Boolean(input.vastAlleenWij) }));
  });
  v1.post('/organisaties/:org/aansluiting/modem', requireUser, async (c) => {
    const { keuze } = await body(c, schemas.modemKeuze);
    await kiesModem(p, user(c), param(c, 'org'), keuze);
    return c.body(null, 204);
  });
  v1.post('/organisaties/:org/aansluiting/bereikbaarheid', requireUser, async (c) => c.json(await controleerKantoorBereikbaarheid(p, user(c), param(c, 'org'))));
  v1.post('/organisaties/:org/aansluiting/intrekken', requireUser, async (c) => {
    await trekKantooradresIn(p, user(c), param(c, 'org'));
    return c.body(null, 204);
  });

  // Koppelingen (testmodus) ---------------------------------------------------------
  // Alleen-lezen koppelingen met systemen van de klant. In deze versie wordt niets
  // echt verbonden: de stand staat in het geheugen (zie @qbicle/koppelingen).
  const koppelingen = teststandVoor(p);
  const koppelingId = (c: Context) => {
    const k = c.req.param('koppeling') ?? '';
    if (!KOPPELINGEN.some((x) => x.id === k)) throw new PlatformError('niet_gevonden', 'Deze koppeling bestaat niet.');
    return k;
  };
  const viaKoppeling = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (!(err instanceof KoppelingFout)) throw err;
      const code = err.code === 'niet_gevonden' ? 'niet_gevonden' : err.code === 'verlopen' ? 'verlopen' : err.code === 'verkeerde_stap' ? 'conflict' : 'geen_toegang';
      throw new PlatformError(code, err.message);
    }
  };
  const huidigPakket = async (org: string) =>
    (await one<{ plan: string }>(
      p.pool,
      `SELECT plan FROM subscription WHERE organization_id = $1 AND status IN ('proef', 'actief', 'achterstallig', 'opgezegd') LIMIT 1`,
      [org],
    ))?.plan ?? null;

  v1.get('/organisaties/:org/koppelingen', requireUser, async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'org:lezen');
    let standen = koppelingen.lijst(org);
    // Search Console (echte koppeling): alleen eigendommen van domeinen met actueel DNS-bewijs.
    if (echteKoppelingAan('google-search-console', org) && standen.some((x) => x.searchConsole)) {
      const domeinen = await actueelDnsBewezenDomeinen(p.pool, org);
      standen = standen.map((x) => searchConsoleZichtbaar(x, domeinen));
    }
    return c.json({ testmodus: true, pakket: await huidigPakket(org), koppelingen: standen });
  });
  v1.post('/organisaties/:org/koppelingen/:koppeling/starten', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const plan = await huidigPakket(org);
    const beta = echteKoppelingAan(k as KoppelingId, org);
    return c.json(viaKoppeling(() => koppelingen.starten(org, k, plan, user(c).email, { beta })));
  });
  // Gesloten bèta: toestemming van de klant, vastgelegd in het audit-log (versie van de tekst, wie, wanneer, IP).
  v1.post('/organisaties/:org/koppelingen/:koppeling/beta-toestemming', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    if (!echteKoppelingAan(k as KoppelingId, org)) throw new PlatformError('conflict', 'Deze koppeling staat voor jullie organisatie niet open in de bèta.');
    const { versie } = await body(c, schemas.betaToestemming);
    // Zonder Search Console-uitkomst: die gaat alleen via de routes met het DNS-filter naar buiten.
    const { searchConsole: _sc1, ...stand } = viaKoppeling(() => koppelingen.betaToestemming(org, k, versie, user(c).email));
    await audit(p.pool, c.get('actor'), {
      organizationId: org,
      action: 'koppeling.beta_toestemming',
      subject: k,
      detail: { versie, email: user(c).email },
    });
    return c.json(stand);
  });
  v1.post('/organisaties/:org/koppelingen/:koppeling/deellink', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const link = viaKoppeling(() => koppelingen.deelLink(org, k, user(c).email));
    return c.json({ link: `${p.config.appOrigin}/it/${link.token}`, verlooptOp: link.verlooptOp });
  });
  v1.post('/organisaties/:org/koppelingen/:koppeling/test-toestemming', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    // Met de vlag aan telt alleen de echte controle: anders kan een klant een nagebootste "actief" zetten.
    if (echteKoppelingAan(k as KoppelingId, org)) throw new PlatformError('conflict', 'Deze koppeling werkt echt (bèta). Gebruik de knop Controleren.');
    const { uitkomst } = await body(c, schemas.testKoppeling);
    return c.json(viaKoppeling(() => koppelingen.testToestemming(org, k, uitkomst)));
  });
  v1.post('/organisaties/:org/koppelingen/:koppeling/intrekken', requireUser, async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const hadToestemming = koppelingen.get(org, k).betaToestemming !== null;
    const stand = viaKoppeling(() => koppelingen.intrekken(org, k, user(c).email));
    if (hadToestemming) {
      await audit(p.pool, c.get('actor'), {
        organizationId: org,
        action: 'koppeling.beta_ingetrokken',
        subject: k,
        detail: { email: user(c).email },
      });
    }
    return c.json(stand);
  });
  // Cloudkoppelingen ------------------------------------------------------------------
  // AWS: het CloudFormation-bestand met de externe ID van deze organisatie (geen geheim, wel per klant).
  v1.get('/organisaties/:org/koppelingen/aws/sjabloon', requireUser, async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const organisatie = c.req.query('soort') === 'organisatie';
    const externeId = externeIdVoor(org, koppelGeheim());
    const sjabloon = organisatie ? awsOrganisatieSjabloon(qbicleAws(), externeId) : awsAccountSjabloon(qbicleAws(), externeId);
    c.header('content-disposition', `attachment; filename="qbicle-aws-${organisatie ? 'organisatie' : 'account'}.json"`);
    c.header('cache-control', 'no-store');
    return c.body(JSON.stringify(sjabloon, null, 2) + '\n', 200, { 'content-type': 'application/json; charset=utf-8' });
  });
  // Eén knop "Controleren": in testmodus nagebootst, met de vlag aan echt bij AWS / Cloudflare / Microsoft.
  v1.post('/organisaties/:org/koppelingen/aws/controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const { rolArn, soort } = await body(c, schemas.awsControleren);
    const fout = controleerKlantArn(rolArn, qbicleAws());
    if (fout) throw new PlatformError('ongeldige_invoer', fout);
    viaKoppeling(() => koppelingen.cloudGegevens(org, 'aws', { rolArn: rolArn.trim(), soort }, user(c).email));
    const sleutels = qbicleSleutels();
    if (!echteKoppelingAan('aws', org) || !sleutels) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, 'aws', 'gelukt')));
    try {
      const r = await controleerAwsRol(rolArn.trim(), externeIdVoor(org, koppelGeheim()), sleutels);
      return c.json(viaKoppeling(() => koppelingen.echtGecontroleerd(org, 'aws', { teVeel: r.teVeel, notitie: `Rol aangenomen in account ${r.account} met jullie code. Tijdelijke toegang, niets bewaard behalve de rol-ARN.` })));
    } catch (e) {
      if (!(e instanceof AwsFout)) throw e;
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'aws', e.code === 'onverwacht' ? 'AWS gaf een onverwacht antwoord. Probeer het over een paar minuten opnieuw.' : e.message)));
    }
  });
  v1.post('/organisaties/:org/koppelingen/cloudflare/controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const token = (await body(c, schemas.cloudflareControleren)).token.trim();
    if (!lijktCloudflareToken(token)) throw new PlatformError('ongeldige_invoer', 'Dit lijkt geen Cloudflare-token. Een token is 40 tekens lang. Gebruik niet de Global API Key.');
    viaKoppeling(() => koppelingen.cloudGegevens(org, 'cloudflare', { tokenEinde: laatsteVier(token) }, user(c).email));
    if (!echteKoppelingAan('cloudflare', org)) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, 'cloudflare', 'gelukt')));
    try {
      // Het token blijft alleen in dit verzoek. Bewaren gebeurt pas met de kluis (bouwplan stap 2), versleuteld.
      await verifieerCloudflareToken(token);
      const uitkomst = beoordeelCloudflare(await leesCloudflare(token));
      return c.json(viaKoppeling(() => koppelingen.echtGecontroleerd(org, 'cloudflare', { teVeel: uitkomst.teVeelRechten, uitkomst, notitie: 'Token gecontroleerd en één keer gelezen. Het token is niet bewaard.' })));
    } catch (e) {
      if (!(e instanceof CloudflareFout)) throw e;
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'cloudflare', e.message)));
    }
  });
  // Hetzner, DigitalOcean (en later meer): zelfde patroon als Cloudflare. Token één keer gebruikt, niet bewaard.
  v1.post('/organisaties/:org/koppelingen/:koppeling/token-controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const tc = vindTokenCloud(c.req.param('koppeling') ?? '');
    if (!tc) throw new PlatformError('niet_gevonden', 'Deze koppeling werkt niet met een token.');
    const token = (await body(c, schemas.tokenControleren)).token.trim();
    if (!tc.lijkt(token)) throw new PlatformError('ongeldige_invoer', tc.vormFout);
    viaKoppeling(() => koppelingen.cloudGegevens(org, tc.id, { tokenEinde: laatsteVier(token) }, user(c).email));
    if (!echteKoppelingAan(tc.id, org)) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, tc.id, 'gelukt')));
    try {
      await tc.verifieer(token);
      const uitkomst = await tc.lees(token);
      return c.json(viaKoppeling(() => koppelingen.echtGecontroleerd(org, tc.id, { teVeel: uitkomst.teVeelRechten, uitkomst, notitie: 'Token gecontroleerd en één keer gelezen. Het token is niet bewaard.' })));
    } catch (e) {
      if (!(e instanceof TokenCloudFout)) throw e;
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, tc.id, e.message)));
    }
  });
  v1.post('/organisaties/:org/koppelingen/azure/controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const tenant = koppelingen.get(org, 'azure').cloud?.tenant;
    if (!tenant) throw new PlatformError('conflict', 'Geef eerst toestemming bij Microsoft (stap 1).');
    if (!echteKoppelingAan('azure', org)) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, 'azure', 'gelukt')));
    try {
      const r = await controleerAzure(tenant);
      return c.json(viaKoppeling(() => koppelingen.echtGecontroleerd(org, 'azure', { teVeel: [], notitie: `Toegang tot ${r.abonnementen.length} ${r.abonnementen.length === 1 ? 'abonnement' : 'abonnementen'} gecontroleerd.` })));
    } catch (e) {
      if (!(e instanceof AzureFout)) throw e;
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'azure', e.message)));
    }
  });
  // Google Search Console: de klant voegt het Qbicle-serviceaccount toe als gebruiker "Beperkt"; wij lezen
  // met webmasters.readonly. Eigendomscontrole: alleen eigendommen van de bevestigde domeinen van déze
  // organisatie. Eigendommen van anderen (het serviceaccount is gedeeld) gaan nooit naar de klant.
  const scLaatste = new Map<string, number>();
  v1.post('/organisaties/:org/koppelingen/google-search-console/controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    if (!echteKoppelingAan('google-search-console', org)) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, 'google-search-console', 'gelukt')));
    const stand = koppelingen.get(org, 'google-search-console');
    const st = stand.status;
    if (st === 'niet_gekoppeld' || st === 'ingetrokken') throw new PlatformError('conflict', 'Start eerst de koppeling.');
    // Bèta-toestemming voor precies de huidige tekst, ook als de koppeling eerder in testmodus werd gestart.
    const scBeta = vindKoppeling('google-search-console')?.beta;
    if (!scBeta || stand.betaToestemming?.versie !== scBeta.versie) throw new PlatformError('conflict', 'Geef eerst toestemming voor de bèta. Klik op Koppeling intrekken en start opnieuw.');
    // Niet vaker dan eens per 20 seconden per organisatie (Google-quota, dubbelklikken).
    const nu = Date.now();
    if (nu - (scLaatste.get(org) ?? 0) < 20_000) throw new PlatformError('conflict', 'We lezen net al. Wacht even en probeer het over een halve minuut opnieuw.');
    scLaatste.set(org, nu);
    if (scLaatste.size > 5_000) scLaatste.delete(scLaatste.keys().next().value!);
    await hit(p.pool, LIMITS.searchConsolePerOrg, org); // ook over processen heen: max 30 per dag
    const sleutel = searchConsoleSleutel();
    if (!sleutel) return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'google-search-console', 'Qbicle heeft het Google-account voor Search Console nog niet ingesteld. Dit ligt aan ons, niet aan jullie.')));
    // Alleen via DNS bevestigde domeinen: een mailbox op het domein bewijst niet dat iemand namens het bedrijf
    // mag lezen, en het gedeelde serviceaccount is hier de enige grens tussen klanten.
    // Ook oud DNS-bewijs telt niet: het TXT-record moet de afgelopen 3 dagen nog gezien zijn (zoals bij de datalekcheck).
    const alle = (await listDomains(p, user(c).userId, org)).filter((d) => d.verified);
    const domeinen = await actueelDnsBewezenDomeinen(p.pool, org);
    if (!domeinen.length && alle.length) {
      const melding = 'Bevestig je domein via DNS (een TXT-record) om Search Console te koppelen, en laat het record staan. Bevestigen per e-mail is hiervoor niet genoeg.';
      if (st === 'actief' || st === 'let_op') throw new PlatformError('conflict', melding);
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'google-search-console', melding)));
    }
    try {
      const r = await controleerSearchConsole(new GoogleClient({ sleutel, scopes: SEARCH_CONSOLE_SCOPES }), { domeinen });
      const n = r.uitkomst.eigendommen.length;
      const uit = viaKoppeling(() => koppelingen.searchConsoleGelezen(org, { ...r, notitie: `Search Console gelezen: ${n} ${n === 1 ? 'eigendom' : 'eigendommen'} van jullie bevestigde domeinen.` }));
      await audit(p.pool, c.get('actor'), { organizationId: org, action: 'koppeling.gelezen', subject: 'google-search-console', detail: { eigendommen: n } });
      return c.json(uit);
    } catch (e) {
      if (!(e instanceof GoogleFout)) throw e;
      // Alleen de soort loggen, nooit de tekst van Google (kan ons projectnummer bevatten) of iets van de sleutel.
      console.warn(`[searchconsole] lezen mislukt voor organisatie ${org}: ${e.soort}${e.status ? ` (${e.status})` : ''}`);
      // Was hij al actief, dan blijft de vorige uitkomst staan en zeggen we alleen dat opnieuw lezen mislukte.
      if (st === 'actief' || st === 'let_op') throw new PlatformError('conflict', searchConsoleFoutMelding(e));
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'google-search-console', searchConsoleFoutMelding(e))));
    }
  });
  // Apps met toegang (Microsoft 365): een aparte Entra-app met alleen Directory.Read.All
  // (QBICLE_M365_APPS_CLIENT_ID/SECRET). Nooit via de gewone M365-app: die houdt zijn zes rechten.
  const leesAppsM365 = async (tenant: string, accounts: Parameters<typeof leesM365AppsToegang>[1]) => {
    const clientId = process.env.QBICLE_M365_APPS_CLIENT_ID;
    const clientSecret = process.env.QBICLE_M365_APPS_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return beoordeelAppsToegang({ bron: 'microsoft365', apps: null, accounts: accounts.gebruikers ? [] : null, laatsteInlogBekend: false, fouten: { apps: 'Qbicle heeft de app voor Apps met toegang nog niet ingesteld. Dit ligt aan ons, niet aan jullie.' } });
    }
    const ruw = await leesM365AppsToegang(new GraphClient({ tenantId: tenant, clientId, clientSecret }), accounts, { eigenAppIds: [clientId, process.env.QBICLE_M365_CLIENT_ID ?? ''] });
    return beoordeelAppsToegang(ruw);
  };
  const appsVlag = (org: string) => {
    if (!appsToegangAan(org)) throw new PlatformError('niet_gevonden', 'Apps met toegang staat voor jullie organisatie nog niet open.');
  };
  v1.post('/organisaties/:org/koppelingen/microsoft365/apps-controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    appsVlag(org);
    const s = koppelingen.get(org, 'microsoft365');
    if (s.status !== 'actief' && s.status !== 'let_op') throw new PlatformError('conflict', 'Koppel eerst Microsoft 365.');
    if (!s.appsToestemming || !s.cloud?.tenant) throw new PlatformError('conflict', 'Geef eerst toestemming voor Apps met toegang.');
    let uitkomst;
    if (!echteKoppelingAan('microsoft365', org)) uitkomst = testAppsToegang('microsoft365');
    else {
      const clientId = process.env.QBICLE_M365_CLIENT_ID;
      const clientSecret = process.env.QBICLE_M365_CLIENT_SECRET;
      if (!clientId || !clientSecret) throw new PlatformError('conflict', 'Qbicle heeft de Microsoft-app nog niet ingesteld. Dit ligt aan ons, niet aan jullie.');
      const tenant = s.cloud.tenant;
      uitkomst = await leesAppsM365(tenant, await leesM365Accounts(new GraphClient({ tenantId: tenant, clientId, clientSecret })));
    }
    const stand = viaKoppeling(() => koppelingen.appsGelezen(org, uitkomst, `Apps met toegang gelezen door ${user(c).email}: ${uitkomst.apps.regels.length} apps met toegang tot gegevens, ${uitkomst.accounts.regels.length} vergeten accounts.`));
    await audit(p.pool, c.get('actor'), { organizationId: org, action: 'koppeling.apps_toegang_gelezen', subject: 'microsoft365', detail: { apps: uitkomst.apps.regels.length, accounts: uitkomst.accounts.regels.length } });
    return c.json(stand);
  });
  v1.post('/organisaties/:org/koppelingen/microsoft365/apps-stoppen', requireUser, async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const stand = viaKoppeling(() => koppelingen.appsStoppen(org, user(c).email));
    await audit(p.pool, c.get('actor'), { organizationId: org, action: 'koppeling.apps_toegang_gestopt', subject: 'microsoft365', detail: { email: user(c).email } });
    return c.json(stand);
  });
  // Microsoft 365: tenant komt alleen via de terugkeer van Microsoft (state gebonden aan de organisatie).
  // Daarna tenantverificatie op domein, te-veel-rechtencheck op het token en de vijf controles.
  v1.post('/organisaties/:org/koppelingen/microsoft365/controleren', requireUser, inPakket('koppelingen'), async (c) => {
    const org = param(c, 'org');
    await authorize(p.pool, user(c).userId, org, 'domeinen:beheren');
    const tenant = koppelingen.get(org, 'microsoft365').cloud?.tenant;
    if (!tenant) throw new PlatformError('conflict', 'Geef eerst toestemming bij Microsoft.');
    if (!echteKoppelingAan('microsoft365', org)) return c.json(viaKoppeling(() => koppelingen.testToestemming(org, 'microsoft365', 'gelukt')));
    const clientId = process.env.QBICLE_M365_CLIENT_ID;
    const clientSecret = process.env.QBICLE_M365_CLIENT_SECRET;
    if (!clientId || !clientSecret) return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'microsoft365', 'Qbicle heeft de Microsoft-app nog niet ingesteld. Dit ligt aan ons, niet aan jullie.')));
    const domeinen = (await listDomains(p, user(c).userId, org)).filter((d) => d.verified).map((d) => d.name);
    try {
      const graph = new GraphClient({ tenantId: tenant, clientId, clientSecret });
      const r = await leesM365VoorOrganisatie(graph, domeinen);
      const ontbreekt = r.ruw.ontbrekendeRechten.length ? ` Ontbrekende rechten: ${r.ruw.ontbrekendeRechten.join(', ')}.` : '';
      // Apps met toegang (vlag QBICLE_APPS_TOEGANG, standaard uit): alleen na de aparte toestemming
      // voor de app "Qbicle Apps met toegang", en pas na de tenantverificatie hierboven.
      const apps = appsToegangAan(org) && koppelingen.get(org, 'microsoft365').appsToestemming ? await leesAppsM365(tenant, r.ruw) : undefined;
      return c.json(
        viaKoppeling(() =>
          koppelingen.echtGecontroleerd(org, 'microsoft365', {
            teVeel: r.uitkomst.teVeelRechten,
            ontbrekend: r.ruw.ontbrekendeRechten,
            uitkomst: r.uitkomst,
            ...(apps ? { appsToegang: apps } : {}),
            notitie: `Tenant ${r.tenantNaam || tenant} hoort bij ${r.gedeeldeDomeinen.join(', ')}. Vijf controles gelezen.${apps ? ' Apps met toegang en vergeten accounts gelezen.' : ''}${ontbreekt}`,
          }),
        ),
      );
    } catch (e) {
      if (!(e instanceof GraphFout)) throw e;
      return c.json(viaKoppeling(() => koppelingen.echtMislukt(org, 'microsoft365', e.message)));
    }
  });
  v1.post('/organisaties/:org/koppelingen/:koppeling/interesse', requireUser, async (c) => {
    const org = param(c, 'org');
    const k = koppelingId(c);
    await authorize(p.pool, user(c).userId, org, 'org:lezen');
    const { searchConsole: _sc2, ...stand } = viaKoppeling(() => koppelingen.interesse(org, k));
    return c.json(stand);
  });

  // Cloud-, hosting- en opslagpartijen (handmatig of herkend; zonder API "niet gecontroleerd") ----
  const actieveKoppelingen = (org: string) =>
    new Set<string>(koppelingen.lijst(org).filter((s) => s.status === 'actief' || s.status === 'let_op').map((s) => s.id));
  v1.get('/organisaties/:org/cloudpartijen', requireUser, async (c) =>
    c.json(await listCloudPartijen(p, user(c).userId, param(c, 'org'), actieveKoppelingen(param(c, 'org')))));
  v1.post('/organisaties/:org/cloudpartijen', requireUser, async (c) => {
    const b = await body(c, schemas.cloudPartij);
    const catalogus = b.partijId && b.partijId !== 'anders' ? b.partijId : undefined;
    const soort = PARTIJ_SOORTEN.find((x) => x === b.soort);
    return c.json(
      await addCloudPartij(p, user(c), param(c, 'org'), {
        partijId: catalogus,
        eigenNaam: catalogus ? undefined : b.eigenNaam,
        soort,
        waarvoor: b.waarvoor,
        herkend: b.herkend === 'ja',
      }),
      201,
    );
  });
  v1.post('/organisaties/:org/cloudpartijen/afwijzen', requireUser, async (c) => {
    const { partijId } = await body(c, schemas.cloudPartijAfwijzen);
    await wijsCloudPartijAf(p, user(c), param(c, 'org'), partijId);
    return c.body(null, 204);
  });
  v1.delete('/organisaties/:org/cloudpartijen/:id', requireUser, async (c) => {
    await removeCloudPartij(p, user(c), param(c, 'org'), param(c, 'id'));
    return c.body(null, 204);
  });


  // Qbicle Assistent ------------------------------------------------------------------
  // Alleen-lezen AI-assistent. Zonder ANTHROPIC_API_KEY (of met QBICLE_ASSISTENT=uit)
  // is p.assistent leeg en zegt de API dat de assistent niet beschikbaar is.
  const assistent = () => {
    if (!p.assistent) throw new PlatformError('niet_gevonden', 'De assistent is nog niet beschikbaar.');
    return p.assistent;
  };
  const beurt = z.object({ rol: z.enum(['klant', 'assistent']), tekst: z.string().max(4000) });
  const assistentSchemas = {
    vraag: z.object({
      vraag: z.string().min(1).max(1000),
      geschiedenis: z.array(beurt).max(12).optional(),
      plek: z.enum(['overzicht', 'bevinding', 'koppelingen', 'abonnement']).nullish(),
      assetId: z.uuid().nullish(),
    }),
    uitleg: z.object({ findingId: z.uuid() }),
    support: z.object({ toelichting: z.string().max(2000).nullish() }),
    feedback: z.object({ duim: z.union([z.literal(1), z.literal(-1)]) }),
    instelling: z.object({ aan: z.boolean() }),
  };
  v1.get('/organisaties/:org/assistent', requireUser, async (c) => {
    if (!p.assistent) return c.json({ beschikbaar: false });
    // Niet in het pakket (Qbicle Start): de knop blijft weg, net als zonder assistent.
    await authorize(p.pool, user(c).userId, param(c, 'org'), 'bevindingen:lezen');
    if (!(await heeftFunctie(p, param(c, 'org'), 'assistent'))) return c.json({ beschikbaar: false });
    return c.json({ beschikbaar: true, ...(await assistentStatus(p.assistent, p, user(c).userId, param(c, 'org'))) });
  });
  v1.post('/organisaties/:org/assistent/vraag', requireUser, inPakket('assistent'), async (c) => {
    const b = await body(c, assistentSchemas.vraag);
    return c.json(await stelVraag(assistent(), p, user(c), { organizationId: param(c, 'org'), vraag: b.vraag, geschiedenis: b.geschiedenis ?? [], plek: b.plek ?? null, assetId: b.assetId ?? null }));
  });
  v1.post('/organisaties/:org/assistent/uitleg', requireUser, inPakket('assistent'), async (c) => {
    const b = await body(c, assistentSchemas.uitleg);
    return c.json(await legUit(assistent(), p, user(c), { organizationId: param(c, 'org'), findingId: b.findingId }));
  });
  v1.get('/organisaties/:org/assistent/gesprekken', requireUser, async (c) => c.json({ gesprekken: await recenteGesprekken(p, user(c).userId, param(c, 'org')) }));
  v1.delete('/organisaties/:org/assistent/gesprekken', requireUser, async (c) => c.json({ gewist: await wisGesprekken(p, user(c), param(c, 'org')) }));
  v1.post('/organisaties/:org/assistent/gesprekken/:gesprek/support', requireUser, async (c) => {
    const b = await body(c, assistentSchemas.support);
    return c.json(await naarSupport(p, user(c), { organizationId: param(c, 'org'), gesprekId: param(c, 'gesprek'), toelichting: b.toelichting ?? null }), 201);
  });
  v1.post('/organisaties/:org/assistent/gesprekken/:gesprek/feedback', requireUser, async (c) => {
    const b = await body(c, assistentSchemas.feedback);
    await geefFeedback(p, user(c).userId, { organizationId: param(c, 'org'), gesprekId: param(c, 'gesprek'), duim: b.duim });
    return c.json({ ok: true });
  });
  v1.put('/organisaties/:org/assistent/instelling', requireUser, async (c) => {
    const b = await body(c, assistentSchemas.instelling);
    await zetAssistent(assistent(), p, user(c), param(c, 'org'), b.aan);
    return c.json({ ok: true });
  });

  // Meldingen (het belletje) -------------------------------------------------------------
  // Afgeleid uit bevindingen, herinneringen, scans en koppelingen (één bron, zie meldingen.ts).
  const koppelingMeldingen = (org: string): KoppelingMeldingInput[] =>
    koppelingen
      .lijst(org)
      .filter((k) => k.status === 'fout' || k.status === 'let_op')
      .map((k) => ({
        id: k.id,
        naam: KOPPELINGEN.find((x) => x.id === k.id)?.naam ?? k.id,
        status: k.status as 'fout' | 'let_op',
        melding: k.melding,
        sinds: k.laatsteRonde ?? k.gekoppeldOp,
      }));
  v1.get('/organisaties/:org/meldingen', requireUser, async (c) =>
    c.json(await getMeldingen(p, user(c).userId, param(c, 'org'), koppelingMeldingen(param(c, 'org')))),
  );
  v1.get('/organisaties/:org/meldingen/aantal', requireUser, async (c) => {
    const n = await countOngelezen(p, user(c).userId, param(c, 'org'), koppelingMeldingen(param(c, 'org')));
    return c.json({ ongelezen: n });
  });
  v1.post('/organisaties/:org/meldingen/gelezen', requireUser, async (c) => {
    const { sleutel } = await body(c, schemas.meldingGelezen);
    await markeerGelezen(p, user(c).userId, param(c, 'org'), sleutel);
    return c.body(null, 204);
  });
  v1.put('/ik/meldingen-mail', requireUser, async (c) => {
    const { aan } = await body(c, schemas.meldingenMail);
    await setMeldingenMail(p, user(c).userId, aan === true || aan === 'ja');
    return c.body(null, 204);
  });
  // Weekmail "Maandag één ding": schakelaar per gebruiker, en afmelden zonder inloggen (code uit de mail).
  v1.put('/ik/weekmail', requireUser, async (c) => {
    const { aan } = await body(c, schemas.meldingenMail);
    await setWeekmail(p, user(c).userId, aan === true || aan === 'ja');
    return c.body(null, 204);
  });
  v1.post('/weekmail/afmelden', async (c) => {
    const { token } = await body(c, schemas.ontvangerToken);
    const r = await weekmailAfmelden(p, token);
    if (!r) throw new PlatformError('niet_gevonden', 'Je bent al afgemeld, of de link is niet geldig.');
    return c.json(r);
  });

  // Mijn stand: wat de klant zelf opgeeft (back-up, virusscanner, training) voor de pdf.
  v1.put('/organisaties/:org/zelfopgave', requireUser, async (c) => {
    await setZelfopgave(p, user(c), param(c, 'org'), await body(c, schemas.zelfopgave));
    return c.json({ ok: true, bericht: 'Opgeslagen. Dit staat nu in je pdf onder "Opgegeven door jou".' });
  });

  // Back-up-bewijs (achter vlag QBICLE_BACKUP, standaard uit; zie docs/backup-bewijs.md).
  v1.get('/organisaties/:org/backup', requireUser, async (c) => {
    const org = param(c, 'org');
    if (!backupAan(org)) throw new PlatformError('niet_gevonden', 'Back-up-bewijs staat nog niet aan.');
    const o = await getBackupOverzicht(p, user(c).userId, org);
    const adres = (await magBackupAdresZien(p, user(c).userId, org)) ? await backupAdres(p, user(c).userId, org) : null;
    return c.json({ ...o, adres });
  });

  // Mail namens jou (achter vlag QBICLE_DMARC, standaard uit; zie docs/mail-namens-jou.md).
  v1.get('/organisaties/:org/mail-namens-jou', requireUser, async (c) => {
    if (!dmarcAan()) throw new PlatformError('niet_gevonden', 'Mail namens jou staat nog niet aan.');
    return c.json(await getMailNamensJou(p, user(c).userId, param(c, 'org')));
  });
  v1.post('/organisaties/:org/mail-namens-jou/afzender', requireUser, async (c) => {
    if (!dmarcAan()) throw new PlatformError('niet_gevonden', 'Mail namens jou staat nog niet aan.');
    const b = await body(c, schemas.dmarcOordeel);
    await hit(p.pool, LIMITS.dmarcOordeelPerGebruiker, user(c).userId);
    await beoordeelAfzender(p, user(c), param(c, 'org'), b.domainId, b.sleutel, b.oordeel === 'terug' ? null : b.oordeel);
    return c.json({ ok: true });
  });

  // DKIM-naam die de klant zelf opgeeft, als Qbicle de sleutel niet vond (direct opnieuw controleren).
  v1.post('/organisaties/:org/domeinen/:domain/dkim-selector', requireUser, async (c) => {
    const b = await body(c, schemas.dkimSelector);
    return c.json(await voegDkimSelectorToe(p, user(c), param(c, 'org'), param(c, 'domain'), b.selector), 202);
  });

  // Datalekcheck (achter vlag QBICLE_DATALEK, standaard uit; zie docs/datalekcheck.md).
  v1.get('/organisaties/:org/datalekken', requireUser, async (c) => {
    if (!(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    await eisDatalekcheck(p, p.pool, param(c, 'org'));
    return c.json(await getDatalekken(p, user(c).userId, param(c, 'org'), datalekBronFromEnv()));
  });
  // Gratis wachtwoordcheck (k-anonimiteit, vlag QBICLE_DATALEK_GRATIS): alleen de eerste 5 tekens van de SHA-1-hash
  // komen binnen; we geven het bereik van Pwned Passwords ongewijzigd door en loggen niets.
  v1.get('/wachtwoordcheck/:begin', requireUser, async (c) => {
    if (!datalekGratisAan()) throw new PlatformError('niet_gevonden', 'De wachtwoordcheck staat nog niet aan.');
    const begin = (c.req.param('begin') ?? '').toUpperCase();
    if (!geldigHashBegin(begin)) throw new PlatformError('ongeldige_invoer', 'Ongeldig begin van de hash.');
    await hit(p.pool, LIMITS.wachtwoordcheckPerGebruiker, user(c).userId);
    const soort = (process.env.QBICLE_DATALEK_BRON ?? '').trim().toLowerCase();
    const nep = (soort === 'nep-hibp' || soort === 'test') && process.env.NODE_ENV !== 'production';
    const tekst = await pwnedPasswordsBereik(begin, nep ? { fetch: nepPwnedFetch } : {});
    return c.text(tekst, 200, { 'cache-control': 'no-store' });
  });

  // Losse adressen (buiten een domein met TXT-record): bevestigingslink naar het adres zelf.
  v1.get('/organisaties/:org/datalekken/adressen', requireUser, async (c) => {
    if (!(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    return c.json(await getLosseAdressen(p, user(c).userId, param(c, 'org')));
  });
  v1.post('/organisaties/:org/datalekken/adressen', requireUser, async (c) => {
    if (!(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    const { adres } = await body(c, schemas.datalekAdres);
    return c.json(await voegDatalekAdresToe(p, user(c), param(c, 'org'), adres));
  });
  v1.delete('/organisaties/:org/datalekken/adressen/:id', requireUser, async (c) => {
    return c.json(await verwijderDatalekAdres(p, user(c), param(c, 'org'), param(c, 'id')));
  });
  v1.post('/datalek-adres/bevestigen', async (c) => {
    const { token } = await body(c, schemas.token);
    return c.json(await bevestigDatalekAdres(p, token, c.get('actor')));
  });

  // Planning: instellen mag al tijdens de aankondiging ("kies alvast"); er gebeurt dan nog niets.
  v1.get('/organisaties/:org/datalekken/instelling', requireUser, async (c) => {
    if (!datalekAankondiging() && !(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    return c.json(await getDatalekInstelling(p, user(c).userId, param(c, 'org')));
  });
  v1.post('/organisaties/:org/datalekken/instelling', requireUser, async (c) => {
    if (!datalekAankondiging() && !(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    const b = await body(c, schemas.datalekInstelling);
    return c.json(await setDatalekInstelling(p, user(c), param(c, 'org'), { ritme: b.ritme as (typeof DATALEK_RITMES)[number], bijNieuwLek: b.bijNieuwLek }));
  });
  v1.post('/organisaties/:org/datalekken/aanvragen', requireUser, async (c) => {
    if (!(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    const { domein } = await body(c, schemas.datalekAanvraag);
    return c.json(await vraagDatalekControleAan(p, user(c), param(c, 'org'), domein));
  });
  v1.post('/organisaties/:org/datalekken/afgehandeld', requireUser, async (c) => {
    if (!(await datalekZichtbaar(p.pool, param(c, 'org')))) throw new PlatformError('niet_gevonden', 'De datalekcheck staat nog niet aan.');
    await eisDatalekcheck(p, p.pool, param(c, 'org'));
    const { adres } = await body(c, schemas.datalekAdres);
    return c.json(await handelDatalekAf(p, user(c), param(c, 'org'), adres));
  });

  // Support: een vraag vanuit het helpcentrum wordt een ticket in de cockpit. ----------------
  v1.post('/support', requireUser, async (c) => {
    const u = user(c);
    const b = await body(c, schemas.supportVraag);
    await hit(p.pool, LIMITS.supportVraagPerGebruiker, u.userId);
    let organizationId: string | null = null;
    if (b.organisatie) {
      // Alleen een organisatie waar je zelf bij hoort; anders zonder organisatie.
      organizationId = (await getOrganization(p, u.userId, b.organisatie).catch(() => null))?.id ?? null;
    }
    const pagina = b.pagina && b.pagina.startsWith('/') ? b.pagina.slice(0, 300) : null;
    const t = await createTicket(p.pool, { kind: 'klant', userId: u.userId }, {
      subject: b.onderwerp,
      body: pagina ? `${b.bericht}\n\n(Gestuurd vanaf ${pagina})` : b.bericht,
      channel: 'app',
      organizationId,
      requesterEmail: u.email ?? null,
      category: b.categorie ?? null,
    });
    return c.json({ nummer: t.number }, 201);
  });

  app.route('/api/v1', v1);
  return app;
}
