/** @jsxImportSource hono/jsx */
import { bronnenOverzicht, type BronnenOverzicht, type BronStand } from '@qbicle/ops';
import { datum, Kpi, Status, type StatusKind } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Bronnen (Erik, 2-12-2026): zijn alle lijsten, databases en regels die Qbicle gebruikt nog actueel?
 * Leest config/bronnen.json; de wekelijkse workflow en de agent bronnenbeheer zetten de
 * controledatums. Werkwijze en wie wat goedkeurt: docs/bronnen.md.
 */
const TOON: Record<BronStand, StatusKind> = { actueel: 'ok', binnenkort: 'warn', verlopen: 'crit' };
const LABEL: Record<BronStand, string> = { actueel: 'Actueel', binnenkort: 'Binnenkort', verlopen: 'Verlopen' };

function overzicht(): BronnenOverzicht | null {
  try {
    return bronnenOverzicht();
  } catch {
    return null;
  }
}

/** Melding op het cockpit-overzicht: één regel als alles actueel is, een rode banner als een bron verlopen is. */
export function BronnenAlert(props: { o?: BronnenOverzicht | null; stil?: boolean }) {
  const o = props.o === undefined ? overzicht() : props.o;
  if (o && o.verlopen === 0)
    return props.stil ? null : (
      <p class="small muted" data-bronnen-stand>
        Bronnen: {o.actueel} van {o.totaal} actueel{o.binnenkort ? `, ${o.binnenkort} binnenkort te controleren` : ''}. <a href="/bronnen">Bekijk</a>
      </p>
    );
  return (
    <p class="banner b-crit" role="status" data-bronnen-alert>
      <Status kind="crit">{o ? `${o.verlopen} ${o.verlopen === 1 ? 'bron' : 'bronnen'} verlopen` : 'Bronnenregister onleesbaar'}</Status>
      <span>{o ? 'Controle te laat; check de wekelijkse workflow of laat de agent bronnenbeheer ze nalopen.' : 'config/bronnen.json is niet geldig.'}</span>
      <a href="/bronnen">Bekijk</a>
    </p>
  );
}

export const bronnen: CockpitModule = {
  key: 'bronnen',
  nav: [{ key: 'bronnen', label: 'Bronnen', href: '/bronnen', icon: 'bron', group: 'techniek', order: 25 }],
  register({ pages }, ctx) {
    pages.get('/bronnen', (c) => {
      const o = overzicht();
      return ctx.page(c, {
        title: 'Bronnen',
        active: 'bronnen',
        eyebrow: 'Techniek',
        children: !o ? (
          <BronnenAlert o={null} />
        ) : (
          <>
            <BronnenAlert o={o} stil />
            <section class="kpis" aria-label="Stand van de bronnen">
              <Kpi label="Actueel" value={`${o.actueel} van ${o.totaal}`} sub={o.actueel === o.totaal ? 'alle bronnen op tijd gecontroleerd' : 'gecontroleerd binnen de vaste herhaling'} tone={o.verlopen ? 'crit' : o.binnenkort ? 'warn' : 'ok'} />
              <Kpi label="Binnenkort" value={String(o.binnenkort)} sub="controle binnen 3 dagen" tone={o.binnenkort ? 'warn' : 'ok'} />
              <Kpi label="Verlopen" value={String(o.verlopen)} sub="controle te laat" tone={o.verlopen ? 'crit' : 'ok'} />
            </section>
            <section class="card">
              <div class="card-head">
                <h2>Alle bronnen</h2>
                <span class="small">Snapshots ververst de wekelijkse workflow; de rest loopt de agent bronnenbeheer na. Wat score, juridische tekst of kosten raakt, keurt een mens.</span>
              </div>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Bron</th>
                      <th>Stand</th>
                      <th>Laatst gecontroleerd</th>
                      <th>Volgende uiterlijk</th>
                      <th>Eigenaar</th>
                      <th>Licentie</th>
                      <th>Automatisch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.lijst.map((s) => (
                      <tr>
                        <td>
                          {/^https?:\/\//.test(s.bron.url) ? (
                            <a href={s.bron.url} rel="noopener noreferrer" target="_blank">
                              {s.bron.naam}
                            </a>
                          ) : (
                            s.bron.naam
                          )}
                          <span class="sub">{s.bron.waarvoor}</span>
                        </td>
                        <td>
                          <Status kind={TOON[s.stand]}>{LABEL[s.stand]}</Status>
                        </td>
                        <td class="nowrap">{datum(s.bron.laatsteControle)}</td>
                        <td class="nowrap">{datum(s.volgende)}</td>
                        <td>{s.bron.eigenaar}</td>
                        <td>
                          {s.bron.licentie}
                          {s.bron.kosten ? <span class="sub">{s.bron.kosten}</span> : null}
                        </td>
                        <td>{s.bron.automatisch ? 'Ja, als alle validaties slagen' : 'Nee, een mens keurt'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p class="small muted">Register: config/bronnen.json. Werkwijze: docs/bronnen.md.</p>
            </section>
          </>
        ),
      });
    });
  },
};
