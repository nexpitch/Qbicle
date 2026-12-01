/** @jsxImportSource hono/jsx */
import {
  INCIDENT_ERNST,
  INCIDENT_STATUS,
  INCIDENT_STATUS_LABEL,
  lijstIncidenten,
  meldIncident,
  ONDERDEEL_NAAM,
  ONDERDELEN,
  STAND_LABEL,
  systeemStatus,
  werkIncidentBij,
  type Stand,
} from '@qbicle/ops';
import { notFound } from '@qbicle/platform';
import { z } from 'zod';
import { opsActor, opsContext } from '../core/ops.ts';
import { can } from '../core/roles.ts';
import { datumTijd, Empty, FormError, Status, type StatusKind } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

const uuid = z.uuid();
const TOON: Record<Stand, StatusKind> = { werkt: 'ok', verstoord: 'warn', storing: 'crit', onbekend: 'unk' };
const ERNST_LABEL: Record<(typeof INCIDENT_ERNST)[number], string> = { verstoord: 'Verstoord', storing: 'Storing', onderhoud: 'Onderhoud' };

const nieuw = z.object({
  titel: z.string().max(200),
  onderdelen: z.union([z.array(z.string().max(20)).max(10), z.string().max(20)]).transform((v) => (Array.isArray(v) ? v : [v])),
  ernst: z.enum(INCIDENT_ERNST),
  tekst: z.string().max(3000),
  gepland: z.string().max(4).optional(),
});
const bijwerken = z.object({ status: z.enum(INCIDENT_STATUS), tekst: z.string().max(3000) });

/**
 * Systeemstatus: wat klanten op /status zien, en hier meld je storingen en onderhoud.
 * De metingen zelf komen uit Gezondheid (scans, mail, fouten); incidenten schrijft een mens.
 * Alles wat je hier typt is openbaar: noem nooit klanten, domeinen of e-mailadressen.
 */
