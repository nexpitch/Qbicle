/** @jsxImportSource hono/jsx */
import type { ContactConfig } from '@qbicle/platform';
import { FormError, Layout, type PageUser } from '../layout.tsx';

/**
 * Offerte op maat voor groepen en holdings (Erik, 2-12-2026).
 * Ontwerpregels: één zin, één knop; de belknop is een tel:-link, zodat hij op een telefoon direct belt.
 * Naam en nummer komen uit config/contact.json, nergens anders.
 */

/** De belregel: "Bel <naam>, <functie>: <nummer>", met alles uit config/contact.json. */
export function BelLink(props: { contact: ContactConfig; class?: string }) {
  const c = props.contact.clientServiceDirector;
  return (
    <a class={props.class ?? 'bel-link'} href={`tel:${c.tel}`} aria-label={`Bel ${c.naam}, onze ${c.functie}, op ${c.telefoon}`}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
      </svg>
      <span>
        Bel {c.naam}, {c.functie}: <b>{c.telefoon}</b>
      </span>
    </a>
  );
}

/** Kaart naast de pakketten: één zin, één knop, en het nummer om meteen te bellen. */
export function GroepKaart(props: { contact: ContactConfig; pakket?: string }) {
  return (
    <div class="card groep-kaart stack-sm">
      <h3>Een groep of holding?</h3>
      <p class="small">Voor meer dan 10 domeinen of meerdere werkmaatschappijen maken we graag een voorstel op maat.</p>
      <a class="btn secondary" href={`/offerte${props.pakket ? `?pakket=${encodeURIComponent(props.pakket)}` : ''}`}>
        Vraag een voorstel aan
      </a>
      <BelLink contact={props.contact} />
    </div>
  );
}

export function OffertePage(props: { contact: ContactConfig; user?: PageUser | undefined; bron: string; geopend: number }) {
  const c = props.contact.clientServiceDirector;
  return (
    <Layout title="Voorstel op maat" active="aanmelden" user={props.user}>
      <div class="intro">
        <span class="eyebrow">Groepen en holdings</span>
        <h1>Een voorstel op maat voor je hele groep</h1>
        <p class="lead">Vertel kort hoe groot jullie zijn, dan maken we een voorstel of plannen we eerst een gesprek.</p>
      </div>
      <div class="offerte-grid">
        <form class="card stack-sm" data-api="/api/v1/offerte-aanvraag" data-next="/offerte/verstuurd" method="post" action="/offerte" aria-labelledby="of-kop">
          <h2 id="of-kop">Je aanvraag</h2>
          <FormError />
          <label>
            Je naam
            <input type="text" name="naam" autocomplete="name" required maxlength={120} />
          </label>
          <label>
            Naam van je bedrijf of groep
            <input type="text" name="bedrijf" autocomplete="organization" required maxlength={160} />
          </label>
          <label>
            Zakelijk e-mailadres
            <input type="email" name="email" autocomplete="email" required maxlength={254} />
          </label>
          <label>
            <span>
              Telefoonnummer <span class="hint">(optioneel)</span>
            </span>
            <input type="tel" name="telefoon" autocomplete="tel" maxlength={30} inputmode="tel" />
          </label>
          <div class="offerte-aantallen">
            <label>
              <span>
                Aantal domeinen <span class="hint">(ongeveer)</span>
              </span>
              <input type="number" name="domeinen" min={1} max={100000} inputmode="numeric" />
            </label>
            <label>
              Werkmaatschappijen of vestigingen
              <input type="number" name="werkmaatschappijen" min={1} max={10000} inputmode="numeric" />
            </label>
          </div>
          <fieldset class="stack-xs">
            <legend>Wat wil je?</legend>
            <label class="vink">
              <input type="radio" name="voorkeur" value="voorstel" checked /> Stuur me een voorstel
            </label>
            <label class="vink">
              <input type="radio" name="voorkeur" value="gesprek" /> Eerst een kort gesprek of afspraak
            </label>
          </fieldset>
          <label>
            <span>
              Toelichting <span class="hint">(optioneel)</span>
            </span>
            <textarea name="toelichting" maxlength={2000} rows={4}></textarea>
          </label>
          {/* Alleen robots vullen dit in; mensen zien het niet en schermlezers slaan het over. */}
          <div class="hp" aria-hidden="true">
            <label>
              Website
              <input type="text" name="website" tabindex={-1} autocomplete="off" />
            </label>
          </div>
          <input type="hidden" name="geopend" value={String(props.geopend)} />
          <input type="hidden" name="bron" value={props.bron} />
          <input type="hidden" name="taal" value="nl" />
          <label class="akkoord">
            <input type="checkbox" name="akkoord" value="aan" required />
            <span>
              Qbicle mag deze gegevens gebruiken om contact met mij op te nemen over een voorstel. Zie het{' '}
              <a href="/privacy" target="_blank" rel="noopener">
                privacybeleid
              </a>
              .
            </span>
          </label>
          <button class="btn wide" type="submit" data-bezig="Even geduld…">
            Verstuur aanvraag
          </button>
          <p class="small muted">We gebruiken je gegevens alleen voor deze aanvraag en verwijderen ze als er geen samenwerking uit voortkomt.</p>
        </form>
        <aside class="card stack-sm bel-kaart" aria-labelledby="bel-kop">
          <h2 id="bel-kop">Liever meteen overleggen?</h2>
          <p class="small">
            Bel onze {c.functie}, {c.naam}.
          </p>
          <a class="btn wide" href={`tel:${c.tel}`}>
            Bel {c.telefoon}
          </a>
        </aside>
      </div>
    </Layout>
  );
}

export function OfferteVerstuurdPage(props: { contact: ContactConfig; user?: PageUser | undefined }) {
  return (
    <Layout title="Aanvraag ontvangen" user={props.user}>
      <div class="card narrow stack-sm">
        <span class="eyebrow">Bedankt</span>
        <h1>We hebben je aanvraag ontvangen</h1>
        <p>{props.contact.offerte.reactieTekst} Je krijgt ook een bevestiging per mail.</p>
        <BelLink contact={props.contact} />
        <p class="small">
          <a href="/aanmelden">Terug naar de pakketten</a>
        </p>
      </div>
    </Layout>
  );
}
