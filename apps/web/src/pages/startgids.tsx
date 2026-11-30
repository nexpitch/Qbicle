/** @jsxImportSource hono/jsx */
import type { GidsStap, Startgids } from '@qbicle/platform';
import { FormError } from '../layout.tsx';
import { Copy } from './dashboard.tsx';

/**
 * Aan de slag (bovenaan het overzicht): één getal ("3 van 7 klaar"), één balk, en de
 * eerstvolgende stap open met één zin en één knop. De andere stappen zijn één regel.
 * Geen apart scherm: verdwijnt vanzelf als alles klaar is. Server-side, geen inline stijl.
 */

const STATUS_TEKST: Record<GidsStap['status'], string> = { gedaan: 'Klaar', overgeslagen: 'Overgeslagen', open: 'Nog te doen', wacht: 'Later' };

function Teken(props: { status: GidsStap['status'] }) {
  if (props.status === 'gedaan')
    return (
      <span class="gids-teken gedaan" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14" focusable="false">
          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    );
  return <span class={`gids-teken ${props.status}`} aria-hidden="true"></span>;
}

function StapKeuze(props: { api: string; stap: GidsStap; terug?: boolean }) {
  const { stap } = props;
  if (props.terug)
    return (
      <form class="gids-terug" data-api={props.api} data-method="PUT">
        <FormError />
        <button class="linkbtn small" type="submit" name="status" value="">
          Terugzetten
        </button>
      </form>
    );
  if (stap.automatisch && !stap.overslaan) return null;
  return (
    <form class="gids-keuze" data-api={props.api} data-method="PUT">
      <FormError />
      {!stap.automatisch ? (
        <button class={`btn ${stap.knop ? 'secondary ' : ''}klein`} type="submit" name="status" value="gedaan">
          Klaar
        </button>
      ) : null}
      {stap.overslaan ? (
        <button class="linkbtn small" type="submit" name="status" value="overgeslagen">
          {stap.overslaan}
        </button>
      ) : null}
    </form>
  );
}

export function StartgidsKaart(props: { g: Startgids; orgId: string; magWijzigen: boolean }) {
  const { g } = props;
  const api = (key: string) => `/api/v1/organisaties/${props.orgId}/startgids/${key}`;
  const pct = g.totaal ? Math.round((g.gedaan / g.totaal) * 100) : 0;
  return (
    <section class="card gids" id="aan-de-slag" aria-labelledby="gids-kop">
      <div class="row between gids-kop">
        <div class="stack-xs">
          <p class="eyebrow">Aan de slag</p>
          <h2 id="gids-kop">
            {g.gedaan} van {g.totaal} stappen klaar
          </h2>
        </div>
        {props.magWijzigen ? (
          <form data-api={api('verborgen')} data-method="PUT">
            <button class="linkbtn small" type="submit" name="status" value="overgeslagen">
              Niet meer tonen
            </button>
          </form>
        ) : null}
      </div>
      <div class="voortgang" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Stappen klaar">
        <progress max={100} value={pct}></progress>
      </div>
      <ol class="gids-lijst">
        {g.stappen.map((s, n) => {
          const open = g.volgende?.key === s.key;
          return (
            <li class={`gids-stap st-${s.status}${open ? ' open' : ''}`} aria-current={open ? 'step' : undefined}>
              <Teken status={s.status} />
              <div class="gids-inhoud">
                <div class="gids-regel">
                  <h3>
                    <span class="sr-only">Stap {n + 1}: </span>
                    {s.titel}
                  </h3>
                  {open ? null : (
                    <span class="gids-stand small">
                      {s.status === 'wacht' ? s.wachtTekst ?? STATUS_TEKST.wacht : s.status === 'open' ? (s.knop ? <a href={s.knop.href}>{s.knop.label}</a> : 'Komt hierna') : STATUS_TEKST[s.status]}
                      {s.status === 'overgeslagen' && props.magWijzigen ? <StapKeuze api={api(s.key)} stap={s} terug /> : null}
                    </span>
                  )}
                </div>
                {open ? (
                  <div class="gids-open stack-sm">
                    <p>{s.uitleg}</p>
                    {s.kopieer ? <Copy value={s.kopieer.waarde} label={s.kopieer.label} /> : null}
                    {s.waarom ? (
                      <details class="gids-waarom">
                        <summary>Waarom is dit nodig?</summary>
                        <p class="small">{s.waarom}</p>
                      </details>
                    ) : null}
                    <div class="gids-knoppen">
                      {s.knop ? (
                        <a class="btn klein" href={s.knop.href}>
                          {s.knop.label}
                        </a>
                      ) : null}
                      {props.magWijzigen ? <StapKeuze api={api(s.key)} stap={s} /> : null}
                    </div>
                    {s.automatisch ? <p class="small muted">Dit vinken we vanzelf af zodra het gedaan is.</p> : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
