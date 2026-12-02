/** @jsxImportSource hono/jsx */
import { heeftLijstFilter, lijstUrl, tellerZin, type LijstFilter, type LijstParam } from '@qbicle/platform';
import type { Child } from 'hono/jsx';

/**
 * Gedeelde bediening voor lijstpagina's: zoeken, chiprijen met teller (status,
 * onderdeel), sorteren, indeling en een tellerregel "3 van 10 assets" met
 * "Filter wissen". Werkt zonder JavaScript: alles is een link of een GET-formulier,
 * met de vaste parameters uit lijstfilter.ts (zoek, onderdeel, status, sortering, indeling).
 *
 * Rust door weglaten: onder `drempel` items tonen we alleen de teller, geen zoekveld
 * of chips. Een kleine lijst heeft geen bediening nodig.
 */

export interface ChipOptie {
  waarde: string;
  label: string;
  aantal?: number;
}

export interface ChipRij {
  param: Exclude<LijstParam, 'zoek' | 'sortering' | 'indeling'>;
  label: string;
  /** Label van de eerste chip die het filter weghaalt, zoals "Alles". */
  alles: string;
  alleAantal?: number;
  opties: ChipOptie[];
}

export interface Keuze {
  param: 'sortering' | 'indeling';
  label: string;
  opties: Record<string, string>;
  standaard: string;
}

export function LijstBediening(props: {
  pad: string;
  filter: LijstFilter;
  zoek: { label: string; placeholder: string };
  rijen?: ChipRij[];
  keuzes?: Keuze[];
  teller: { getoond: number; totaal: number; een: string; meer: string };
  /** Vanaf hoeveel items zoeken, chips en sorteren verschijnen. Standaard 7. */
  drempel?: number;
}) {
  const { pad, filter } = props;
  const standaard = Object.fromEntries((props.keuzes ?? []).map((k) => [k.param, k.standaard])) as Partial<Record<LijstParam, string>>;
  const url = (wijzig: Partial<Record<LijstParam, string | null>>) => lijstUrl(pad, filter, wijzig, standaard);
  const gefilterd = heeftLijstFilter(filter);
  const toon = gefilterd || props.teller.totaal >= (props.drempel ?? 7);
  const wis = url({ zoek: null, onderdeel: null, status: null });
  const teller = (
    <p class="lijst-teller" role="status">
      <strong>{tellerZin(props.teller.getoond, props.teller.totaal, props.teller.een, props.teller.meer)}</strong>
      {gefilterd ? (
        <a class="btn secondary klein" href={wis}>
          Filter wissen
        </a>
      ) : null}
    </p>
  );
  if (!toon) return <div class="lijst-bediening">{teller}</div>;
  return (
    <div class="lijst-bediening">
      <form class="lijst-zoek" method="get" action={pad} role="search">
        {(['onderdeel', 'status', 'sortering', 'indeling'] as const).map((k) => (filter[k] && filter[k] !== standaard[k] ? <input type="hidden" name={k} value={filter[k]} /> : null))}
        <label class="grow">
          <span class="sr-only">{props.zoek.label}</span>
          <input type="search" name="zoek" value={filter.zoek ?? ''} placeholder={props.zoek.placeholder} maxlength={100} />
        </label>
        <button class="btn secondary" type="submit">
          Zoeken
        </button>
      </form>
      {(props.rijen ?? []).map((r) => (
        <nav class="filters" aria-label={r.label}>
          <a href={url({ [r.param]: null })} aria-current={filter[r.param] ? undefined : 'page'}>
            {r.alles}
            {r.alleAantal !== undefined ? <span>{r.alleAantal}</span> : null}
          </a>
          {r.opties.map((o) => (
            <a href={url({ [r.param]: o.waarde })} aria-current={filter[r.param] === o.waarde ? 'page' : undefined}>
              {o.label}
              {o.aantal !== undefined ? <span>{o.aantal}</span> : null}
            </a>
          ))}
        </nav>
      ))}
      <div class="lijst-kop">
        {teller}
        {(props.keuzes ?? []).length ? (
          <div class="lijst-keuzes">
            {(props.keuzes ?? []).map((k) => {
              const actief = filter[k.param] ?? k.standaard;
              return (
                <nav class="segment" aria-label={k.label}>
                  {Object.entries(k.opties).map(([w, l]) => (
                    <a href={url({ [k.param]: w })} aria-selected={actief === w ? 'true' : 'false'}>
                      {l}
                    </a>
                  ))}
                </nav>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Eén groep in een ingedeelde lijst: kop met teller, één zin, en de inhoud. */
export function LijstGroep(props: { id: string; naam: string; aantal: number; zin: string; children?: Child; urgent?: number }) {
  return (
    <section class="lijst-groep" id={`groep-${props.id}`} aria-labelledby={`groep-${props.id}-kop`}>
      <div class="lijst-groep-kop">
        <h2 id={`groep-${props.id}-kop`}>
          {props.naam} <span class="lijst-groep-teller">{props.aantal}</span>
        </h2>
        {props.urgent ? <span class="small lijst-groep-urgent">{props.urgent} urgent</span> : null}
      </div>
      <p class="small muted">{props.zin}</p>
      {props.children}
    </section>
  );
}
