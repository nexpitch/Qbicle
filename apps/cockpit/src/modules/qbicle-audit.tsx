/** @jsxImportSource hono/jsx */
import { approveDeal, getDealRapportForStaff, listDealsForStaff, type Kleur } from '@qbicle/platform';
import { z } from 'zod';
import { datum, Empty, FormError, Status, type StatusKind } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Qbicle Audit: vier-ogen vóór oplevering. Een medewerker bekijkt het concept-rapport
 * van een deal en keurt het goed; pas dan zien de deelnemers het en loopt de bewaartermijn.
 * Medewerkers vallen onder de geheimhouding van Qbicle zelf.
 */

const KLEUR: Record<Kleur, StatusKind> = { rood: 'crit', oranje: 'warn', groen: 'ok', grijs: 'unk' };
const STATUS: Record<string, [StatusKind, string]> = {
  wacht_op_betaling: ['warn', 'Wacht op betaling'],
  scan_bezig: ['info', 'Scan loopt'],
  in_review: ['warn', 'Wacht op review'],
  opgeleverd: ['ok', 'Opgeleverd'],
  verwijderd: ['unk', 'Verwijderd'],
};
const FILTERS = [
  ['review', 'Wacht op review'],
  ['lopend', 'Lopend'],
  ['alle', 'Alle'],
] as const;

export const qbicleAudit: CockpitModule = {
  key: 'qbicle-audit',
  nav: [{ key: 'qbicle-audit', label: 'Qbicle Audit', href: '/qbicle-audit', icon: 'audit', group: 'klanten', order: 30 }],
  register({ pages, api }, ctx) {
    const p = ctx.cockpit.p;
    pages.get('/qbicle-audit', async (c) => {
      const f = c.req.query('filter');
      const filter = (FILTERS.find(([k]) => k === f)?.[0] ?? 'review') as 'review' | 'lopend' | 'alle';
      const deals = await listDealsForStaff(p.pool, filter);
      return ctx.page(c, {
        title: 'Qbicle Audit',
        active: 'qbicle-audit',
        eyebrow: 'M&A-deals',
        tabs: FILTERS.map(([k, label]) => [label, `/qbicle-audit?filter=${k}`, k === filter]),
        children: (
          <section class="card">
            {deals.length === 0 ? (
              <Empty title={filter === 'review' ? 'Niets te reviewen' : 'Geen deals in deze lijst'} />
            ) : (
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Deal</th>
                      <th>Doelonderneming</th>
                      <th>Besteld door</th>
                      <th>Domeinen</th>
                      <th>Status</th>
                      <th>Gestart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deals.map((d) => (
                      <tr>
                        <td>
                          <a href={`/qbicle-audit/${d.id}`}>{d.codenaam}</a>
                        </td>
                        <td>{d.doelNaam}</td>
                        <td>{d.bedrijf}</td>
                        <td>
                          {d.klaar}/{d.domeinen}
                          {d.mislukt ? ` (${d.mislukt} mislukt)` : ''}
                        </td>
                        <td>
                          <Status kind={STATUS[d.status]![0]}>{STATUS[d.status]![1]}</Status>
                        </td>
                        <td>{datum(d.aangemaaktOp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ),
      });
    });

    pages.get('/qbicle-audit/:id', async (c) => {
      const { deal, rapport: r, bedrijf } = await getDealRapportForStaff(p, c.req.param('id'));
      return ctx.page(c, {
        title: `${deal.codenaam}: ${deal.doelNaam ?? ''}`,
        active: 'qbicle-audit',
        eyebrow: `Qbicle Audit · ${bedrijf}`,
        children: (
          <>
            <section class="card stack">
              <p>
                <Status kind={STATUS[deal.status]![0]}>{STATUS[deal.status]![1]}</Status> {deal.domeinen.join(', ')}
              </p>
              <h2>
                Deal Risk Score {r.score} / 100 · {r.dekkingPct}% gecontroleerd
              </h2>
              <p>{r.zin}</p>
              <p>
                Herstelkosten: €{r.herstelTotaal.euroLaag.toLocaleString('nl-NL')} tot €{r.herstelTotaal.euroHoog.toLocaleString('nl-NL')}
              </p>
              <ul>
                {r.tegels.map((t) => (
                  <li>
                    <Status kind={KLEUR[t.kleur]}>{t.titel}</Status> {t.zin}
                  </li>
                ))}
              </ul>
            </section>
            <section class="card stack">
              <h2>Red flags ({r.redFlags.length})</h2>
              {r.redFlags.map((f) => (
                <div>
                  <p>
                    <Status kind={f.kleur === 'rood' ? 'crit' : 'warn'}>{f.titel}</Status> {f.herstel.urenLaag}-{f.herstel.urenHoog} uur
                  </p>
                  <ul class="small">
                    {f.bewijs.map((b) => (
                      <li>
                        {b.asset}: {b.detail} ({b.zekerheid})
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
            <section class="card stack">
              <h2>Domeinen</h2>
              <ul>
                {r.domeinen.map((d) => (
                  <li>
                    {d.domein}: {d.stand}
                    {d.uitleg ? ` · ${d.uitleg}` : ''}
                  </li>
                ))}
              </ul>
            </section>
            {deal.status === 'in_review' ? (
              <form class="card stack" data-api={`/api/qbicle-audit/${deal.id}/goedkeuren`} data-next="/qbicle-audit">
                <h2>Goedkeuren en opleveren</h2>
                <p class="small">
                  Controleer de red flags, de herstelkosten en de dekking. Na goedkeuring zien de deelnemers het rapport en krijgen ze een mail. De
                  bewaartermijn ({deal.bewaarDagen} dagen) gaat dan in.
                </p>
                <FormError />
                <label>
                  Notitie (intern, optioneel)
                  <textarea name="notitie" maxlength={2000}></textarea>
                </label>
                <button class="btn" type="submit">
                  Goedkeuren en opleveren
                </button>
              </form>
            ) : null}
          </>
        ),
      });
    });

    api.post('/qbicle-audit/:id/goedkeuren', async (c) => {
      ctx.require(c, 'klanten.beheren');
      const b = await ctx.body(c, z.object({ notitie: z.string().max(2000).nullish() }));
      const actor = c.get('actor');
      await approveDeal(p, { ...actor, userId: c.get('staff').user.id }, c.req.param('id'), b.notitie ?? null);
      return c.json({ ok: true });
    });
  },
};
