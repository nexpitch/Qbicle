/** @jsxImportSource hono/jsx */
import type { AuditPackage, Deal, DealBewijs, DealDeelnemer, DealRapport, DealToegang, DealVoortgang, DealVragenlijst, KluisStand, KoppelModus, Kleur } from '@qbicle/platform';
import { auditKluisAan, DD_PUNTEN, APP_OORDEEL_NAAM, APP_SOORT_NAAM, DOMEIN_NAAM, MAX_APPLICATIES, NIVEAU_NAAM, VRAGEN, vragenlijstVoortgang, type Domein } from '@qbicle/platform';
import type { Child } from 'hono/jsx';
import { GOOGLE_WORKSPACE_SCOPES_REGEL } from '@qbicle/koppelingen';
import { LANDEN } from '../landen.ts';
import { datum, euroKort, FormError, Status, type PageUser } from '../layout.tsx';
import { STATIC_VERSION } from '../static-version.ts';

const DD_STAND_KIND: Record<string, 'ok' | 'warn' | 'crit' | 'unk' | 'info'> = {
  gecontroleerd: 'ok',
  deels: 'info',
  'niet gecontroleerd': 'unk',
  'beantwoord door verkoper': 'info',
  'bewijs aangeleverd': 'info',
  'opvragen bij verkoper': 'warn',
  'geregeld in de kluis': 'ok',
};

/**
 * Qbicle Audit: een apart product voor M&A, met een eigen ingang (/audit, in productie
 * een eigen subdomein). Eigen kop zonder de menu's van de gewone klantomgeving:
 * een dealmaker ziet alleen zijn deals; een gewone klant ziet Audit nergens.
 *
 * Qbicle-stijl: één getal, één zin, één knop.
 */

export function AuditLayout(props: { title: string; user?: PageUser | undefined; children: Child; refreshSeconds?: number; print?: boolean }) {
  return (
    <html lang="nl">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{`${props.title} · Qbicle Audit`}</title>
        <link rel="icon" href="/static/icoon.png" />
        <link rel="stylesheet" href={`/static/app.css?v=${STATIC_VERSION}`} />
        <link rel="stylesheet" href={`/static/qbicle.css?v=${STATIC_VERSION}`} />
        <script src={`/static/app.js?v=${STATIC_VERSION}`} defer></script>
        {props.refreshSeconds ? <meta http-equiv="refresh" content={String(props.refreshSeconds)} /> : null}
      </head>
      <body class="audit">
        <header class="top">
          <div class="top-in">
            <a class="logo" href="/audit" aria-label="Qbicle Audit, naar de start">
              <img src="/static/woordmerk.png" alt="Qbicle" width="104" height="44" />
              <span class="audit-merk">Audit</span>
            </a>
            <nav aria-label="Hoofdmenu">
              {props.user ? (
                <>
                  <a href="/audit">Deals</a>
                  <form data-api="/api/v1/auth/uitloggen" data-next="/audit/inloggen">
                    <button class="linkbtn" type="submit">
                      Uitloggen
                    </button>
                  </form>
                </>
              ) : (
                <a href="/audit/inloggen">Inloggen</a>
              )}
            </nav>
          </div>
        </header>
        <main class="wrap">{props.children}</main>
        <footer class="foot">Qbicle Audit · een handelsnaam van Nexpitch BV · gegevens opgeslagen in de EU · prijzen exclusief btw</footer>
      </body>
    </html>
  );
}

const KLEUR_LVL: Record<Kleur, string> = { rood: 'crit', oranje: 'warn', groen: 'ok', grijs: 'unk' };
const KLEUR_LABEL: Record<Kleur, string> = { rood: 'Rood', oranje: 'Oranje', groen: 'Groen', grijs: 'Niet gecontroleerd' };

function NdaTekst() {
  return (
    <div class="stack-xs nda-tekst">
      <p class="small">
        <b>Geheimhouding (concept, wordt door onze jurist vastgesteld).</b> Je houdt alles wat je in deze deal ziet geheim: de naam van de
        doelonderneming, de bevindingen en het rapport. Je gebruikt het alleen voor de beoordeling van deze overname en deelt het alleen met wie
        in de deal zit, of in de dataroom als de eigenaar dat besluit. Qbicle houdt het ook geheim en verwijdert alles na de bewaartermijn.
      </p>
      <p class="small">
        Het rapport is een waarneming van de buitenkant op een datum. Het is geen juridisch, fiscaal of financieel advies en geen waardering.
      </p>
    </div>
  );
}

// Openbaar: de ingang ---------------------------------------------------------------

