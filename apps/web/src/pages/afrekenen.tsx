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

/** Eén termijn verder (zelfde rekenwijze als de server). */
function plusTermijn(d: Date, interval: 'maand' | 'jaar'): Date {
  const x = new Date(d);
  if (interval === 'jaar') x.setFullYear(x.getFullYear() + 1);
  else x.setMonth(x.getMonth() + 1);
  return x;
}

const DAG = 86_400_000;

/** Waarom er nu niets te betalen is (incasso doet het, of het is nog te vroeg). */
function NietsTeBetalen(props: { b: BillingOverview; orgId: string }) {
  const { b } = props;
  const sub = b.abonnement!;
  const n = b.volgendeBetaling;
  const zb = b.zelfBetalen;
  const bedrag = n ? `${euro(n.inclCents)}${b.btw.verlegd ? ' (btw verlegd)' : ' incl. btw'}` : 'het bedrag';
  if (zb.reden === 'opgezegd') {
    return (
      <p class="melding">
        Je abonnement is opgezegd{b.eindigtOp ? ` en loopt tot en met ${datum(new Date(b.eindigtOp.getTime() - DAG))}` : ''}. Er komt geen betaling meer.{' '}
        <a href={`/o/${props.orgId}/abonnement`}>Terug naar abonnement</a>
      </p>
    );
  }
  if (b.toegang === 'proef') {
    return (
      <div class="card narrow stack">
        <h2>Je hoeft nu niets te betalen</h2>
        <p>
          Je proef loopt tot en met {datum(new Date(sub.trialEndsAt!.getTime() - DAG))}. Op {datum(sub.trialEndsAt)} schrijven we {bedrag} automatisch af met de
          betaalmethode die je bij de start gaf{n ? `, voor ${n.interval === 'jaar' ? 'het eerste jaar' : 'de eerste maand'}` : ''}. Een paar dagen ervoor krijg je een mail.
        </p>
        <p class="small">
          Wil je niet verder? Zeg dan voor die datum op, dan betaal je niets. <a href={`/o/${props.orgId}/abonnement`}>Terug naar abonnement</a>
        </p>
      </div>
    );
  }
  const end = sub.currentPeriodEnd!;
  return (
    <div class="card narrow stack">
      <h2>Je hoeft nu niets te betalen</h2>
      <p>
        Je {sub.interval === 'jaar' ? 'jaar' : 'maand'} is betaald tot en met {datum(new Date(end.getTime() - DAG))}.{' '}
        {zb.reden === 'automatisch'
          ? `Op ${datum(end)} schrijven we ${bedrag} automatisch af voor de volgende ${n?.interval === 'maand' ? 'maand' : n?.interval === 'jaar' ? 'periode van een jaar' : 'periode'}. Je hoeft daar niets voor te doen.`
          : `Zelf betalen voor de volgende periode kan vanaf ${datum(zb.vanaf)}.`}
      </p>
      <p class="small">
        Wil je stoppen? Opzeggen kan tot en met {b.verlenging ? datum(b.verlenging.opzeggenUiterlijk) : 'een maand voor de verlenging'}; dan wordt er niet meer afgeschreven.{' '}
        <a href={`/o/${props.orgId}/abonnement`}>Terug naar abonnement</a>
      </p>
    </div>
  );
}

/**
 * Afrekenen: de stap tussen proef en betaald abonnement, of de betaling als de periode voorbij is.
 * Hier bevestigt de klant land en btw-nummer en ziet hij het bedrag met btw (of btw verlegd) en
 * welke periode hij betaalt, voordat hij akkoord geeft. Bedrag en periode komen van de server
 * (volgendeBetaling), dezelfde berekening als de betaling zelf. Is er nu niets te betalen (de
 * incasso doet het, of de betaalde periode loopt nog lang), dan zegt de pagina dat.
 */
export function AfrekenenPage(props: Ctx & { b: BillingOverview; details: BillingDetailsView; catalog: Catalog; herberekend: boolean }) {
  const { b, org, details } = props;
  const sub = b.abonnement;
  const n = b.volgendeBetaling;
  const verlegd = b.btw.verlegd;
  const btwCents = n ? n.inclCents - n.exclCents : 0;
  const vanaf = b.toegang === 'proef' ? sub?.trialEndsAt : null;
  const periode = n?.interval === 'jaar' ? 'jaar' : 'maand';
  // De periode die met deze betaling betaald wordt: vanaf de verlengdatum (of vandaag als die voorbij is).
  const periodeStart = n ? (n.datum.getTime() < Date.now() ? new Date() : n.datum) : null;
  const periodeEind = periodeStart && n ? new Date(plusTermijn(periodeStart, n.interval).getTime() - DAG) : null;
  const lopendTot = b.toegang === 'actief' && sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() > Date.now() ? new Date(sub.currentPeriodEnd.getTime() - DAG) : null;

  return (
    <Layout title="Afrekenen" user={props.user} org={org} active="account">
      <div class="intro">
        <span class="eyebrow">Afrekenen</span>
        <h1>Controleer en betaal</h1>
        {b.zelfBetalen.kan ? (
          <p class="lead">
            Waar je bedrijf gevestigd is bepaalt de btw. Je ziet hieronder precies wat je betaalt voordat je akkoord geeft.
            {vanaf ? ` Je proefdagen blijven staan: de betaalde periode begint op ${datum(vanaf)}.` : ''}
            {lopendTot ? ` Je huidige periode loopt nog tot en met ${datum(lopendTot)}. Dit is de betaling voor de periode daarna.` : ''}
          </p>
        ) : null}
      </div>

      {!b.magBeheren ? (
        <p class="melding">Alleen de eigenaar van het account kan afrekenen.</p>
      ) : sub && !b.zelfBetalen.kan && b.zelfBetalen.reden !== 'geen_pakket' ? (
        <NietsTeBetalen b={b} orgId={org.id} />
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
              {n.pakket?.naam ?? sub.plan}, {n.interval === 'jaar' ? 'per jaar vooruit' : 'per maand'} betaald
            </dd>
            {periodeStart && periodeEind ? (
              <>
                <dt>Periode</dt>
                <dd>
                  {datum(periodeStart)} tot en met {datum(periodeEind)}
                </dd>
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
