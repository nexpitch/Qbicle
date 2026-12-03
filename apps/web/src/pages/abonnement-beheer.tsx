/** @jsxImportSource hono/jsx */
import type { BillingInterval, BillingOverview, Catalog, HistoryRow, Invoice, Plan, PlanChangePreview } from '@qbicle/platform';
import { datum, euro, euroKort, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

type Ctx = { user: PageUser; org: NavOrg };

/** Navigatie tussen Account, Abonnement en Facturen. */
export function AccountNav(props: { orgId: string; active: 'account' | 'abonnement' | 'facturen' }) {
  const item = (key: typeof props.active, href: string, label: string) => (
    <a href={href} aria-current={props.active === key ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <nav class="subnav" aria-label="Account">
      {item('account', `/o/${props.orgId}/account`, 'Gegevens en gebruikers')}
      {item('abonnement', `/o/${props.orgId}/abonnement`, 'Abonnement en betalen')}
      {item('facturen', `/o/${props.orgId}/facturen`, 'Facturen')}
    </nav>
  );
}

const per = (iv: BillingInterval) => (iv === 'jaar' ? 'per jaar' : 'per maand');
const termijn = (iv: BillingInterval) => (iv === 'jaar' ? 'jaarlijks' : 'maandelijks');
/** Laatste dag van een periode die op `end` eindigt (exclusief). */
const totEnMet = (end: Date | string | null | undefined) => (end ? datum(new Date(new Date(end).getTime() - 86_400_000)) : '');
/** "maandbetaling" of "jaarbetaling", voor titels als "Overstappen naar maandbetaling". */
const betaling = (iv: BillingInterval) => (iv === 'jaar' ? 'jaarbetaling' : 'maandbetaling');

/** Wat er op de ingangsdatum verandert, als bijzin: "stap je over naar maandbetaling". */
function geplandeOverstap(vanNaam: string | null, vanIv: BillingInterval | null, naarNaam: string, naarIv: BillingInterval): string {
  if (vanNaam === naarNaam) return `stap je over naar ${betaling(naarIv)}`;
  return `stap je over naar ${naarNaam}${vanIv !== naarIv ? `, ${termijn(naarIv)} betaald` : ''}`;
}

export function StatusBadge(props: { b: BillingOverview }) {
  const { b } = props;
  if (b.toegang === 'proef') return <Status kind="ok">Proef, nog {b.dagenOver} dagen</Status>;
  if (b.toegang === 'actief') {
    return b.abonnement?.status === 'opgezegd' ? <Status kind="warn">Opgezegd</Status> : <Status kind="ok">Actief</Status>;
  }
  if (b.toegang === 'betaling_nodig') return <Status kind="crit">Betaling nodig</Status>;
  return <Status kind="unk">Geen abonnement</Status>;
}

/** Naar de afrekenstap: daar bevestig je land en btw-nummer en zie je het bedrag met btw. */
function PayButton(props: { orgId: string; label: string; secondary?: boolean }) {
  return (
    <a class={`btn${props.secondary ? ' secondary' : ''}`} href={`/o/${props.orgId}/abonnement/afrekenen`}>
      {props.label}
    </a>
  );
}

function Meter(props: { label: string; used: number; max: number; extraUitleg?: string }) {
  const pct = Math.min(100, Math.round((props.used / Math.max(1, props.max)) * 100));
  const over = props.used > props.max && !props.extraUitleg;
  return (
    <div class="meter">
      <div class="row between">
        <span>{props.label}</span>
        <span class={over ? 'st-text-crit' : 'small'}>
          {props.used} van {props.max}
        </span>
      </div>
      <div class="meter-bar" role="img" aria-label={`${props.used} van ${props.max} ${props.label.toLowerCase()}`}>
        <i class={`w${Math.round(pct / 5) * 5}${over ? ' over' : ''}`}></i>
      </div>
      {props.extraUitleg ? <span class="small">{props.extraUitleg}</span> : null}
    </div>
  );
}

function MijnPakket(props: Ctx & { b: BillingOverview; extraDomeinCenten: number }) {
  const { b, org } = props;
  const sub = b.abonnement;
  const pk = sub?.pakket;
  const bw = b.betaalwijze;
  return (
    <section class="card">
      <div class="row between">
        <div class="stack tight">
          <span class="eyebrow">Je pakket</span>
          <h2>{pk?.naam ?? 'Geen pakket'}</h2>
          <StatusBadge b={b} />
        </div>
        {sub ? (
          <div class="price">
            <b>{euroKort(sub.monthlyPriceCents)}</b>
            <span>per maand excl. btw, {termijn(sub.interval)} betaald</span>
          </div>
        ) : null}
      </div>

      {sub && b.toegang === 'proef' && sub.trialMandate ? (
        <p>
          <b>Geen kosten als je opzegt vóór {datum(sub.trialEndsAt)}.</b> Op die dag start je abonnement en schrijven we de eerste betaling automatisch af.
        </p>
      ) : sub && b.toegang === 'proef' ? (
        <p>Je proef loopt tot en met {datum(sub.trialEndsAt)}. Betaal je eerder, dan begint de betaalde periode pas daarna. Je verliest dus geen proefdagen.</p>
      ) : null}
      {sub && b.toegang === 'actief' && sub.status !== 'opgezegd' ? (
        <p>
          Betaald tot en met {totEnMet(sub.currentPeriodEnd)}.
          {b.verlenging ? (
            <>
              {' '}
              {b.verlenging.interval !== sub.interval
                ? `Vanaf ${datum(b.verlenging.datum)} loopt je contract per ${b.verlenging.interval === 'jaar' ? 'jaar' : 'maand'} door, tenzij je uiterlijk op`
                : `Je contract verlengt op ${datum(b.verlenging.datum)} met een ${b.verlenging.interval === 'jaar' ? 'jaar' : 'maand'}, tenzij je uiterlijk op`}{' '}
              {datum(b.verlenging.opzeggenUiterlijk)} opzegt (opzegtermijn {b.opzegtermijnMaanden === 1 ? '1 maand' : `${b.opzegtermijnMaanden} maanden`}).
            </>
          ) : null}
        </p>
      ) : null}
      {sub && b.toegang === 'actief' && sub.status === 'opgezegd' ? (
        <div class="melding warn stack tight">
          <span>
            Opgezegd, eindigt op {totEnMet(b.eindigtOp)}. Tot en met die dag houd je alles; daarna stoppen de wekelijkse controles en de meldingen.
            {b.volgendeBetaling
              ? ` Je zegde op binnen de opzegtermijn, daarom loopt het contract nog een ${b.volgendeBetaling.interval === 'jaar' ? 'jaar' : 'maand'} door en volgt op ${datum(b.volgendeBetaling.datum)} nog één laatste betaling.`
              : ' Er komt geen nieuwe betaling of incasso meer.'}
          </span>
          {b.magWijzigen ? (
            <form data-api={`/api/v1/organisaties/${org.id}/abonnement/heractiveren`}>
              <FormError />
              <button class="btn secondary small-btn" type="submit">
                Opzegging intrekken
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
      {b.toegang === 'betaling_nodig' ? (
        <p class="melding warn">Je proef of betaalde periode is voorbij. Betaal om je overzicht en de wekelijkse controle te houden.</p>
      ) : null}

      {b.gepland ? (
        <div class="melding ok stack tight" role="status">
          <span>
            <b>Overstap gepland.</b> Op {datum(b.gepland.per)} {geplandeOverstap(sub?.pakket?.naam ?? null, sub?.interval ?? null, b.gepland.pakket?.naam ?? 'onbekend', b.gepland.interval)}.
            Tot en met {totEnMet(b.gepland.per)} houd je wat je nu hebt{sub?.interval === 'jaar' ? ': je jaarabonnement loopt tot dan en is al betaald' : ''}.
          </span>
          {b.magWijzigen ? (
            <form data-api={`/api/v1/organisaties/${org.id}/abonnement/geplande-wijziging`} data-method="DELETE">
              <FormError />
              <button class="linkbtn" type="submit">
                Overstap terugdraaien
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {b.openBetaling ? (
        <p class="melding">
          Er staat een betaling open van {euro(b.openBetaling.amountInclCents)} ({b.openBetaling.description}).{' '}
          {b.openBetaling.checkoutUrl && b.magBeheren ? <a href={b.openBetaling.checkoutUrl}>Ga verder met betalen</a> : null}
        </p>
      ) : null}

      {b.volgendeBetaling ? (
        <dl class="dl">
          <dt>Volgende betaling</dt>
          <dd>
            {b.toegang === 'proef' ? (
              <>
                <b>{euro(b.volgendeBetaling.exclCents)}</b> excl. btw op {datum(b.volgendeBetaling.datum)}
              </>
            ) : (
              <>
                <b>{euro(b.volgendeBetaling.inclCents)}</b> {b.btw.verlegd ? 'btw verlegd (0%)' : 'incl. btw'} op {datum(b.volgendeBetaling.datum)}
              </>
            )}
            <span class="small">
              {' '}
              ({b.toegang === 'proef' ? '' : `${euro(b.volgendeBetaling.exclCents)} excl. btw, `}{b.volgendeBetaling.pakket?.naam ?? ''} {per(b.volgendeBetaling.interval)}
              {b.volgendeBetaling.extraDomeinen > 0
                ? `, inclusief ${b.volgendeBetaling.extraDomeinen} extra ${b.volgendeBetaling.extraDomeinen === 1 ? 'domein' : 'domeinen'}: ${euro(b.volgendeBetaling.extraDomeinenExclCents)}`
                : ''}
              )
            </span>
          </dd>
          {b.toegang === 'proef' ? null : (
            <>
              <dt>Btw</dt>
              <dd>
                {b.btw.verlegd ? <b>Btw verlegd, 0%</b> : `${b.btw.percentage}%`}
                <span class="small"> {b.btw.uitleg}</span>
              </dd>
            </>
          )}
          <dt>Hoe</dt>
          <dd>
            {bw.methode === 'factuur'
              ? `Je krijgt een factuur met ${bw.betaaltermijnDagen} dagen betaaltermijn.`
              : bw.mandaat
                ? 'Automatisch via incasso. Je hoeft niets te doen.'
                : b.toegang === 'proef'
                  ? 'Je betaalt zelf voor het einde van je proef (iDEAL, kaart of SEPA). Bij het afrekenen vul je je land van vestiging en eventueel btw-nummer in en zie je het bedrag met btw. Daarna gaat het automatisch.'
                  : 'Je betaalt zelf via een betaallink.'}
          </dd>
        </dl>
      ) : null}

      {pk ? (
        <div class="grid">
          <Meter label="Gebruikers" used={b.gebruik.gebruikers} max={pk.limieten.gebruikers} />
          <Meter
            label="Domeinen"
            used={b.gebruik.domeinen}
            max={pk.limieten.domeinen}
            extraUitleg={
              b.gebruik.domeinen > pk.limieten.domeinen
                ? `${b.gebruik.domeinen - pk.limieten.domeinen} extra ${b.gebruik.domeinen - pk.limieten.domeinen === 1 ? 'domein' : 'domeinen'} à ${euroKort(props.extraDomeinCenten)} per maand. Meer nodig? Voeg ze gewoon toe bij Assets › Domeinen.`
                : `Meer domeinen kan: ${euroKort(props.extraDomeinCenten)} per extra domein per maand.`
            }
          />
        </div>
      ) : null}

      {b.magBeheren && sub ? (
        <div class="row">
          {b.toegang !== 'actief' && b.zelfBetalen.kan ? <PayButton orgId={org.id} label={b.toegang === 'proef' ? 'Nu betalen' : 'Betalen'} /> : null}
          {/* Vooruitbetalen alleen in de laatste dagen voor de verlenging, en niet als de incasso het al doet. */}
          {b.toegang === 'actief' && b.zelfBetalen.kan && !bw.mandaat && b.volgendeBetaling && !b.openBetaling ? (
            <PayButton orgId={org.id} label="Volgende periode nu betalen" secondary />
          ) : null}
        </div>
      ) : null}
      {!b.magBeheren && b.magWijzigen ? <p class="small">Je beheert dit abonnement als IT-partner. Betalen en de betaalwijze regelt de eigenaar van de klant.</p> : null}
      {!b.magBeheren && !b.magWijzigen ? <p class="small">Alleen de eigenaar van het account kan betalen of het pakket wijzigen.</p> : null}
    </section>
  );
}

function PakketKiezen(props: Ctx & { b: BillingOverview; catalog: Catalog }) {
  const { b, org, catalog } = props;
  const sub = b.abonnement;
  return (
    <section class="card" id="wijzigen">
      <h2>Pakket wijzigen</h2>
      <p class="small">
        Kies een pakket en betaaltermijn. Je ziet eerst wat het kost en wanneer het ingaat, pas daarna bevestig je. Groter pakket: meteen, je betaalt alleen het verschil voor
        de resterende tijd. Kleiner pakket of andere termijn: gaat in na je betaalde periode. Bij een jaarabonnement kies je dat uiterlijk{' '}
        {b.opzegtermijnMaanden === 1 ? '1 maand' : `${b.opzegtermijnMaanden} maanden`} voor het einde, anders loopt het jaar nog één keer door.
      </p>
      <div class="plans">
        {catalog.plans.map((pl: Plan) => {
          const huidig = sub?.plan === pl.id && b.toegang !== 'geen_abonnement';
          return (
            <div class={`plan ${pl.product === 'corporate' ? 'corporate' : ''}${huidig ? ' huidig' : ''}`}>
              <span class="accent"></span>
              <div class="row between">
                <h3>{pl.naam}</h3>
                {huidig ? <span class="badge">Je huidige pakket</span> : pl.aanbevolen ? <span class="badge aanbevolen">Aanbevolen</span> : null}
              </div>
              <p class="small">{pl.kort}</p>
              <ul>
                {pl.functies.slice(0, 4).map((f) => (
                  <li>{f}</li>
                ))}
                <li>
                  {pl.extraDomeinen ? 'Tot ' : ''}
                  {pl.limieten.gebruikers} {pl.limieten.gebruikers === 1 ? 'gebruiker' : 'gebruikers'} en {pl.limieten.domeinen} {pl.limieten.domeinen === 1 ? 'domein' : 'domeinen'}
                </li>
              </ul>
              {b.magWijzigen ? (
                <div class="stack tight">
                  {(pl.alleenJaar ? (['jaar'] as BillingInterval[]) : (['jaar', 'maand'] as BillingInterval[])).map((iv) => {
                    const isNow = huidig && sub?.interval === iv;
                    return isNow ? (
                      <span class="keuze huidig">
                        {euroKort(pl.maandprijsCenten[iv])} p/m, {termijn(iv)} <span class="small">(nu)</span>
                      </span>
                    ) : (
                      <a class="keuze" href={`/o/${org.id}/abonnement/wijzigen?pakket=${pl.id}&interval=${iv}`}>
                        {euroKort(pl.maandprijsCenten[iv])} p/m, {termijn(iv)}
                        {pl.alleenJaar ? <span class="small"> (alleen als jaarabonnement)</span> : iv === 'jaar' ? <span class="korting"> 2 maanden voordeliger</span> : null}
                        <span aria-hidden="true">→</span>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <p class="small">
                  {pl.alleenJaar
                    ? `${euroKort(pl.maandprijsCenten.jaar)} p/m, alleen als jaarabonnement (${euroKort(pl.maandprijsCenten.jaar * 12)} per jaar)`
                    : `${euroKort(pl.maandprijsCenten.jaar)} p/m bij jaarbetaling, ${euroKort(pl.maandprijsCenten.maand)} bij maandbetaling`}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p class="small">Alle prijzen exclusief btw.</p>
    </section>
  );
}

function Betaalwijze(props: Ctx & { b: BillingOverview }) {
  const { b, org } = props;
  const bw = b.betaalwijze;
  return (
    <section class="card" id="betaalwijze">
      <h2>Betaalwijze</h2>
      {bw.methode === 'factuur' ? (
        <>
          <p>
            <b>Op factuur.</b> Je krijgt per periode een factuur op het e-mailadres voor facturen en betaalt binnen {bw.betaaltermijnDagen} dagen. Dit is op afspraak met Qbicle
            ingesteld.
          </p>
          <p class="small">
            Wil je toch automatische incasso? Mail ons, dan zetten we het om. <a href={`/o/${org.id}/account#bedrijf`}>Factuurgegevens controleren</a>
          </p>
        </>
      ) : (
        <>
          <p>
            <b>Automatische incasso.</b> Je betaalt één keer zelf (iDEAL, kaart of SEPA). Daarmee geef je toestemming voor automatische incasso van de volgende betalingen. Datum en
            bedrag van de volgende incasso zie je hierboven altijd vooraf, en je kunt een incasso binnen 8 weken terugboeken bij je bank.
          </p>
          {bw.mandaat ? (
            <div class="mandaat row between">
              <div>
                <b>{bw.mandaat.method === 'creditcard' ? 'Creditcard' : 'SEPA-machtiging'}</b>
                <span class="small">
                  {' '}
                  {bw.mandaat.accountHolder ?? ''} {bw.mandaat.accountLast4 ? `· rekening eindigt op ${bw.mandaat.accountLast4}` : ''} · sinds {datum(bw.mandaat.createdAt)}
                </span>
              </div>
              {b.magBeheren ? (
                <form
                  data-api={`/api/v1/organisaties/${org.id}/machtiging`}
                  data-method="DELETE"
                  data-bevestig="Machtiging intrekken? Je volgende betaling doe je dan zelf via een betaallink. Je abonnement loopt gewoon door."
                >
                  <FormError />
                  <button class="linkbtn" type="submit">
                    Machtiging intrekken
                  </button>
                </form>
              ) : null}
            </div>
          ) : (
            <p class="melding">Er is nog geen machtiging. Die ontstaat bij je eerste betaling.</p>
          )}
          {bw.teruggezetNaarIncassoOp ? (
            <p class="melding">
              Je betaalde op factuur. Sinds je pakket- of termijnwissel ({datum(bw.teruggezetNaarIncassoOp)}) betaal je met automatische incasso, omdat factuur alleen kan bij{' '}
              {bw.factuurPakket} met een jaarcontract.
            </p>
          ) : null}
          {!bw.factuurMogelijk ? (
            <p class="small">
              Betalen op factuur kan bij een jaarcontract van {bw.factuurPakket}. Werkt je organisatie met inkoopordernummers of heb je andere afspraken nodig? Neem contact met
              ons op, dan kijken we samen naar maatwerk.
            </p>
          ) : b.magBeheren ? (
            bw.factuurAangevraagdOp ? (
              <p class="melding ok">Je aanvraag om op factuur te betalen is binnen ({datum(bw.factuurAangevraagdOp)}). We nemen binnen twee werkdagen contact op.</p>
            ) : (
              <details class="uitklap">
                <summary>Liever op factuur betalen?</summary>
                <form class="stack" data-api={`/api/v1/organisaties/${org.id}/betaalwijze/factuur-aanvragen`}>
                  <FormError />
                  <p class="small">
                    Met een jaarcontract van {bw.factuurPakket} kun je ook op factuur betalen, bijvoorbeeld als je organisatie met inkoopordernummers werkt. Je betaalt dan jaarlijks
                    vooraf op factuur. Andere afspraken nodig? Neem contact met ons op voor maatwerk.
                  </p>
                  <label>
                    Waarom wil je op factuur betalen?
                    <textarea name="toelichting" required minlength={5} maxlength={600} placeholder="Bijvoorbeeld: wij werken met inkoopordernummers"></textarea>
                  </label>
                  <button class="btn secondary" type="submit">
                    Aanvragen
                  </button>
                </form>
              </details>
            )
          ) : null}
        </>
      )}
    </section>
  );
}

function LaatsteFacturen(props: Ctx & { invoices: Invoice[] }) {
  const { org, invoices } = props;
  return (
    <section class="card">
      <div class="row between">
        <h2>Laatste facturen</h2>
        <a href={`/o/${org.id}/facturen`}>Alle facturen en betalingen</a>
      </div>
      {invoices.length === 0 ? (
        <p class="small">Nog geen facturen. Je eerste factuur komt na je eerste betaling.</p>
      ) : (
        <div class="table-wrap">
          <table class="table">
            <tbody>
              {invoices.slice(0, 3).map((i) => (
                <tr>
                  <td>
                    <a href={`/o/${org.id}/facturen/${i.id}`}>{i.number}</a>
                  </td>
                  <td>{datum(i.issuedAt)}</td>
                  <td>{i.lines[0]?.omschrijving}</td>
                  <td class="num">{euro(i.amountInclCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AbonnementPage(props: Ctx & { b: BillingOverview; catalog: Catalog; invoices: Invoice[]; actieNodig?: HistoryRow[] }) {
  const { b, org } = props;
  const sub = b.abonnement;
  return (
    <Layout title="Abonnement" user={props.user} org={org} active="account">
      <div class="intro">
        <h1>Abonnement en betalen</h1>
        <p class="lead">Je pakket, wat je volgende betaling is en hoe je betaalt. Prijzen zijn exclusief btw.</p>
      </div>
      <AccountNav orgId={org.id} active="abonnement" />
      {props.actieNodig?.length ? (
        <p class="melding warn" role="alert">
          Een betaling van {euro(props.actieNodig[0]!.payment.amountInclCents)} is niet gelukt. <a href={`/o/${org.id}/facturen`}>Bekijk en betaal opnieuw</a>
        </p>
      ) : null}
      <MijnPakket {...props} extraDomeinCenten={props.catalog.extraDomeinCenten} />
      <PakketKiezen {...props} />
      {b.magBeheren || b.betaalwijze.mandaat ? <Betaalwijze {...props} /> : null}
      <LaatsteFacturen org={org} user={props.user} invoices={props.invoices} />
      {b.magWijzigen && sub && sub.status !== 'opgezegd' && b.toegang !== 'geen_abonnement' ? (
        <p class="small">
          Wil je stoppen? <a href={`/o/${org.id}/abonnement/opzeggen`}>Abonnement opzeggen</a>
        </p>
      ) : null}
    </Layout>
  );
}

// Bevestigen van een wissel -----------------------------------------------------------------

/** Gaat de wissel pas in na de betaalde periode (kleiner pakket of andere betaaltermijn)? */
const naBetaaldePeriode = (w: PlanChangePreview) => w.soort === 'downgrade' || w.soort === 'termijn';

const maanden = (n: number) => (n === 1 ? '1 maand' : `${n} maanden`);

function Uitleg(props: { w: PlanChangePreview; proefTot: Date | null }) {
  const { w } = props;
  const opzeg = maanden(w.opzegtermijnMaanden);
  const naam = w.naar.plan.naam;
  const nb = w.volgendeBetaling;
  const bedrag = (
    <>
      {euro(nb.exclCents)} excl. btw {per(nb.interval)} ({w.btwPercentage === 0 ? 'btw verlegd, 0% btw' : `${euro(nb.inclCents)} incl. btw`})
    </>
  );
  const volgende = (
    <li>
      Daarna betaal je {bedrag}
      {nb.datum ? <>, voor het eerst op {datum(nb.datum)}</> : null}.
    </li>
  );
  switch (w.soort) {
    case 'gelijk':
      return (
        <ul class="uitleg">
          <li>Dit is al je pakket. Staat er een wijziging of opzegging gepland, dan vervalt die en blijft alles zoals het nu is.</li>
        </ul>
      );
    case 'nieuw':
      return (
        <ul class="uitleg">
          <li>Je kiest {naam}, {termijn(w.naar.interval)} betaald.</li>
          {volgende}
        </ul>
      );
    case 'direct':
      return (
        <ul class="uitleg">
          <li>{naam} geldt meteen. Je betaalt nu niets extra.</li>
          {props.proefTot ? <li>Je proef loopt gewoon door tot en met {datum(props.proefTot)}.</li> : null}
          {volgende}
        </ul>
      );
    case 'upgrade':
      return (
        <ul class="uitleg">
          <li>Je krijgt meteen alles uit {naam}.</li>
          {w.bijbetalingExclCents > 0 ? (
            <li>
              Voor de resterende {w.restDagen} dagen van je betaalde periode betaal je nu alleen het verschil: <b>{euro(w.bijbetalingExclCents)}</b> excl. btw (
              {w.btwPercentage === 0 ? 'btw verlegd, 0% btw' : `${euro(w.bijbetalingInclCents)} incl. btw`}). Het nieuwe pakket gaat in zodra die betaling binnen is.
            </li>
          ) : (
            <li>Je betaalt nu niets extra.</li>
          )}
          {w.van && w.naar.interval !== w.van.interval ? (
            <li>
              {w.van.interval === 'jaar' ? 'Maandelijks betalen kan pas na afloop van je jaarabonnement' : 'Jaarlijks betalen begint na je lopende maand'}: vanaf{' '}
              {datum(w.termijnPer ?? nb.datum)}. Tot die tijd blijf je {termijn(w.van.interval)} betalen.
              {w.tussendoor
                ? ` Je kiest dit later dan ${opzeg} voor het einde, daarom verlengt je jaarabonnement op ${datum(w.tussendoor.datum)} nog één keer (${euro(w.tussendoor.exclCents)} excl. btw voor dat jaar).`
                : ''}
            </li>
          ) : null}
          {volgende}
        </ul>
      );
    case 'downgrade':
    case 'termijn': {
      const van = w.van!;
      return (
        <ul class="uitleg">
          {w.tussendoor ? (
            <>
              <li>
                Tot en met {totEnMet(w.tussendoor.datum)} verandert er niets: je houdt {van.plan?.naam ?? 'je huidige pakket'}, {termijn(van.interval)} betaald.
              </li>
              <li>
                Op {datum(w.tussendoor.datum)} verlengt je jaarabonnement nog één keer, tot en met {totEnMet(w.ingangsdatum)}. Daarvoor betaal je dan{' '}
                {euro(w.tussendoor.exclCents)} excl. btw ({w.btwPercentage === 0 ? 'btw verlegd, 0% btw' : `${euro(w.tussendoor.inclCents)} incl. btw`}). Dat is dezelfde regel als bij
                opzeggen: de opzegtermijn is {opzeg}.
              </li>
            </>
          ) : (
            <li>
              Tot en met {totEnMet(w.ingangsdatum)} verandert er niets: je houdt {van.plan?.naam ?? 'je huidige pakket'}, {termijn(van.interval)} betaald. Je krijgt niets terug en
              betaalt niets extra.
            </li>
          )}
          <li>
            Vanaf {datum(w.ingangsdatum)} betaal je {bedrag}{nb.interval === 'jaar' ? ', elk jaar vooraf' : ''}.
          </li>
          {van.interval === 'jaar' && w.naar.interval === 'maand' ? (
            <li>Daarna loopt je abonnement per maand. Opzeggen kan dan elke maand, met een opzegtermijn van {opzeg}.</li>
          ) : null}
          {van.interval === 'maand' && w.naar.interval === 'jaar' ? (
            <li>Daarna loopt je abonnement per jaar en verlengt het elk jaar automatisch, tenzij je uiterlijk {opzeg} voor het einde opzegt.</li>
          ) : null}
          <li>Bedenk je je? Tot {datum(w.ingangsdatum)} kun je de overstap op je abonnementspagina terugdraaien.</li>
        </ul>
      );
    }
  }
}

function titelVoor(w: PlanChangePreview): string {
  const naam = w.naar.plan.naam;
  if (w.soort === 'upgrade') return `Upgraden naar ${naam}`;
  if (w.soort === 'termijn') return `Overstappen naar ${betaling(w.naar.interval)} per ${datum(w.ingangsdatum)}`;
  if (w.soort === 'downgrade') return `Overstappen naar ${naam} per ${datum(w.ingangsdatum)}`;
  return `${naam} kiezen`;
}

/** Eén zin onder de titel: waarom de overstap pas later ingaat. */
function waaromLater(w: PlanChangePreview): string {
  const tot = totEnMet(w.ingangsdatum);
  if (w.tussendoor) {
    return `Je kiest dit later dan ${maanden(w.opzegtermijnMaanden)} voor het einde van je jaarabonnement, daarom verlengt het op ${datum(w.tussendoor.datum)} nog één keer en stap je pas op ${datum(w.ingangsdatum)} over.`;
  }
  return w.van?.interval === 'jaar'
    ? `Je jaarabonnement loopt tot en met ${tot} en daarvoor heb je al betaald, daarom kun je pas daarna overstappen.`
    : `Je huidige maand loopt tot en met ${tot} en is al betaald, daarom gaat de overstap pas daarna in.`;
}

export function WijzigenPage(props: Ctx & { w: PlanChangePreview; magBeheren: boolean; proefTot: Date | null; alleenJaarGevraagd?: boolean }) {
  const { w, org } = props;
  const later = naBetaaldePeriode(w);
  const titel = titelVoor(w);
  const knop =
    w.soort === 'upgrade' && w.bijbetalingExclCents > 0
      ? `Bevestigen en ${euro(w.bijbetalingInclCents)} betalen`
      : later
        ? `Plan overstap in op ${datum(w.ingangsdatum)}`
        : 'Bevestigen';
  const straksLabel = later ? `Vanaf ${datum(w.ingangsdatum)}` : w.soort === 'upgrade' && w.bijbetalingExclCents > 0 ? 'Na je bijbetaling' : 'Vanaf vandaag';
  return (
    <Layout title={titel} user={props.user} org={org} active="account">
      <a href={`/o/${org.id}/abonnement#wijzigen`}>← Terug naar abonnement</a>
      <section class="card narrow-wide">
        <span class="eyebrow">{later ? 'Overstap inplannen' : 'Controleer je wijziging'}</span>
        <h1>{titel}</h1>
        {later ? <p class="lead">{waaromLater(w)}</p> : null}
        {props.alleenJaarGevraagd ? (
          <p class="melding">{w.naar.plan.naam} is er alleen als jaarabonnement, daarom zie je hieronder de jaarprijs.</p>
        ) : null}
        {w.van ? (
          <div class="vannaar">
            <div>
              <span class="small">{later ? `Nu, tot en met ${totEnMet(w.ingangsdatum)}` : 'Nu'}</span>
              <b>{w.van.plan?.naam ?? '–'}</b>
              <span class="small">
                {euroKort(w.van.maandprijsCenten)} p/m, {termijn(w.van.interval)} betaald
              </span>
            </div>
            <span aria-hidden="true" class="pijl">
              →
            </span>
            <div>
              <span class="small">{straksLabel}</span>
              <b>{w.naar.plan.naam}</b>
              <span class="small">
                {w.soort === 'upgrade' && w.naar.interval !== w.van.interval && w.termijnPer
                  ? `${euroKort(w.naar.plan.maandprijsCenten[w.van.interval])} p/m, ${termijn(w.van.interval)} betaald; vanaf ${datum(w.termijnPer)} ${euroKort(w.naar.maandprijsCenten)} p/m, ${termijn(w.naar.interval)}`
                  : `${euroKort(w.naar.maandprijsCenten)} p/m, ${termijn(w.naar.interval)} betaald`}
              </span>
            </div>
          </div>
        ) : null}
        <Uitleg w={w} proefTot={props.proefTot} />
        {w.waarschuwingen.map((t) => (
          <p class="melding warn">{t}</p>
        ))}
        {props.magBeheren ? (
          <form
            class="row"
            data-api={`/api/v1/organisaties/${org.id}/abonnement`}
            data-method="PUT"
            data-next-veld="betaalpagina"
            data-next={`/o/${org.id}/abonnement`}
          >
            <FormError />
            <input type="hidden" name="pakket" value={w.naar.plan.id} />
            <input type="hidden" name="interval" value={w.naar.interval} />
            <button class="btn" type="submit">
              {knop}
            </button>
            <a class="btn secondary" href={`/o/${org.id}/abonnement`}>
              {later ? 'Niet overstappen' : 'Annuleren'}
            </a>
          </form>
        ) : (
          <p class="melding">Alleen de eigenaar van het account kan het pakket wijzigen.</p>
        )}
      </section>
    </Layout>
  );
}

// Opzeggen ------------------------------------------------------------------------------------

const REDENEN: [string, string][] = [
  ['te_duur', 'Het is te duur'],
  ['niet_gebruikt', 'We gebruiken het te weinig'],
  ['mist_functie', 'Er mist iets wat we nodig hebben'],
  ['ander_product', 'We stappen over naar iets anders'],
  ['tijdelijk', 'Tijdelijk niet nodig'],
  ['anders', 'Anders'],
];

export function OpzeggenPage(props: Ctx & { b: BillingOverview; catalog: Catalog }) {
  const { b, org } = props;
  const sub = b.abonnement;
  const proef = b.toegang === 'proef';
  const kleiner = props.catalog.plans.filter((x) => sub && x.id !== sub.plan && x.maandprijsCenten.jaar < (sub.pakket?.maandprijsCenten.jaar ?? 0));
  return (
    <Layout title="Abonnement opzeggen" user={props.user} org={org} active="account">
      <a href={`/o/${org.id}/abonnement`}>← Terug naar abonnement</a>
      <section class="card narrow-wide">
        <h1>Abonnement opzeggen</h1>
        {!sub || !b.magWijzigen || sub.status === 'opgezegd' ? (
          <p class="melding">
            {!b.magWijzigen
              ? 'Alleen de eigenaar kan het abonnement opzeggen.'
              : sub?.status === 'opgezegd'
                ? `Je abonnement is al opgezegd en eindigt op ${totEnMet(b.eindigtOp)}.`
                : 'Er is geen lopend abonnement om op te zeggen.'}
          </p>
        ) : (
          <>
            <h3>Wat er gebeurt</h3>
            <ul class="uitleg">
              {proef ? (
                <>
                  <li>Je proef stopt direct. Je betaalt niets{sub?.trialMandate ? ' en er komt geen incasso' : ''}.</li>
                  <li>Je houdt een gratis basisaccount voor één domein, met een controle elke maand. Je overzicht en acties blijven staan.</li>
                </>
              ) : b.opzeggen?.nogEenBetaling ? (
                <>
                  <li>
                    Er geldt een opzegtermijn van {b.opzegtermijnMaanden === 1 ? '1 maand' : `${b.opzegtermijnMaanden} maanden`}. Je zegt op na{' '}
                    {datum(b.verlenging!.opzeggenUiterlijk)}, daarom verlengt je contract op {datum(sub.currentPeriodEnd)} nog één keer met een{' '}
                    {sub.interval === 'jaar' ? 'jaar' : 'maand'}.
                  </li>
                  <li>
                    Je abonnement eindigt op {totEnMet(b.opzeggen.eindigtOp)}.
                    {b.volgendeBetaling ? ` Voor die laatste periode betaal je nog ${euro(b.volgendeBetaling.inclCents)} incl. btw` : ' Voor die laatste periode volgt nog één betaling'}
                    {b.betaalwijze.mandaat ? ', via de automatische incasso.' : '.'} Daarna komt er geen betaling of incasso meer.
                  </li>
                  <li>Daarna stoppen de wekelijkse controles en meldingen over nieuwe lekken.</li>
                  <li>Tot die datum kun je de opzegging met één klik intrekken.</li>
                </>
              ) : (
                <>
                  <li>
                    Je zegt op tijd op. Je houdt alles tot en met {totEnMet(b.opzeggen?.eindigtOp ?? sub.currentPeriodEnd)}. Daarvoor heb je al betaald; er komt geen
                    nieuwe betaling of incasso meer.
                  </li>
                  <li>Daarna stoppen de wekelijkse controles en meldingen over nieuwe lekken.</li>
                  <li>Tot die datum kun je de opzegging met één klik intrekken.</li>
                </>
              )}
              <li>Je facturen blijven beschikbaar onder Facturen.</li>
            </ul>
            {kleiner.length && !proef ? (
              <p class="melding">
                Liever goedkoper?{' '}
                {kleiner.map((k) => (
                  <a href={`/o/${org.id}/abonnement/wijzigen?pakket=${k.id}&interval=${k.alleenJaar ? 'jaar' : sub.interval}`}>
                    Stap over naar {k.naam} ({euroKort(k.maandprijsCenten[k.alleenJaar ? 'jaar' : sub.interval])} p/m{k.alleenJaar ? ', jaarabonnement' : ''})
                  </a>
                ))}
              </p>
            ) : null}
            <form
              class="stack"
              data-api={`/api/v1/organisaties/${org.id}/abonnement/opzeggen`}
              data-next={`/o/${org.id}/abonnement`}
              data-bevestig={proef ? 'Je proef stopt direct. Doorgaan?' : 'Weet je het zeker?'}
            >
              <FormError />
              <fieldset class="redenen">
                <legend>Waarom stop je? Dit helpt ons Qbicle beter te maken.</legend>
                {REDENEN.map(([v, l]) => (
                  <label class="radio">
                    <input type="radio" name="reden" value={v} /> {l}
                  </label>
                ))}
              </fieldset>
              <label>
                Toelichting <span class="hint">Optioneel</span>
                <textarea name="toelichting" maxlength={1000}></textarea>
              </label>
              <div class="row">
                <button class="btn danger" type="submit">
                  {proef ? 'Proef stoppen' : `Opzeggen per ${totEnMet(b.opzeggen?.eindigtOp ?? sub.currentPeriodEnd)}`}
                </button>
                <a class="btn secondary" href={`/o/${org.id}/abonnement`}>
                  Toch niet
                </a>
              </div>
            </form>
          </>
        )}
      </section>
    </Layout>
  );
}
