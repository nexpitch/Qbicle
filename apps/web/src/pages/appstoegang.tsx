/** @jsxImportSource hono/jsx */
import type { AppsToegangUitkomst, LijstStand } from '@qbicle/koppelingen';
import { Status } from '../layout.tsx';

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

export function AppsToegangKaart(props: { a: AppsToegangUitkomst }) {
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
    </section>
  );
}
