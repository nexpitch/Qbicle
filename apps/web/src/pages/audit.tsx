/** @jsxImportSource hono/jsx */
import type { AuditPackage, Deal, DealDeelnemer, DealRapport, DealToegang, DealVoortgang, Kleur } from '@qbicle/platform';
import type { Child } from 'hono/jsx';
import { LANDEN } from '../landen.ts';
import { datum, euroKort, FormError, Status, type PageUser } from '../layout.tsx';
import { STATIC_VERSION } from '../static-version.ts';

const DD_STAND_KIND: Record<string, 'ok' | 'warn' | 'crit' | 'unk' | 'info'> = {
  gecontroleerd: 'ok',
  deels: 'info',
  'niet gecontroleerd': 'unk',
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
                    {d.pakketNaam.replace(/^Qbicle Audit /, '')} · {d.rol === 'eigenaar' ? 'eigenaar' : 'meelezer'} · gestart {datum(d.aangemaaktOp)}
                    {d.verwijderenNa ? ` · wordt verwijderd op ${datum(d.verwijderenNa)}` : ''}
                  </span>
                </span>
                {d.ndaGeaccepteerd ? <Status kind={STATUS_TEKST[d.status][0]}>{STATUS_TEKST[d.status][1]}</Status> : <Status kind="warn">Geheimhouding nodig</Status>}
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

function DealKop(props: { deal: Deal; toegang: DealToegang; actief: 'rapport' | 'deelnemers' }) {
  const { deal } = props;
  return (
    <div class="intro">
      <span class="eyebrow">
        Deal {deal.codenaam} · {deal.pakketNaam.replace(/^Qbicle Audit /, '')}
      </span>
      <h1>{deal.doelNaam}</h1>
      <p class="small muted">{deal.domeinen.join(', ')}</p>
      <nav class="subnav" aria-label="Deal">
        <a href={`/audit/d/${deal.id}`} aria-current={props.actief === 'rapport' ? 'page' : undefined}>
          Rapport
        </a>
        <a href={`/audit/d/${deal.id}/deelnemers`} aria-current={props.actief === 'deelnemers' ? 'page' : undefined}>
          Deelnemers
        </a>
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
