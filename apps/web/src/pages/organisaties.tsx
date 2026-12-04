/** @jsxImportSource hono/jsx */
import { can, naamSleutel, toegangVingerafdruk, type OrgKeuze, type OrgVerwijderInfo, type SamenvoegInfo } from '@qbicle/platform';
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

/**
 * Groepen organisaties met dezelfde naam die de gebruiker zelf kan samenvoegen (eigenaar,
 * klantorganisatie). De eerste in de lijst (laatst gebruikt) blijft, de tweede gaat erin op.
 */
export function samenvoegParen(orgs: OrgKeuze[]): { naar: OrgKeuze; van: OrgKeuze; aantal: number }[] {
  const groepen = new Map<string, OrgKeuze[]>();
  for (const o of orgs) {
    if (o.via !== 'lid' || o.role !== 'eigenaar' || o.kind !== 'klant') continue;
    const k = naamSleutel(o.name);
    groepen.set(k, [...(groepen.get(k) ?? []), o]);
  }
  return [...groepen.values()].filter((g) => g.length > 1).map((g) => ({ naar: g[0]!, van: g[1]!, aantal: g.length }));
}

export function KiesOrganisatiePage(props: {
  user: PageUser;
  orgs: OrgKeuze[];
  verwijderd?: string | undefined;
  portalen?: NavOrg[];
  /** Vlag QBICLE_ORG_SAMENVOEGEN staat aan voor deze gebruiker. */
  samenvoegen?: boolean;
}) {
  const paren = props.samenvoegen ? samenvoegParen(props.orgs) : [];
  const dubbel = paren.length === 0 && props.orgs.some((o) => o.zelfdeNaam);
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
      {paren.map((pr) => (
        <section class="card stack-sm orgkeuze-dubbel" aria-label={`Dubbele organisatie ${pr.naar.name}`}>
          <p>
            Je hebt {pr.aantal} organisaties met de naam <b class="break">{pr.naar.name}</b>. Dat kwam door een oude fout bij het aanmelden. Voeg ze
            samen: alles komt in één organisatie. Staat iets in allebei, dan houden we de versie van de organisatie die blijft.
          </p>
          <div class="row">
            <a class="btn" href={`/organisaties/samenvoegen?van=${pr.van.id}&naar=${pr.naar.id}`}>
              Samenvoegen
            </a>
          </div>
        </section>
      ))}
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

/** Wie na het samenvoegen ook bij de gegevens van de kopie kan, in één zin. */
export function toegangTekst(t: SamenvoegInfo['naarToegang']): string {
  const wie: string[] = [];
  if (t.gebruikers > 0) wie.push(t.gebruikers === 1 ? '1 andere gebruiker' : `${t.gebruikers} andere gebruikers`);
  if (t.itPartners.length) wie.push(`je IT-partner ${t.itPartners.join(' en ')}`);
  return wie.length
    ? ` Let op: daarna ziet ook ${wie.join(' en ')} deze gegevens, en kan die met de meegekomen koppelingen en scanopdrachten werken.`
    : '';
}

function KantKaart(props: { titel: string; k: SamenvoegInfo['naar'] }) {
  const { k } = props;
  return (
    <section class="card stack-sm">
      <p class="small muted">{props.titel}</p>
      <h2 class="break">{k.name}</h2>
      <dl class="orgkaart-feiten">
        <div>
          <dt>Domeinen</dt>
          <dd>{k.domeinen.length === 0 ? 'Geen' : k.domeinen.join(', ')}</dd>
        </div>
        <div>
          <dt>Scans</dt>
          <dd>{k.scans === 0 ? 'Geen' : k.scans}</dd>
        </div>
        <div>
          <dt>Laatst geopend</dt>
          <dd>{k.laatstGebruikt ? controleTijd(k.laatstGebruikt).replace(/^op /, '') : 'Onbekend'}</dd>
        </div>
        <div>
          <dt>Aangemaakt</dt>
          <dd>{datum(k.createdAt)}</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * Twee organisaties met dezelfde naam samenvoegen. Eén zin wat er gebeurt, één knop, en een
 * vinkje: zonder bevestiging verandert er niets. Omwisselen kan met één klik.
 */
export function OrganisatiesSamenvoegenPage(props: { user: PageUser; info: SamenvoegInfo }) {
  const { info } = props;
  const kan = info.blokkades.length === 0;
  return (
    <Layout title="Organisaties samenvoegen" user={props.user}>
      <div class="intro">
        <p class="small">
          <a href="/overzicht">Organisaties</a> / Samenvoegen
        </p>
        <h1>{kan ? 'Organisaties samenvoegen' : 'Samenvoegen kan nu niet'}</h1>
        <p class="lead">
          Alles uit de organisatie van {datum(info.van.createdAt)} gaat naar die van {datum(info.naar.createdAt)}. Daarna verdwijnt de lege kopie.
        </p>
      </div>
      <div class="grid">
        <KantKaart titel="Blijft" k={info.naar} />
        <KantKaart titel="Gaat erin op en verdwijnt daarna" k={info.van} />
      </div>
      <p class="small">
        <a href={`/organisaties/samenvoegen?van=${info.naar.id}&naar=${info.van.id}`}>Liever de andere houden? Wissel om.</a>
      </p>
      {kan ? (
        <section class="card stack-sm" aria-labelledby="samen-kop">
          <h2 id="samen-kop">Weet je het zeker?</h2>
          <p>
            Domeinen, scans, bevindingen, acties en instellingen gaan mee. Staat iets al in de organisatie die blijft, dan houden we die versie.
            {toegangTekst(info.naarToegang)}
            {info.proefStopt ? ' De proefperiode van de kopie stopt; het pakket van de organisatie die blijft, blijft gelden.' : ''} Er komt een regel
            in het logboek.
          </p>
          <form class="stack" data-api={`/api/v1/organisaties/${info.van.id}/samenvoegen`} data-method="POST" data-next={`/o/${info.naar.id}/overzicht`}>
            <FormError />
            <input type="hidden" name="naar" value={info.naar.id} />
            <input type="hidden" name="toegang" value={toegangVingerafdruk(info.naarToegang)} />
            <label class="vink">
              <input type="checkbox" name="bevestigd" value="ja" required />
              <span>
                Ja, voeg <b class="break">{info.van.name}</b> van {datum(info.van.createdAt)} samen met die van {datum(info.naar.createdAt)}.
              </span>
            </label>
            <div class="row">
              <button class="btn" type="submit">
                Samenvoegen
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
            <a class="btn secondary" href="/overzicht">
              Terug naar je organisaties
            </a>
          </div>
        </section>
      )}
    </Layout>
  );
}
