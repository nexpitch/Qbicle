/** @jsxImportSource hono/jsx */
import { helpagentCijfers, laadKennisbank, leerOverzicht, type LeerBron } from '@qbicle/assistent';
import { getal } from '../core/ops.ts';
import { Kpi, Status } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Helpagent in de cockpit (Erik, 2-12-2026): hoe vaak de helpagent antwoord gaf, waarom niet,
 * duimpjes, en de lessen voor de kennisbank (geschoonde vragen zonder organisatie).
 * De conceptagent schrijft daar wekelijks conceptartikelen bij; een mens keurt ze in de PR.
 * Zie docs/helpagent.md.
 */
const REDEN: Record<string, string> = {
  geen_bron: 'Geen artikel gevonden (geen AI gebruikt)',
  waarde_onbekend: 'Waarde stond niet in de bron',
  geen_geldige_bron: 'Geen geldige bron genoemd',
  model: 'Model wist het niet',
  cap: 'AI-vragen van de maand op',
  onbekend: 'Onbekend (van vóór de helpagent)',
};
const BRON: Record<LeerBron, string> = { weet_niet: 'weet niet', duim_omlaag: 'duim omlaag', zoeken: 'zoeken', support: 'naar support' };

const kennisbank = laadKennisbank();

export const helpagent: CockpitModule = {
  key: 'helpagent',
  nav: [{ key: 'helpagent', label: 'Helpagent', href: '/helpagent', icon: 'support', group: 'techniek', order: 45 }],
  register({ pages }, ctx) {
    pages.get('/helpagent/leervragen.json', async (c) => {
      const weken = Math.max(1, Math.min(26, Number(c.req.query('weken')) || 4));
      c.header('Content-Disposition', `attachment; filename="helpagent-leervragen-${new Date().toISOString().slice(0, 10)}.json"`);
      c.header('Cache-Control', 'no-store');
      return c.json(await leerOverzicht(ctx.cockpit.p.pool, kennisbank, { weken, max: 100 }));
    });
    pages.get('/helpagent', async (c) => {
      const pool = ctx.cockpit.p.pool;
      const [cijfers, lessen] = await Promise.all([helpagentCijfers(pool, 28), leerOverzicht(pool, kennisbank, { weken: 4, max: 25 })]);
      const pct = cijfers.vragen ? Math.round((cijfers.beantwoord / cijfers.vragen) * 100) : 0;
      const gaten = lessen.onderwerpen.filter((o) => !o.artikelZeker).length;
      return ctx.page(c, {
        title: 'Helpagent',
        active: 'helpagent',
        eyebrow: 'Techniek en support',
        children: (
          <>
            <section class="kpis" aria-label="Helpagent, laatste 28 dagen">
              <Kpi label="Vragen (28 dagen)" value={getal(cijfers.vragen)} sub={`€ ${(cijfers.kostenMicroEuro / 1e6).toFixed(2).replace('.', ',')} AI-kosten, ${getal(cijfers.naarSupport)} naar support`} />
              <Kpi label="Beantwoord met bron" value={cijfers.vragen ? `${pct}%` : '–'} sub={`${getal(cijfers.weetNiet)} keer "weet ik niet"`} tone={!cijfers.vragen ? 'unk' : pct >= 80 ? 'ok' : pct >= 60 ? 'warn' : 'crit'} />
              <Kpi label="Duimpjes" value={`${getal(cijfers.duimOp)} / ${getal(cijfers.duimOmlaag)}`} sub="omhoog / omlaag" tone={cijfers.duimOmlaag > cijfers.duimOp ? 'warn' : 'ok'} />
              <Kpi label="Lessen (4 weken)" value={getal(lessen.totaal)} sub={`${getal(gaten)} zonder passend artikel`} tone={gaten ? 'warn' : 'ok'} />
            </section>
            <div class="cols">
              <section class="card">
                <div class="card-head">
                  <h2>Waarom geen antwoord</h2>
                </div>
                {Object.keys(cijfers.perReden).length ? (
                  <ul class="feed">
                    {Object.entries(cijfers.perReden)
                      .sort((a, b) => b[1] - a[1])
                      .map(([r, n]) => (
                        <li>
                          <b>{getal(n)}</b> <span>{REDEN[r] ?? r}</span>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p class="small muted">Nog geen "weet ik niet" in de laatste 28 dagen.</p>
                )}
                <h3>Model</h3>
                <ul class="feed">
                  {Object.entries(cijfers.perModel).map(([m, n]) => (
                    <li>
                      <b>{getal(n)}</b> <span>{m}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section class="card">
                <div class="card-head">
                  <h2>Zo leert de helpagent</h2>
                </div>
                <p class="small">
                  Vragen zonder goed antwoord komen hier geschoond binnen: zonder organisatie of gebruiker, met domeinen, e-mailadressen en nummers vervangen. Elke maandag schrijft de conceptagent bij
                  de meest gestelde vragen een conceptartikel, alleen uit gevalideerde bronnen. Een mens keurt het in de PR; daarna kent de helpagent het antwoord.
                </p>
                <p class="small">
                  <a href="/helpagent/leervragen.json?weken=4">Download de lessen van 4 weken (JSON)</a>
                </p>
              </section>
            </div>
            <section class="card">
              <div class="card-head">
                <h2>Lessen voor de kennisbank (4 weken)</h2>
              </div>
              {lessen.onderwerpen.length ? (
                <div class="table-wrap">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>Vraag (geschoond)</th>
                        <th class="num">Aantal</th>
                        <th>Waar vandaan</th>
                        <th>Dichtstbijzijnde artikel</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lessen.onderwerpen.map((o) => (
                        <tr>
                          <td>{o.vraag}</td>
                          <td class="num">{getal(o.aantal)}</td>
                          <td>
                            {(Object.entries(o.bronnen) as [LeerBron, number][])
                              .map(([b, n]) => `${BRON[b]} ${n}`)
                              .join(', ')}
                          </td>
                          <td>
                            {o.artikel && o.artikelZeker ? (
                              <>
                                {o.artikel.titel}{' '}
                                {o.bronnen.duim_omlaag || o.bronnen.support ? <Status kind="warn">artikel schiet tekort</Status> : <Status kind="info">zoekwoorden toevoegen</Status>}
                              </>
                            ) : (
                              <Status kind="crit">gat in de kennisbank</Status>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p class="small muted">Nog geen lessen. Die komen zodra klanten vragen stellen waar geen goed antwoord op is.</p>
              )}
            </section>
          </>
        ),
      });
    });
  },
};
