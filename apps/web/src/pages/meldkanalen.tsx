/** @jsxImportSource hono/jsx */
import { INTEGRATIE_GROEPEN, INTEGRATIES, type Integratie } from '@qbicle/koppelingen';
import { KANAAL_NAAM, MAX_PER_DAG, type KanaalSoort, type KanaalStatus, type Meldkanaal, type MeldkanalenInfo, type Pakketgrens, type WebsiteMeldingInfo } from '@qbicle/platform';
import { FormError, Layout, PakketgrensKaart, Status, type NavOrg, type PageUser } from '../layout.tsx';
import { WebsiteMeldingKaart } from './websitemelding.tsx';

type Ctx = { user: PageUser; org: NavOrg };

const tijd = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Amsterdam' }) : '';

const STATUS: Record<KanaalStatus, { kind: 'ok' | 'warn' | 'crit' | 'unk'; label: string }> = {
  werkt: { kind: 'ok', label: 'Werkt' },
  nog_niet_gebruikt: { kind: 'ok', label: 'Gekoppeld' },
  wacht_op_bevestiging: { kind: 'warn', label: 'Wacht op bevestiging' },
  gepauzeerd: { kind: 'unk', label: 'Gepauzeerd' },
  fout: { kind: 'warn', label: 'Laatste bericht mislukt' },
  uit: { kind: 'crit', label: 'Uitgezet' },
};

function statusZin(c: Meldkanaal): string {
  switch (c.status) {
    case 'wacht_op_bevestiging':
      return `We stuurden een bevestigingsmail naar ${c.adresEind}. Pas na de klik van de ontvanger sturen we meldingen.`;
    case 'uit':
      return `Uitgezet na herhaalde fouten (${c.laatsteFout ?? 'onbekend'}). Klik op Testen of Hervatten zodra het adres weer klopt.`;
    case 'gepauzeerd':
      return 'Gepauzeerd: we sturen niets tot je op Hervatten klikt.';
    case 'fout':
      return `Het laatste bericht kwam niet aan: ${c.laatsteFout}. Klik op Testen om het opnieuw te proberen.`;
    case 'werkt':
      return `Laatste bericht kwam aan op ${tijd(c.laatstOkAt)} · ${c.adresEind}`;
    default:
      return `Gekoppeld · ${c.adresEind}`;
  }
}

const AARD: Record<string, string> = { test: 'Test', melding: 'Melding', overgeslagen: 'Overgeslagen' };

