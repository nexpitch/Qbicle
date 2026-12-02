/** @jsxImportSource hono/jsx */
import type { JeItPartners } from '@qbicle/platform';
import { datum, FormError } from '../layout.tsx';

/**
 * Kaart "Je IT-partner" op het overzicht van de klant (partneromgeving deel A, Erik 1-12-2026).
 *
 * Maakte de IT-partner de klant zelf aan, dan vraagt de kaart de eigenaar eerst: "Is dit je
 * IT-partner?" Ja bevestigt de koppeling, Nee stopt de toegang. Daarna laat de kaart zien wie de
 * IT-partner is, hoe je hem bereikt en wat hij mag.
 */
export function JeItPartnerKaart(props: { it: JeItPartners; orgId: string }) {
  const { it, orgId } = props;
  if (!it.partners.length) return null;
  return (
    <section class="card it-partner" aria-labelledby="it-partner-kop">
      <h2 id="it-partner-kop">{it.partners.length === 1 ? 'Je IT-partner' : 'Je IT-partners'}</h2>
      {it.partners.map((x) => {
        const c = x.contact;
        const mag = x.toegang === 'beheerder' ? 'acties oppakken en afvinken' : 'alleen meekijken';
        return (
          <div class="it-partner-regel" data-partner={x.partnerOrgId}>
            <p>
              <b class="break">{x.naam}</b>
              <span class="small muted">
                {' '}
                · {mag}
                {x.abonnement ? ' · mag je pakket wijzigen' : ''}
              </span>
            </p>
            {c.naam || c.telefoon || c.email ? (
              <p class="small">
                {[c.naam, c.telefoon, c.email].filter(Boolean).join(' · ')}
                {c.website ? (
                  <>
                    {' · '}
                    <a href={/^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`} rel="noopener noreferrer" target="_blank">
                      {c.website.replace(/^https?:\/\//, '')}
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
            {x.bevestigdOp ? (
              <>
                <p class="small muted">
                  Bevestigd op {datum(x.bevestigdOp)}. Wat {x.naam} oppakt en afvinkt, zie je bij <a href={`/o/${orgId}/acties`}>Acties</a> met hun naam erbij.
                </p>
                {it.magBevestigen ? (
                  <form
                    data-api={`/api/v1/organisaties/${orgId}/partners/${x.partnerOrgId}`}
                    data-method="DELETE"
                    data-bevestig={`Toegang van ${x.naam} stoppen? Ze zien daarna je stand niet meer.`}
                  >
                    <FormError />
                    <button class="linkbtn" type="submit">
                      Toegang stoppen
                    </button>
                  </form>
                ) : null}
              </>
            ) : it.magBevestigen ? (
              <form class="stack-sm" data-api={`/api/v1/organisaties/${orgId}/partners/${x.partnerOrgId}/bevestigen`}>
                <FormError />
                <p class="melding warn">
                  <b>Is {x.naam} je IT-partner?</b> Zij hebben dit account voor je aangemaakt en kunnen je stand zien. Bevestig dat dit klopt.
                </p>
                <div class="row">
                  <button class="btn" type="submit" name="ja" value="ja">
                    Ja, dit is onze IT-partner
                  </button>
                  <button
                    class="btn secondary"
                    type="submit"
                    name="ja"
                    value="nee"
                    data-bevestig={`Toegang van ${x.naam} stoppen? Ze zien daarna je stand niet meer.`}
                  >
                    Nee, stop de toegang
                  </button>
                </div>
              </form>
            ) : (
              <p class="small muted">De eigenaar van je account moet nog bevestigen dat dit je IT-partner is.</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
