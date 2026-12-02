/** @jsxImportSource hono/jsx */
import type { Payment, ProefKeuze } from '@qbicle/platform';
import { datum, euro, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

type Ctx = { user: PageUser; org: NavOrg };

/**
 * Start je proef (Erik, 1-12-2026): na het aanmelden kiest de klant een betaalmethode. Er wordt
 * nu niets afgeschreven (alleen €0,01 om de rekening te bevestigen); de eerste betaling volgt na
 * de proef. Eén getal (de datum), één zin, één knop.
 */
export function ProefStartenPage(props: Ctx & { k: ProefKeuze; magBeheren: boolean; testmodus: boolean }) {
  const { k, org } = props;
  const per = k.interval === 'jaar' ? 'per jaar' : 'per maand';
  return (
    <Layout title="Start je proef" user={props.user} org={org} active="account">
      <div class="intro">
        <span class="eyebrow">
          {k.pakket.naam} · {k.proefDagen} dagen gratis
        </span>
        <h1>Geen kosten als je opzegt vóór {datum(k.proefTot)}</h1>
        <p class="lead">
          Kies hoe je straks wilt betalen. Je proef start meteen en je kunt alles van {k.pakket.naam} gebruiken. Opzeggen kan met één klik bij Abonnement.
        </p>
      </div>
      <section class="card narrow stack-sm">
        <dl class="dl afreken-overzicht">
          <dt>Vandaag</dt>
          <dd>{k.heeftMachtiging ? '€0' : `${euro(k.bevestigingCents)} om je rekening te bevestigen`}</dd>
          <dt>Proef tot</dt>
          <dd>{datum(k.proefTot)}</dd>
          <dt>Daarna</dt>
          <dd>
            {euro(k.eersteBetaling.exclCents)} excl. btw {per} ({euro(k.eersteBetaling.inclCents)} incl. btw), automatisch
          </dd>
        </dl>
        {props.magBeheren ? (
          <form class="stack-sm" data-api={`/api/v1/organisaties/${org.id}/proef`} data-next-veld="betaalpagina" data-next={`/o/${org.id}/welkom`}>
            <FormError />
            <input type="hidden" name="pakket" value={k.pakket.id} />
            <input type="hidden" name="interval" value={k.interval} />
            <button class="btn wide" type="submit" data-bezig="Even geduld…">
              {k.heeftMachtiging ? 'Start mijn proef' : 'Kies je betaalmethode'}
            </button>
            {k.heeftMachtiging ? null : <p class="small center">iDEAL (machtiging voor automatische incasso) of creditcard.</p>}
          </form>
        ) : (
          <p class="melding">Alleen de eigenaar van het account kan de proef starten.</p>
        )}
        <p class="small">
          Drie dagen voor het einde krijg je een mail met de datum en het bedrag. Daarna loopt je abonnement {per} door, met
          een opzegtermijn van een maand.{k.pakket.alleenJaar ? ` ${k.pakket.naam} kan alleen als jaarabonnement: na de proef zit je 1 jaar vast.` : ''} <a href={`/o/${org.id}/abonnement`}>Ander pakket kiezen</a>
        </p>
        {props.testmodus ? <p class="small muted">Testmodus: er gaat geen echt geld over.</p> : null}
      </section>
      <p class="small center">
        Nog niet? Dan houd je een gratis basisaccount voor één domein. <a href={`/o/${org.id}/overzicht`}>Verder zonder proef</a>
      </p>
    </Layout>
  );
}

/** Na de bevestigingsbetaling: de proef loopt. */
export function ProefBevestigdPage(props: Ctx & { pay: Payment; proefTot: Date | null; pakket: string | null }) {
  const { pay, org } = props;
  if (pay.status === 'betaald') {
    return (
      <Layout title="Je proef loopt" user={props.user} org={org}>
        <section class="card narrow stack-sm">
          <Status kind="ok">Betaalmethode bevestigd</Status>
          <h1>{props.proefTot ? `Je proef loopt tot ${datum(props.proefTot)}` : 'Je betaalmethode is bevestigd'}</h1>
          <p>
            {props.pakket ? `Je kunt nu alles van ${props.pakket} gebruiken. ` : ''}Tot die datum betaal je niets. Drie dagen ervoor krijg je een mail.
          </p>
          <a class="btn" href={`/o/${org.id}/welkom`}>
            Aan de slag
          </a>
        </section>
      </Layout>
    );
  }
  if (pay.status === 'open') {
    return (
      <Layout title="Even wachten" user={props.user} org={org}>
        <section class="card narrow stack-sm">
          <Status kind="warn">Wacht op bevestiging</Status>
          <h1>We wachten op je bank</h1>
          <p>Dit duurt meestal een paar seconden. Ververs de pagina zo.</p>
          {pay.checkoutUrl ? (
            <a class="btn secondary" href={pay.checkoutUrl}>
              Terug naar de betaalpagina
            </a>
          ) : null}
        </section>
      </Layout>
    );
  }
  return (
    <Layout title="Niet gelukt" user={props.user} org={org}>
      <section class="card narrow stack-sm">
        <Status kind="crit">Niet bevestigd</Status>
        <h1>Je betaalmethode is nog niet bevestigd</h1>
        <p>Er is niets afgeschreven. Je proef start zodra je een betaalmethode kiest.</p>
        <a class="btn" href={`/o/${org.id}/proef`}>
          Opnieuw proberen
        </a>
      </section>
    </Layout>
  );
}