function KanaalKaart(props: { c: Meldkanaal; api: string; magWijzigen: boolean }) {
  const { c, api, magWijzigen } = props;
  const s = STATUS[c.status];
  const url = `${api}/${c.id}`;
  return (
    <article class="card stack-sm" id={`kanaal-${c.id}`}>
      <div class="row between">
        <h3>{c.naam}</h3>
        <Status kind={s.kind}>{s.label}</Status>
      </div>
      <p class="small">
        {KANAAL_NAAM[c.soort]} · {c.drempel === 'crit' ? 'alleen direct nakijken' : 'direct nakijken en aandacht'}
      </p>
      <p class="small muted">{statusZin(c)}</p>
      {magWijzigen ? (
        <div class="row">
          {c.bevestigd ? (
            <form data-api={`${url}/test`}>
              <FormError />
              <button class="btn small-btn" type="submit">
                Testen
              </button>
            </form>
          ) : null}
          {c.bevestigd ? (
            <form data-api={url} data-method="PATCH">
              <FormError />
              <input type="hidden" name="gepauzeerd" value={c.gepauzeerd || !c.actief ? 'false' : 'true'} />
              <button class="btn secondary small-btn" type="submit">
                {c.gepauzeerd || !c.actief ? 'Hervatten' : 'Pauzeren'}
              </button>
            </form>
          ) : null}
          <form data-api={url} data-method="DELETE" data-bevestig={`${c.naam} ontkoppelen? Qbicle wist het adres direct.`}>
            <FormError />
            <button class="btn secondary small-btn" type="submit">
              Ontkoppelen
            </button>
          </form>
        </div>
      ) : null}
      <details>
        <summary>Instellingen en verstuurde berichten</summary>
        <div class="stack-sm">
          {magWijzigen ? (
            <form class="row" data-api={url} data-method="PATCH">
              <FormError />
              <label class="stack-xs">
                Wat melden
                <select name="drempel">
                  <option value="crit" selected={c.drempel === 'crit'}>
                    Alleen direct nakijken (aanbevolen)
                  </option>
                  <option value="warn" selected={c.drempel === 'warn'}>
                    Direct nakijken en aandacht
                  </option>
                </select>
              </label>
              <button class="btn secondary small-btn" type="submit">
                Opslaan
              </button>
            </form>
          ) : null}
          {c.berichten.length ? (
            <table class="table small">
              <thead>
                <tr>
                  <th>Wanneer</th>
                  <th>Wat</th>
                  <th>Uitkomst</th>
                </tr>
              </thead>
              <tbody>
                {c.berichten.map((b) => (
                  <tr>
                    <td>{tijd(b.at)}</td>
                    <td>
                      {AARD[b.aard]}: {b.titel}
                    </td>
                    <td>{b.ok ? 'Aangekomen' : b.reden ?? 'Mislukt'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p class="small">Nog geen berichten verstuurd.</p>
          )}
          <p class="small">Alle wijzigingen staan ook in het logboek van je organisatie.</p>
        </div>
      </details>
    </article>
  );
}

function Stappen(props: { i: Integratie }) {
  return (
    <details>
      <summary>Wat moet ik aanmaken? ({props.i.stappen.length} stappen)</summary>
      <ol class="stack-xs">
        {props.i.stappen.map((s) => (
          <li class="small">{s}</li>
        ))}
      </ol>
      <p class="small">
        <b>Rechten:</b> {props.i.rechten}
      </p>
      <p class="small">
        <b>Weer uitzetten:</b> {props.i.intrekken}
      </p>
    </details>
  );
}

const PLACEHOLDER: Record<KanaalSoort, string> = {
  teams: 'https://…webhook.office.com/… of https://…logic.azure.com/…',
  slack: 'https://hooks.slack.com/services/…',
  email: 'support@jouwitpartner.nl',
  webhook: 'https://hooks.zapier.com/…',
};

function ToevoegKaart(props: { soort: KanaalSoort; api: string; aan: boolean; uitTekst: string }) {
  const i = INTEGRATIES.find((x) => x.id === (props.soort === 'email' ? 'email-partner' : props.soort))!;
  const isWebhook = props.soort === 'webhook';
  return (
    <div class={`card koppel-kaart stack-sm${props.aan ? '' : ' later'}`}>
      <div class="row between">
        <h3>{i.naam}</h3>
        {props.aan ? null : <Status kind="unk">Binnenkort</Status>}
      </div>
      <p class="small">{i.wat}</p>
      <Stappen i={i} />
      {props.aan ? (
        <form class="stack-sm" data-api={props.api} {...(isWebhook ? { 'data-toon-veld': 'tekensleutel', 'data-toon-in': 'tekensleutel' } : {})}>
          <FormError />
          <input type="hidden" name="soort" value={props.soort} />
          <label class="stack-xs">
            {props.soort === 'email' ? 'E-mailadres' : 'Webhook-adres'}
            <input name="adres" type={props.soort === 'email' ? 'email' : 'url'} required autocomplete="off" placeholder={PLACEHOLDER[props.soort]} />
          </label>
          <label class="stack-xs">
            Naam (optioneel)
            <input name="naam" type="text" maxlength={80} placeholder={props.soort === 'email' ? 'Bijvoorbeeld: IT-partner' : 'Bijvoorbeeld: kanaal IT'} />
          </label>
          <button class="btn small-btn" type="submit">
            {props.soort === 'email' ? 'Bevestigingsmail sturen' : 'Koppelen en testen'}
          </button>
          {isWebhook ? (
            <div class="stack-xs">
              <output id="tekensleutel" class="mono-wrap" hidden></output>
              <p class="small">Na het koppelen zie je hier één keer de ondertekensleutel. Herlaad de pagina daarna om het kanaal te zien.</p>
            </div>
          ) : null}
        </form>
      ) : (
        <p class="small">{props.uitTekst}</p>
      )}
    </div>
  );
}

const GROEP_NAAM = Object.fromEntries(INTEGRATIE_GROEPEN.map((g) => [g.id, g.naam])) as Record<Integratie['groep'], string>;
const FASE: Record<Integratie['fase'], string> = { nu: 'Nu', na_1_0: 'Na versie 1.0', corporate: 'Corporate' };

export function MeldkanalenPage(props: Ctx & { info: MeldkanalenInfo; grens?: Pakketgrens | null; interesse?: string[]; website?: WebsiteMeldingInfo | null }) {
  const { org, info } = props;
  const api = `/api/v1/organisaties/${org.id}/meldkanalen`;
  const werkend = info.kanalen.filter((c) => c.status === 'werkt' || c.status === 'nog_niet_gebruikt').length;
  const aandacht = info.kanalen.filter((c) => c.status === 'fout' || c.status === 'uit').length;
  const kanToevoegen = info.kanMaken && info.kluis;
  const later = INTEGRATIES.filter((i) => i.fase !== 'nu');
  return (
    <Layout title="Meldingen en tickets" user={props.user} org={org} active="koppelingen">
      <div class="intro">
        <a class="small" href={`/o/${org.id}/koppelingen`}>
          ← Koppelingen
        </a>
        <span class="eyebrow">Koppelingen</span>
        <h1>Meldingen en tickets</h1>
      </div>
      {props.grens ? <PakketgrensKaart grens={props.grens} /> : null}

      <section class="card next-step" aria-labelledby="meldingen-stand">
        <p class="eyebrow">{werkend === 1 ? '1 kanaal werkt' : `${werkend} kanalen werken`}</p>
        <div class="next-in">
          <div class="stack-sm">
            <h2 id="meldingen-stand">
              {aandacht ? `${aandacht === 1 ? 'Eén kanaal vraagt' : `${aandacht} kanalen vragen`} aandacht` : werkend ? 'Je hoort het meteen als er iets is' : 'Hoor het waar je al werkt'}
            </h2>
            <p class="muted">
              Mail aan eigenaren en beheerders staat altijd aan. Een kanaal komt erbij: Teams, Slack, je IT-partner of je eigen systeem. We melden alleen
              nieuwe dingen die direct aandacht vragen.
            </p>
          </div>
          {kanToevoegen ? (
            <a class="btn" href="#toevoegen">
              Kanaal toevoegen
            </a>
          ) : null}
        </div>
      </section>

      {props.website ? <WebsiteMeldingKaart orgId={org.id} info={props.website} /> : null}

      {info.kanalen.length ? (
        <section class="stack" aria-labelledby="kanalen-kop">
          <h2 id="kanalen-kop">Jullie kanalen</h2>
          <div class="stack-sm">
            {info.kanalen.map((c) => (
              <KanaalKaart c={c} api={api} magWijzigen={info.kanMaken} />
            ))}
          </div>
        </section>
      ) : null}

      <section class="card stack-sm" aria-labelledby="regel-kop">
        <h2 id="regel-kop">Wat we melden</h2>
        <ul class="plain">
          <li>Alleen iets nieuws: een nieuwe urgente bevinding, een onverwachte wijziging of een lek dat jullie raakt. Nooit dezelfde melding twee keer op een dag.</li>
          <li>Standaard alleen “Direct nakijken”. Per kanaal kun je ook “Aandacht” aanzetten.</li>
          <li>Hooguit {MAX_PER_DAG} meldingen per kanaal per dag. Wat daarboven komt, staat in het logboek en in Qbicle zelf.</li>
          <li>Alleen een titel, korte regels en een link. Nooit technische details, wachtwoorden of gegevens van medewerkers.</li>
          <li>Adressen en sleutels staan versleuteld. Je ziet alleen de laatste tekens, ook Qbicle-medewerkers zien niet meer.</li>
        </ul>
      </section>

      <section class="stack" id="toevoegen" aria-labelledby="toevoegen-kop">
        <div class="stack-tight">
          <h2 id="toevoegen-kop">Kanaal toevoegen</h2>
          <p class="small">
            {!info.kanMaken
              ? 'Een eigenaar of beheerder kan kanalen toevoegen.'
              : !info.kluis
                ? 'Meldkanalen zijn op deze server nog niet ingeschakeld.'
                : 'Kies waar de meldingen heen moeten. Bij Teams, Slack en webhook sturen we meteen een testbericht.'}
          </p>
        </div>
        <div class="koppel-grid">
          <ToevoegKaart soort="teams" api={api} aan={kanToevoegen} uitTekst="Vraag een eigenaar of beheerder." />
          <ToevoegKaart soort="slack" api={api} aan={kanToevoegen} uitTekst="Vraag een eigenaar of beheerder." />
          <ToevoegKaart soort="email" api={api} aan={kanToevoegen} uitTekst="Vraag een eigenaar of beheerder." />
          <ToevoegKaart
            soort="webhook"
            api={api}
            aan={kanToevoegen && info.webhookAan}
            uitTekst={info.webhookAan ? 'Vraag een eigenaar of beheerder.' : 'De webhook gaat aan na de beveiligingstest van Qbicle in januari.'}
          />
        </div>
      </section>

      <section class="stack" aria-labelledby="later-kop">
        <div class="stack-tight">
          <h2 id="later-kop">Komt later</h2>
          <p class="small">Tickets in het systeem van jou of je IT-partner, en koppelingen voor grotere organisaties. Laat weten wat je wilt: dat bepaalt wat eerst komt.</p>
        </div>
        <div class="koppel-grid">
          {later.map((i) => (
            <div class="card koppel-kaart later stack-sm">
              <div class="row between">
                <h3>{i.naam}</h3>
                <Status kind="unk">{FASE[i.fase]}</Status>
              </div>
              <p class="meta">{GROEP_NAAM[i.groep]}</p>
              <p class="small">{i.wat}</p>
              <Stappen i={i} />
              {props.interesse?.includes(i.id) ? (
                <p class="melding ok small">Genoteerd, we laten het je weten zodra het er is.</p>
              ) : (
                <form
                  data-api={`/api/v1/organisaties/${org.id}/integraties/${i.id}/interesse`}
                  data-toon-veld="bericht"
                  data-toon-in={`interesse-${i.id}`}
                  data-verberg-knop
                >
                  <FormError />
                  <button class="btn secondary small-btn" type="submit">
                    Dit wil ik
                  </button>
                  <output id={`interesse-${i.id}`} class="melding ok small" role="status" hidden></output>
                </form>
              )}
            </div>
          ))}
        </div>
      </section>
    </Layout>
  );
}

/** Kaartje op Koppelingen en Bewaking: één getal, één zin, één knop. */
export function MeldingenKaart(props: { orgId: string; info: MeldkanalenInfo }) {
  const werkend = props.info.kanalen.filter((c) => c.status === 'werkt' || c.status === 'nog_niet_gebruikt').length;
  const aandacht = props.info.kanalen.filter((c) => c.status === 'fout' || c.status === 'uit').length;
  return (
    <section class="card next-step" id="meldingen" aria-labelledby="meldingen-kaart">
      <p class="eyebrow">Meldingen en tickets</p>
      <div class="next-in">
        <div class="stack-sm">
          <h2 id="meldingen-kaart">{werkend === 1 ? '1 kanaal werkt' : `${werkend} kanalen werken`}</h2>
          <p class="muted">
            {aandacht
              ? `${aandacht === 1 ? 'Eén kanaal' : `${aandacht} kanalen`} kreeg de laatste melding niet binnen.`
              : werkend
                ? 'Nieuwe dingen die direct aandacht vragen, melden we ook daar.'
                : 'Hoor het in Teams, Slack of bij je IT-partner als er iets nieuws is.'}
          </p>
        </div>
        <a class={`btn${werkend && !aandacht ? ' secondary' : ''}`} href={`/o/${props.orgId}/koppelingen/meldingen`}>
          {werkend ? 'Beheren' : 'Kanaal toevoegen'}
        </a>
      </div>
    </section>
  );
}

/** Openbare pagina's voor de ontvanger van een e-mailkanaal (bevestigen en afmelden). */
export function OntvangerPage(props: { soort: 'bevestigen' | 'afmelden'; token: string; klaar?: string | null; mislukt?: boolean }) {
  const bevestigen = props.soort === 'bevestigen';
  return (
    <Layout title={bevestigen ? 'Meldingen bevestigen' : 'Afmelden'} minimal>
      <section class="card narrow stack">
        {props.mislukt ? (
          <>
            <h1>Deze link werkt niet meer</h1>
            <p>{bevestigen ? 'De link is verlopen of al gebruikt. Vraag om een nieuwe uitnodiging.' : 'Je bent al afgemeld, of de link is niet geldig.'}</p>
          </>
        ) : props.klaar !== undefined && props.klaar !== null ? (
          <>
            <h1>{bevestigen ? 'Gelukt' : 'Je bent afgemeld'}</h1>
            <p>
              {bevestigen
                ? `Je krijgt voortaan meldingen van Qbicle voor ${props.klaar}. Hooguit ${MAX_PER_DAG} per dag, en onder elke mail staat een afmeldlink.`
                : `Je krijgt geen meldingen meer voor ${props.klaar}.`}
            </p>
          </>
        ) : (
          <>
            <h1>{bevestigen ? 'Meldingen van Qbicle ontvangen?' : 'Geen meldingen meer ontvangen?'}</h1>
            <p>
              {bevestigen
                ? 'Een klant van Qbicle wil dat je meldingen krijgt als er iets nieuws is aan hun internetsystemen dat direct aandacht vraagt.'
                : 'Na afmelden sturen we niets meer naar dit adres voor deze organisatie.'}
            </p>
            <form data-api={`/api/v1/meldingen/${props.soort}`} data-next={`/meldingen/${props.soort}/${props.token}?klaar={organisatie}`}>
              <FormError />
              <input type="hidden" name="token" value={props.token} />
              <button class="btn" type="submit">
                {bevestigen ? 'Ja, stuur mij de meldingen' : 'Afmelden'}
              </button>
            </form>
          </>
        )}
      </section>
    </Layout>
  );
}
