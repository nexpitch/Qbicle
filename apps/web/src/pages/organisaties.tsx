/** @jsxImportSource hono/jsx */
import { can, type OrgKeuze, type OrgVerwijderInfo } from '@qbicle/platform';
import { controleTijd, datum, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Kies een organisatie. Per organisatie wat haar onderscheidt: een duidelijk
 * label (actief, in gebruik of leeg), domeinen, pakket, laatste scan en wanneer
 * ze is aangemaakt. De laatst geopende staat bovenaan.
 *
 * Verwijderen kan alleen bij een LEGE organisatie (Erik 30-11: de vorige versie
 * was te complex). Een organisatie met domeinen of scans krijgt geen
 * verwijderknop; de controle zelf zit ook in het platform.
 */

const kortDatum = (d: Date) => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });

const ROL: Record<string, string> = { eigenaar: 'Eigenaar', beheerder: 'Beheerder', lezer: 'Lezer' };

function abonnementTekst(o: OrgKeuze): { kind: 'ok' | 'warn' | 'unk'; tekst: string } {
  if (!o.abonnement) return { kind: 'unk', tekst: 'Geen abonnement' };
  const naam = (o.pakket ?? 'Abonnement').replace(/^Qbicle /, '');
  if (o.abonnement === 'proef') {
    const voorbij = o.proefTot && o.proefTot.getTime() < Date.now();
    return voorbij ? { kind: 'warn', tekst: `${naam}, proef voorbij` } : { kind: 'ok', tekst: `${naam}, proef${o.proefTot ? ` tot ${kortDatum(o.proefTot)}` : ''}` };
  }
  if (o.abonnement === 'achterstallig') return { kind: 'warn', tekst: `${naam}, betaling nodig` };
  if (o.abonnement === 'opgezegd') return { kind: 'warn', tekst: `${naam}, opgezegd` };
  return { kind: 'ok', tekst: naam };
}

type Label = { kind: 'ok' | 'unk'; tekst: string };

/** Eén label per kaart, zodat twee organisaties met dezelfde naam meteen te onderscheiden zijn. */
export function orgLabel(o: OrgKeuze, bovenaan: boolean): Label {
  if (o.leeg) return { kind: 'unk', tekst: 'Leeg, geen domeinen of scans' };
  if (bovenaan && o.laatstGebruikt) return { kind: 'ok', tekst: 'Actief, laatst gebruikt' };
  return { kind: 'ok', tekst: 'In gebruik' };
}