function PakketKaart(props: { pkg: AuditPackage; checked: boolean }) {
  const { pkg } = props;
  return (
    <label class={`plan audit${pkg.bestelbaar ? '' : ' disabled'}`}>
      {pkg.bestelbaar ? <input type="radio" name="pakket" value={pkg.id} checked={props.checked} required /> : null}
      <span class="accent" aria-hidden="true"></span>
      {pkg.bestelbaar ? null : <span class="badge">Op aanvraag</span>}
      <h3>{pkg.naam.replace(/^Qbicle Audit /, '')}</h3>
      <p class="small">
        {pkg.kort} · {pkg.voorWie}
      </p>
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

export function AuditStartPage(props: { packages: AuditPackage[]; btwPercentage: number }) {
  const eerste = props.packages.find((p) => p.bestelbaar)?.id;
  return (
    <AuditLayout title="Digitale due diligence">
      <div class="intro">
        <span class="eyebrow">Qbicle Audit</span>
        <h1>Weet wat je digitaal koopt</h1>
        <p class="lead">
          Een onafhankelijke blik op de digitale risico's van een overnamekandidaat. Per deal, in een afgeschermde omgeving, met één rapport voor de
          dataroom.
        </p>
      </div>
      <form class="stack" data-api="/api/v1/audit/registratie" data-next="/audit/check-je-mail" method="post" action="/audit">
        <div class="plans">
          {props.packages.map((a) => (
            <PakketKaart pkg={a} checked={a.id === eerste} />
          ))}
        </div>
        <div class="card narrow">
          <h2>Account aanmaken</h2>
          <p class="small">Voor het bedrijf dat de overname onderzoekt: de koper of zijn adviseur. Je betaalt per deal, zonder abonnement.</p>
          <FormError />
          <label>
            Zakelijk e-mailadres
            <input type="email" name="email" autocomplete="email" required maxlength={254} />
          </label>
          <label>
            Naam van je bedrijf
            <input type="text" name="organisatie" autocomplete="organization" required maxlength={120} />
          </label>
          <label>
            Land van vestiging
            <select name="land">
              {LANDEN.map(([code, naam]) => (
                <option value={code}>{naam}</option>
              ))}
            </select>
          </label>
          <label>
            Btw-nummer <span class="hint">(optioneel, voor btw verlegd binnen de EU)</span>
            <input type="text" name="btwNummer" maxlength={30} />
          </label>
          <button class="btn wide" type="submit">
            Stuur mij de inloglink
          </button>
          <p class="small">
            Prijzen exclusief {props.btwPercentage}% btw. Heb je al een account? <a href="/audit/inloggen">Log in</a>.
          </p>
        </div>
      </form>
    </AuditLayout>
  );
}

export function AuditInloggenPage() {
  return (
    <AuditLayout title="Inloggen">
      <form class="card narrow" data-api="/api/v1/audit/inloglink" data-next="/audit/check-je-mail">
        <span class="eyebrow">Qbicle Audit</span>
        <h1>Inloggen</h1>
        <p class="small">Zonder wachtwoord: je krijgt een link per e-mail.</p>
        <FormError />
        <label>
          E-mailadres
          <input type="email" name="email" autocomplete="email" required maxlength={254} />
        </label>
        <button class="btn wide" type="submit">
          Stuur mij een inloglink
        </button>
        <p class="small">
          Nog geen account? <a href="/audit">Bekijk de pakketten</a>.
        </p>
      </form>
    </AuditLayout>
  );
}

export function AuditCheckMailPage(props: { testMail: boolean }) {
  return (
    <AuditLayout title="Check je mail">
      <div class="card narrow">
        <span class="eyebrow">Bijna klaar</span>
        <h1>Check je mail</h1>
        <p>We hebben je een link gestuurd. Die werkt 15 minuten en één keer.</p>
        {props.testMail ? <p class="melding warn">Testmodus: er is geen echte mail verstuurd. De link staat in het Terminal-venster waarin je Qbicle hebt gestart.</p> : null}
      </div>
    </AuditLayout>
  );
}

export function AuditTokenPage(props: { title: string; api: string; next: string; bewaarToken?: string }) {
  return (
    <AuditLayout title={props.title}>
      <div class="card narrow" data-token-post={props.api} data-next={props.next} data-bewaar-token={props.bewaarToken}>
        <h1>{props.title}</h1>
        <p data-status role="status">
          Even geduld…
        </p>
        <noscript>
          <p class="form-fout">Zet JavaScript aan om deze link te gebruiken.</p>
        </noscript>
      </div>
    </AuditLayout>
  );
}

// Ingelogd: deals -------------------------------------------------------------------

const STATUS_TEKST: Record<Deal['status'], [kind: 'ok' | 'warn' | 'crit' | 'unk', tekst: string]> = {
  wacht_op_betaling: ['warn', 'Wacht op betaling'],
  scan_bezig: ['unk', 'Scan loopt'],
  in_review: ['unk', 'Wordt nagekeken'],
  opgeleverd: ['ok', 'Rapport klaar'],
  verwijderd: ['unk', 'Verwijderd'],
};

export function AuditDealsPage(props: { user: PageUser; deals: (Deal & DealToegang)[]; heeftAccount: boolean }) {
  const lopend = props.deals.filter((d) => d.status !== 'opgeleverd').length;
  return (
    <AuditLayout title="Deals" user={props.user}>
      <section class="card audit-hero">
        <p class="kpi-label">Lopende deals</p>
        <p class="audit-getal">{lopend}</p>
        <p class="lead">
          {props.deals.length === 0
            ? 'Start je eerste deal: binnen twee werkdagen weet je wat je digitaal koopt.'
            : lopend === 0
              ? 'Alle rapporten zijn klaar.'
              : `${lopend === 1 ? 'Eén deal loopt' : `${lopend} deals lopen`} nog.`}
        </p>
        <a class="btn" href="/audit/nieuw">
          Nieuwe deal
        </a>
      </section>
      {props.deals.length ? (
        <section class="card">
          <h2>Je deals</h2>
          <ul class="list">
            {props.deals.map((d) => (
              <li class="list-item row between">
                <span class="stack-xs">
                  <a href={`/audit/d/${d.id}`}>
                    <b>{d.codenaam}</b>
                  </a>
                  <span class="small muted">
                    {d.pakketNaam.replace(/^Qbicle Audit /, '')} · {d.rol} · gestart {datum(d.aangemaaktOp)}
                    {d.verwijderenNa ? ` · wordt verwijderd op ${datum(d.verwijderenNa)}` : ''}
                  </span>
                </span>
                {!d.ndaGeaccepteerd ? <Status kind="warn">Geheimhouding nodig</Status> : d.rol === 'verkoper' ? <Status kind="unk">Vragenlijst voor de verkoper</Status> : <Status kind={STATUS_TEKST[d.status][0]}>{STATUS_TEKST[d.status][1]}</Status>}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {!props.heeftAccount && props.deals.length ? (
        <p class="small muted">Je zit in deze deals als genodigde. Zelf een deal starten? Maak dan eerst een account voor je bedrijf aan via Nieuwe deal.</p>
      ) : null}
    </AuditLayout>
  );
}

export function AuditNieuwPage(props: { user: PageUser; accounts: { id: string; name: string }[]; packages: AuditPackage[] }) {
  const bestelbaar = props.packages.filter((p) => p.bestelbaar);
  if (props.accounts.length === 0) {
    return (
      <AuditLayout title="Account voor je bedrijf" user={props.user}>
        <form class="card narrow" data-api="/api/v1/audit/accounts" data-next="/audit/nieuw">
          <span class="eyebrow">Stap 1 van 2</span>
          <h1>Voor welk bedrijf onderzoek je de overname?</h1>
          <p class="small">De koper of het adviesbureau. Deze gegevens komen op de factuur.</p>
          <FormError />
          <label>
            Naam van je bedrijf
            <input type="text" name="organisatie" required maxlength={120} />
          </label>
          <label>
            Land van vestiging
            <select name="land">
              {LANDEN.map(([code, naam]) => (
                <option value={code}>{naam}</option>
              ))}
            </select>
          </label>
          <label>
            Btw-nummer <span class="hint">(optioneel)</span>
            <input type="text" name="btwNummer" maxlength={30} />
          </label>
          <button class="btn wide" type="submit">
            Verder
          </button>
        </form>
      </AuditLayout>
    );
  }
  return (
    <AuditLayout title="Nieuwe deal" user={props.user}>
      <form class="card narrow" data-api="/api/v1/audit/deals" data-next-veld="betaalpagina">
        <span class="eyebrow">Nieuwe deal</span>
        <h1>Welke onderneming wil je laten doorlichten?</h1>
        <p class="small">
          We kijken alleen van buitenaf, zoals elke bezoeker dat kan, zonder iets te proberen of in te loggen. De verkoper merkt er niets van.
        </p>
        <FormError />
        {props.accounts.length > 1 ? (
          <label>
            Namens
            <select name="account">
              {props.accounts.map((a) => (
                <option value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="account" value={props.accounts[0]!.id} />
        )}
        <label>
          Pakket
          <select name="pakket">
            {bestelbaar.map((p) => (
              <option value={p.id}>
                {p.naam.replace(/^Qbicle Audit /, '')}: {euroKort(p.prijsCenten)} excl. btw, tot {p.maxDomeinen} domeinen
              </option>
            ))}
          </select>
        </label>
        <label>
          Codenaam
          <span class="hint">Staat op de factuur en in e-mails, in plaats van de echte naam. Bijvoorbeeld "Project Eik".</span>
          <input type="text" name="codenaam" required minlength={2} maxlength={80} />
        </label>
        <label>
          Naam van de doelonderneming
          <span class="hint">Alleen zichtbaar voor wie in de deal zit en de geheimhouding heeft geaccepteerd.</span>
          <input type="text" name="doelbedrijf" required maxlength={120} />
        </label>
        <label>
          Domeinnamen van de doelonderneming
          <span class="hint">Eén per regel, met extensie, bijvoorbeeld doelbedrijf.nl</span>
          <textarea name="domeinen" data-lijst required></textarea>
        </label>
        <label>
          Bewaren na oplevering
          <select name="bewaardagen">
            <option value="90">90 dagen (standaard)</option>
            <option value="180">6 maanden</option>
            <option value="366">12 maanden</option>
          </select>
        </label>
        <NdaTekst />
        <label class="akkoord">
          <input type="checkbox" name="nda" required /> Ik ga akkoord met de geheimhouding en de voorwaarden van Qbicle Audit.
        </label>
        <button class="btn wide" type="submit">
          Naar betalen
        </button>
        <p class="small">Na betaling start de scan. Binnen 2 werkdagen staat het rapport klaar, nagekeken door een Qbicle-expert.</p>
      </form>
    </AuditLayout>
  );
}

export function AuditNdaPage(props: { user: PageUser; deal: Deal }) {
  return (
    <AuditLayout title={props.deal.codenaam} user={props.user}>
      <form class="card narrow" data-api={`/api/v1/audit/deals/${props.deal.id}/nda`}>
        <span class="eyebrow">Deal {props.deal.codenaam}</span>
        <h1>Eerst de geheimhouding</h1>
        <p>Je bent uitgenodigd voor deze deal. Ga akkoord met de geheimhouding om de doelonderneming en het rapport te zien.</p>
        <NdaTekst />
        <FormError />
        <button class="btn wide" type="submit">
          Akkoord, open de deal
        </button>
      </form>
    </AuditLayout>
  );
}

function DealKop(props: { deal: Deal; toegang: DealToegang; actief: 'rapport' | 'deelnemers' | 'vragenlijst' | 'bewijs' }) {
  const { deal } = props;
  return (
    <div class="intro">
      <span class="eyebrow">
        Deal {deal.codenaam} · {deal.pakketNaam.replace(/^Qbicle Audit /, '')}
      </span>
      <h1>{deal.doelNaam}</h1>
      <p class="small muted">{deal.domeinen.join(', ')}</p>
      <nav class="subnav" aria-label="Deal">
        {props.toegang.rol !== 'verkoper' ? (
          <a href={`/audit/d/${deal.id}`} aria-current={props.actief === 'rapport' ? 'page' : undefined}>
            Rapport
          </a>
        ) : null}
        {auditKluisAan(deal.organizationId) ? (
          <>
            <a href={`/audit/d/${deal.id}/vragenlijst`} aria-current={props.actief === 'vragenlijst' ? 'page' : undefined}>
              Vragenlijst
            </a>
            <a href={`/audit/d/${deal.id}/bewijs`} aria-current={props.actief === 'bewijs' ? 'page' : undefined}>
              Bewijs
            </a>
          </>
        ) : null}
        {props.toegang.rol !== 'verkoper' ? (
          <a href={`/audit/d/${deal.id}/deelnemers`} aria-current={props.actief === 'deelnemers' ? 'page' : undefined}>
            Deelnemers
          </a>
        ) : null}
      </nav>
    </div>
  );
}

export function AuditDealPage(props: {
  user: PageUser;
  deal: Deal;
  toegang: DealToegang;
  voortgang: DealVoortgang;
  rapport: DealRapport | null;
  betaalpagina: string | null;
  factuur: string | null;
}) {
  const { deal, voortgang, rapport } = props;
  const bezig = deal.status === 'scan_bezig';
  return (
    <AuditLayout title={deal.codenaam} user={props.user} refreshSeconds={bezig ? 10 : undefined}>
      <DealKop deal={deal} toegang={props.toegang} actief="rapport" />
      {deal.status === 'wacht_op_betaling' ? (
        <section class="card audit-hero">
          <Status kind="warn">Wacht op betaling</Status>
          <p class="lead">De scan start zodra de betaling binnen is.</p>
          {props.betaalpagina && props.toegang.rol === 'eigenaar' ? (
            <a class="btn" href={props.betaalpagina}>
              Betalen
            </a>
          ) : null}
        </section>
      ) : bezig ? (
        <section class="card audit-hero">
          <p class="kpi-label">Domeinen gescand</p>
          <p class="audit-getal">
            {voortgang.klaar + voortgang.mislukt} <span class="muted">van {voortgang.totaal}</span>
          </p>
          <p class="lead">We kijken nu naar de buitenkant van de doelonderneming. Deze pagina ververst vanzelf.</p>
        </section>
      ) : deal.status === 'in_review' ? (
        <section class="card audit-hero">
          <Status kind="unk">Wordt nagekeken</Status>
          <p class="lead">De scan is klaar. Een Qbicle-expert kijkt het rapport na; je krijgt een mail zodra het klaarstaat.</p>
        </section>
      ) : rapport ? (
        <RapportWeergave deal={deal} rapport={rapport} />
      ) : null}
      {props.factuur ? (
        <p class="small">
          <a href={props.factuur}>Factuur downloaden (pdf)</a>
        </p>
      ) : null}
    </AuditLayout>
  );
}

function RapportWeergave(props: { deal: Deal; rapport: DealRapport }) {
  const { rapport: r, deal } = props;
  const band = r.score >= 75 ? 'crit' : r.score >= 50 ? 'crit' : r.score >= 25 ? 'warn' : 'ok';
  return (
    <div class="stack-lg">
      <section class="card audit-hero">
        <p class="kpi-label">Deal Risk Score</p>
        <p class={`audit-getal st-text-${band}`}>
          {r.score}
          <span class="muted"> / 100</span>
        </p>
        <p class="small muted">
          {r.scoreLabel} · {r.dekkingPct}% gecontroleerd. Hoger = meer risico. Wat we niet konden controleren telt niet als in orde.
        </p>
        <p class="lead">{r.zin}</p>
        <a class="btn" href={`/audit/d/${deal.id}/rapport.pdf`}>
          Download voor de dataroom
        </a>
      </section>

      <section class="stack">
        <h2>In één oogopslag</h2>
        <div class="tiles">
          {r.tegels.map((t) => (
            <div class={`tile lvl-${KLEUR_LVL[t.kleur]}`}>
              <div class="tile-top">
                <h3>{t.titel}</h3>
                <Status kind={KLEUR_LVL[t.kleur] as 'ok'}>{KLEUR_LABEL[t.kleur]}</Status>
              </div>
              <p class="small">{t.zin}</p>
            </div>
          ))}
        </div>
      </section>

      <section class="card">
        <p class="kpi-label">Herstelkosten, indicatie</p>
        <p class="audit-bedrag">
          {euroKort(r.herstelTotaal.euroLaag * 100)} tot {euroKort(r.herstelTotaal.euroHoog * 100)}
        </p>
        <p class="small muted">Excl. btw, op basis van een uurtarief van €110. Een bandbreedte, nagekeken door een Qbicle-expert; geen offerte.</p>
      </section>

      <section class="card stack">
        <h2>Red flags {r.redFlags.length ? `(${r.redFlags.length})` : ''}</h2>
        {r.redFlags.length === 0 ? <p>Geen punten gevonden die de deal raken.</p> : null}
        {r.redFlags.map((f, i) => (
          <article class={`redflag lvl-${f.kleur === 'rood' ? 'crit' : 'warn'}`}>
            <h3>
              {i + 1}. {f.titel}
            </h3>
            <p class="small">{f.waarom}</p>
            <dl class="kv">
              <dt>Herstel</dt>
              <dd>
                {f.herstel.urenLaag}-{f.herstel.urenHoog} uur, {euroKort(f.herstel.euroLaag * 100)} tot {euroKort(f.herstel.euroHoog * 100)}
              </dd>
              <dt>Voor de deal (om te bespreken)</dt>
              <dd>{f.voorDeDeal}</dd>
            </dl>
            <details>
              <summary>Bewijs</summary>
              <ul class="small">
                {f.bewijs.map((b) => (
                  <li>
                    <b>{b.asset}</b>: {b.detail} <span class="muted">({b.zekerheid})</span>
                  </li>
                ))}
              </ul>
              {f.bronnen.length ? (
                <p class="small">
                  Bronnen:{' '}
                  {f.bronnen.map((b, j) => (
                    <>
                      {j ? ', ' : ''}
                      <a href={b.url} rel="noopener noreferrer">
                        {b.name}
                      </a>
                    </>
                  ))}
                </p>
              ) : null}
            </details>
          </article>
        ))}
      </section>

      <section class="card stack">
        <h2>Na de overname: de eerste 100 dagen</h2>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Wanneer</th>
                <th>Actie</th>
                <th>Wie</th>
                <th>Inspanning</th>
              </tr>
            </thead>
            <tbody>
              {r.honderdDagen.map((s) => (
                <tr>
                  <td>{s.periode}</td>
                  <td>{s.actie}</td>
                  <td>{s.wie}</td>
                  <td>{s.uren}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card stack">
        <h2>Wat we vonden: het assetregister</h2>
        <p class="small muted">Alles wat van buitenaf zichtbaar is. Na closing is dit de startlijst voor beheer en bewaking.</p>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Soort</th>
                <th>Asset</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {r.assets.map((a) => (
                <tr>
                  <td>{a.soort}</td>
                  <td>{a.waarde}</td>
                  <td class="small">{a.extra ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Domeinen</h3>
        <ul class="small">
          {r.domeinen.map((d) => (
            <li>
              <b>{d.domein}</b>: {d.stand}
              {d.registrar ? ` · registrar ${d.registrar}` : ''}
              {d.houder ? ` · houder ${d.houder}` : ' · houder niet openbaar'}
              {d.geregistreerdOp ? ` · sinds ${datum(d.geregistreerdOp)}` : ''}
              {d.uitleg ? ` · ${d.uitleg}` : ''}
            </li>
          ))}
        </ul>
      </section>

      {auditKluisAan(deal.organizationId) ? (
        <>
          <VragenlijstRapport r={r} dealId={deal.id} />
          <BewijsRapport r={r} dealId={deal.id} />
        </>
      ) : null}

      {r.leveranciers?.length ? (
        <section class="card stack">
          <h2>Leveranciers die we van buitenaf zien</h2>
          <p class="small muted">Afgeleid uit openbare instellingen. Vergelijk met de leverancierslijst van de verkoper: wie hier staat en daar niet, verdient een vraag.</p>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Rol</th>
                  <th>Leverancier</th>
                  <th>Gezien in</th>
                </tr>
              </thead>
              <tbody>
                {r.leveranciers.map((l) => (
                  <tr>
                    <td>{l.rol}</td>
                    <td>{l.naam}</td>
                    <td class="small">{l.bron}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {r.ddChecklist?.length ? (
        <section class="card stack">
          <h2>Due-diligencechecklist: IT en security</h2>
          <p class="small muted">
            De IT- en securitypunten uit een gangbare dataroomchecklist. Per punt: wat we van buitenaf zagen, en wat de verkoper nog moet aanleveren. Grijs is niet
            hetzelfde als in orde.
          </p>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Onderwerp</th>
                  <th>Stand</th>
                  <th>Toelichting</th>
                </tr>
              </thead>
              <tbody>
                {r.ddChecklist.map((d) => (
                  <tr>
                    <td>
                      <b>{d.onderwerp}</b>
                      <br />
                      <span class="small muted">{d.checklist}</span>
                    </td>
                    <td>
                      <Status kind={DD_STAND_KIND[d.stand] ?? 'unk'}>{d.stand}</Status>
                    </td>
                    <td class="small">
                      {d.uitleg}
                      {d.stand === 'opvragen bij verkoper' || d.stand === 'deels' ? (d.vraag ? <span> Vraag: {d.vraag}</span> : null) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section class="card stack">
        <h2>Niet gecontroleerd</h2>
        <p class="small">Dit hoort bij een volledige due diligence, maar zat niet in deze scan. Grijs is dus niet hetzelfde als in orde.</p>
        <ul class="small">
          {r.nietGecontroleerd.map((x) => (
            <li>{x}</li>
          ))}
        </ul>
      </section>

      <p class="small muted">
        Waarneming van de buitenkant op {datum(r.opgesteldOp)}. Geen juridisch, fiscaal of financieel advies en geen waardering. Rapportversie {r.versie},
        scoremodel {r.modelVersie}.
      </p>
    </div>
  );
}

export function AuditDeelnemersPage(props: { user: PageUser; deal: Deal; toegang: DealToegang; deelnemers: DealDeelnemer[] }) {
  const { deal } = props;
  const eigenaar = props.toegang.rol === 'eigenaar';
  return (
    <AuditLayout title={`${deal.codenaam}: deelnemers`} user={props.user}>
      <DealKop deal={deal} toegang={props.toegang} actief="deelnemers" />
      <section class="card stack">
        <h2>Wie zit in deze deal</h2>
        <ul class="list">
          {props.deelnemers.map((m) => (
            <li class="list-item row between">
              <span>
                {m.email} <span class="small muted">· {m.rol}</span>
              </span>
              <span class="row">
                {m.uitgenodigd ? <Status kind="unk">Uitgenodigd</Status> : m.nda ? <Status kind="ok">Geheimhouding getekend</Status> : <Status kind="warn">Nog niet getekend</Status>}
                {eigenaar && m.email !== props.user.email ? (
                  <form
                    data-api={m.uitgenodigd ? `/api/v1/audit/deals/${deal.id}/uitnodigingen/${m.inviteId}` : `/api/v1/audit/deals/${deal.id}/deelnemers/${m.userId}`}
                    data-method="DELETE"
                    data-bevestig={`${m.email} uit deze deal halen?`}
                  >
                    <button class="linkbtn" type="submit">
                      Verwijderen
                    </button>
                  </form>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {eigenaar ? (
        <form class="card narrow" data-api={`/api/v1/audit/deals/${deal.id}/deelnemers`}>
          <h2>Iemand uitnodigen</h2>
          <p class="small">Bijvoorbeeld je adviseur of jurist. Die gaat eerst akkoord met de geheimhouding en ziet alleen deze deal.</p>
          <FormError />
          <label>
            E-mailadres
            <input type="email" name="email" required maxlength={254} />
          </label>
          <label>
            Rol
            <select name="rol">
              <option value="meelezer">Meelezer: leest het rapport en downloadt het</option>
              <option value="eigenaar">Eigenaar: kan ook uitnodigen en verwijderen</option>
              {auditKluisAan(props.deal.organizationId) ? <option value="verkoper">Verkoper: vult alleen de vragenlijst in, ziet het rapport niet</option> : null}
            </select>
          </label>
          <button class="btn wide" type="submit">
            Uitnodiging sturen
          </button>
        </form>
      ) : null}
      {eigenaar ? (
        <form class="card narrow danger-zone" data-api={`/api/v1/audit/deals/${deal.id}/verwijderen`} data-next="/audit">
          <h2>Deal verwijderen</h2>
          <p class="small">
            {deal.verwijderenNa ? `Dit gebeurt vanzelf op ${datum(deal.verwijderenNa)}. ` : ''}Verwijder je nu, dan zijn scan, rapport en deelnemers direct weg.
            Download het rapport eerst als je het wilt bewaren. Facturen blijven, met alleen de codenaam.
          </p>
          <FormError />
          <label>
            Typ "verwijder" om te bevestigen
            <input type="text" name="bevestiging" required maxlength={20} autocomplete="off" />
          </label>
          <button class="btn secondary wide" type="submit">
            Nu verwijderen
          </button>
        </form>
      ) : null}
    </AuditLayout>
  );
}

export function AuditBetalingPage(props: { user: PageUser; status: string; dealId: string | null; bedrag: string }) {
  return (
    <AuditLayout title="Betaling" user={props.user}>
      <section class="card narrow">
        {props.status === 'betaald' ? (
          <>
            <Status kind="ok">Betaald</Status>
            <h1>Bedankt, de scan is gestart</h1>
            <p>We hebben {props.bedrag} ontvangen. Binnen 2 werkdagen staat het rapport klaar; de factuur vind je bij de deal.</p>
          </>
        ) : props.status === 'open' ? (
          <>
            <Status kind="warn">Wacht op bevestiging</Status>
            <h1>We wachten op je bank</h1>
            <p>Dit duurt meestal een paar seconden. Ververs de pagina zo.</p>
          </>
        ) : (
          <>
            <Status kind="crit">Niet betaald</Status>
            <h1>De betaling is niet gelukt</h1>
            <p>Er is niets afgeschreven. Open de deal om het opnieuw te proberen.</p>
          </>
        )}
        {props.dealId ? (
          <a class="btn" href={`/audit/d/${props.dealId}`}>
            Naar de deal
          </a>
        ) : null}
      </section>
    </AuditLayout>
  );
}

function Keuze(props: { name: string; label: string; waarde: string | undefined; opties: [string, string][]; uitleg?: string }) {
  return (
    <label>
      {props.label}
      {props.uitleg ? <span class="small muted"> {props.uitleg}</span> : null}
      <select name={props.name}>
        <option value="">Kies…</option>
        {props.opties.map(([w, l]) => (
          <option value={w} selected={props.waarde === w}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

const JA_NEE: [string, string][] = [
  ['ja', 'Ja'],
  ['nee', 'Nee'],
  ['weet-niet', 'Weet ik niet'],
];
const KANTOOR: [string, string][] = [
  ['microsoft365', 'Microsoft 365'],
  ['google', 'Google Workspace'],
  ['anders', 'Iets anders'],
];

export function AuditVragenlijstPage(props: { user: PageUser; deal: Deal; toegang: DealToegang; v: DealVragenlijst }) {
  const { deal, v } = props;
  const f = v.velden;
  const stand = vragenlijstVoortgang(v.invoer);
  const appRijen = Math.min(MAX_APPLICATIES, Math.max(3, v.invoer.apps.length + 2));
  const domeinen = Object.keys(DOMEIN_NAAM) as Domein[];
  return (
    <AuditLayout title={`${deal.codenaam}: vragenlijst`} user={props.user}>
      <DealKop deal={deal} toegang={props.toegang} actief="vragenlijst" />

      {v.magKoperPlan ? (
        <form class="card stack" data-api={`/api/v1/audit/deals/${deal.id}/koperplan`}>
          <h2>Plan van de koper</h2>
          <p class="small muted">Alleen zichtbaar voor de koperskant, nooit voor de verkoper. Hiermee schatten we hoe lang het duurt om jullie eigen systemen in te voeren.</p>
          <FormError />
          <Keuze
            name="ambitie"
            label="Wat willen jullie met het bedrijf?"
            waarde={v.koperVelden.ambitie}
            opties={[
              ['zelfstandig', 'Zelfstandig laten draaien, met onze beveiligingsbasis'],
              ['deels', 'Mail en accounts samenvoegen, de rest blijft'],
              ['volledig', 'Volledig integreren in onze systemen'],
            ]}
          />
          <Keuze name="koper_kantoor" label="Welke kantoorsoftware gebruiken jullie?" waarde={v.koperVelden.koper_kantoor} opties={KANTOOR} />
          <label>
            Jullie kernsystemen (bijvoorbeeld boekhouding, CRM)
            <input type="text" name="koper_kernsystemen" maxlength={200} value={v.koperVelden.koper_kernsystemen ?? ''} />
          </label>
          <button class="btn" type="submit">
            Plan opslaan
          </button>
        </form>
      ) : null}

      <form class="stack" data-api={`/api/v1/audit/deals/${deal.id}/vragenlijst`}>
        <section class="card stack">
          <h2>Vragenlijst voor de verkoper</h2>
          <p>
            {stand.beantwoord} van {stand.totaal} beantwoord
            {v.ingediendOp ? ` · ingediend op ${datum(v.ingediendOp)}` : ' · nog niet ingediend'}
          </p>
          <p class="small muted">
            Kies per vraag wat het beste past. "Weet ik niet" mag: dat telt als onbekend, niet als fout. De koperskant ziet je antwoorden pas als je op Indienen klikt. We
            vragen nooit om broncode of wachtwoorden.
          </p>
          {v.magInvullen ? null : <p class="small">Je leest mee. Alleen de verkoper of de eigenaar van de deal vult dit in.</p>}
          <FormError />
        </section>

        <fieldset class="card stack" disabled={!v.magInvullen}>
          <h2>Het bedrijf</h2>
          <label>
            Hoeveel medewerkers hebben een account (mail, systemen)?
            <input type="number" name="medewerkers" min={0} max={100000} value={f.medewerkers ?? ''} />
          </label>
          <Keuze name="kantoor" label="Welke kantoorsoftware gebruikt het bedrijf?" waarde={f.kantoor} opties={KANTOOR} />
          <Keuze name="eigen_servers" label="Staan er eigen servers (op kantoor of in een datacenter)?" waarde={f.eigen_servers} opties={JA_NEE} />
        </fieldset>

        {domeinen.map((d) => (
          <fieldset class="card stack" disabled={!v.magInvullen}>
            <h2>{DOMEIN_NAAM[d]}</h2>
            {VRAGEN.filter((q) => q.domein === d).map((q) => (
              <Keuze name={q.id} label={q.vraag} uitleg={q.uitleg} waarde={f[q.id]} opties={q.opties.map((o) => [o.waarde, o.label] as [string, string])} />
            ))}
          </fieldset>
        ))}

        <fieldset class="card stack" disabled={!v.magInvullen}>
          <h2>Software en applicaties</h2>
          <p class="small muted">De belangrijkste programma’s, standaard of maatwerk. Hier zit vaak de echte waarde, of het echte risico. Laat een naam leeg om een regel over te slaan.</p>
          {Array.from({ length: appRijen }, (_, i) => {
            const n = i + 1;
            const k = (x: string) => f[`app_${n}_${x}`];
            return (
              <div class="stack audit-app">
                <h3>Applicatie {n}</h3>
                <label>
                  Naam
                  <input type="text" name={`app_${n}_naam`} maxlength={80} value={k('naam') ?? ''} placeholder="Bijvoorbeeld Exact Online of het klantportaal" />
                </label>
                <Keuze name={`app_${n}_soort`} label="Soort" waarde={k('soort')} opties={Object.entries(APP_SOORT_NAAM) as [string, string][]} />
                <Keuze name={`app_${n}_kritisch`} label="Kan het bedrijf zonder dit programma een week doordraaien?" waarde={k('kritisch') === 'ja' ? 'ja' : k('kritisch') === 'nee' ? 'nee' : undefined} opties={[['nee', 'Ja, het kan zonder'], ['ja', 'Nee, het is kritisch']]} />
                <Keuze
                  name={`app_${n}_eigendom`}
                  label="Van wie is de code? (bij maatwerk of aangepaste software)"
                  waarde={k('eigendom')}
                  opties={[
                    ['bedrijf', 'Van het bedrijf (vastgelegd)'],
                    ['leverancier', 'Van de leverancier of het bureau'],
                    ['onduidelijk', 'Onduidelijk'],
                  ]}
                />
                <Keuze
                  name={`app_${n}_gemaaktdoor`}
                  label="Wie heeft het gemaakt en onderhoudt het?"
                  waarde={k('gemaaktdoor')}
                  opties={[
                    ['intern', 'Eigen medewerkers'],
                    ['bureau', 'Een bureau'],
                    ['freelancer', 'Een freelancer'],
                    ['leverancier', 'De leverancier van het pakket'],
                  ]}
                />
                <label>
                  Hoeveel mensen kunnen het onderhouden?
                  <input type="number" name={`app_${n}_kenners`} min={0} max={1000} value={k('kenners') ?? ''} />
                </label>
                <Keuze name={`app_${n}_documentatie`} label="Is er documentatie?" waarde={k('documentatie')} opties={[['geen', 'Nee'], ['deels', 'Deels'], ['goed', 'Ja, actueel']]} />
                <Keuze name={`app_${n}_update`} label="Wanneer is het voor het laatst bijgewerkt?" waarde={k('update')} opties={[['kwartaal', 'Het afgelopen kwartaal'], ['jaar', 'Het afgelopen jaar'], ['langer', 'Langer geleden']]} />
                <Keuze name={`app_${n}_export`} label="Kunnen jullie alle gegevens zelf exporteren?" waarde={k('export')} opties={JA_NEE} />
                <Keuze name={`app_${n}_overdraagbaar`} label="Gaat het contract mee bij een overname?" waarde={k('overdraagbaar')} opties={JA_NEE} />
                <label>
                  Opzegtermijn in maanden
                  <input type="number" name={`app_${n}_opzeg`} min={0} max={120} value={k('opzeg') ?? ''} />
                </label>
              </div>
            );
          })}
        </fieldset>

        {v.magInvullen ? (
          <div class="card row">
            <button class="btn ghost" type="submit" name="actie" value="opslaan">
              Opslaan
            </button>
            <button class="btn" type="submit" name="actie" value="indienen">
              {v.ingediendOp ? 'Opnieuw indienen' : 'Indienen'}
            </button>
          </div>
        ) : null}
      </form>
      <p class="small muted">Niveaus in het rapport: {Object.entries(NIVEAU_NAAM).map(([n, t]) => `${n} = ${t.split(':')[0]}`).join(', ')}.</p>
    </AuditLayout>
  );
}

const OORDEEL_KIND: Record<string, 'ok' | 'warn' | 'crit' | 'unk' | 'info'> = { bezit: 'ok', standaard: 'info', aandacht: 'warn', last: 'crit', onbekend: 'unk' };

/** De drie koperskant-vragen uit de vragenlijst: volwassenheid, software als bezit, integratie. */
function VragenlijstRapport(props: { r: DealRapport; dealId: string }) {
  const u = props.r.vragenlijst;
  if (!u) {
    return (
      <section class="card stack">
        <h2>Volwassenheid, software en integratie</h2>
        <p>
          <Status kind="unk">Niet gecontroleerd</Status> De verkoper heeft de vragenlijst nog niet ingediend. Nodig de verkoper uit via{' '}
          <a href={`/audit/d/${props.dealId}/deelnemers`}>Deelnemers</a> met de rol verkoper.
        </p>
      </section>
    );
  }
  const vw = u.volwassenheid;
  return (
    <>
      <section class="card stack">
        <p class="kpi-label">Volwassenheid IT en organisatie, volgens de verkoper</p>
        <p class="audit-bedrag">{vw.niveau === null ? 'Onbekend' : `Niveau ${vw.niveau} van 5`}</p>
        <p>{vw.zin}</p>
        <p class="small muted">
          Ingediend{u.ingediendOp ? ` op ${datum(new Date(u.ingediendOp))}` : ''}
          {u.ingediendDoor ? ` door ${u.ingediendDoor}` : ''}.
          {u.gewijzigdOp ? ` Daarna nog gewijzigd op ${datum(new Date(u.gewijzigdOp))}${u.gewijzigdDoor ? ` door ${u.gewijzigdDoor}` : ''}: je ziet de nieuwste antwoorden.` : ''}
          {u.naOplevering ? ' Ingediend of gewijzigd na de oplevering: niet door een Qbicle-expert beoordeeld.' : ''}
        </p>
        {u.ingediendDoor && !u.ingediendDoor.endsWith('(verkoper)') ? (
          <p class="small">
            <Status kind="warn">Let op</Status> Deze antwoorden zijn ingediend door de koperskant, niet door de verkoper zelf.
          </p>
        ) : null}
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Onderwerp</th>
                <th>Niveau</th>
                <th>Bron</th>
              </tr>
            </thead>
            <tbody>
              {vw.domeinen.map((d) => (
                <tr>
                  <td>{d.naam}</td>
                  <td>{d.niveau === null ? <Status kind="unk">Onbekend</Status> : `${d.niveau}: ${NIVEAU_NAAM[d.niveau]!.split(':')[0]}`}</td>
                  <td class="small">
                    {d.bron} ({d.beantwoord} van {d.vragen} beantwoord)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {vw.tegenstrijdigheden.length ? (
          <div class="stack">
            <h3>Hier ziet de scan of de koppeling iets anders</h3>
            <ul class="small">
              {vw.tegenstrijdigheden.map((t) => (
                <li>{t.tekst}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section class="card stack">
        <h2>Software als bezit</h2>
        <p class="small muted">Standaardsoftware is te vervangen. Maatwerk is bezit als het van het bedrijf is, gedocumenteerd is en meer dan één persoon het kent; anders is het een risico.</p>
        {u.software.length === 0 ? <p>De verkoper heeft geen applicaties ingevuld.</p> : null}
        {u.software.length ? (
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Applicatie</th>
                  <th>Oordeel</th>
                  <th>Waarom</th>
                </tr>
              </thead>
              <tbody>
                {u.software.map((a) => (
                  <tr>
                    <td>
                      <b>{a.app.naam}</b>
                      <br />
                      <span class="small muted">{a.app.soort ? APP_SOORT_NAAM[a.app.soort] : 'soort onbekend'}</span>
                    </td>
                    <td>
                      <Status kind={OORDEEL_KIND[a.oordeel] ?? 'unk'}>{APP_OORDEEL_NAAM[a.oordeel].split(':')[0]}</Status>
                    </td>
                    <td class="small">
                      {a.redenen.join(' ')}
                      {a.bibliotheken ? <span class="muted"> Bibliotheken: {a.bibliotheken}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section class="card stack">
        <h2>Integratie bij de koper</h2>
        <p class="lead">
          {u.integratie.totaalWeken
            ? `Reken op ${u.integratie.totaalWeken.laag} tot ${u.integratie.totaalWeken.hoog} weken.`
            : 'Nog niet te schatten: vul het plan van de koper in op de pagina Vragenlijst.'}
        </p>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Wanneer</th>
                <th>Wat</th>
                <th>Weken</th>
              </tr>
            </thead>
            <tbody>
              {u.integratie.fases.map((f) => (
                <tr>
                  <td>{f.wanneer}</td>
                  <td>
                    {f.wat}
                    {f.let_op.length ? <span class="small muted"> Let op: {f.let_op.join(' ')}</span> : null}
                  </td>
                  <td>
                    {f.wekenLaag}-{f.wekenHoog}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {u.integratie.contractVrijNaMaanden !== null ? <p class="small">Langste opzegtermijn van een contract: {u.integratie.contractVrijNaMaanden} maanden.</p> : null}
        {u.integratie.onbekend.length ? <p class="small muted">Nog onbekend: {u.integratie.onbekend.join(' ')}</p> : null}
        <p class="small muted">Een indicatie op basis van de antwoorden van de verkoper en de scan; geen offerte.</p>
      </section>
    </>
  );
}

// --- Bewijs in de kluis -----------------------------------------------------------

const KLUIS_KIND: Record<KluisStand, 'ok' | 'warn' | 'unk'> = { in_orde: 'ok', aandacht: 'warn', niet_gecontroleerd: 'unk' };
const KLUIS_TEKST: Record<KluisStand, string> = { in_orde: 'In orde', aandacht: 'Aandacht', niet_gecontroleerd: 'Niet gecontroleerd' };
const CLAIM_KIND: Record<string, 'ok' | 'crit' | 'unk'> = { bevestigd: 'ok', tegengesproken: 'crit', 'niet te toetsen': 'unk' };
const BRON_NAAM = { microsoft365: 'Microsoft 365', google: 'Google Workspace' } as const;

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

/** Onderwerpen voor documenten: DD-punten waar de verkoper iets kan aanleveren. */
const DOC_ONDERWERPEN = DD_PUNTEN.filter((p) => p.dekking !== 'scan' && p.dekking !== 'kluis');

export function AuditBewijsPage(props: {
  user: PageUser;
  userId: string;
  domeinBewijs: { domein: string; naam: string; waarde: string; bewezen: boolean }[] | null;
  deal: Deal;
  toegang: DealToegang;
  bewijs: DealBewijs;
  maatwerk: string[];
  m365: { modus: KoppelModus; link: string | null };
  google: { modus: KoppelModus; clientId: string | null };
  melding: string | null;
}) {
  const { deal, bewijs } = props;
  const mag = props.toegang.rol === 'eigenaar' || props.toegang.rol === 'verkoper';
  const k365 = bewijs.koppelingen.find((k) => k.bron === 'microsoft365');
  const kgw = bewijs.koppelingen.find((k) => k.bron === 'google');
  return (
    <AuditLayout title={`${deal.codenaam}: bewijs`} user={props.user}>
      <DealKop deal={deal} toegang={props.toegang} actief="bewijs" />
      <section class="card stack">
        <h2>Bewijs bij de antwoorden</h2>
        <p>Een antwoord in de vragenlijst is een claim. Met bewijs wordt het een feit voor de koper. Drie manieren, allemaal zonder broncode, wachtwoorden of inhoud van mail.</p>
        <ol class="small">
          <li>Documenten: beleid, contracten, polis of een rapport, per onderwerp.</li>
          <li>Koppeling alleen-lezen met Microsoft 365 of Google: toetst MFA, beheerders en oude accounts. Qbicle kan niets wijzigen en bewaart geen namen.</li>
          <li>Bij maatwerk: de lijst met gebruikte bibliotheken (SBOM of lockbestand). We toetsen die op bekende kwetsbaarheden en licenties.</li>
        </ol>
        {mag ? null : <p class="small">Je leest mee. Alleen de verkoper of de eigenaar van de deal voegt bewijs toe.</p>}
        {props.melding ? (
          <p class="form-fout" role="alert">
            {props.melding}
          </p>
        ) : null}
      </section>

      <section class="card stack" id="koppeling">
        <h2>Koppeling alleen-lezen</h2>
        {props.domeinBewijs ? (
          <div class="stack">
            <h3>Stap 1: laat zien dat het domein van het bedrijf is</h3>
            <p class="small">
              Zet bij de domeinbeheerder dit TXT-record. Alleen wie het domein beheert kan dat, en zonder record lezen we niets. Daarna lezen we alleen voor domeinen met het record. De naam zegt niets over een overname. Na het lezen mag het record weer weg, en trek dan ook de toestemming voor de app in (Microsoft: Enterprise-apps, Google: domeinbrede delegatie).
            </p>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Domein</th>
                    <th>Naam (host)</th>
                    <th>Waarde</th>
                    <th>Stand</th>
                  </tr>
                </thead>
                <tbody>
                  {props.domeinBewijs.map((r) => (
                    <tr>
                      <td>{r.domein}</td>
                      <td>
                        <code class="kopieer-waarde">{r.naam}</code>
                      </td>
                      <td>
                        <code class="kopieer-waarde">{r.waarde}</code>
                      </td>
                      <td>{r.bewezen ? <Status kind="ok">Gevonden</Status> : <Status kind="unk">Nog niet gevonden</Status>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>Stap 2: koppel alleen-lezen</h3>
          </div>
        ) : null}
        <p class="small muted">
          We lezen alleen als de omgeving aantoonbaar bij {deal.domeinen.join(', ')} hoort, en alleen met een toestemming die voor deze deal is gegeven (een oude toestemming eerst intrekken). De koper ziet per controle één uitkomst en aantallen, geen namen of mailadressen. Na het lezen kun je de toegang direct intrekken.
        </p>
        <div class="grid">
          <div class="stack">
            <h3>Microsoft 365</h3>
            <KoppelStand k={k365} />
            {mag && props.m365.link ? (
              <a class="btn" href={props.m365.link}>
                {k365 ? 'Opnieuw lezen' : 'Toestemming geven (beheerder)'}
              </a>
            ) : null}
            {mag && !props.m365.link ? <p class="small muted">Nog niet beschikbaar in Audit.</p> : null}
            {props.m365.modus === 'test' ? <p class="small muted">Testomgeving: de knop gebruikt nagebootste gegevens, er gaat niets naar Microsoft.</p> : null}
            {mag && k365 && k365.doorId === props.userId ? <StopKoppeling dealId={deal.id} bron="microsoft365" /> : null}
          </div>
          <div class="stack">
            <h3>Google Workspace</h3>
            <KoppelStand k={kgw} />
            {mag && props.google.modus !== 'uit' ? (
              <form class="stack" data-api={`/api/v1/audit/deals/${deal.id}/koppelingen/google`}>
                <FormError />
                <details>
                  <summary class="small">Eerst in Google: Qbicle toelaten (alleen-lezen)</summary>
                  <ol class="small">
                    <li>Ga als superbeheerder naar admin.google.com → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Domeinbrede delegatie.</li>
                    <li>
                      Klik op Nieuw toevoegen. Client-ID: <code>{props.google.clientId ?? (props.google.modus === 'test' ? 'niet nodig in de testomgeving' : 'volgt')}</code>
                    </li>
                    <li>
                      OAuth-scopes (alle vier readonly): <code class="kopieer-waarde">{GOOGLE_WORKSPACE_SCOPES_REGEL}</code>
                    </li>
                    <li>Klik op Autoriseren en vul hieronder het adres van die beheerder in.</li>
                    <li>Stond Qbicle Audit daar al (bijvoorbeeld van een eerdere overname)? Verwijder hem eerst en voeg hem opnieuw toe: we tellen alleen een toestemming die voor deze deal is gegeven. Het kan een paar minuten duren voordat Google die toont.</li>
                  </ol>
                </details>
                <label>
                  Mailadres van een Google-beheerder
                  <input type="email" name="beheerder" required maxlength={254} placeholder={`beheer@${deal.domeinen[0] ?? 'bedrijf.nl'}`} />
                </label>
                <button class="btn" type="submit">
                  {kgw ? 'Opnieuw lezen' : 'Lezen'}
                </button>
                {props.google.modus === 'test' ? <p class="small muted">Testomgeving: nagebootste gegevens, er gaat niets naar Google.</p> : null}
              </form>
            ) : null}
            {mag && props.google.modus === 'uit' ? <p class="small muted">Nog niet beschikbaar in Audit.</p> : null}
            {mag && kgw && kgw.doorId === props.userId ? <StopKoppeling dealId={deal.id} bron="google" /> : null}
          </div>
        </div>
      </section>

      <section class="card stack">
        <h2>Documenten</h2>
        <p class="small muted">Pdf, afbeelding, Word of Excel zonder macro’s, tot 5 MB. We controleren of het bestand echt is wat het lijkt en leggen een vingerafdruk (SHA-256) vast; de inhoud leest de koper zelf. Elke download komt in het logboek.</p>
        {bewijs.documenten.length ? (
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Onderwerp</th>
                  <th>Bestand</th>
                  <th>Toegevoegd</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bewijs.documenten.map((d) => (
                  <tr>
                    <td>{d.onderwerpNaam}</td>
                    <td>
                      <a href={`/audit/d/${deal.id}/documenten/${d.id}`}>{d.bestandsnaam}</a>
                      <br />
                      <span class="small muted">
                        {kb(d.bytes)} · SHA-256 {d.sha256.slice(0, 12)}…
                      </span>
                    </td>
                    <td class="small">
                      {datum(d.op)}
                      {d.door ? <> · {d.door}</> : null}
                    </td>
                    <td>
                      {mag && d.doorId === props.userId ? (
                        <form data-api={`/api/v1/audit/deals/${deal.id}/documenten/${d.id}`} data-method="DELETE" data-bevestig={`${d.bestandsnaam} verwijderen?`}>
                          <button class="linkbtn" type="submit">
                            Verwijderen
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Nog geen documenten.</p>
        )}
        {mag ? (
          <form class="stack" data-api={`/api/v1/audit/deals/${deal.id}/documenten`}>
            <FormError />
            <label>
              Bij welk onderwerp hoort het?
              <select name="onderwerp" required>
                <option value="">Kies een onderwerp</option>
                {DOC_ONDERWERPEN.map((p) => (
                  <option value={p.id}>{p.onderwerp}</option>
                ))}
                <option value="overig">Overig</option>
              </select>
            </label>
            <label>
              Bestand
              <input name="bestand" type="file" required data-base64 accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx" />
            </label>
            <button class="btn" type="submit">
              In de kluis zetten
            </button>
            <details>
              <summary class="small">Welke documenten helpen de koper?</summary>
              <ul class="small">
                {DOC_ONDERWERPEN.filter((p) => p.documenten?.length).map((p) => (
                  <li>
                    <b>{p.onderwerp}:</b> {p.documenten!.join('; ')}
                  </li>
                ))}
              </ul>
            </details>
          </form>
        ) : null}
      </section>

      <section class="card stack">
        <h2>Bibliotheken van maatwerk</h2>
        <p class="small muted">
          Upload per maatwerkapplicatie een SBOM (CycloneDX of SPDX, JSON) of een lockbestand (package-lock.json, composer.lock, requirements.txt, go.mod, Gemfile.lock). Geen broncode. We bewaren alleen naam, versie en licentie, en sturen alleen pakketnaam en versie naar de openbare kwetsbaarhedendatabase OSV.dev (CC-BY 4.0). Pakketten met de naam of het domein van het bedrijf erin sturen we niet mee.
        </p>
        {bewijs.bibliotheken.length ? (
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Applicatie</th>
                  <th>Uitkomst</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bewijs.bibliotheken.map((b) => (
                  <tr>
                    <td>
                      <b>{b.applicatie}</b>
                      <br />
                      <span class="small muted">
                        {b.soort} · {b.bestandsnaam}
                        {b.door ? ` · ${b.door}` : ''}
                      </span>
                    </td>
                    <td class="small">
                      <BibStatus o={b.oordeel} /> {b.oordeel.zin}
                    </td>
                    <td>
                      {mag && b.doorId === props.userId ? (
                        <form data-api={`/api/v1/audit/deals/${deal.id}/bibliotheken/${b.id}`} data-method="DELETE" data-bevestig="Deze lijst verwijderen?">
                          <button class="linkbtn" type="submit">
                            Verwijderen
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Nog geen lijsten.</p>
        )}
        {mag ? (
          <form class="stack" data-api={`/api/v1/audit/deals/${deal.id}/bibliotheken`}>
            <FormError />
            <label>
              Applicatie
              {props.maatwerk.length ? (
                <select name="applicatie" required>
                  {props.maatwerk.map((n) => (
                    <option value={n}>{n}</option>
                  ))}
                </select>
              ) : (
                <input type="text" name="applicatie" required maxlength={80} placeholder="Naam zoals in de vragenlijst" />
              )}
            </label>
            <label>
              Bestand
              <input name="bestand" type="file" required data-base64 accept=".json,.lock,.txt,.mod" />
            </label>
            <label class="small">
              <input type="checkbox" name="osv" value="on" /> Ook toetsen op bekende kwetsbaarheden. Daarvoor sturen we alleen de namen en versies van de bibliotheken naar de openbare database OSV.dev (van Google). Namen die op het bedrijf lijken, sturen we niet mee.
            </label>
            <button class="btn" type="submit">
              Lijst toetsen
            </button>
          </form>
        ) : null}
      </section>
    </AuditLayout>
  );
}

function KoppelStand(props: { k: DealBewijs['koppelingen'][number] | undefined }) {
  const k = props.k;
  if (!k) return <p><Status kind="unk">Niet gekoppeld</Status></p>;
  if (k.status !== 'gelezen') return <p><Status kind="warn">Niet gelukt</Status> <span class="small">{k.melding}</span></p>;
  return (
    <div class="stack">
      <p class="small">
        <Status kind="ok">Gelezen</Status> {k.tenantNaam ?? ''} {k.gelezenOp ? `· ${datum(k.gelezenOp)}` : ''} {k.door ? `· door ${k.door}` : ''} {k.test ? '· testomgeving' : ''}
      </p>
      <ul class="small">
        {k.controles.map((c) => (
          <li>
            <Status kind={KLUIS_KIND[c.stand]}>{KLUIS_TEKST[c.stand]}</Status> <b>{c.titel}</b>: {c.zin}
          </li>
        ))}
      </ul>
      {!k.test ? (
        <p class="small">
          Klaar met lezen? Haal de toestemming weer weg:{' '}
          {k.bron === 'microsoft365'
            ? 'Microsoft Entra → Enterprise-apps → Qbicle Audit → Verwijderen.'
            : 'admin.google.com → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Domeinbrede delegatie → Qbicle Audit verwijderen.'}{' '}
          En verwijder het TXT-record _qbicle-verificatie.
        </p>
      ) : null}
    </div>
  );
}

function StopKoppeling(props: { dealId: string; bron: 'microsoft365' | 'google' }) {
  return (
    <form data-api={`/api/v1/audit/deals/${props.dealId}/koppelingen/${props.bron}`} data-method="DELETE" data-bevestig="Uitkomst van deze koppeling uit de kluis halen?">
      <button class="linkbtn" type="submit">
        Uitkomst verwijderen
      </button>
    </form>
  );
}

function BibStatus(props: { o: DealBewijs['bibliotheken'][number]['oordeel'] }) {
  const o = props.o;
  if (o.kwetsbaar.length || o.sterkCopyleft.length) return <Status kind="warn">Aandacht</Status>;
  if (!o.kwetsbaarGecontroleerd) return <Status kind="unk">Niet gecontroleerd</Status>;
  return <Status kind="ok">Geen bekende problemen</Status>;
}

/** Voor de koperskant in het rapport: wat de verkoper als bewijs aanleverde en wat de koppeling bevestigt of tegenspreekt. */
function BewijsRapport(props: { r: DealRapport; dealId: string }) {
  const b = props.r.bewijs;
  if (!b) {
    return (
      <section class="card stack">
        <h2>Bewijs in de kluis</h2>
        <p>
          <Status kind="unk">Niet gecontroleerd</Status> De verkoper heeft nog geen bewijs aangeleverd. Antwoorden blijven claims tot een document, de koppeling of de scan ze bevestigt.
        </p>
      </section>
    );
  }
  return (
    <section class="card stack">
      <h2>Bewijs in de kluis</h2>
      {b.claims.length ? (
        <div class="stack">
          <h3>Antwoorden getoetst met de koppeling</h3>
          <ul class="small">
            {b.claims.map((c) => (
              <li>
                <Status kind={CLAIM_KIND[c.uitkomst] ?? 'unk'}>{c.uitkomst.charAt(0).toUpperCase() + c.uitkomst.slice(1)}</Status> {c.tekst}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {b.koppelingen.map((k) => (
        <div class="stack">
          <h3>
            {BRON_NAAM[k.bron]}
            {k.test ? ' (testomgeving, nagebootste gegevens, telt niet mee)' : ''}
          </h3>
          <KoppelStand k={{ ...k, gelezenOp: k.gelezenOp ? new Date(k.gelezenOp) : null }} />
        </div>
      ))}
      {b.bibliotheken.length ? (
        <div class="stack">
          <h3>Bibliotheken van maatwerk</h3>
          <ul class="small">
            {b.bibliotheken.map((x) => (
              <li>
                <BibStatus o={x.oordeel} /> <b>{x.applicatie}</b>
                {x.door ? <span class="muted"> (aangeleverd door {x.door})</span> : null}
                {x.naOplevering ? <span class="muted"> · na de oplevering aangeleverd, niet beoordeeld</span> : null}: {x.oordeel.zin}
                {x.oordeel.kwetsbaar.length ? <span class="muted"> Kwetsbaar: {x.oordeel.kwetsbaar.slice(0, 5).map((v) => `${v.pakket} ${v.versie ?? ''} (${v.ids.slice(0, 2).join(', ')})`).join('; ')}.</span> : null}
                {x.oordeel.sterkCopyleft.length ? <span class="muted"> Licenties: {x.oordeel.sterkCopyleft.slice(0, 5).join('; ')}.</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {b.documenten.length ? (
        <div class="stack">
          <h3>Documenten ({b.documenten.length})</h3>
          <ul class="small">
            {b.documenten.map((d) => (
              <li>
                {d.onderwerpNaam}: <a href={`/audit/d/${props.dealId}/documenten/${d.id}`}>{d.bestandsnaam}</a>{' '}
                <span class="muted">
                  · {datum(new Date(d.op))}
                  {d.door ? ` · ${d.door}` : ''}
                  {d.naOplevering ? ' · na de oplevering aangeleverd, niet beoordeeld' : ''}
                </span>
              </li>
            ))}
          </ul>
          <p class="small muted">Qbicle controleert of een bestand echt is wat het lijkt, niet wat erin staat. Lees de documenten zelf na.</p>
        </div>
      ) : null}
      {b.verwijderd ? (
        <p class="small">
          <Status kind="warn">Let op</Status> Er is {b.verwijderd === 1 ? 'één keer' : `${b.verwijderd} keer`} bewijs uit de kluis gehaald. Wie en wanneer staat in het logboek van de deal.
        </p>
      ) : null}
    </section>
  );
}
