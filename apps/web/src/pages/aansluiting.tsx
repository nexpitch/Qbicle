/** @jsxImportSource hono/jsx */
import type { Kantooraansluiting } from '@qbicle/platform';
import { BEVESTIGING_GELDIG_DAGEN, modemKeuzesVoor, type Kenmerk, type Weergave } from '@qbicle/aansluiting';
import { FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

type Ctx = { user: PageUser; org: NavOrg };

const NL = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

const ZEKER: Record<Kenmerk<string>['zekerheid'], string> = { zeker: 'zeker', vermoedelijk: 'vermoedelijk', onbekend: 'onbekend' };
const LIJN: Record<string, string> = { glasvezel: 'Glasvezel', kabel: 'Kabel', dsl: 'DSL (telefoonlijn)', mobiel: 'Mobiel (4G/5G)', onbekend: 'Onbekend' };
const ADRES: Record<string, string> = { vast: 'Vast', wisselend: 'Wisselend', onbekend: 'Onbekend' };
const GEDEELD: Record<string, string> = { ja: 'Ja, met andere klanten', nee: 'Nee, alleen jullie', onbekend: 'Onbekend' };

function KenmerkRij(props: { label: string; k: Kenmerk<string>; tekst: Record<string, string> }) {
  return (
    <tr>
      <th scope="row">{props.label}</th>
      <td>
        <strong>{props.tekst[props.k.waarde] ?? props.k.waarde}</strong>
        {props.k.waarde !== 'onbekend' ? <span class="muted"> ({ZEKER[props.k.zekerheid]})</span> : null}
        <div class="small muted">{props.k.reden}</div>
      </td>
    </tr>
  );
}

/** Formulier met de ene knop "Dit is ons kantooradres". */
function BevestigForm(props: { orgId: string; label: string; magBeheren: boolean; verbonden: string | null }) {
  if (!props.magBeheren) return <p class="small muted">Een beheerder van jullie bedrijf kan dit op kantoor bevestigen.</p>;
  return (
    <form class="stack-sm" data-api={`/api/v1/organisaties/${props.orgId}/aansluiting/bevestigen`} data-next={`/o/${props.orgId}/aansluiting`}>
      <FormError />
      <label class="vink">
        <input type="checkbox" name="vastAlleenWij" />
        Dit is een vast adres dat alleen ons bedrijf gebruikt (geen wifi of verbinding die we delen met anderen in het pand).
      </label>
      <p>
        <button type="submit" class="btn">
          {props.label}
        </button>
      </p>
      <p class="small muted">
        {props.verbonden ? `Je verbindt nu via ${props.verbonden}. ` : ''}We zoeken alleen in openbare registers op welke provider dit is. We sturen niets naar dit adres. De bevestiging geldt{' '}
        {BEVESTIGING_GELDIG_DAGEN} dagen.
      </p>
    </form>
  );
}

export function AansluitingUitPage(props: Ctx) {
  return (
    <Layout title="Internetaansluiting" user={props.user} org={props.org} active="aansluiting">
      <div class="intro">
        <span class="eyebrow">Internetaansluiting · binnenkort</span>
        <h1>Welke internetaansluiting heeft jullie kantoor?</h1>
        <p class="lead">Binnenkort herkent Qbicle jullie provider en modem, zodat we weten hoe we kunnen zien of er van buiten iets open staat.</p>
      </div>
    </Layout>
  );
}

export function AansluitingPage(
  props: Ctx & {
    w: Weergave;
    k: Kantooraansluiting | null;
    magBeheren: boolean;
    /** Adres van de huidige verbinding (alleen getoond, nooit opgeslagen). */
    verbonden: string | null;
    bereikbaarAan: boolean;
  },
) {
  const { w, k, org } = props;
  const base = `/o/${org.id}`;
  const h = k?.herkenning ?? null;
  const anderAdres = Boolean(k && k.geldig && props.verbonden && props.verbonden !== k.adres);
  const keuzes = h ? modemKeuzesVoor(h.provider.id) : [];
  return (
    <Layout title="Internetaansluiting" user={props.user} org={org} active="aansluiting">
      <div class="intro">
        <span class="eyebrow">Internetaansluiting · bèta</span>
        <h1>Internetaansluiting van jullie kantoor</h1>
      </div>

      <section class="card asset-status" aria-labelledby="aansluiting-zin">
        <p class={`asset-status-getal lvl-${w.stand}`}>
          {w.getal}
          <span>{w.getalLabel}</span>
        </p>
        <div class="stack-sm">
          <h2 id="aansluiting-zin">{w.zin}</h2>
          {w.sub ? <p class="small">{w.sub}</p> : null}
          {w.knop.href === 'bevestigen' ? (
            <BevestigForm orgId={org.id} label={w.knop.label} magBeheren={props.magBeheren} verbonden={props.verbonden} />
          ) : (
            <p>
              <a class="btn" href={w.knop.href}>
                {w.knop.label}
              </a>
            </p>
          )}
          {k ? (
            <p class="small muted">
              Bevestigd {NL.format(k.bevestigdAt)}, {k.geldig ? `geldig tot ${NL.format(k.geldigTot)}` : 'verlopen'}.
            </p>
          ) : null}
        </div>
      </section>

      {anderAdres ? (
        <section class="melding warn stack-sm" role="status">
          <p>
            <strong>Je verbindt nu vanaf een ander adres ({props.verbonden}).</strong> Ben je op kantoor? Dan is het adres misschien gewisseld.
          </p>
          {props.magBeheren ? (
            <form data-api={`/api/v1/organisaties/${org.id}/aansluiting/bevestigen`} data-next={`${base}/aansluiting`}>
              <FormError />
              <button type="submit" class="btn secondary">
                Ik ben op kantoor, bevestig opnieuw
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      <section class="card" id="lagen" aria-labelledby="lagen-kop">
        <h2 id="lagen-kop">Wat we gecontroleerd hebben</h2>
        <ul class="aansluiting-lagen">
          {w.lagen.map((l) => (
            <li class="row between" data-laag={l.key}>
              <div>
                <strong>{l.titel}</strong>
                <div class="small muted">{l.tekst}</div>
              </div>
              <Status kind={l.stand}>{l.status}</Status>
            </li>
          ))}
        </ul>
      </section>

      {h && k?.geldig && (h.soortAdres === 'aansluiting' || h.soortAdres === 'mobiel') ? (
        <section class="card" aria-labelledby="modem-kop">
          <h2 id="modem-kop">Welk modem staat er op kantoor?</h2>
          <p class="small muted">Kijk op het kastje van de provider. Zo weten we of jullie modem in de eerste ronde van de modemcheck zit.</p>
          {props.magBeheren ? (
            <form class="row" data-api={`/api/v1/organisaties/${org.id}/aansluiting/modem`} data-next={`${base}/aansluiting`}>
              <label class="grow">
                <span class="sr-only">Modem</span>
                <select name="keuze" required>
                  <option value="" selected={!k.modemKeuze}>
                    Kies jullie modem
                  </option>
                  {keuzes.map((m) => (
                    <option value={m.id} selected={m.id === k.modemKeuze}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" class="btn secondary">
                Opslaan
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {h && k ? (
        <details class="card">
          <summary>Waarom denken we dit?</summary>
          <table class="table">
            <tbody>
              <tr>
                <th scope="row">Adres</th>
                <td>{k.adres}</td>
              </tr>
              <tr>
                <th scope="row">Provider</th>
                <td>
                  <strong>{h.provider.naam ?? 'Onbekend'}</strong>
                  {h.zakelijk ? <span class="muted"> (zakelijk)</span> : null}
                </td>
              </tr>
              <KenmerkRij label="Soort lijn" k={h.lijn} tekst={LIJN} />
              <KenmerkRij label="Vast adres" k={h.adres} tekst={ADRES} />
              <KenmerkRij label="Gedeeld adres" k={h.gedeeld} tekst={GEDEELD} />
              <tr>
                <th scope="row">Openbare gegevens</th>
                <td class="small muted">
                  {[h.bronnen.netnaam && `Netwerk: ${h.bronnen.netnaam}`, h.bronnen.organisatie && `Houder: ${h.bronnen.organisatie}`, h.bronnen.ptr && `Naam: ${h.bronnen.ptr}`, h.bronnen.asn]
                    .filter(Boolean)
                    .join(' · ') || 'Geen gegevens gevonden.'}
                </td>
              </tr>
            </tbody>
          </table>
          <p class="small muted">
            "Vermoedelijk" is een vuistregel uit openbare gegevens, geen zekerheid. Zeker weten kan alleen door het modem zelf uit te lezen.
          </p>
          {props.bereikbaarAan && props.magBeheren && k.geldig ? (
            <form class="stack-sm" data-api={`/api/v1/organisaties/${org.id}/aansluiting/bereikbaarheid`} data-next={`${base}/aansluiting`}>
              <FormError />
              <p class="small">
                Bereikbaarheidscheck: we openen één keer een verbinding met poort 443 en 80 van {k.adres}, zoals een browser dat doet. Verder niets.
              </p>
              <button type="submit" class="btn secondary">
                Controleer bereikbaarheid
              </button>
            </form>
          ) : null}
          {props.magBeheren ? (
            <form data-api={`/api/v1/organisaties/${org.id}/aansluiting/intrekken`} data-next={`${base}/aansluiting`}>
              <button type="submit" class="btn secondary small-btn">
                Vergeet dit adres
              </button>
            </form>
          ) : null}
        </details>
      ) : null}
    </Layout>
  );
}

/** Kaartje op Koppelingen (zolang het een bèta is, geen eigen menu-item). */
export function AansluitingKaart(props: { orgId: string }) {
  return (
    <section class="card next-step" id="aansluiting" aria-labelledby="aansluiting-kaart">
      <p class="eyebrow">Internetaansluiting · bèta</p>
      <div class="next-in">
        <div class="stack-sm">
          <h2 id="aansluiting-kaart">Welke aansluiting heeft jullie kantoor?</h2>
          <p class="muted">KPN, Ziggo of een andere provider, vast of wisselend adres. Daarmee kiezen we hoe we zien of er van buiten iets open staat.</p>
        </div>
        <a class="btn secondary" href={`/o/${props.orgId}/aansluiting`}>
          Bekijken
        </a>
      </div>
    </section>
  );
}
