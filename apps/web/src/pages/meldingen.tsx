/** @jsxImportSource hono/jsx */
import { MELDING_GROEP_LABEL, type Notificatie, type Notificaties } from '@qbicle/platform';
import { controleTijd, FormError, Layout, Waarom, type NavOrg, type PageUser } from '../layout.tsx';

const SOORT_TEKEN: Record<Notificatie['soort'], 'crit' | 'warn' | 'unk' | 'ok'> = {
  urgent: 'crit',
  bewaking: 'warn',
  herinnering: 'warn',
  herbeoordelen: 'warn',
  koppeling: 'warn',
  scan: 'ok',
};

/**
 * Meldingen: rustig, gegroepeerd, nieuwste eerst. Eén zin per melding, één klik naar de plek.
 * Openen = gelezen (app.js stuurt dat mee, zonder JavaScript met de knop "Gelezen").
 */
export function MeldingenPage(props: { user: PageUser; org: NavOrg; m: Notificaties }) {
  const { m, org } = props;
  const groepen = (['aandacht', 'info'] as const).map((g) => ({ g, items: m.items.filter((x) => x.groep === g) })).filter((x) => x.items.length);
  const api = `/api/v1/organisaties/${org.id}/meldingen/gelezen`;
  return (
    <Layout title="Meldingen" user={props.user} org={org} active="meldingen">
      <section class="meldingen-kop">
        <div>
          <h1>Meldingen</h1>
          <p class="muted">
            {m.ongelezen === 0 ? 'Je bent bij.' : m.ongelezen === 1 ? 'Eén nieuwe melding.' : `${m.ongelezen} nieuwe meldingen.`}{' '}
            <Waarom artikel="meldingen">Wat staat hier?</Waarom>
          </p>
        </div>
        {m.ongelezen > 0 ? (
          <form data-api={api} data-method="POST">
            <button class="btn secondary" type="submit">
              Alles gelezen
            </button>
            <FormError />
          </form>
        ) : null}
      </section>

      {groepen.length === 0 ? (
        <section class="card notif-leeg">
          <h2>Niets nieuws</h2>
          <p>Zodra er iets is dat aandacht vraagt, zoals een nieuwe urgente bevinding of een herinnering, zie je het hier en bij het belletje.</p>
        </section>
      ) : (
        groepen.map(({ g, items }) => (
          <section class="card meldingen-groep" aria-labelledby={`groep-${g}`}>
            <h2 id={`groep-${g}`}>{MELDING_GROEP_LABEL[g]}</h2>
            <ul class="notif-lijst">
              {items.map((x) => (
                <li class={`notif${x.gelezen ? ' is-gelezen' : ''}`}>
                  <span class={`dot lvl-${SOORT_TEKEN[x.soort]}`} aria-hidden="true"></span>
                  <a class="notif-link" href={x.href} data-melding-open={x.gelezen ? undefined : x.sleutel} data-melding-api={x.gelezen ? undefined : api}>
                    <span class="notif-titel">
                      {x.gelezen ? null : <span class="sr-only">Nieuw: </span>}
                      {x.titel}
                    </span>
                    <span class="notif-meta">
                      {x.over ? `${x.over} · ` : ''}
                      {controleTijd(x.at)}
                    </span>
                  </a>
                  {x.gelezen ? null : (
                    <form data-api={api} class="notif-gelezen">
                      <input type="hidden" name="sleutel" value={x.sleutel} />
                      <button class="linkbtn" type="submit" aria-label={`Markeer als gelezen: ${x.titel}`}>
                        Gelezen
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <section class="card meldingen-mail" id="mail">
        <div>
          <h2>Mail bij meldingen</h2>
          <p class="muted">
            {m.mail
              ? 'Aan. We mailen je bij herinneringen, de eerste scan, afwijkingen die de bewaking ziet en veranderingen bij domeinen die op het jouwe lijken.'
              : 'Uit. Je ziet meldingen alleen hier en bij het belletje.'}{' '}
            Dit geldt alleen voor jou.
          </p>
        </div>
        <form data-api="/api/v1/ik/meldingen-mail" data-method="PUT">
          <input type="hidden" name="aan" value={m.mail ? 'nee' : 'ja'} />
          <button class={`schakelaar${m.mail ? ' is-aan' : ''}`} type="submit" role="switch" aria-checked={m.mail ? 'true' : 'false'} aria-label="Mail bij meldingen">
            <span aria-hidden="true"></span>
          </button>
          <FormError />
        </form>
      </section>

      <section class="card meldingen-mail" id="weekmail">
        <div>
          <h2>Weekmail “Maandag één ding”</h2>
          <p class="muted">
            {m.weekmail
              ? 'Aan. Elke maandagochtend één mail met het belangrijkste dat je deze week oppakt. Is alles in orde, dan hoor je dat één keer per maand.'
              : 'Uit. Je krijgt op maandag geen samenvatting.'}{' '}
            Dit geldt alleen voor jou.
          </p>
        </div>
        <form data-api="/api/v1/ik/weekmail" data-method="PUT">
          <input type="hidden" name="aan" value={m.weekmail ? 'nee' : 'ja'} />
          <button class={`schakelaar${m.weekmail ? ' is-aan' : ''}`} type="submit" role="switch" aria-checked={m.weekmail ? 'true' : 'false'} aria-label="Weekmail Maandag één ding">
            <span aria-hidden="true"></span>
          </button>
          <FormError />
        </form>
      </section>
    </Layout>
  );
}
