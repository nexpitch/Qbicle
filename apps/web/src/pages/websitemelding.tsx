/** @jsxImportSource hono/jsx */
import { MAX_MAILS_PER_DAG, type OntvangerKeuze, type WebsiteMeldingInfo } from '@qbicle/platform';
import { FormError, Layout, Status } from '../layout.tsx';

/**
 * Mail als je website plat ligt of traag is (vlag QBICLE_WEBSITE_MELDING).
 * Eén kaart op de pagina Meldingen: twee schakelaars, wie de mail krijgt, per website uit te zetten,
 * een testmail en de storingen van de afgelopen 30 dagen. Ontwerp: https://claude.ai/artifact/U7YWSebPanrPuXoM9SRrxy
 */

const tijd = (d: Date | string) =>
  new Date(d).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

function duur(van: Date | string, tot: Date | string | null): string {
  if (!tot) return 'nog bezig';
  const min = Math.max(1, Math.round((new Date(tot).getTime() - new Date(van).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} u ${min % 60} min`;
}

const STATUS: Record<OntvangerKeuze['status'], { kind: 'ok' | 'warn' | 'crit' | 'unk'; label: string } | null> = {
  ok: null,
  wacht_op_bevestiging: { kind: 'warn', label: 'wacht op bevestiging' },
  nog_niet_gevraagd: { kind: 'unk', label: 'krijgt eerst een mail om te bevestigen' },
  afgemeld: { kind: 'unk', label: 'heeft zich afgemeld' },
  geen_mail: { kind: 'unk', label: 'geen e-mailadres' },
  meldingen_uit: { kind: 'unk', label: 'heeft meldingen per mail zelf uitgezet' },
};

export function WebsiteMeldingKaart(props: { orgId: string; info: WebsiteMeldingInfo }) {
  const { info, orgId } = props;
  const api = `/api/v1/organisaties/${orgId}/websitemelding`;
  const uit = !info.magWijzigen;
  const websitesTekst = info.websites.length
    ? info.websites.length === 1
      ? info.websites[0]!.host
      : `${info.websites.length} websites`
    : 'je websites';
  const plat = info.storingen.filter((s) => s.soort === 'plat');
  return (
    <section class="card stack" id="website" aria-labelledby="website-kop">
      <div class="stack-tight">
        <h2 id="website-kop">Mail als je website plat ligt of traag is</h2>
        <p class="small">
          We kijken elke {info.minuten === 1 ? 'minuut' : `${info.minuten} minuten`} naar {websitesTekst}, zoals een bezoeker. Je krijgt één mail als er iets mis is en één als het
          weer werkt. Hooguit {MAX_MAILS_PER_DAG} per website per dag.
        </p>
      </div>
      <form class="stack" data-api={api} data-method="PUT" data-toon-veld="bericht" data-toon-in="website-bericht">
        <FormError />
        <div class="stack-sm">
          <label class="checkbox">
            <input type="checkbox" name="aan" value="plat" data-meerdere checked={info.plat} disabled={uit} />
            <span class="stack-xs">
              <strong>Website niet bereikbaar</strong>
              <span class="small muted">Als we je website twee keer op rij niet kunnen openen.</span>
            </span>
          </label>
          <label class="checkbox">
            <input type="checkbox" name="aan" value="traag" data-meerdere checked={info.traag} disabled={uit} />
            <span class="stack-xs">
              <strong>Website erg traag</strong>
              <span class="small muted">Als je website een kwartier veel trager is dan normaal. Vaak een probleem bij de server of hosting.</span>
            </span>
          </label>
        </div>

        <fieldset class="stack-sm" style="border:0;padding:0;margin:0">
          <legend>
            <strong>Wie krijgt de mail?</strong>
          </legend>
          {info.ontvangers.map((o) => {
            const s = STATUS[o.status];
            return (
              <label class="checkbox">
                <input type="checkbox" name="ontvangers" value={o.sleutel} data-meerdere checked={o.gekozen} disabled={uit || o.status === 'geen_mail'} />
                <span>
                  {o.naam} <span class="small muted">· {o.extern ? `${o.wat}${o.email ? `, ${o.email}` : ''}` : o.wat}</span>
                  {s && (o.gekozen || o.status === 'geen_mail' || o.status === 'afgemeld') ? (
                    <>
                      {' '}
                      <Status kind={s.kind}>{s.label}</Status>
                    </>
                  ) : null}
                </span>
              </label>
            );
          })}
          <p class="small muted">
            Contactpersonen krijgen eerst één mail om te bevestigen dat ze meldingen willen. In elke mail staat een link om zich af te melden.{' '}
            <a href={`/o/${orgId}/account#contactpersonen`}>Contactpersoon toevoegen</a>
          </p>
        </fieldset>

        {info.websites.length > 1 ? (
          <details>
            <summary>Per website kiezen</summary>
            <div class="stack-sm">
              {info.websites.map((w) => (
                <label class="checkbox">
                  <input type="checkbox" name="bewaakt" value={w.assetId} data-meerdere checked={w.bewaakt} disabled={uit} />
                  <span>{w.host}</span>
                </label>
              ))}
              <p class="small muted">Zonder vinkje meten we wel, maar sturen we geen mail. Handig voor een testsite.</p>
            </div>
          </details>
        ) : null}

        {info.magWijzigen ? (
          <div class="row">
            <button class="btn" type="submit">
              Opslaan
            </button>
          </div>
        ) : (
          <p class="small">Een eigenaar of beheerder kan dit wijzigen.</p>
        )}
        <p class="small" id="website-bericht" role="status" hidden></p>
      </form>
      {info.magWijzigen ? (
        <form data-api={`${api}/test`} data-toon-veld="bericht" data-toon-in="website-test">
          <FormError />
          <button class="btn secondary" type="submit">
            Stuur een testmail
          </button>
          <p class="small" id="website-test" role="status" hidden></p>
        </form>
      ) : null}

      <div class="stack-sm">
        <h3>Storingen afgelopen 30 dagen</h3>
        {info.storingen.length ? (
          <>
            <p class="small">
              {plat.length ? `${plat.length} keer niet bereikbaar` : 'Niet plat geweest'}
              {info.storingen.length > plat.length ? `, ${info.storingen.length - plat.length} keer erg traag` : ''}.
            </p>
            <div class="table-wrap">
              <table class="table small">
                <thead>
                  <tr>
                    <th>Wat</th>
                    <th>Begon</th>
                    <th>Duur</th>
                  </tr>
                </thead>
                <tbody>
                  {info.storingen.map((s) => (
                    <tr>
                      <td>
                        {s.soort === 'plat' ? 'Niet bereikbaar' : 'Erg traag'}
                        {s.haperingen > 1 ? ` (${s.haperingen} keer weggevallen)` : ''}
                        <br />
                        <span class="small muted">{s.host}</span>
                      </td>
                      <td>{tijd(s.begon)}</td>
                      <td>{duur(s.begon, s.hersteld)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p class="small muted">Geen storingen gemeten.</p>
        )}
      </div>
    </section>
  );
}

/** Pagina achter de link in de bevestigings- of afmeldmail van een contactpersoon. Eerst een knop, zodat linkscanners niets doen. */
export function WebsiteOntvangerPage(props: { soort: 'bevestigen' | 'afmelden'; token: string; klaar: string | null }) {
  const bevestigen = props.soort === 'bevestigen';
  return (
    <Layout title={bevestigen ? 'Meldingen bevestigen' : 'Afmelden'} minimal>
      <section class="card narrow stack">
        {props.klaar !== null ? (
          <>
            <h1>{bevestigen ? 'Gelukt' : 'Je bent afgemeld'}</h1>
            <p>
              {bevestigen
                ? `Je krijgt voortaan een mail als de website van ${props.klaar} plat ligt of erg traag is. Onder elke mail staat een link om je af te melden.`
                : `Je krijgt geen meldingen meer over de website van ${props.klaar}.`}
            </p>
          </>
        ) : (
          <>
            <h1>{bevestigen ? 'Meldingen over een website ontvangen?' : 'Geen meldingen meer ontvangen?'}</h1>
            <p>
              {bevestigen
                ? 'Een klant van Qbicle wil je een mail laten sturen als hun website plat ligt of erg traag is.'
                : 'Na afmelden sturen we niets meer naar dit adres over deze website.'}
            </p>
            <form data-api={`/api/v1/meldingen/website/${props.soort}`} data-next={`/meldingen/website/${props.soort}/${props.token}?klaar={organisatie}`}>
              <FormError />
              <input type="hidden" name="token" value={props.token} />
              <button class="btn" type="submit">
                {bevestigen ? 'Ja, stuur mij meldingen' : 'Afmelden'}
              </button>
            </form>
          </>
        )}
      </section>
    </Layout>
  );
}
