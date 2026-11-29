/** @jsxImportSource hono/jsx */
import { opsAudit } from '@qbicle/ops';
import { PlatformError } from '@qbicle/platform';
import { accepteer, laatsteRondes, openBevindingen, rondeLog, type Ernst } from '@qbicle/pentest';
import { z } from 'zod';
import { opsActor } from '../core/ops.ts';
import { can } from '../core/roles.ts';
import { datumTijd, Empty, FormError, Kpi, Status, type StatusKind } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Techniek → Beveiliging: uitkomsten van de periodieke beveiligingstest van
 * Qbicle zelf (packages/pentest). Lezen voor iedereen in de cockpit; een
 * bevinding bewust accepteren (met reden en einddatum) alleen de beheerder.
 */

const TOON: Record<Ernst, [string, StatusKind]> = {
  kritiek: ['Kritiek', 'crit'],
  hoog: ['Hoog', 'crit'],
  middel: ['Middel', 'warn'],
  laag: ['Laag', 'info'],
  info: ['Info', 'info'],
};

const fp = z.string().regex(/^[0-9a-f]{24}$/);
const uuid = z.uuid();

export const beveiliging: CockpitModule = {
  key: 'beveiliging',
  nav: [{ key: 'beveiliging', label: 'Beveiliging', href: '/beveiliging', icon: 'slot', group: 'techniek', order: 40 }],
  register({ pages, api }, ctx) {
    const pool = () => ctx.cockpit.p.pool;

    pages.get('/beveiliging', async (c) => {
      const [open, rondes] = await Promise.all([openBevindingen(pool()), laatsteRondes(pool(), 15)]);
      const laatst = rondes[0];
      const mag = can(c.get('staff').role, 'medewerkers.beheren');
      const telOpen = (e: Ernst) => open.filter((b) => b.severity === e && !(b.accepted_until && b.accepted_until >= new Date().toISOString().slice(0, 10))).length;
      const ernstig = telOpen('kritiek') + telOpen('hoog');
      return ctx.page(c, {
        title: 'Beveiliging',
        active: 'beveiliging',
        eyebrow: 'Techniek en support',
        children: (
          <>
            <section class="kpis">
              <Kpi label="Kritiek en hoog open" value={String(ernstig)} tone={ernstig ? 'crit' : 'ok'} />
              <Kpi label="Middel open" value={String(telOpen('middel'))} tone={telOpen('middel') ? 'warn' : 'ok'} />
              <Kpi label="Laatste test" value={laatst ? datumTijd(laatst.finished_at) : 'Nog nooit'} sub={laatst ? `${laatst.environments.join(', ')} · ${laatst.request_count} verzoeken` : 'Draai npm run pentest'} tone={laatst ? 'info' : 'warn'} />
            </section>
            <section class="card">
              <div class="card-head">
                <h2>Open bevindingen</h2>
              </div>
              <p class="muted small">
                De test raakt alleen onze eigen omgevingen uit config/pentest-scope.json, logt elk verzoek en ziet geen klantgegevens. Opgelost = bij een volgende test niet meer gezien.
              </p>
              {open.length === 0 ? (
                <Empty title="Geen open bevindingen" />
              ) : (
                <div class="table-wrap">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>Ernst</th>
                        <th>Doel</th>
                        <th>Bevinding</th>
                        <th>Sinds</th>
                        {mag ? <th>Accepteren</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {open.map((b) => (
                        <tr>
                          <td>
                            <Status kind={TOON[b.severity][1]}>{TOON[b.severity][0]}</Status>
                          </td>
                          <td class="nowrap">{b.target}</td>
                          <td>
                            <strong>{b.title}</strong>
                            <div class="muted small">
                              {b.detail}
                              {b.owasp ? ` (${b.owasp})` : ''}
                            </div>
                            {b.evidence ? <code class="small">{b.evidence}</code> : null}
                            {b.accepted_until ? (
                              <div class="small">
                                Geaccepteerd tot {b.accepted_until}: {b.accepted_reason}
                              </div>
                            ) : null}
                          </td>
                          <td class="nowrap">{datumTijd(b.first_seen_at)}</td>
                          {mag ? (
                            <td>
                              {b.accepted_until ? null : (
                                <form class="stack" data-api={`/api/beveiliging/${b.fingerprint}/accepteren`}>
                                  <FormError />
                                  <input name="reden" required maxlength={500} placeholder="Reden" aria-label="Reden" />
                                  <input name="tot" type="date" required aria-label="Tot en met" />
                                  <button class="btn secondary sm" type="submit">
                                    Accepteren
                                  </button>
                                </form>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section class="card">
              <h2>Laatste tests</h2>
              {rondes.length === 0 ? (
                <Empty title="Nog geen tests opgeslagen">De nachtelijke CI-run en npm run pentest -- --opslaan komen hier.</Empty>
              ) : (
                <div class="table-wrap">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>Klaar</th>
                        <th>Bron</th>
                        <th>Omgeving</th>
                        <th class="num">Verzoeken</th>
                        <th>Uitkomst</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rondes.map((r) => (
                        <tr>
                          <td class="nowrap">{datumTijd(r.finished_at)}</td>
                          <td>{r.trigger}</td>
                          <td>{r.environments.join(', ')}</td>
                          <td class="num">{r.request_count}</td>
                          <td class="small">
                            {(['kritiek', 'hoog', 'middel', 'laag'] as Ernst[]).map((e) => `${TOON[e][0]} ${r.counts[e] ?? 0}`).join(' · ')}
                            {r.targets.some((d) => d.checks.some((k) => k.status === 'fout')) ? <span class="tag">controle mislukt</span> : null}
                          </td>
                          <td>
                            <a class="small" href={`/beveiliging/rondes/${r.id}`}>
                              Verzoeken
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ),
      });
    });

    pages.get('/beveiliging/rondes/:id', async (c) => {
      const id = c.req.param('id');
      if (!uuid.safeParse(id).success) throw new PlatformError('niet_gevonden', 'Deze test bestaat niet.');
      const log = await rondeLog(pool(), id);
      if (!log) throw new PlatformError('niet_gevonden', 'Deze test bestaat niet.');
      return ctx.page(c, {
        title: 'Verzoeken van de beveiligingstest',
        active: 'beveiliging',
        eyebrow: 'Beveiliging',
        children: (
          <section class="card">
            <p class="muted small">Elk verzoek dat de test deed. Alleen methode, pad, status en duur; nooit antwoorden of cookies.</p>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Tijd</th>
                    <th>Doel</th>
                    <th>Methode</th>
                    <th>Pad</th>
                    <th class="num">Status</th>
                    <th class="num">ms</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((l) => (
                    <tr>
                      <td class="nowrap">{datumTijd(l.at)}</td>
                      <td>{l.doel}</td>
                      <td>{l.methode}</td>
                      <td>
                        <code class="small">{l.url}</code>
                      </td>
                      <td class="num">{l.status ?? l.fout ?? ''}</td>
                      <td class="num">{l.ms}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ),
      });
    });

    api.post('/beveiliging/:fp/accepteren', async (c) => {
      ctx.require(c, 'medewerkers.beheren');
      const f = c.req.param('fp');
      if (!fp.safeParse(f).success) throw new PlatformError('niet_gevonden', 'Deze bevinding bestaat niet.');
      const { reden, tot } = await ctx.body(c, z.object({ reden: z.string().trim().min(5).max(500), tot: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }));
      const actor = opsActor(c);
      if (!(await accepteer(pool(), f, actor.userId, reden, tot))) {
        throw new PlatformError('ongeldige_invoer', 'Kies een einddatum vanaf vandaag en uiterlijk over 90 dagen.');
      }
      await opsAudit(pool(), actor, { action: 'ops.beveiliging_geaccepteerd', subject: f, detail: { tot, reden: reden.slice(0, 120) } });
      return c.json({ ok: true });
    });
  },
};
