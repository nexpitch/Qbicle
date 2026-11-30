/** @jsxImportSource hono/jsx */
import type { BillingDetailsView, BillingOverview, Catalog } from '@qbicle/platform';
import { datum, euro, FormError, Layout, type NavOrg, type PageUser } from '../layout.tsx';
import { LANDEN } from '../landen.ts';

type Ctx = { user: PageUser; org: NavOrg };

/**
 * Land van vestiging en btw-nummer. Vragen we pas bij het afrekenen (abonnement of Audit),
 * niet bij het starten van een gratis proef. Bestaande accounts zonder land staan op Nederland.
 */
export function LandEnBtw(props: { land: string; btwNummer: string | null; btwPercentage: number }) {
  return (
    <div class="land-btw stack tight">
      <label>
        Land van vestiging
        <select name="land">
          {LANDEN.map(([code, naam]) => (
            <option value={code} selected={props.land === code}>
              {naam}
            </option>
          ))}
          {LANDEN.some(([c]) => c === props.land) ? null : (
            <option value={props.land} selected>
              {props.land}
            </option>
          )}
        </select>
      </label>
      <label>
        Btw-nummer <span class="hint">(optioneel)</span>
        <span class="hint alleen-nl">In Nederland betaal je altijd {props.btwPercentage}% btw. Vul je je btw-nummer in, dan komt het op je factuur.</span>
        <span class="hint alleen-eu">Gevestigd in een ander EU-land? Met een geldig btw-nummer verleggen we de btw en betaal je 0%. We controleren het nummer bij VIES van de EU.</span>
        <input type="text" name="btwNummer" maxlength={30} value={props.btwNummer ?? ''} placeholder="Bijvoorbeeld NL123456789B01" autocomplete="off" />
      </label>
    </div>
  );
}

/** Wat er straks betaald wordt, ook als de proef of periode al voorbij is. */
function bedrag(b: BillingOverview) {
  if (b.volgendeBetaling) return b.volgendeBetaling;
  const sub = b.abonnement;
  if (!sub) return null;
  const excl = sub.interval === 'jaar' ? sub.monthlyPriceCents * 12 : sub.monthlyPriceCents;
  return { datum: null, exclCents: excl, inclCents: excl + Math.round((excl * b.btw.percentage) / 100), pakket: sub.pakket, interval: sub.interval, extraDomeinen: 0, extraDomeinenExclCents: 0 };
}

/**
 * Afrekenen: de stap tussen proef en betaald abonnement. Hier bevestigt de klant land en
 * btw-nummer en ziet hij het bedrag met btw (of btw verlegd) voordat hij akkoord geeft.
 */
export function AfrekenenPage(props: Ctx & { b: BillingOverview; details: BillingDetailsView; catalog: Catalog; herberekend: boolean }) {
  const { b, org, details } = props;
  const sub = b.abonnement;
  const n = bedrag(b);
  const verlegd = b.btw.verlegd;
  const btwCents = n ? n.inclCents - n.exclCents : 0;
  const vanaf = b.toegang === 'proef' ? sub?.trialEndsAt : null;
  const periode = n?.interval === 'jaar' ? 'jaar' : 'maand';

  return (
    <Layout title="Afrekenen" user={props.user} org={org} active="account">
      <div class="intro">
        <span class="eyebrow">Afrekenen</span>
        <h1>Controleer en betaal</h1>
        <p class="lead">
          Waar je bedrijf gevestigd is bepaalt de btw. Je ziet hieronder precies wat je betaalt voordat je akkoord geeft.
          {vanaf ? ` Je proefdagen blijven staan: de betaalde periode begint op ${datum(vanaf)}.` : ''}
        </p>
      </div>

      {!b.magBeheren ? (
        <p class="melding">Alleen de eigenaar van het account kan afrekenen.</p>
      ) : !sub || !n ? (
        <p class="melding">
          Je hebt nog geen pakket. <a href={`/o/${org.id}/abonnement`}>Kies een pakket</a>.
        </p>
      ) : (
        <form class="card narrow stack afrekenen" data-api={`/api/v1/organisaties/${org.id}/abonnement/afrekenen`} data-next-veld="betaalpagina">
          {props.herberekend ? (
            <p class={`melding ${verlegd ? 'ok' : ''}`} role="status">
              <b>Btw opnieuw berekend.</b> {b.btw.uitleg} Controleer het bedrag en ga verder.
            </p>
          ) : null}
          <FormError />

          <h2>Je bedrijf</h2>
          <LandEnBtw land={details.land} btwNummer={details.btwNummer} btwPercentage={props.catalog.btwPercentage} />

          <h2>Wat je betaalt</h2>
          <dl class="dl afreken-overzicht">
            <dt>Pakket</dt>
            <dd>
              {n.pakket?.naam ?? sub.plan}, {n.interval === 'jaar' ? 'jaarlijks' : 'maandelijks'} betaald
            </dd>
            {n.datum ? (
              <>
                <dt>Ingang</dt>
                <dd>{datum(n.datum)}</dd>
              </>
            ) : null}
            <dt>Bedrag</dt>
            <dd>
              {euro(n.exclCents)} excl. btw per {periode}
              {n.extraDomeinen > 0 ? (
                <span class="small">
                  {' '}
                  (inclusief {n.extraDomeinen} extra {n.extraDomeinen === 1 ? 'domein' : 'domeinen'}: {euro(n.extraDomeinenExclCents)})
                </span>
              ) : null}
            </dd>
            <dt>Btw</dt>
            <dd>{verlegd ? <b>Btw verlegd, 0%</b> : `${b.btw.percentage}%: ${euro(btwCents)}`}</dd>
            <dt>Totaal</dt>
            <dd>
              <b>{euro(n.inclCents)}</b> per {periode}
            </dd>
          </dl>
          {details.land !== 'NL' && !props.herberekend ? <p class="small">{b.btw.uitleg}</p> : null}
          <p class="small">
            Wijzig je hierboven het land of je btw-nummer, dan rekenen we de btw eerst opnieuw uit. Je ziet het nieuwe bedrag dan voordat je betaalt.
          </p>

          <button class="btn wide" type="submit" data-bezig="Even geduld…">
            Akkoord, naar betalen
          </button>
          <p class="small">
            Je abonnement verlengt automatisch met een {periode}, met een opzegtermijn van{' '}
            {props.catalog.opzegtermijnMaanden === 1 ? '1 maand' : `${props.catalog.opzegtermijnMaanden} maanden`}. <a href={`/o/${org.id}/abonnement`}>Terug naar abonnement</a>
          </p>
        </form>
      )}
    </Layout>
  );
}
