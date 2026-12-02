/** @jsxImportSource hono/jsx */
import type { AppsToegangUitkomst, KoppelingStand, LijstStand } from '@qbicle/koppelingen';
import { FormError, Status } from '../layout.tsx';

/**
 * Apps met toegang en vergeten accounts (vlag QBICLE_APPS_TOEGANG).
 * Eén getal, één zin; daaronder twee lijstjes met per regel één knop naar de juiste plek bij
 * Microsoft of Google. Per app, nooit per medewerker: bij een app staat alleen hoeveel mensen.
 */

const STAND: Record<LijstStand, { kind: 'ok' | 'warn' | 'unk'; tekst: string }> = {
  in_orde: { kind: 'ok', tekst: 'In orde' },
  aandacht: { kind: 'warn', tekst: 'Aandacht' },
  niet_gecontroleerd: { kind: 'unk', tekst: 'Niet gecontroleerd' },
};

/**
 * Microsoft 365: Apps met toegang vraagt een eigen toestemming voor de aparte app "Qbicle Apps met
 * toegang" (alleen Directory.Read.All). Zo geeft de klant dit recht bewust en los van de koppeling,
 * en kan hij het los stoppen. Drie standen: nog geen toestemming, wel toestemming maar nog niet
 * gelezen, en gelezen (dan de kaart).
 */
export function AppsToegangM365(props: { orgId: string; s: KoppelingStand; link: string; mislukt?: boolean }) {
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/microsoft365`;
  if (props.s.appsToegang && props.s.appsToestemming) return <AppsToegangKaart a={props.s.appsToegang} api={api} />;
  return (
    <section class="card apps-toegang">
      <h2>Apps met toegang en vergeten accounts</h2>
      {props.mislukt ? <p class="melding crit">Microsoft gaf geen toestemming, of het was een andere Microsoft 365-omgeving. Log in met een globale beheerder van jullie eigen omgeving en probeer het opnieuw.</p> : null}
      <p>Zie welke apps bij jullie mail en bestanden kunnen, en welke accounts er niet meer horen.</p>
      {props.s.appsToestemming ? (
        <form class="stack" data-api={`${api}/apps-controleren`}>
          <FormError />
          <div class="row">
            <Status kind="ok">Toestemming gegeven</Status>
            <button class="btn" type="submit" data-bezig="Bezig met lezen…">
              Apps en accounts bekijken
            </button>
          </div>
        </form>
      ) : (
        <>
          <p class="row">
            <a class="btn" href={props.link}>
              Toestemming geven bij Microsoft
            </a>
          </p>
          <p class="small">
            Hiervoor is één extra leesrecht nodig, apart van de koppeling: de app “Qbicle Apps met toegang” krijgt alleen <b>Directory.Read.All</b>. Daarmee lezen we welke apps toegang kregen en met welke rechten. Nooit mail, bestanden of agenda’s, en wijzigen kan niet. Stoppen kan altijd: hier met één knop, en bij Microsoft door de app te verwijderen.
          </p>
          <details class="uitklap">
            <summary>Waarom dit recht, en wat het nog meer toelaat</summary>
            <p class="small">Microsoft geeft de lijst met apps die medewerkers zelf toelieten alleen vrij met Directory.Read.All. Dat recht laat technisch ook groepen, apparaten en contactpersonen in jullie directory lezen. Qbicle leest alleen de apps en hun toestemmingen; dat dwingt de code af en wordt in de externe pentest gecontroleerd. Bij een app tonen we alleen hoeveel mensen hem gebruiken, niet wie. Geef je dit recht niet, dan werkt de rest van de koppeling gewoon.</p>
          </details>
        </>
      )}
    </section>
  );
}

export function AppsToegangKaart(props: { a: AppsToegangUitkomst; api?: string }) {
  const { a } = props;
  const waar = a.bron === 'microsoft365' ? 'Microsoft' : 'Google';
  return (
    <section class="card apps-toegang">
      <h2>Apps met toegang en vergeten accounts</h2>
      <p class="groot-getal">
        <b>{a.getal}</b>
      </p>
      <p>{a.zin}</p>
      <p class="small">“Niet gecontroleerd” betekent niet dat het goed is. De knoppen openen {waar}; daar trek je toegang in of blokkeer je een account. Qbicle zelf kan niets wijzigen.</p>

      <h3>Apps die bij jullie gegevens kunnen</h3>
      <p class="row">
        <Status kind={STAND[a.apps.stand].kind}>{STAND[a.apps.stand].tekst}</Status>
        <span>{a.apps.zin}</span>
      </p>
      {a.apps.reden ? <p class="small reden">{a.apps.reden}</p> : null}
      {a.apps.regels.length ? (
        <ul class="controles-lijst apps-lijst">
          {a.apps.regels.map((r) => (
            <li class={r.meerDanNodig ? 'apps-meer' : undefined}>
              {r.meerDanNodig ? <Status kind="warn">Meer dan nodig</Status> : <Status kind="info">{r.wie}</Status>}
              <span>
                <b>
                  {r.naam}
                  {r.uitgever ? <span class="small"> van {r.uitgever}</span> : <span class="small"> (uitgever niet geverifieerd)</span>}
                </b>
                {r.wat} {r.meerDanNodig ? `Toegestaan voor: ${r.wie.toLowerCase()}.` : null}
                {r.waarom ? <span class="small reden">{r.waarom} Ken en gebruik je deze app niet meer? Trek de toegang dan in.</span> : null}
                <span class="row">
                  <a class={r.meerDanNodig ? 'btn' : 'btn secondary'} href={r.link} target="_blank" rel="noopener noreferrer">
                    Intrekken bij {waar}
                  </a>
                </span>
                <details class="uitklap">
                  <summary>Technisch</summary>
                  <code class="mono">{r.rechten.join(' ')}</code>
                </details>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {a.apps.alleenInloggen ? (
        <p class="small">
          Nog {a.apps.alleenInloggen} {a.apps.alleenInloggen === 1 ? 'app gebruikt' : 'apps gebruiken'} alleen “inloggen met {waar}”, zonder toegang tot mail of bestanden.
        </p>
      ) : null}

      <h3>Accounts die er niet meer horen</h3>
      <p class="row">
        <Status kind={STAND[a.accounts.stand].kind}>{STAND[a.accounts.stand].tekst}</Status>
        <span>{a.accounts.zin}</span>
      </p>
      {a.accounts.reden ? <p class="small reden">{a.accounts.reden}</p> : null}
      {a.accounts.regels.length ? (
        <ul class="controles-lijst">
          {a.accounts.regels.map((r) => (
            <li>
              <Status kind="warn">{r.dagen === null ? 'Nooit gebruikt' : `${r.dagen} dagen`}</Status>
              <span>
                <b>{r.adres}</b>
                {r.zin} {r.gast ? 'Werken jullie niet meer samen met deze persoon? Verwijder de gast.' : 'Is dit iemand die vertrokken is? Blokkeer dan het inloggen.'}
                <span class="row">
                  <a class="btn secondary" href={r.link} target="_blank" rel="noopener noreferrer">
                    {r.gast ? 'Verwijderen' : 'Blokkeren'} bij {waar}
                  </a>
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {props.api ? (
        <div class="row">
          <form data-api={`${props.api}/apps-controleren`}>
            <FormError />
            <button class="btn secondary" type="submit" data-bezig="Bezig met lezen…">
              Opnieuw bekijken
            </button>
          </form>
          <form data-api={`${props.api}/apps-stoppen`}>
            <button class="btn secondary" type="submit">
              Stoppen met Apps met toegang
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