export const status: CockpitModule = {
  key: 'status',
  nav: [{ key: 'status', label: 'Systeemstatus', href: '/status', icon: 'audit', group: 'techniek', order: 25 }],
  register({ pages, api }, ctx) {
    const ops = () => opsContext(ctx.cockpit);

    pages.get('/status', async (c) => {
      const [s, lijst] = await Promise.all([systeemStatus(ops()), lijstIncidenten(ops().pool, 30)]);
      const mag = can(c.get('staff').role, 'support.beheren');
      const open = lijst.filter((i) => !i.opgelostOp);
      const klaar = lijst.filter((i) => i.opgelostOp);
      return ctx.page(c, {
        title: 'Systeemstatus',
        active: 'status',
        eyebrow: 'Techniek en support',
        children: (
          <>
            <div class={`banner b-${TOON[s.stand] === 'unk' ? 'warn' : TOON[s.stand]}`} role="status">
              <Status kind={TOON[s.stand]}>{STAND_LABEL[s.stand]}</Status>
              <span class="small">
                {s.zin} Zo zien klanten het op de openbare statuspagina (/status in de klantomgeving).
              </span>
            </div>

            <section class="card">
              <h2>Onderdelen (gemeten)</h2>
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Onderdeel</th>
                      <th>Stand</th>
                      <th>Wat klanten lezen</th>
                      <th>Gebaseerd op</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.onderdelen.map((o) => (
                      <tr>
                        <td>{o.naam}</td>
                        <td>
                          <Status kind={TOON[o.stand]}>{STAND_LABEL[o.stand]}</Status>
                        </td>
                        <td>{o.zin}</td>
                        <td class="small">{o.gemeten}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section class="card">
              <h2>Lopende meldingen</h2>
              {open.length === 0 ? <Empty title="Geen lopende storingen of gepland onderhoud" /> : null}
              {open.map((i) => (
                <article class="stack-sm">
                  <h3>
                    {i.titel} <Status kind={i.ernst === 'storing' ? 'crit' : i.ernst === 'verstoord' ? 'warn' : 'info'}>{ERNST_LABEL[i.ernst]}</Status>
                  </h3>
                  <p class="small">
                    {i.onderdelen.map((o) => ONDERDEEL_NAAM[o]).join(', ')} · sinds {datumTijd(i.begonOp)} · {INCIDENT_STATUS_LABEL[i.status]}
                  </p>
                  <ul class="small">
                    {i.updates.map((u) => (
                      <li>
                        {datumTijd(u.op)}: <b>{INCIDENT_STATUS_LABEL[u.status]}</b>. {u.tekst}
                      </li>
                    ))}
                  </ul>
                  {mag ? (
                    <form class="stack" data-api={`/api/status/${i.id}`}>
                      <FormError />
                      <div class="row">
                        <label>
                          Nieuwe stand
                          <select name="status">
                            {INCIDENT_STATUS.map((x) => (
                              <option value={x} selected={x === i.status}>
                                {INCIDENT_STATUS_LABEL[x]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label>
                        Update voor klanten (openbaar)
                        <textarea name="tekst" required maxlength={2000}></textarea>
                      </label>
                      <div>
                        <button class="btn secondary" type="submit">
                          Update plaatsen
                        </button>
                      </div>
                    </form>
                  ) : null}
                </article>
              ))}
            </section>

            {mag ? (
              <section class="card narrow" id="openbaar">
                <h2>Storing of onderhoud melden</h2>
                <p class="small">
                  Dit verschijnt direct op de openbare statuspagina. Schrijf in gewone taal wat klanten merken. Noem nooit klanten, domeinen of e-mailadressen.
                </p>
                <form class="stack" data-api="/api/status" data-next="/status">
                  <FormError />
                  <label>
                    Titel (wat merkt de klant?)
                    <input name="titel" required maxlength={140} placeholder="Scans lopen vertraging op" />
                  </label>
                  <fieldset>
                    <legend>Onderdelen</legend>
                    {ONDERDELEN.map((o) => (
                      <label class="check">
                        <input type="checkbox" name="onderdelen" value={o} /> {ONDERDEEL_NAAM[o]}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    Ernst
                    <select name="ernst">
                      {INCIDENT_ERNST.map((e) => (
                        <option value={e}>{ERNST_LABEL[e]}</option>
                      ))}
                    </select>
                  </label>
                  <label class="check">
                    <input type="checkbox" name="gepland" value="ja" /> Gepland onderhoud (nog niet begonnen)
                  </label>
                  <label>
                    Eerste update (openbaar)
                    <textarea name="tekst" required maxlength={2000} placeholder="We zien dat scans langer duren. We zoeken uit waarom."></textarea>
                  </label>
                  <div>
                    <button class="btn" type="submit">
                      Op de statuspagina zetten
                    </button>
                  </div>
                </form>
              </section>
            ) : null}

            <section class="card">
              <h2>Afgerond</h2>
              {klaar.length === 0 ? (
                <Empty title="Nog niets afgerond" />
              ) : (
                <ul class="small">
                  {klaar.map((i) => (
                    <li>
                      {datumTijd(i.begonOp)}: {i.titel} ({ERNST_LABEL[i.ernst]}, opgelost {datumTijd(i.opgelostOp)})
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ),
      });
    });

    api.post('/status', async (c) => {
      ctx.require(c, 'support.beheren');
      const b = await ctx.body(c, nieuw);
      const id = await meldIncident(ops(), opsActor(c), { ...b, gepland: b.gepland === 'ja' });
      return c.json({ id }, 201);
    });

    api.post('/status/:id', async (c) => {
      ctx.require(c, 'support.beheren');
      const id = c.req.param('id');
      if (!uuid.safeParse(id).success) throw notFound('Deze melding');
      const b = await ctx.body(c, bijwerken);
      await werkIncidentBij(ops(), opsActor(c), id, b);
      return c.json({ ok: true });
    });
  },
};
