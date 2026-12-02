/** @jsxImportSource hono/jsx */
import { LOG_SORTERING_LABELS, type LogPagina, type LogSortering } from '@qbicle/platform';
import type { Child } from 'hono/jsx';

/**
 * Logboek als tabel (Erik 2-12-2026): Wanneer | Wie | Klant | Wat, datum en tijd vooraan,
 * volledig tijdstip in Nederlandse tijd. Kolomkoppen sorteren (Wanneer, Wie, Klant), met
 * aria-sort voor schermlezers. Op een telefoon wordt elke regel een kaartje met labels.
 * Alleen lezen: er staan geen knoppen in om iets te wijzigen.
 */

const TZ = 'Europe/Amsterdam';

/** "2 dec 2026" in Nederlandse tijd. */
export function logDatum(d: Date | string): string {
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).replace('.', '');
}
/** "09:12:05" in Nederlandse tijd. */
export function logKlok(d: Date | string): string {
  return new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ });
}

export interface LogTabelRij {
  at: Date | string;
  wie: string | null;
  /** Wie het was als er geen persoon is (verwijderde gebruiker, Qbicle zelf). */
  wieLeeg?: string;
  klant: string | null;
  wat: Child;
}

type Kolom = 'wanneer' | 'wie' | 'klant';

function Kop(props: { kolom: Kolom; label: string; sortering: LogSortering; url?: (s: LogSortering) => string }) {
  const { kolom, sortering, url } = props;
  const actief = kolom === 'wanneer' ? sortering === 'nieuw' || sortering === 'oud' : sortering === kolom;
  const ariaSort = !actief ? undefined : kolom === 'wanneer' ? (sortering === 'oud' ? 'ascending' : 'descending') : 'ascending';
  if (!url) return <th scope="col">{props.label}</th>;
  const volgende: LogSortering = kolom === 'wanneer' ? (sortering === 'nieuw' ? 'oud' : 'nieuw') : kolom;
  const pijl = !actief ? '↕' : ariaSort === 'descending' ? '↓' : '↑';
  return (
    <th scope="col" aria-sort={ariaSort}>
      <a class={`log-sorteer${actief ? ' actief' : ''}`} href={url(volgende)}>
        {props.label}
        <span class="log-pijl" aria-hidden="true">
          {pijl}
        </span>
        <span class="sr-only">, sorteer {LOG_SORTERING_LABELS[volgende].toLowerCase()}</span>
      </a>
    </th>
  );
}

export function LogTabel(props: {
  rijen: LogTabelRij[];
  sortering?: LogSortering;
  /** Link voor een andere sortering; zonder deze zijn de koppen niet klikbaar. */
  sorteerUrl?: (s: LogSortering) => string;
  /** Kolom Klant tonen (niet in een logboek van één klant). */
  klant?: boolean;
  bijschrift: string;
}) {
  const s = props.sortering ?? 'nieuw';
  const metKlant = props.klant !== false;
  return (
    <div class="logtab-wrap">
      <table class="table logtab">
        <caption class="sr-only">{props.bijschrift}</caption>
        <thead>
          <tr>
            <Kop kolom="wanneer" label="Wanneer" sortering={s} url={props.sorteerUrl} />
            <Kop kolom="wie" label="Wie" sortering={s} url={props.sorteerUrl} />
            {metKlant ? <Kop kolom="klant" label="Klant" sortering={s} url={props.sorteerUrl} /> : null}
            <th scope="col">Wat</th>
          </tr>
        </thead>
        <tbody>
          {props.rijen.map((r) => (
            <tr>
              <td class="log-wanneer" data-label="Wanneer">
                <div>
                  <time datetime={new Date(r.at).toISOString()}>
                    <span class="log-datum">{logDatum(r.at)}</span> <span class="log-klok">{logKlok(r.at)}</span>
                  </time>
                </div>
              </td>
              <td class="break" data-label="Wie">
                <div>{r.wie ?? <span class="muted">{r.wieLeeg ?? 'Onbekend'}</span>}</div>
              </td>
              {metKlant ? (
                <td class="break" data-label="Klant">
                  <div>{r.klant ?? <span class="muted">Jullie eigen account</span>}</div>
                </td>
              ) : null}
              <td data-label="Wat">
                <div>{r.wat}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Bladeren: "1-50 van 312" met Vorige en Volgende. Niets als alles op één pagina past. */
export function LogBladeren(props: { p: LogPagina<unknown>; url: (pagina: number) => string }) {
  const { p } = props;
  if (p.paginas <= 1) return null;
  return (
    <nav class="log-bladeren" aria-label="Bladeren door het logboek">
      {p.pagina > 1 ? (
        <a class="btn secondary klein" href={props.url(p.pagina - 1)} rel="prev">
          ← Vorige
        </a>
      ) : (
        <span />
      )}
      <span class="small muted">
        {p.van}-{p.tot} van {p.totaal} · pagina {p.pagina} van {p.paginas}
      </span>
      {p.pagina < p.paginas ? (
        <a class="btn secondary klein" href={props.url(p.pagina + 1)} rel="next">
          Volgende →
        </a>
      ) : (
        <span />
      )}
    </nav>
  );
}