export function KiesOrganisatiePage(props: { user: PageUser; orgs: OrgKeuze[]; verwijderd?: string | undefined; portalen?: NavOrg[] }) {
  const dubbel = props.orgs.some((o) => o.zelfdeNaam);
  return (
    <Layout title="Kies een organisatie" user={props.user}>
      <div class="intro">
        <h1>Kies een organisatie</h1>
        <p class="lead">De organisatie die je het laatst gebruikte, staat bovenaan.</p>
      </div>
      {(props.portalen ?? []).map((pt) => (
        <section class="card row between pp-ingang">
          <span>
            <b>Partnerportaal {pt.name}</b>
            <span class="small muted"> · al je klanten op één scherm, zwaarste eerst</span>
          </span>
          <a class="btn" href={`/p/${pt.id}`}>
            Naar je klanten
          </a>
        </section>
      ))}
      {props.verwijderd ? (
        <p class="melding ok orgkeuze-melding" role="status">
          De lege organisatie <b class="break">{props.verwijderd}</b> is verwijderd. Je andere organisaties en hun gegevens zijn niet veranderd.
        </p>
      ) : null}
      {dubbel ? (
        <p class="melding orgkeuze-melding" role="note">
          Je hebt meerdere organisaties met dezelfde naam. Werk verder in de organisatie met domeinen en scans. Een <b>lege</b> kun je verwijderen; een
          organisatie met gegevens blijft altijd staan.
        </p>
      ) : null}
      {props.orgs.length === 0 ? (
        <section class="card narrow">
          <p>
            Je hebt nog geen organisatie. <a href="/aanmelden">Kies een pakket</a> om te beginnen.
          </p>
        </section>
      ) : (
        <ul class="orgkeuze" aria-label="Je organisaties">
          {props.orgs.map((o, i) => {
            const ab = abonnementTekst(o);
            const label = orgLabel(o, i === 0);
            const meer = o.aantalDomeinen - o.domeinen.length;
            const magWeg = o.leeg && o.role === 'eigenaar' && o.via === 'lid';
            return (
              <li class={`card orgkaart${o.leeg ? ' orgkaart-leeg' : ''}`} data-org={o.id}>
                <div class="orgkaart-kop">
                  <h2 class="break">
                    <a href={`/o/${o.id}/overzicht`} class="orgkaart-link">
                      {o.name}
                    </a>
                  </h2>
                  <span class="orgkaart-label">
                    <Status kind={label.kind}>{label.tekst}</Status>
                  </span>
                </div>
                <p class="orgkaart-domeinen">
                  {o.aantalDomeinen === 0 ? (
                    <span class="muted geen">Nog geen domeinen</span>
                  ) : (
                    <>
                      {o.domeinen.join(', ')}
                      {meer > 0 ? <span class="muted"> en nog {meer}</span> : null}
                    </>
                  )}
                </p>
                <dl class="orgkaart-feiten">
                  <div>
                    <dt>Pakket</dt>
                    <dd>
                      <Status kind={ab.kind}>{ab.tekst}</Status>
                    </dd>
                  </div>
                  <div>
                    <dt>Laatste scan</dt>
                    <dd>{o.laatsteScan ? controleTijd(o.laatsteScan).replace(/^op /, '') : 'Nog niet gescand'}</dd>
                  </div>
                  <div>
                    <dt>Laatst geopend</dt>
                    <dd>{o.laatstGebruikt ? controleTijd(o.laatstGebruikt).replace(/^op /, '') : 'Onbekend'}</dd>
                  </div>
                  <div>
                    <dt>Aangemaakt</dt>
                    <dd>{datum(o.createdAt)}</dd>
                  </div>
                </dl>
                <div class="row between orgkaart-voet">
                  <span class="small muted">{o.via === 'partner' ? 'Via je IT-partner' : ROL[o.role] ?? o.role}</span>
                  <span class="row">
                    {magWeg ? (
                      <a class="btn secondary small-btn" href={`/o/${o.id}/verwijderen`}>
                        Lege organisatie verwijderen
                      </a>
                    ) : null}
                    {can({ role: o.role, via: o.via }, 'abonnement:lezen') ? (
                      // Het keuzescherm heeft geen menu: zo kom je toch direct bij abonnement en facturen.
                      <a class="btn secondary small-btn" href={`/o/${o.id}/abonnement`}>
                        Abonnement en facturen
                      </a>
                    ) : null}
                    <a class="btn small-btn" href={`/o/${o.id}/overzicht`}>
                      Openen
                    </a>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Layout>
  );
}

export function OrganisatieVerwijderenPage(props: { user: PageUser; org: NavOrg; info: OrgVerwijderInfo }) {
  const { info, org } = props;
  const kan = info.blokkades.length === 0;
  return (
    <Layout title={kan ? 'Lege organisatie verwijderen' : 'Organisatie verwijderen'} user={props.user} org={org} active="account">
      <div class="intro">
        <p class="small">
          <a href="/overzicht">Organisaties</a> / {org.name}
        </p>
        <h1>{kan ? 'Lege organisatie verwijderen' : 'Deze organisatie kun je niet verwijderen'}</h1>
      </div>

      <section class="card stack-sm" aria-labelledby="welke-kop">
        <h2 id="welke-kop" class="break">
          {info.name}
        </h2>
        <dl class="orgkaart-feiten">
          <div>
            <dt>Aangemaakt</dt>
            <dd>{datum(info.createdAt)}</dd>
          </div>
          <div>
            <dt>Laatst geopend</dt>
            <dd>{info.laatstGebruikt ? controleTijd(info.laatstGebruikt).replace(/^op /, '') : 'Onbekend'}</dd>
          </div>
          <div>
            <dt>Domeinen</dt>
            <dd>{info.gevolgen.domeinen.length === 0 ? 'Geen' : info.gevolgen.domeinen.join(', ')}</dd>
          </div>
          <div>
            <dt>Scans</dt>
            <dd>{info.gevolgen.scans === 0 ? 'Geen' : info.gevolgen.scans}</dd>
          </div>
        </dl>
      </section>

      {kan ? (
        <section class="card stack-sm" aria-labelledby="weg-kop">
          <h2 id="weg-kop">Weet je het zeker?</h2>
          <p>
            Deze organisatie is leeg. Er gaan geen domeinen, scans of betaalgegevens verloren.
            {info.gevolgen.proef ? ' De proefperiode van deze organisatie stopt; er komt geen factuur.' : ''} Je andere organisaties veranderen niet.
          </p>
          <form class="stack" data-api={`/api/v1/organisaties/${org.id}`} data-method="DELETE" data-next={`/overzicht?verwijderd=${encodeURIComponent(org.name)}`}>
            <FormError />
            <label class="vink">
              <input type="checkbox" name="bevestigd" value="ja" required />
              <span>
                Ja, verwijder de lege organisatie <b class="break">{org.name}</b> van {datum(info.createdAt)}.
              </span>
            </label>
            <div class="row">
              <button class="btn danger" type="submit">
                Lege organisatie verwijderen
              </button>
              <a class="btn secondary" href="/overzicht">
                Annuleren
              </a>
            </div>
          </form>
        </section>
      ) : (
        <section class="card stack-sm" aria-labelledby="niet-kop">
          <h2 id="niet-kop">Waarom niet</h2>
          <ul class="gevolgen">
            {info.blokkades.map((b) => (
              <li>{b}</li>
            ))}
          </ul>
          <p class="small">Zo raak je nooit per ongeluk domeinen, scans, betaalgegevens of het werk van anderen kwijt.</p>
          <div class="row">
            <a class="btn" href={`/o/${org.id}/overzicht`}>
              Open {org.name}
            </a>
            <a class="btn secondary" href="/overzicht">
              Terug naar je organisaties
            </a>
          </div>
        </section>
      )}
    </Layout>
  );
}
