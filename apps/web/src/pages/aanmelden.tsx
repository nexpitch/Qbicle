/** @jsxImportSource hono/jsx */
import type { AuditPackage, Catalog, Plan } from '@qbicle/platform';
import { euroKort, FormError, Layout, type PageUser } from '../layout.tsx';

type ProductKey = 'mkb' | 'corporate' | 'audit';

function PlanCard(props: { plan: Plan; checked: boolean }) {
  const { plan } = props;
  const jaar = plan.maandprijsCenten.jaar;
  const maand = plan.maandprijsCenten.maand;
  return (
    <label class={`plan ${plan.product}`}>
      <input type="radio" name="pakket" value={plan.id} checked={props.checked} required />
      <span class="accent" aria-hidden="true"></span>
      {plan.aanbevolen ? <span class="badge aanbevolen">Meest gekozen</span> : null}
      <h3>{plan.naam}</h3>
      <p class="small">{plan.kort} · {plan.voorWie}</p>
      <div class="price bij-jaar">
        <b>{euroKort(jaar)}</b>
        <span>per maand, {euroKort(jaar * 12)} per jaar</span>
      </div>
      <div class="price bij-maand">
        <b>{euroKort(maand)}</b>
        <span>per maand, maandelijks opzegbaar</span>
      </div>
      <ul>
        {plan.functies.map((f) => (
          <li>{f}</li>
        ))}
        <li>
          Tot {plan.limieten.domeinen} domeinen en {plan.limieten.gebruikers} gebruikers
        </li>
      </ul>
    </label>
  );
}

function AuditCard(props: { pkg: AuditPackage; checked: boolean }) {
  const { pkg } = props;
  return (
    <label class={`plan audit${pkg.bestelbaar ? '' : ' disabled'}`}>
      {pkg.bestelbaar ? <input type="radio" name="pakket" value={pkg.id} checked={props.checked} required /> : null}
      <span class="accent" aria-hidden="true"></span>
      {pkg.bestelbaar ? null : <span class="badge">Binnenkort online te bestellen</span>}
      <h3>{pkg.naam}</h3>
      <p class="small">{pkg.kort} · {pkg.voorWie}</p>
      <div class="price">
        <b>{pkg.vanafPrijs ? `vanaf ${euroKort(pkg.prijsCenten)}` : euroKort(pkg.prijsCenten)}</b>
        <span>per overname, eenmalig</span>
      </div>
      <ul>
        {pkg.functies.map((f) => (
          <li>{f}</li>
        ))}
      </ul>
    </label>
  );
}

