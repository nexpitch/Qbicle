/** @jsxImportSource hono/jsx */
import type { OrgKeuze, OrgVerwijderInfo } from '@qbicle/platform';
import { controleTijd, datum, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Kies een organisatie. Per organisatie wat haar onderscheidt: domeinen, pakket,
 * laatste scan en wanneer ze is aangemaakt. De laatst geopende staat bovenaan.
 * Twee organisaties met dezelfde naam krijgen een duidelijke hint en een
 * opruimknop (alleen waar dat veilig kan; de check zelf zit in het platform).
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

export function KiesOrganisatiePage(props: { user: PageUser; orgs: OrgKeuze[]; verwijderd?: string | undefined }) {
  const dubbel = props.orgs.some((o) => o.zelfdeNaam);
  return (
    <Layout title="Kies een organisatie" user={props.user}>
      <div class="intro">
        <h1>Kies een organisatie</h1>
        <p class="lead">De organisatie die je het laatst gebruikte, staat bovenaan.</p>
      </div>
      {props.verwijderd ? (
        <p class="melding ok orgkeuze-melding" role="status">
          <b class="break">{props.verwijderd}</b> is verwijderd. In het logboek staat wie dat deed en wanneer.
        </p>
      ) : null}
      {dubbel ? (
        <p class="melding warn orgkeuze-melding" role="note">
          Je hebt meerdere organisaties met dezelfde naam, waarschijnlijk door een dubbele aanmelding. Kijk naar de domeinen en de laatste scan om te zien welke
          je gebruikt. Een lege of oude kun je opruimen met <b>Opruimen</b>.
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
            const meer = o.aantalDomeinen - o.domeinen.length;
            return (
              <li class={`card orgkaart${o.zelfdeNaam ? ' dubbel' : ''}`}>
                <div class="orgkaart-kop">
                  <h2 class="break">
                    <a href={`/o/${o.id}/overzicht`} class="orgkaart-link">
                      {o.name}
                    </a>
                  </h2>
                  {i === 0 && o.laatstGebruikt ? <span class="badge">Laatst gebruikt</span> : null}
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
                  <span class="small muted">
                    {o.via === 'partner' ? 'Via je IT-partner' : ROL[o.role] ?? o.role}
                  </span>
                  <span class="row">
                    {o.zelfdeNaam && o.role === 'eigenaar' && o.via === 'lid' ? (
                      <a class="btn secondary small-btn" href={`/o/${o.id}/verwijderen`}>
                        Opruimen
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
  const g = info.gevolgen;
  const kan = info.blokkades.length === 0;
  return (
    <Layout title={`${org.name} verwijderen`} user={props.user} org={org} active="account">
      <div class="intro">
        <p class="small">
          <a href="/overzicht">Organisaties</a> / {org.name}
        </p>
        <h1 class="break">{org.name} verwijderen</h1>
        <p class="small">
          Aangemaakt op {datum(info.createdAt)} · {g.domeinen.length === 0 ? 'geen domeinen' : `${g.domeinen.length} ${g.domeinen.length === 1 ? 'domein' : 'domeinen'}`} ·{' '}
          {g.scans === 0 ? 'nog geen scans' : `${g.scans} ${g.scans === 1 ? 'scan' : 'scans'}`}
        </p>
      </div>

      {info.zelfdeNaam.length ? (
        <section class="card stack-sm">
          <h2>Je hebt nog {info.zelfdeNaam.length === 1 ? 'een organisatie' : `${info.zelfdeNaam.length} organisaties`} met deze naam</h2>
          <p class="small">Controleer of je de goede verwijdert. Open de andere om te zien wat daar staat.</p>
          <ul class="stack-xs">
            {info.zelfdeNaam.map((z) => (
              <li>
                <a href={`/o/${z.id}/overzicht`}>{z.name}</a>
                <span class="small muted"> · {z.aantalDomeinen === 0 ? 'geen domeinen' : `${z.aantalDomeinen} ${z.aantalDomeinen === 1 ? 'domein' : 'domeinen'}`}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {kan ? (
        <section class="card stack-sm danger-zone" aria-labelledby="weg-kop">
          <h2 id="weg-kop">Organisatie verwijderen</h2>
          <p class="melding crit" role="note">
            <b>Let op, dit kun je niet ongedaan maken.</b> Wat er gebeurt als je {org.name} verwijdert:
          </p>
          <ul class="gevolgen">
            <li>
              {g.domeinen.length
                ? `De domeinen (${g.domeinen.join(', ')}) worden hier niet meer gescand. Staan ze ook in je andere organisatie, dan verandert daar niets.`
                : 'Er hangen geen domeinen aan deze organisatie.'}
            </li>
            <li>
              {g.assets || g.scans
                ? `${[g.scans ? `${g.scans} ${g.scans === 1 ? 'scan' : 'scans'}` : '', g.assets ? `${g.assets} ${g.assets === 1 ? 'asset' : 'assets'}` : ''].filter(Boolean).join(' en ')} met de bevindingen ${g.assets + g.scans === 1 ? 'wordt' : 'worden'} gewist.`
                : 'Er is nog geen scangeschiedenis.'}
            </li>
            {g.systemen ? <li>{`${g.systemen} ${g.systemen === 1 ? 'systeem' : 'systemen'} uit het register worden gewist.`}</li> : null}
            <li>{g.proef ? 'De proefperiode stopt. Er is nooit betaald, dus er komt geen factuur.' : 'Er is geen abonnement en er is nooit betaald.'}</li>
            <li>In het logboek staat wie de organisatie heeft verwijderd en wanneer.</li>
          </ul>
          <form class="stack" data-api={`/api/v1/organisaties/${org.id}`} data-method="DELETE" data-next={`/overzicht?verwijderd=${encodeURIComponent(org.name)}`}>
            <FormError />
            <label>
              <span>
                Typ <b class="break">{org.name}</b> om te bevestigen
              </span>
              <input type="text" name="bevestiging" required autocomplete="off" spellcheck={false} placeholder={org.name} />
            </label>
            <div>
              <button class="btn danger" type="submit">
                {org.name} definitief verwijderen
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section class="card stack-sm" aria-labelledby="niet-kop">
          <h2 id="niet-kop">Deze organisatie kun je niet zelf verwijderen</h2>
          <ul class="gevolgen">
            {info.blokkades.map((b) => (
              <li>{b}</li>
            ))}
          </ul>
          <p class="small">Zo raken we nooit betaalgegevens of het werk van anderen kwijt.</p>
        </section>
      )}
      <p>
        <a href="/overzicht">Terug naar je organisaties</a>
      </p>
    </Layout>
  );
}
