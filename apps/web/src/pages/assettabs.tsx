/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';

/**
 * Rustige assetpagina (Erik, 30-11): bovenaan één status, daaronder de onderdelen als tabbladen
 * met elk één regel status. Details pas na een klik. Kleur alleen voor wat aandacht vraagt;
 * "niet gecontroleerd" krijgt een eigen, grijze stand en is nooit "in orde".
 *
 * Werkt zonder JavaScript: elk tabblad is een link met ?tab=..., de server toont dan dat
 * tabblad. app.js wisselt direct zonder herladen en houdt ?tab in de adresbalk bij.
 */

export type OnderdeelStand = 'crit' | 'warn' | 'ok' | 'niet' | 'info';

export interface AssetOnderdeel {
  key: string;
  titel: string;
  /** Eén korte regel, bijvoorbeeld "2 updates nodig" of "Niet gecontroleerd". */
  status: string;
  stand: OnderdeelStand;
  inhoud: Child;
}

export function kiesTab(items: AssetOnderdeel[], gevraagd: string | undefined): string {
  return items.find((o) => o.key === gevraagd)?.key ?? items[0]?.key ?? '';
}

export function AssetTabs(props: { items: AssetOnderdeel[]; actief: string }) {
  const { items, actief } = props;
  return (
    <div class="asset-onderdelen" id="onderdelen" data-tabs>
      <div class="asset-tabs" role="tablist" aria-label="Onderdelen">
        {items.map((o) => {
          const aan = o.key === actief;
          return (
            <a
              class={`asset-tab tab-${o.stand}`}
              role="tab"
              id={`tab-${o.key}`}
              href={`?tab=${o.key}#onderdelen`}
              data-tab={o.key}
              aria-controls={`paneel-${o.key}`}
              aria-selected={aan ? 'true' : 'false'}
              tabindex={aan ? 0 : -1}
            >
              <span class="asset-tab-titel">{o.titel}</span>
              <span class="asset-tab-status">
                {o.stand === 'crit' || o.stand === 'warn' ? <span class={`dot lvl-${o.stand}`} aria-hidden="true"></span> : null}
                {o.status}
              </span>
            </a>
          );
        })}
      </div>
      {items.map((o) => (
        <div class="asset-paneel stack-lg" role="tabpanel" id={`paneel-${o.key}`} aria-labelledby={`tab-${o.key}`} data-paneel={o.key} hidden={o.key !== actief}>
          {o.inhoud}
        </div>
      ))}
    </div>
  );
}

/**
 * Een lijst (plug-ins, thema's, serversoftware) ingeklapt tot één regel met de telling.
 * Standaard open als er iets urgents in staat; "niet te beoordelen" telt apart en nooit als in orde.
 */
export function Uitklapgroep(props: { titel: string; kinds: ('ok' | 'warn' | 'crit' | 'unk')[]; open?: boolean; children: Child }) {
  const tel = (k: string) => props.kinds.filter((x) => x === k).length;
  const crit = tel('crit');
  const aandacht = crit + tel('warn');
  const ok = tel('ok');
  const unk = tel('unk');
  const delen = [aandacht ? `${aandacht} met aandacht` : '', ok ? `${ok} in orde` : '', unk ? `${unk} niet te beoordelen` : ''].filter(Boolean);
  return (
    <details class="groep" open={props.open ?? crit > 0}>
      <summary>
        <span class="groep-titel">{props.titel}</span>
        <span class={`groep-tel${aandacht ? ' let-op' : ''}`}>{delen.join(' · ')}</span>
      </summary>
      {props.children}
    </details>
  );
}