/** Pakket kiezen en registreren. Werkt zonder JavaScript voor het kiezen (CSS :has). */
export function AanmeldenPage(props: {
  catalog: Catalog;
  product: ProductKey;
  plan?: string | undefined;
  interval: 'maand' | 'jaar';
  user?: PageUser | undefined;
  /** Al ingelogd: de organisaties die er al zijn, zodat niemand per ongeluk een tweede aanmaakt. */
  orgs?: { id: string; name: string; aantalDomeinen: number }[] | undefined;
  /** Welke knoppen voor Microsoft en Google er zijn (uit = niet tonen). */
  accounts?: AccountKnoppen | undefined;
  /** Melding na terugkomen van Microsoft/Google (?fout=... of ?melding=...). */
  melding?: string | undefined;
}) {
  const { catalog } = props;
  const mkb = catalog.plans.filter((p) => p.product === 'mkb');
  const corp = catalog.plans.filter((p) => p.product === 'corporate');
  const defaultPlan =
    props.plan ??
    (props.product === 'audit'
      ? catalog.auditPackages.find((a) => a.bestelbaar)?.id
      : (props.product === 'corporate' ? corp : mkb)[0]?.id);
  const korting = (() => {
    const p = mkb[0];
    if (!p) return 0;
    return Math.round((1 - p.maandprijsCenten.jaar / p.maandprijsCenten.maand) * 100);
  })();

  return (
    <Layout title="Kies je pakket" active="aanmelden" user={props.user} minimal={false}>
      <div class="intro">
        <span class="eyebrow">Aanmelden</span>
        <h1>Weet wat er van jouw bedrijf aan het internet hangt</h1>
        <p class="lead">
          Qbicle brengt al je internetgerichte systemen in kaart: domeinen, websites, e-mail, servers, clouddiensten en netwerkapparaten. Je ziet hoe urgent het is
          om iets op te pakken, in gewone taal.
        </p>
      </div>

      {props.user && props.orgs && props.orgs.length ? (
        <section class="card stack-sm al-account" aria-labelledby="al-kop">
          <h2 id="al-kop">Je bent al ingelogd</h2>
          <p class="small">
            Als {props.user.email} heb je al {props.orgs.length === 1 ? 'een organisatie' : `${props.orgs.length} organisaties`}. Wil je je pakket wijzigen, doe
            dat dan bij Abonnement van die organisatie. Meld je hieronder alleen opnieuw aan voor een ander bedrijf.
          </p>
          <ul class="stack-xs">
            {props.orgs.slice(0, 5).map((o) => (
              <li>
                <a href={`/o/${o.id}/overzicht`}>{o.name}</a>
                <span class="small muted"> · {o.aantalDomeinen === 0 ? 'geen domeinen' : `${o.aantalDomeinen} ${o.aantalDomeinen === 1 ? 'domein' : 'domeinen'}`}</span>
                {' · '}
                <a class="small" href={`/o/${o.id}/abonnement`}>
                  Abonnement
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <form
        class="stack"
        data-api="/api/v1/registratie"
        data-next="/aanmelden/check-je-mail"
        data-next-veld="doorsturen"
        method="post"
        action="/aanmelden"
      >
        <div class="row between">
          <div class="tabs" role="radiogroup" aria-label="Product">
            <label class="tab-mkb">
              <input type="radio" name="product" id="prod-mkb" value="mkb" checked={props.product === 'mkb'} />
              MKB
            </label>
            <label class="tab-corp">
              <input type="radio" name="product" id="prod-corporate" value="corporate" checked={props.product === 'corporate'} />
              Corporate
            </label>
            <label class="tab-audit">
              <input type="radio" name="product" id="prod-audit" value="audit" checked={props.product === 'audit'} />
              Qbicle Audit
            </label>
          </div>
          <div class="seg alleen-abonnement" role="radiogroup" aria-label="Betalen per">
            <label>
              <input type="radio" name="interval" id="iv-jaar" value="jaar" checked={props.interval === 'jaar'} />
              Per jaar{korting > 0 ? <span class="korting">−{korting}%</span> : null}
            </label>
            <label>
              <input type="radio" name="interval" id="iv-maand" value="maand" checked={props.interval === 'maand'} />
              Per maand
            </label>
          </div>
        </div>

        <div class="product-panel mkb plans">
          {mkb.map((p) => (
            <PlanCard plan={p} checked={p.id === defaultPlan} />
          ))}
          <div class="card">
            <h3>Groter, of meerdere vestigingen?</h3>
            <p class="small">Met Corporate zie je ook routers en netwerkapparaten, koppel je Microsoft 365 en krijg je een compliance-overzicht.</p>
          </div>
        </div>
        <div class="product-panel corporate plans">
          {corp.map((p) => (
            <PlanCard plan={p} checked={p.id === defaultPlan} />
          ))}
          <div class="card">
            <h3>Een groep of holding?</h3>
            <p class="small">Voor meer dan 10 domeinen of meerdere werkmaatschappijen maken we graag een voorstel op maat.</p>
          </div>
        </div>
        <div class="product-panel audit plans">
          {catalog.auditPackages.map((a) => (
            <AuditCard pkg={a} checked={a.id === defaultPlan} />
          ))}
        </div>

        <div class="card narrow aanmeld-kaart">
          <h2 class="alleen-abonnement">Start {catalog.proefDagen} dagen gratis</h2>
          <h2 class="alleen-audit">Account aanmaken</h2>
          <p class="small alleen-abonnement">Zonder betaalgegevens. Na de proef kies je zelf of je doorgaat.</p>
          <p class="small alleen-audit">Na het aanmaken vul je de gegevens van de overname in en betaal je de opdracht.</p>
          <AanmeldMelding code={props.melding} />
          <FormError />
          <label>
            Naam van je bedrijf
            <input type="text" name="organisatie" autocomplete="organization" required maxlength={120} />
          </label>
          <label>
            Zakelijk e-mailadres
            <input type="email" name="email" autocomplete="email" required maxlength={254} />
          </label>
          <label class="akkoord">
            <input type="checkbox" name="akkoord" value="aan" required />
            <span>
              Door een account aan te maken ga je akkoord met ons{' '}
              <a href="/privacy" target="_blank" rel="noopener">
                privacybeleid
              </a>{' '}
              en onze{' '}
              <a href="/voorwaarden" target="_blank" rel="noopener">
                algemene voorwaarden
              </a>
              .
            </span>
          </label>
          <button class="btn wide" type="submit" name="provider" value="email" data-bezig="Even geduld…">
            Account aanmaken
          </button>
          <AccountKnoppenBlok accounts={props.accounts} tekst="of maak een account met" registreren />
          <p class="small center wissel">
            Heb je al een account? <a href="/inloggen">Inloggen</a>
          </p>
          <p class="small muted center">We sturen je een link om je e-mailadres te bevestigen. Prijzen exclusief btw.</p>
        </div>
      </form>
    </Layout>
  );
}

export function CheckMailPage(props: { title?: string; testMail?: boolean }) {
  return (
    <Layout title={props.title ?? 'Check je mail'} minimal>
      <div class="card narrow">
        <span class="eyebrow">Bijna klaar</span>
        <h1>Check je mail</h1>
        <p>
          We hebben je een link gestuurd. Klik erop om je account te bevestigen en in te loggen. De link werkt 15 minuten en één keer.
        </p>
        {props.testMail ? (
          <p class="melding warn">
            Testmodus: er is geen echte mail verstuurd. De link staat in het Terminal-venster waarin je Qbicle hebt gestart.
          </p>
        ) : null}
        <p class="small">
          Niets ontvangen? Kijk in je map met ongewenste mail, of <a href="/inloggen">vraag een nieuwe link aan</a>.
        </p>
      </div>
    </Layout>
  );
}

export function InloggenPage(props: { accounts?: AccountKnoppen | undefined; melding?: string | undefined } = {}) {
  return (
    <Layout title="Inloggen" active="inloggen">
      <div class="card narrow aanmeld-kaart">
        <form class="stack-sm" data-api="/api/v1/auth/inloglink" data-next="/inloggen/check-je-mail" method="post" action="/inloggen">
          <h1>Inloggen</h1>
          <p class="small">Qbicle werkt zonder wachtwoord. Je krijgt een link per e-mail.</p>
          <AanmeldMelding code={props.melding} />
          <FormError />
          <label>
            E-mailadres
            <input type="email" name="email" autocomplete="email" required maxlength={254} />
          </label>
          <button class="btn wide" type="submit">
            Stuur mij een inloglink
          </button>
        </form>
        <AccountKnoppenBlok accounts={props.accounts} tekst="of log in met" />
        <p class="small center wissel">
          Nog geen account? <a href="/aanmelden">Start gratis</a>
        </p>
      </div>
    </Layout>
  );
}

export function TokenPage(props: { title: string; api: string; next?: string }) {
  return (
    <Layout title={props.title} minimal>
      <div class="card narrow" data-token-post={props.api} data-next={props.next}>
        <h1>{props.title}</h1>
        <p data-status role="status">
          Even geduld…
        </p>
        <noscript>
          <p class="form-fout">Zet JavaScript aan om deze link te gebruiken.</p>
        </noscript>
      </div>
    </Layout>
  );
}

export interface AccountKnoppen {
  microsoft: 'aan' | 'test' | 'uit';
  google: 'aan' | 'test' | 'uit';
}

const MELDINGEN: Record<string, { soort: 'warn' | 'crit' | 'info'; tekst: string }> = {
  'geen-account': { soort: 'info', tekst: 'Er is nog geen Qbicle-account met dat e-mailadres. Maak hieronder gratis een account aan.' },
  geannuleerd: { soort: 'info', tekst: 'Aanmelden is afgebroken. Er is niets veranderd.' },
  verlopen: { soort: 'crit', tekst: 'Aanmelden is niet gelukt of duurde te lang. Probeer het opnieuw.' },
  'te-veel': { soort: 'crit', tekst: 'Te veel pogingen. Probeer het over een kwartier opnieuw.' },
  'geen-adres': { soort: 'crit', tekst: 'Dit account gaf geen e-mailadres door. Gebruik je e-mailadres om verder te gaan.' },
  mail: { soort: 'crit', tekst: 'De bevestigingsmail kon niet worden verstuurd. Probeer het over een paar minuten opnieuw.' },
};

function AanmeldMelding(props: { code?: string | undefined }) {
  const m = props.code ? MELDINGEN[props.code] : undefined;
  if (!m) return null;
  return (
    <p class={`melding ${m.soort === 'info' ? '' : m.soort}`} role="status">
      {m.tekst}
    </p>
  );
}

function MicrosoftLogo() {
  return (
    <svg class="sso-logo" viewBox="0 0 21 21" width="18" height="18" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg class="sso-logo" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Knoppen "Microsoft" en "Google". Bij registreren horen ze bij het registratieformulier
 * (bedrijfsnaam en vinkje gaan mee, het e-mailadres komt van het account). Bij inloggen is
 * elke knop een eigen formuliertje.
 */
function AccountKnoppenBlok(props: { accounts?: AccountKnoppen | undefined; tekst: string; registreren?: boolean }) {
  const a = props.accounts;
  if (!a) return null;
  const aan = (['microsoft', 'google'] as const).filter((k) => a[k] !== 'uit');
  if (!aan.length) return null;
  const naam = { microsoft: 'Microsoft', google: 'Google' } as const;
  const logo = { microsoft: <MicrosoftLogo />, google: <GoogleLogo /> } as const;
  const knop = (k: 'microsoft' | 'google', extra: Record<string, string>) => (
    <button class="btn secondary sso" type="submit" data-bezig={`Naar ${naam[k]}…`} {...extra}>
      {logo[k]}
      <span>{naam[k]}</span>
    </button>
  );
  return (
    <div class="sso-blok">
      <p class="of-scheiding" aria-hidden="true">
        <span>{props.tekst}</span>
      </p>
      <div class={`sso-knoppen n${aan.length}`}>
        {aan.map((k) =>
          props.registreren ? (
            knop(k, { name: 'provider', value: k, formnovalidate: '', 'data-velden': 'organisatie akkoord', 'aria-label': `${props.tekst} ${naam[k]}` })
          ) : (
            <form data-api={`/api/v1/auth/${k}/start`} data-next-veld="doorsturen" method="post" action="/inloggen">
              {knop(k, { 'aria-label': `Inloggen met ${naam[k]}` })}
            </form>
          ),
        )}
      </div>
      {aan.some((k) => a[k] === 'test') ? <p class="small muted center">Testmodus: de knoppen openen een testpagina, niet de echte inlog van Microsoft of Google.</p> : null}
    </div>
  );
}

/** Lokale testpagina die doet alsof je bij Microsoft of Google inlogt (alleen met QBICLE_LOGIN_TEST=aan). */
export function TestAccountPage(props: { provider: 'microsoft' | 'google'; state: string; modus: string }) {
  const naam = props.provider === 'google' ? 'Google' : 'Microsoft';
  const terug = `/api/v1/auth/${props.provider}/terug`;
  return (
    <Layout title={`Testmodus ${naam}`} minimal>
      <form class="card narrow stack-sm" method="get" action={terug}>
        <p class="melding testmodus">Testmodus: dit is niet de echte inlogpagina van {naam}. Zo kun je registreren met {naam} lokaal uitproberen zonder sleutels.</p>
        <h1>
          {props.provider === 'google' ? <GoogleLogo /> : <MicrosoftLogo />} {props.modus === 'registreren' ? 'Account maken' : 'Inloggen'} met {naam}
        </h1>
        <input type="hidden" name="state" value={props.state} />
        <input type="hidden" name="code" value="test" />
        <label>
          E-mailadres van je {naam}-account
          <input type="email" name="test_email" required maxlength={254} autocomplete="email" />
        </label>
        <label>
          Naam
          <input type="text" name="test_naam" maxlength={100} autocomplete="name" />
        </label>
        <label class="akkoord">
          <input type="checkbox" name="test_geverifieerd" value="aan" checked />
          <span>
            {naam} heeft dit e-mailadres bevestigd
            <span class="hint"> Zet uit om te zien wat er gebeurt bij een niet-bevestigd adres: dan komt er eerst een bevestigingslink per mail.</span>
          </span>
        </label>
        <button class="btn wide" type="submit">
          Doorgaan
        </button>
        <p class="small center">
          <a href={`${terug}?state=${encodeURIComponent(props.state)}&error=access_denied`}>Annuleren</a>
        </p>
      </form>
    </Layout>
  );
}
