/** @jsxImportSource hono/jsx */
import type { Bedrijfskern } from '@qbicle/platform';
import { FormError, Layout, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * "Waar draait je bedrijf op?" (Erik, 2-12-2026: "keep it stupid and simple").
 * Eén vraag, een voorstel dat Qbicle zelf maakt uit wat het al vond, één knop.
 * Bovenaan altijd wat het doet: hoeveel acties daardoor bovenaan staan.
 * Vervangt het menu-item Systemen; alleen met QBICLE_SCORE_CONTEXT.
 */
export function BedrijfskernPage(props: { user: PageUser; org: NavOrg; kern: Bedrijfskern; magWijzigen: boolean; opgeslagen: boolean }) {
  const { org, kern } = props;
  const base = `/o/${org.id}`;
  const verschil = kern.urgentieMet - kern.urgentieZonder;
  return (
    <Layout title="Waar draait je bedrijf op?" user={props.user} org={org} active="overzicht">
      <div class="intro">
        <h1>Waar draait je bedrijf op?</h1>
        <p class="lead">
          Vink aan wat je bedrijf het hardst raakt als het uitvalt of gehackt wordt. Problemen daar zetten we bovenaan je acties, zodat je eerst doet wat
          het meest uitmaakt.
        </p>
      </div>

      {props.opgeslagen ? <p class="melding ok">Opgeslagen. Je acties staan nu in deze volgorde.</p> : null}

      <section class="card kern-waarde" aria-label="Wat dit doet">
        {kern.acties ? (
          <>
            <p class="kern-getal">
              <strong>{kern.acties}</strong> {kern.acties === 1 ? 'actie staat' : 'acties staan'} hierdoor hoger op je lijst
            </p>
            {kern.voorbeeld ? <p class="small">Zoals: {kern.voorbeeld.charAt(0).toLowerCase() + kern.voorbeeld.slice(1)}.</p> : null}
            {kern.nieuwUrgent ? (
              <p class="melding crit small">
                {kern.nieuwUrgent === 1 ? 'Eén actie wordt daardoor urgent' : `${kern.nieuwUrgent} acties worden daardoor urgent`}: die wil je nu oppakken.
              </p>
            ) : null}
            {kern.naarDirect ? (
              <p class="melding crit small">
                Daardoor staat je urgentie nu op Direct oppakken
                {kern.gijzelsoftware ? ': op een van deze onderdelen zit een lek dat gijzelsoftwarebendes gebruiken.' : '.'}
              </p>
            ) : null}
            {verschil > 0 ? (
              <p class="small muted">
                Je urgentie is {kern.urgentieMet} in plaats van {kern.urgentieZonder}: hier moet je eerder iets doen.
              </p>
            ) : null}
          </>
        ) : (
          <p class="kern-getal">Op wat je hieronder kiest, staan nu geen open acties. Mooi zo.</p>
        )}
      </section>

      {kern.kandidaten.length ? (
        <form class="card stack" data-api={`/api/v1/organisaties/${org.id}/bedrijfskern`} data-method="PUT" data-next={`${base}/waar-draait-je-bedrijf-op?opgeslagen`}>
          <FormError />
          <input type="hidden" name="getoond" data-lijst value={kern.kandidaten.map((k) => k.assetId).join(',')} />
          <ul class="kern-lijst">
            {kern.kandidaten.map((k) => (
              <li>
                <label class="checkbox kern-keuze">
                  <input type="checkbox" name="ja" value={k.assetId} data-meerdere checked={k.gekozen} disabled={!props.magWijzigen} />
                  <span class="stack-xs">
                    <span>
                      <strong>{k.titel}</strong>
                      {k.voorstel && !kern.bevestigd ? <span class="kern-tag">voorstel</span> : null}
                    </span>
                    <span class="kern-naam">{k.label}</span>
                    <span class="small muted">{k.waarom}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {props.magWijzigen ? (
            <div class="row">
              <button class="btn" type="submit">
                {kern.bevestigd ? 'Opslaan' : 'Klopt, zet deze bovenaan'}
              </button>
            </div>
          ) : (
            <p class="small muted">Alleen een beheerder kan dit aanpassen.</p>
          )}
        </form>
      ) : (
        <section class="card">
          <p>We hebben nog niets gevonden om voor te stellen. Na de eerste scan staat hier een voorstel.</p>
        </section>
      )}

    </Layout>
  );
}
