/** @jsxImportSource hono/jsx */
import {
  getOfferte,
  listOffertes,
  loadContact,
  OFFERTE_STATUS_LABEL,
  OFFERTE_STATUSSEN,
  verwijderOfferte,
  werkOfferteBij,
  type OfferteStatus,
} from '@qbicle/platform';
import { z } from 'zod';
import { can } from '../core/roles.ts';
import { datum, datumTijd, Empty, FormError, Status, type StatusKind } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Offerte-aanvragen van groepen en holdings (pakkettenpagina, "Een groep of holding?").
 * Persoonsgegevens van iemand zonder account: alleen voor dit voorstel, en weg na de
 * bewaartermijn (config/contact.json) of eerder met de knop Verwijderen.
 */

const KIND: Record<OfferteStatus, StatusKind> = { nieuw: 'warn', contact: 'info', voorstel: 'info', klant: 'ok', geen_match: 'unk' };
const FILTERS = [
  ['open', 'Open'],
  ['alle', 'Alle'],
] as const;

export const offertes: CockpitModule = {
  key: 'offertes',
  nav: [{ key: 'offertes', label: 'Offerte-aanvragen', href: '/offertes', icon: 'bedrijf', group: 'klanten', order: 25 }],
  register({ pages, api }, ctx) {
    const p = ctx.cockpit.p;

    pages.get('/offertes', async (c) => {
      const filter = c.req.query('filter') === 'alle' ? 'alle' : 'open';
      const lijst = await listOffertes(p.pool, filter);
      const bewaar = loadContact().offerte.bewaarMaanden;
      return ctx.page(c, {
        title: 'Offerte-aanvragen',
        active: 'offertes',
        eyebrow: 'Groepen en holdings',
        tabs: FILTERS.map(([k, label]) => [label, `/offertes?filter=${k}`, k === filter]),
        children: (
          <section class="card stack">
            <p class="small muted">Aanvragen die geen klant worden, verdwijnen {bewaar} maanden na de laatste wijziging vanzelf.</p>
            {lijst.length === 0 ? (
              <Empty title={filter === 'open' ? 'Geen open aanvragen' : 'Nog geen aanvragen'} />
            ) : (
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Bedrijf</th>
                      <th>Naam</th>
                      <th>Domeinen</th>
                      <th>Wil</th>
                      <th>Status</th>
                      <th>Binnen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lijst.map((o) => (
                      <tr>
                        <td>
                          <a href={`/offertes/${o.id}`}>{o.bedrijf}</a>
                        </td>
                        <td>{o.naam}</td>
                        <td>{o.domeinen ?? '–'}</td>
                        <td>{o.voorkeur === 'gesprek' ? 'Eerst gesprek' : 'Voorstel'}</td>
                        <td>
                          <Status kind={KIND[o.status]}>{OFFERTE_STATUS_LABEL[o.status]}</Status>
                        </td>
                        <td>{datum(o.aangemaaktOp)}</td>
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

    pages.get('/offertes/:id', async (c) => {
      const o = await getOfferte(p.pool, c.req.param('id'));
      const mag = can(c.get('staff').role, 'klanten.beheren');
      return ctx.page(c, {
        title: o.bedrijf,
        active: 'offertes',
        eyebrow: 'Offerte-aanvraag',
        children: (
          <>
            <section class="card stack">
              <p>
                <Status kind={KIND[o.status]}>{OFFERTE_STATUS_LABEL[o.status]}</Status> {o.voorkeur === 'gesprek' ? 'Wil eerst een kort gesprek of afspraak.' : 'Wil een voorstel.'}
              </p>
              <dl class="kv">
                <dt>Naam</dt>
                <dd>{o.naam}</dd>
                <dt>Bedrijf</dt>
                <dd>{o.bedrijf}</dd>
                <dt>E-mail</dt>
                <dd>
                  <a href={`mailto:${o.email}`}>{o.email}</a>
                </dd>
                <dt>Telefoon</dt>
                <dd>{o.telefoon ? <a href={`tel:${o.telefoon.replace(/[^\d+]/g, '')}`}>{o.telefoon}</a> : 'Niet opgegeven'}</dd>
                <dt>Domeinen</dt>
                <dd>{o.domeinen ?? 'Niet opgegeven'}</dd>
                <dt>Werkmaatschappijen of vestigingen</dt>
                <dd>{o.werkmaatschappijen ?? 'Niet opgegeven'}</dd>
                <dt>Via</dt>
                <dd>
                  {o.bron} ({o.taal === 'en' ? 'Engels' : 'Nederlands'})
                </dd>
                <dt>Binnen</dt>
                <dd>{datumTijd(o.aangemaaktOp)}</dd>
                {o.behandeldDoor ? (
                  <>
                    <dt>Laatst bijgewerkt</dt>
                    <dd>
                      {datumTijd(o.bijgewerktOp)} door {o.behandeldDoor}
                    </dd>
                  </>
                ) : null}
              </dl>
              <h2>Toelichting</h2>
              <p class="pre-wrap">{o.toelichting ?? 'Geen toelichting.'}</p>
            </section>
            {mag ? (
              <form class="card stack" data-api={`/api/offertes/${o.id}`} data-next={`/offertes/${o.id}`}>
                <h2>Bijwerken</h2>
                <FormError />
                <label>
                  Status
                  <select name="status">
                    {OFFERTE_STATUSSEN.map((s) => (
                      <option value={s} selected={s === o.status}>
                        {OFFERTE_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Notitie (intern)
                  <textarea name="notitie" maxlength={4000} rows={4}>
                    {o.notitie ?? ''}
                  </textarea>
                </label>
                <button class="btn" type="submit">
                  Opslaan
                </button>
              </form>
            ) : null}
            {mag ? (
              <form
                class="card stack"
                data-api={`/api/offertes/${o.id}/verwijderen`}
                data-next="/offertes"
                data-bevestig="Deze aanvraag en alle gegevens van de aanvrager definitief verwijderen?"
              >
                <h2>Verwijderen</h2>
                <p class="small">Op verzoek van de aanvrager, bij spam, of als de gegevens niet meer nodig zijn.</p>
                <FormError />
                <button class="btn danger" type="submit">
                  Verwijderen
                </button>
              </form>
            ) : null}
          </>
        ),
      });
    });

    api.post('/offertes/:id', async (c) => {
      ctx.require(c, 'klanten.beheren');
      const b = await ctx.body(c, z.object({ status: z.enum(OFFERTE_STATUSSEN as [OfferteStatus, ...OfferteStatus[]]), notitie: z.string().max(4000).nullish() }));
      await werkOfferteBij(p, { ...c.get('actor'), userId: c.get('staff').user.id }, c.req.param('id'), { status: b.status, notitie: b.notitie ?? null });
      return c.json({ ok: true });
    });

    api.post('/offertes/:id/verwijderen', async (c) => {
      ctx.require(c, 'klanten.beheren');
      await verwijderOfferte(p, { ...c.get('actor'), userId: c.get('staff').user.id }, c.req.param('id'));
      return c.json({ ok: true });
    });
  },
};
