/** @jsxImportSource hono/jsx */
import { createContext, useContext, type Child } from 'hono/jsx';
import { poortscanAan } from '@qbicle/poortscan';
import { shodanAan } from '@qbicle/shodan';
import { backupAan, datalekAan, datalekAankondiging, datalekGratisAan, dmarcAan } from '@qbicle/platform';
import { STATIC_VERSION } from './static-version.ts';
import { ontwerpV08Aan } from './ontwerp.ts';

const euroFmt = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const euroHeel = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

/** €1.234,56 */
export function euro(cents: number): string {
  return euroFmt.format(cents / 100);
}
/** €49 (zonder centen als het een heel bedrag is) */
export function euroKort(cents: number): string {
  return cents % 100 === 0 ? euroHeel.format(cents / 100) : euroFmt.format(cents / 100);
}
export function datum(d: Date | string | null | undefined): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
}

/** 27 november 2026 om 14:02 (Nederlandse tijd) */
export function datumTijd(d: Date | string | null | undefined): string {
  if (!d) return '';
  return `${datum(d)} om ${tijd(d)}`;
}
/** 14:02 (Nederlandse tijd) */
export function tijd(d: Date | string): string {
  return new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
}

export interface PageUser {
  email: string;
}

export interface NavOrg {
  id: string;
  name: string;
  /** Systemen als eigen menu-item: NIS2 geldt volgens de klant, of Business/Corporate zonder keuze (nis2Stand). */
  systemen?: boolean;
}

/** Partnerportaal in de kop: Commissie en Account alleen voor de eigenaar. */
export type NavPartner = NavOrg & { eigenaar?: boolean };

/**
 * Openbare pagina's (status, help) tonen het menu van een organisatie of partnerportaal alleen
 * als ?org= of ?partner= meegaat. Zonder die parameter viel het hoofdmenu weg zodra je op het
 * vinkje of een "Waarom?"-link klikte (2-12-2026). Layout zet de parameter in een context,
 * zodat Waarom en het helpcentrum hem overal meegeven zonder dat elke pagina dat hoeft te doen.
 */
export function kopQuery(org: NavOrg | undefined, partner?: NavPartner | undefined): string {
  if (org) return `?org=${encodeURIComponent(org.id)}`;
  if (partner) return `?partner=${encodeURIComponent(partner.id)}`;
  return '';
}
const KopContext = createContext('');
/** De ?org=/?partner= van de pagina waarin je rendert ('' buiten een organisatie of partner). */
export function useKopQuery(): string {
  return useContext(KopContext);
}

