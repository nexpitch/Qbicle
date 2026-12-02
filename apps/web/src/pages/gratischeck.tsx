/** @jsxImportSource hono/jsx */
import type { BasisPakket, GratisCheckSamenvatting, GratisKop, KopStatus } from '@qbicle/platform';
import { datum, FormError, Layout, Status, type PageUser } from '../layout.tsx';
import { AanmeldMelding, AccountKnoppenBlok, type AccountKnoppen } from './aanmelden.tsx';

/**
 * Gratis check zonder account (kans 1, Erik 1-12-2026). Ontwerpregels: één getal,
 * één zin, één knop. "Niet gecontroleerd" is nooit "in orde".
 */

const STATUS: Record<KopStatus, { kind: 'ok' | 'warn' | 'unk'; label: string }> = {
  goed: { kind: 'ok', label: 'Geen punten' },
  aandacht: { kind: 'warn', label: 'Aandacht nodig' },
  deels: { kind: 'unk', label: 'Deels gecontroleerd' },
  niet_gecontroleerd: { kind: 'unk', label: 'Niet gecontroleerd' },
};

export function GratisCheckPage(props: { user?: PageUser | undefined; domein?: string | undefined }) {
  return (
    <Layout title="Gratis check" user={props.user} minimal>
      <div class="gc">
        <div class="intro center">
          <span class="eyebrow">Gratis check · zonder account</span>
          <h1>Hoe staat jouw domein ervoor?</h1>
          <p class="lead">Vul je domeinnaam in. Binnen een minuut zie je één getal: hoe snel je iets moet doen.</p>
        </div>
        <form class="card narrow stack-sm gc-form" data-api="/api/v1/gratis-check" data-next-veld="resultaat" method="post" action="/check">
          <FormError />
          <label>
            Je domeinnaam
            <input
              type="text"
              name="domein"
              value={props.domein ?? ''}
              placeholder="jouwbedrijf.nl"
              autocomplete="url"
              inputmode="url"
              autocapitalize="none"
              spellcheck={false}
              required
              maxlength={253}
            />
          </label>
          <button class="btn wide" type="submit" data-bezig="We kijken nu… dit duurt hooguit een minuut">
            Check mijn domein
          </button>
          <p class="small muted">
            We kijken alleen naar wat iedereen kan zien: DNS, e-mailinstellingen, het certificaat en de beveiligingsinstellingen van je website. We proberen
            niets uit en veranderen niets.
          </p>
        </form>
        <p class="small muted center">
          Heb je al een account? <a href="/inloggen">Inloggen</a>
        </p>
      </div>
    </Layout>
  );
}

function Kop(props: { k: GratisKop }) {
  const st = STATUS[props.k.status];
  return (
    <li class={`gc-kop gc-${props.k.status}`}>
      <div class="row between">
        <h3>{props.k.titel}</h3>
        <Status kind={st.kind}>{st.label}</Status>
      </div>
      <p class="small">{props.k.zin}</p>
    </li>
  );
}

export function GratisCheckResultaatPage(props: {
  user?: PageUser | undefined;
  s: GratisCheckSamenvatting & { verlooptOp: Date; bewaard: boolean };
  token: string;
  basis: BasisPakket;
}) {
  const { s } = props;
  const getal = s.urgentie === null ? '?' : String(s.urgentie);
  return (
    <Layout title={`Check ${s.domein}`} user={props.user} minimal>
      <div class="gc">
        <section class="card gc-uitkomst" aria-labelledby="gc-kop">
          <span class="eyebrow">Gratis check van {s.domein}</span>
          <div class="gc-getal" role="img" aria-label={s.urgentie === null ? 'Geen betrouwbaar getal' : `Urgentie ${s.urgentie} van 100`}>
            <b>{getal}</b>
            <span>{s.urgentie === null ? 'geen getal' : 'van 100'}</span>
          </div>
          <h1 id="gc-kop" class="gc-band">{s.band ? s.band.label : 'Niet genoeg gecontroleerd'}</h1>
          <p class="lead">{s.zin}</p>
          {props.s.bewaard ? (
            <a class="btn" href="/inloggen">
              Inloggen om verder te gaan
            </a>
          ) : (
            <a class="btn" href={`/aanmelden?pakket=basis&check=${encodeURIComponent(props.token)}`}>
              Bewaar mijn stand gratis
            </a>
          )}
          <p class="small muted">
            {props.s.bewaard
              ? 'Deze stand is al bewaard in een account.'
              : 'Gratis account, zonder betaalgegevens. Na bevestiging dat het domein van jou is, zie je welke punten het zijn en hoe je ze oplost.'}
          </p>
        </section>

        {s.platform?.naam === 'WordPress' ? (
          <section class="card gc-wordpress wp-verbind stack-xs" aria-labelledby="gc-wp-kop">
            <h2 id="gc-wp-kop">Je website draait op WordPress</h2>
            <p class="small">
              Van buiten zien we maar een deel. In je account verbind je WordPress in één stap voor een scherpere check: dan zien we ook verborgen
              plug-ins, updates en back-ups. Alleen-lezen, in de pakketten MKB en Business.
            </p>
          </section>
        ) : null}

        <ul class="gc-koppen" aria-label="Wat we bekeken">
          {s.koppen.map((k) => (
            <Kop k={k} />
          ))}
        </ul>

        <section class="gc-uitleg small muted">
          <p>
            Hoger getal = sneller iets doen. Dit is alleen de buitenkant van {s.domein}: servers, clouddiensten, apparaten en andere domeinen zitten niet in deze
            check. Wat we niet konden controleren, tellen we nooit als in orde.
          </p>
          <p>
            Gecontroleerd op {datum(s.gecontroleerdOp)}. We bewaren deze uitkomst tot {datum(props.s.verlooptOp)}, zonder je IP-adres.{' '}
            <a href="/check">Ander domein checken</a>
          </p>
        </section>
      </div>
    </Layout>
  );
}

/** Registreren voor het gratis basisaccount: zo kort mogelijk, met de check erbij. */
export function BasisAanmeldenPage(props: {
  user?: PageUser | undefined;
  check?: { token: string; domein: string; urgentie: number | null } | undefined;
  basis: BasisPakket;
  accounts?: AccountKnoppen | undefined;
  melding?: string | undefined;
}) {
  return (
    <Layout title="Gratis account" user={props.user} minimal>
      <form class="card narrow stack-sm" data-api="/api/v1/registratie" data-next="/aanmelden/check-je-mail" data-next-veld="doorsturen" method="post" action="/aanmelden">
        <span class="eyebrow">{props.basis.naam} · gratis</span>
        <h1>{props.check ? `Bewaar je stand van ${props.check.domein}` : 'Maak je gratis account'}</h1>
        <p class="small">Geen betaalgegevens, geen proefperiode die afloopt. Je kunt altijd later een pakket kiezen.</p>
        <ul class="small gc-functies">
          {props.basis.functies.map((f) => (
            <li>{f}</li>
          ))}
        </ul>
        <AanmeldMelding code={props.melding} />
        <FormError />
        <input type="hidden" name="pakket" value="basis" />
        {props.check ? <input type="hidden" name="check" value={props.check.token} /> : null}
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
          Gratis account maken
        </button>
        <AccountKnoppenBlok accounts={props.accounts} tekst="of maak je account met" registreren />
        <p class="small center wissel">
          Heb je al een account? <a href="/inloggen">Inloggen</a>
        </p>
        <p class="small muted center">We sturen je een link om je e-mailadres te bevestigen.</p>
      </form>
    </Layout>
  );
}