export function Layout(props: {
  title: string;
  children: Child;
  user?: PageUser | undefined;
  org?: NavOrg | undefined;
  /** Partnerportaal: de IT-partner waarvoor je werkt (alleen als er geen klant open staat). Commissie en Account alleen voor de eigenaar. */
  partner?: NavPartner | undefined;
  active?: string;
  /** Minimale kop (registreren, betalen). */
  minimal?: boolean;
  /** Zonder JavaScript de pagina elke zoveel seconden verversen (bijvoorbeeld tijdens een scan). */
  refreshSeconds?: number;
  /** Bronvermelding onderaan, voor pagina's met gegevens van een externe bron (bijv. Shodan). */
  bron?: Child;
}) {
  const { user, org } = props;
  const kq = kopQuery(org, props.partner);
  // Ontwerp v0.8: klantomgeving (stap 1) en partnerportaal (stap 3), achter de vlag. Openbare pagina's nog niet.
  const v08 = ontwerpV08Aan(org?.id ?? props.partner?.id);
  const link = (href: string, label: string, key: string, cls?: string) => (
    <a href={href} class={cls} aria-current={props.active === key ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <html lang="nl">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${props.title} · Qbicle`}</title>
        <link rel="icon" href="/static/icoon.png" />
        <link rel="stylesheet" href={`/static/app.css?v=${STATIC_VERSION}`} />
        <link rel="stylesheet" href={`/static/qbicle.css?v=${STATIC_VERSION}`} />
        {v08 ? <link rel="stylesheet" href={`/static/v08.css?v=${STATIC_VERSION}`} /> : null}
        <script src={`/static/app.js?v=${STATIC_VERSION}`} defer></script>
        {props.refreshSeconds ? (
          <noscript>
            <meta http-equiv="refresh" content={String(props.refreshSeconds)} />
          </noscript>
        ) : null}
      </head>
      <body data-ontwerp={v08 ? 'v08' : undefined}>
        <KopContext.Provider value={kq}>
        <header class="top">
          <div class="top-in">
            {/* In een organisatie blijft het logo in die organisatie: met twee of meer organisaties gaf
                /overzicht anders het keuzescherm zonder menu (Erik 3-12: "het menu is weg"). */}
            <a class="logo" href={user ? (org ? `/o/${org.id}/overzicht` : '/overzicht') : '/aanmelden'} aria-label="Qbicle, naar de start">
              <img src="/static/woordmerk.png" alt="Qbicle" width="104" height="44" />
            </a>
            {props.minimal ? null : user ? (
              <nav aria-label="Hoofdmenu">
                {org ? <span class="org-name hide-sm">{org.name}</span> : null}
                {org ? link(`/o/${org.id}/overzicht`, 'Overzicht', 'overzicht') : null}
                {org ? link(`/o/${org.id}/acties`, 'Acties', 'acties') : null}
                {org ? link(`/o/${org.id}/assets`, 'Assets', 'assets') : null}
                {org && process.env.QBICLE_CONNECTOR === 'aan' ? link(`/o/${org.id}/apparaten`, 'Apparaten', 'apparaten') : null}
                {org?.systemen ? link(`/o/${org.id}/systemen`, 'Systemen', 'systemen') : null}
                {org ? link(`/o/${org.id}/koppelingen`, 'Koppelingen', 'koppelingen') : null}
                {org && poortscanAan() ? link(`/o/${org.id}/poortscan`, 'Poorten', 'poortscan') : null}
                {org && shodanAan() ? link(`/o/${org.id}/shodan`, 'Van buiten', 'shodan') : null}
                {org && (datalekAan() || datalekAankondiging() || datalekGratisAan()) ? link(`/o/${org.id}/datalekken`, 'Datalekken', 'datalekken') : null}
                {org && dmarcAan() ? link(`/o/${org.id}/mail-namens-jou`, 'Mail namens jou', 'mail-namens-jou') : null}
                {org && backupAan(org.id) ? link(`/o/${org.id}/backup`, 'Back-up', 'backup') : null}
                {!org && props.partner ? <span class="org-name hide-sm">{props.partner.name}</span> : null}
                {!org && props.partner ? link(`/p/${props.partner.id}`, 'Klanten', 'partner') : null}
                {!org && props.partner?.eigenaar ? link(`/p/${props.partner.id}/commissie`, 'Commissie', 'partner-commissie') : null}
                {!org && props.partner?.eigenaar ? link(`/p/${props.partner.id}/account`, 'Account', 'partner-account') : null}
              </nav>
            ) : (
              <nav aria-label="Hoofdmenu">
                {link('/aanmelden', 'Pakketten', 'aanmelden')}
                {link('/inloggen', 'Inloggen', 'inloggen')}
              </nav>
            )}
            {props.minimal ? null : <TopHulp user={user} org={org} kq={kq} active={props.active} />}
          </div>
        </header>
        <main class="wrap">{props.children}</main>
        <footer class="foot">
          Qbicle · gegevens opgeslagen in de EU · prijzen exclusief btw · <a href={`/help${kq}`}>Help</a> · <a href={`/status${kq}`}>Systeemstatus</a> · <a href="/privacy">Privacybeleid</a> · <a href="/voorwaarden">Algemene voorwaarden</a> · <a href="/bronnen">Bronnen</a>
          {props.bron ? <div class="foot-bron">{props.bron}</div> : null}
        </footer>
        {user && org && !props.minimal ? <AssistentPaneel orgId={org.id} plek={plekVoor(props.active)} /> : null}
        </KopContext.Provider>
      </body>
    </html>
  );
}

/**
 * Rechts in de kop, zoals in elke rustige app: status van Qbicle zelf (vinkje), helpcentrum (?),
 * meldingen (belletje met puntje) en je profiel. Zonder JavaScript werken het alle vier als
 * gewone links; app.js vult alleen het puntje en de kleur van het vinkje in.
 */
function TopHulp(props: { user?: PageUser | undefined; org?: NavOrg | undefined; kq: string; active?: string | undefined }) {
  const { user, org } = props;
  return (
    <div class="top-hulp">
      <a
        class="top-icoon"
        href={`/status${props.kq}`}
        data-status-bron="/status.json"
        aria-label="Systeemstatus van Qbicle"
        title="Systeemstatus"
        aria-current={props.active === 'status' ? 'page' : undefined}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
          <path d="M8 12.4l2.6 2.6L16 9.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="status-stip" data-status-stip hidden></span>
      </a>
      <a class="top-icoon" href={`/help${props.kq}`} aria-label="Helpcentrum" title="Helpcentrum" aria-current={props.active === 'help' ? 'page' : undefined}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
          <path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8v.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          <circle cx="12" cy="17" r="1.1" fill="currentColor" />
        </svg>
      </a>
      {user && org ? (
        <a
          class="top-icoon"
          href={`/o/${org.id}/meldingen`}
          data-meldingen-teller={`/api/v1/organisaties/${org.id}/meldingen/aantal`}
          aria-label="Meldingen"
          title="Meldingen"
          aria-current={props.active === 'meldingen' ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
            <path d="M10 20.2a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
          <span class="melding-stip" data-melding-stip hidden></span>
          <span class="sr-only" data-melding-tekst></span>
        </a>
      ) : null}
      {user ? (
        <details class="profiel">
          <summary aria-label="Profiel en uitloggen" title={user.email}>
            <span class="profiel-letter" aria-hidden="true">{(user.email[0] ?? '?').toUpperCase()}</span>
          </summary>
          <div class="profiel-menu">
            <p class="profiel-mail">{user.email}</p>
            {org ? <a href={`/o/${org.id}/account`} aria-current={props.active === 'account' ? 'page' : undefined}>Account, abonnement en facturen</a> : null}
            {org ? <a href={`/o/${org.id}/stand`} aria-current={props.active === 'stand' ? 'page' : undefined}>Mijn stand (pdf)</a> : null}
            {org ? <a href={`/o/${org.id}/meldingen#mail`}>Mail bij meldingen</a> : null}
            <a href="/overzicht">Andere organisatie</a>
            <form data-api="/api/v1/auth/uitloggen" data-next="/inloggen">
              <button class="linkbtn" type="submit">Uitloggen</button>
            </form>
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Contextuele uitleg: een korte "Waarom?"-link naar het artikel in het helpcentrum.
 * Gebruik hem naast een getal, status of stap die vragen kan oproepen.
 */
export function Waarom(props: { artikel: string; anker?: string; children?: Child }) {
  return (
    <a class="waarom" href={`/help/${props.artikel}${useKopQuery()}${props.anker ? `#${props.anker}` : ''}`}>
      {props.children ?? 'Waarom?'}
    </a>
  );
}

export function FormError() {
  return <p class="form-fout" role="alert" hidden></p>;
}

/**
 * Een onderdeel zit niet in het pakket (Qbicle Start, basisaccount): één zin, één knop
 * (ontwerpregel). Zin en knop komen uit platform/pakketfuncties.ts, zodat scherm en API
 * hetzelfde zeggen.
 */
/** Een hele pagina (bijv. Servers en IP-adressen) die niet in het pakket zit. */
export function NietInPakketPage(props: { user: PageUser; org: NavOrg; titel: string; grens: { zin: string; upgrade?: { knop: string; url: string } } }) {
  return (
    <Layout title={props.titel} user={props.user} org={props.org}>
      <section class="stack">
        <h1>{props.titel}</h1>
        <PakketgrensKaart grens={props.grens} />
      </section>
    </Layout>
  );
}

export function PakketgrensKaart(props: { grens: { zin: string; upgrade?: { knop: string; url: string } } }) {
  return (
    <div class="melding pakketgrens row between" role="note">
      <p>{props.grens.zin}</p>
      {props.grens.upgrade ? (
        <a class="btn" href={props.grens.upgrade.url}>
          {props.grens.upgrade.knop}
        </a>
      ) : null}
    </div>
  );
}

export function Status(props: { kind: 'ok' | 'warn' | 'crit' | 'unk' | 'info'; children: Child }) {
  return (
    <span class={`status st-${props.kind}`}>
      <i aria-hidden="true"></i>
      {props.children}
    </span>
  );
}

/** "vandaag om 09:56" of "op 29 november om 09:56" (Nederlandse tijd). */
export function controleTijd(d: Date | string, now: Date = new Date()): string {
  const dag = (x: Date | string) => new Date(x).toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam' });
  if (dag(d) === dag(now)) return `vandaag om ${tijd(d)}`;
  const opDag = new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
  return `op ${opDag} om ${tijd(d)}`;
}

export type ControleStand = 'bezig' | 'ok' | 'nog_niet' | 'fout' | 'niet';

/**
 * Eén vaste plek die zegt óf en wanneer we iets gecontroleerd hebben, en met welke uitkomst.
 * Nooit stilte: "niet" = nog niet gecontroleerd, "bezig" = we controleren nu,
 * "nog_niet" = gecontroleerd maar nog niet gevonden, "ok" en "fout" spreken voor zich.
 * app.js vult hetzelfde blok live bij een knop met data-controle.
 */
export function Controle(props: { stand: ControleStand; titel: string; tekst?: string | undefined; op?: Date | string | null | undefined; id?: string }) {
  return (
    <div class={`controle cs-${props.stand}`} role="status" aria-live="polite" data-controle-uitslag id={props.id}>
      <span class="controle-icoon" aria-hidden="true"></span>
      <div class="stack-xs">
        <p class="controle-titel">{props.titel}</p>
        {props.op || props.tekst ? (
          <p class="controle-tekst">
            {props.op ? <span class="controle-tijd">Gecontroleerd {controleTijd(props.op)}. </span> : null}
            {props.tekst}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Welke startvragen de assistent toont, afhankelijk van de pagina. */
export function plekVoor(active: string | undefined): 'overzicht' | 'bevinding' | 'koppelingen' | 'abonnement' {
  if (active === 'assets') return 'bevinding';
  if (active === 'koppelingen') return 'koppelingen';
  if (active === 'account') return 'abonnement';
  return 'overzicht';
}

/**
 * Qbicle Assistent: knop rechtsonder en een rustig paneel. Alles staat verborgen tot app.js
 * heeft gezien dat de assistent beschikbaar is en aanstaat voor deze organisatie.
 * Antwoorden zet app.js er altijd als tekst in (textContent), nooit als HTML.
 */
export function AssistentPaneel(props: { orgId: string; plek: string }) {
  return (
    <div class="as" data-assistent={props.orgId} data-plek={props.plek}>
      <button class="as-knop btn" type="button" data-as-open hidden aria-expanded="false" aria-controls="as-paneel">
        Vraag het Qbicle
      </button>
      <section class="as-paneel" id="as-paneel" role="dialog" aria-label="Qbicle Helpagent" hidden>
        <header class="as-kop">
          <div>
            <p class="as-titel">Qbicle Helpagent</p>
            <p class="small" data-as-cap></p>
          </div>
          <button class="linkbtn" type="button" data-as-sluit aria-label="Assistent sluiten">
            Sluiten
          </button>
        </header>
        <div class="as-gesprek" data-as-gesprek aria-live="polite">
          <p class="as-zin">Stel je vraag in gewone taal. Ik antwoord alleen uit het helpcentrum en jouw gegevens in Qbicle, met bron. Weet ik het niet, dan zeg ik dat.</p>
          <div class="as-start" data-as-start></div>
        </div>
        <form class="as-invoer" data-as-form>
          <label class="sr-only" for="as-vraag">Je vraag</label>
          <textarea id="as-vraag" name="vraag" rows={2} maxlength={1000} placeholder="Stel je vraag in gewone taal" required></textarea>
          <button class="btn" type="submit">Vraag</button>
        </form>
        <footer class="as-voet small">
          AI-assistent. Controleer belangrijke stappen. <button class="linkbtn" type="button" data-as-wis>Gesprekken wissen</button>
        </footer>
      </section>
    </div>
  );
}
