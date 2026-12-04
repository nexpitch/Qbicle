/** @jsxImportSource hono/jsx */
import type { BewakingAgent, BewakingOverzicht, BewakingRonde, BewakingSignaal, FeitWaarde, MeldkanalenInfo, NieuwsItem } from '@qbicle/platform';
import { referentieVoor } from '@qbicle/platform';
import { FormError, Layout, Status, tijd, type NavOrg, type PageUser } from '../layout.tsx';
import { MeldingenKaart } from './meldkanalen.tsx';

/**
 * Bewaking: wat onze agents controleerden, wat afweek van normaal, en wat de klant
 * nu moet doen. Eerlijk over wat er (nog) niet bewaakt wordt: een agent zonder
 * bron staat er als "nog niet actief", nooit als "rustig".
 */

type Ctx = { user: PageUser; org: NavOrg };

const ERNST_LABEL = { crit: 'Direct nakijken', warn: 'Aandacht', info: 'Normaal' } as const;
const ERNST_KIND = { crit: 'crit', warn: 'warn', info: 'ok' } as const;

function dag(d: Date | string): string {
  return new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
}
export function wanneer(d: Date | string, now = new Date()): string {
  const t = tijd(d);
  if (dag(d) === dag(now)) return `vandaag ${t}`;
  if (dag(d) === dag(new Date(now.getTime() - 86400000))) return `gisteren ${t}`;
  return `${new Date(d).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' })} ${t}`;
}
const waarde = (v: FeitWaarde | null) => {
  if (v === null) return 'onbekend';
  const l = (Array.isArray(v) ? v : [v]).filter((x) => x !== 'geen');
  return l.length ? l.join(', ') : 'niets';
};

function laatsteRonde(b: BewakingOverzicht): BewakingRonde | undefined {
  return b.rondes.find((r) => r.status === 'klaar');
}

function agentStatus(a: BewakingAgent) {
  if (a.status === 'niet_actief') return <Status kind="unk">Nog niet actief</Status>;
  if (a.open) return <Status kind="warn">{a.open === 1 ? '1 afwijking' : `${a.open} afwijkingen`}</Status>;
  if (a.status === 'deels') return <Status kind="unk">Deels actief</Status>;
  return <Status kind="ok">Rustig</Status>;
}

// Kaart op het overzicht ----------------------------------------------------------------

export const STAND_KIND = { direct: 'crit', aandacht: 'warn', achter: 'unk', rustig: 'ok', leren: 'unk', uit: 'unk', geen_domein: 'unk' } as const;
export const STAND_LABEL = {
  direct: 'Direct nakijken',
  aandacht: 'Beoordelen',
  achter: 'Niet gecontroleerd',
  rustig: 'Rustig',
  leren: 'Aan het leren',
  uit: 'Staat uit',
  geen_domein: 'Nog niet gestart',
} as const;

/** Eén getal, één zin, één knop. Gedeeld door de kaart op het overzicht en de pagina. */
export function BewakingStandBlok(props: { b: BewakingOverzicht; kop?: 'h2' | 'none' }) {
  const { stand } = props.b;
  const kind = STAND_KIND[stand.soort];
  return (
    <div class={`bw-stand bw-${kind}`}>
      <p class="bw-getal" aria-label={`${stand.getal} ${stand.eenheid}`}>
        <b>{stand.getal}</b>
        <span>{stand.eenheid}</span>
      </p>
      <div class="bw-tekst">
        <Status kind={kind}>{STAND_LABEL[stand.soort]}</Status>
        <p>{stand.zin}</p>
      </div>
      <a class={`btn ${stand.soort === 'direct' ? '' : 'secondary'}`} href={stand.knop.href}>
        {stand.knop.label}
      </a>
    </div>
  );
}

/** "Qbicle kijkt mee · laatst gekeken 14:05": het bewijs dat de bewaking echt draait. Nooit zonder tijd. */
export function QbicleKijktMee(props: { b: BewakingOverzicht }) {
  const t = props.b.laatstGekeken;
  if (!t) return <span class="kijkt-mee uit">Qbicle kijkt mee zodra de eerste controle klaar is</span>;
  return (
    <span class="kijkt-mee">
      <span class="kijkt-mee-punt" aria-hidden="true"></span>Qbicle kijkt mee · laatst gekeken {wanneer(t)}
    </span>
  );
}

export function BewakingKaart(props: { b: BewakingOverzicht; base: string }) {
  const { b } = props;
  const actief = b.agents.filter((a) => a.status !== 'niet_actief');
  return (
    <section class="card bewaking-kaart stack-sm" id="bewaking" aria-labelledby="bewaking-kop">
      <h2 id="bewaking-kop">Bewaking</h2>
      <BewakingStandBlok b={b} />
      <p class="small muted">
        <QbicleKijktMee b={b} /> · {actief.length} van {b.agents.length} onderdelen bewaakt · van buitenaf, we proberen niets uit
      </p>
    </section>
  );
}

// Dreigingsnieuws ---------------------------------------------------------------------------

const NIEUWS_LABEL = { geraakt: 'Raakt jullie', mogelijk: 'Laat nakijken', niet_geraakt: 'Raakt jullie niet', niet_gezien: 'Niet bij jullie gezien' } as const;
const NIEUWS_KIND = { geraakt: 'crit', mogelijk: 'warn', niet_geraakt: 'ok', niet_gezien: 'unk' } as const;

/** Eén zin voor bovenaan: het antwoord op "Raakt dit nieuws jou?". */
export function nieuwsZin(items: NieuwsItem[]): string {
  const ja = items.filter((i) => i.uitkomst === 'geraakt').length;
  const misschien = items.filter((i) => i.uitkomst === 'mogelijk').length;
  if (!items.length) return 'Geen nieuwe actief misbruikte lekken in software die we van buiten herkennen, de afgelopen 30 dagen.';
  const n = `${items.length} ${items.length === 1 ? 'nieuw lek' : 'nieuwe lekken'} in het nieuws`;
  if (ja) return `${n}. ${ja === 1 ? 'Eén raakt' : `${ja} raken`} jullie: pak ${ja === 1 ? 'het' : 'ze'} vandaag op.`;
  if (misschien) return `${n}. Bij ${misschien === 1 ? 'één' : misschien} kunnen we van buiten niet zien of jullie versie kwetsbaar is: laat dat nakijken.`;
  return `${n}. Geen ervan raakt de software die we bij jullie zien.`;
}

function NieuwsSectie(props: { b: BewakingOverzicht }) {
  const { nieuws } = props.b;
  const relevant = nieuws.items.filter((i) => i.uitkomst === 'geraakt' || i.uitkomst === 'mogelijk');
  const rest = nieuws.items.filter((i) => i.uitkomst !== 'geraakt' && i.uitkomst !== 'mogelijk');
  return (
    <section class="stack" id="nieuws" aria-labelledby="nieuws-kop">
      <h2 id="nieuws-kop">Raakt dit nieuws jou?</h2>
      {!nieuws.stand ? (
        <p class="melding">De controle op nieuwe lekken is nog niet gelukt. Zodra die draait, zie je hier het antwoord.</p>
      ) : (
        <p class={`melding ${relevant.some((i) => i.uitkomst === 'geraakt') ? 'crit' : relevant.length ? '' : 'ok'}`}>{nieuwsZin(nieuws.items)}</p>
      )}
      {relevant.length ? (
        <ul class="list">
          {relevant.map((i) => (
            <li class="list-item">
              <span class={`dot lvl-${NIEUWS_KIND[i.uitkomst]}`} aria-hidden="true"></span>
              <div class="stack-xs">
                <p>
                  <strong>{i.productNaam}</strong> · <Status kind={NIEUWS_KIND[i.uitkomst]}>{NIEUWS_LABEL[i.uitkomst]}</Status>
                </p>
                <p class="small">{i.assets.filter((a) => a.uitkomst === i.uitkomst).map((a) => `${a.label} (${a.software})`).join(', ')}</p>
                <details class="small">
                  <summary>Technisch</summary>
                  <p class="mono-wrap">
                    {i.cveId} · {i.naam} · op de CISA-lijst sinds {i.toegevoegd}
                    {i.epss !== null ? ` · EPSS ${i.epss.toFixed(2)}` : ''}
                    {i.ransomware ? ' · gebruikt bij gijzelsoftware' : ''}
                  </p>
                </details>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length ? (
        <details class="small">
          <summary>Bekijk de {rest.length} lekken die jullie niet raken</summary>
          <ul class="list">
            {rest.map((i) => (
              <li class="list-item">
                <span class="check" aria-hidden="true">✓</span>
                <div class="stack-xs">
                  <p>
                    {i.productNaam}: {NIEUWS_LABEL[i.uitkomst].toLowerCase()}
                  </p>
                  <p class="small mono-wrap">
                    {i.cveId} · sinds {i.toegevoegd}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p class="small">"Niet bij jullie gezien" is geen garantie: software kan verborgen zijn, of draaien op een plek die wij van buiten niet zien.</p>
        </details>
      ) : null}
    </section>
  );
}

// Pagina ----------------------------------------------------------------------------------

function SignaalKaart(props: { s: BewakingSignaal; org: string; magBeoordelen: boolean }) {
  const { s } = props;
  const api = `/api/v1/organisaties/${props.org}/bewaking/${s.id}`;
  return (
    <article class={`finding lvl-${s.ernst}`} id={`signaal-${s.id}`}>
      <div class="row between">
        <h3>{s.titel}</h3>
        <Status kind={ERNST_KIND[s.ernst]}>{s.status === 'niet_herkend' ? 'Niet herkend' : ERNST_LABEL[s.ernst]}</Status>
      </div>
      <p>{s.uitleg}</p>
      {s.wachtOpMeting ? <p class="small muted">We meten dit over een paar minuten nog een keer, om zeker te zijn. Pas dan sturen we een melding.</p> : null}
      <dl class="dl">
        <dt>Asset</dt>
        <dd>
          <a href={`/o/${props.org}/assets/${s.asset.id}`}>{s.asset.label}</a>
        </dd>
        {s.voor === null ? null : (
          <>
            <dt>Was</dt>
            <dd class="mono-wrap">{waarde(s.voor)}</dd>
          </>
        )}
        <dt>{s.feit.startsWith('nieuws.') ? 'Gezien' : 'Nu'}</dt>
        <dd class="mono-wrap">{waarde(s.na)}</dd>
        <dt>Gezien</dt>
        <dd>{wanneer(s.createdAt)}</dd>
        <dt>Referentie</dt>
        <dd class="mono-wrap">{referentieVoor(s.id)}</dd>
      </dl>
      {s.status === 'niet_herkend' ? <Noodstappen /> : <p class="small">{s.watNu}</p>}
      {props.magBeoordelen ? (
        <form class="row" data-api={api}>
          <FormError />
          <button class="btn secondary small-btn" type="submit" name="oordeel" value="verwacht">
            Dit klopt, dit was een bewuste wijziging
          </button>
          {s.status === 'niet_herkend' ? null : (
            <button class="btn danger small-btn" type="submit" name="oordeel" value="niet_herkend">
              Dit herken ik niet
            </button>
          )}
        </form>
      ) : (
        <p class="small">Een eigenaar of beheerder kan dit beoordelen.</p>
      )}
    </article>
  );
}

/** Wat te doen bij een vermoeden van misbruik, in de eerste minuten. */
function Noodstappen() {
  return (
    <div class="melding crit stack-sm">
      <p>
        <strong>Je herkent dit niet. Doe nu het volgende:</strong>
      </p>
      <ol class="stappen">
        <li>Bel je IT-partner, webbouwer of wie je domein beheert. Vraag of zij dit hebben gedaan.</li>
        <li>Was het niemand van jullie? Log in bij de partij waar je domein staat, zet tweestapsverificatie aan, wijzig het wachtwoord en kijk wie er toegang heeft.</li>
        <li>Verander verder nog niets aan de website of mail: maak schermafbeeldingen, zodat je IT-partner kan zien wat er gebeurde.</li>
        <li>Kunnen gegevens van klanten of medewerkers zijn ingezien? Dan kan het een datalek zijn: melden bij de Autoriteit Persoonsgegevens moet binnen 72 uur. Heb je een cyberverzekering, bel dan ook hun hulplijn.</li>
      </ol>
      <p class="small">We blijven dit controleren en laten het hier staan tot jullie het als opgelost of bewust markeren.</p>
    </div>
  );
}

function AgentTegel(props: { a: BewakingAgent }) {
  const { a } = props;
  const lvl = a.status === 'niet_actief' ? 'none' : a.open ? 'warn' : a.status === 'deels' ? 'unk' : 'ok';
  return (
    <div class={`tile lvl-${lvl}`}>
      <div class="tile-top">
        <h3>{a.naam}</h3>
        {agentStatus(a)}
      </div>
      <p class="small">{a.wat}</p>
      <dl class="dl small">
        <dt>Ritme</dt>
        <dd>{a.ritme}</dd>
        {a.status !== 'niet_actief' ? (
          <>
            <dt>Laatst</dt>
            <dd>{a.laatst ? wanneer(a.laatst) : 'nog niet'}</dd>
            <dt>{a.key === 'bereikbaar' ? 'Websites' : a.key === 'poorten' ? 'Adressen' : 'Controles'}</dt>
            <dd>{a.key === 'bereikbaar' || a.key === 'poorten' ? a.controles : `${a.controles} per ronde`}</dd>
          </>
        ) : null}
      </dl>
      {a.nodig ? (
        <p class="small">
          {a.nodig.tekst}{' '}
          {a.nodig.href ? <a href={a.nodig.href}>{a.nodig.label ?? 'Bekijken'}</a> : null}
        </p>
      ) : null}
    </div>
  );
}

function rondeTekst(r: BewakingRonde): string {
  if (r.status === 'mislukt') return 'Controle niet gelukt. We proberen het automatisch opnieuw; dit zegt niets over je assets.';
  const { crit, warn, info } = r.signalen;
  const delen = `${r.controles} controles${r.nietGelukt ? `, waarvan ${r.nietGelukt} niet te beoordelen` : ''}`;
  if (r.leer) return `${delen}. Eerste controle: vastgelegd wat normaal is.`;
  if (crit + warn === 0) return `${delen}. Niets afwijkends${info ? ` (${info} normale ${info === 1 ? 'verandering' : 'veranderingen'})` : ''}.`;
  const n = crit + warn;
  return `${delen}. ${n === 1 ? '1 afwijking' : `${n} afwijkingen`} gemeld${crit ? `, waarvan ${crit} direct nakijken` : ''}.`;
}

export function BewakingPage(props: Ctx & { b: BewakingOverzicht; kanalen?: MeldkanalenInfo }) {
  const { b, org } = props;
  const base = `/o/${org.id}`;
  const laatst = laatsteRonde(b);
  return (
    <Layout title="Bewaking" user={props.user} org={org} active="overzicht">
      <div class="intro">
        <p class="eyebrow">
          <a href={`${base}/overzicht`}>Overzicht</a> · Bewaking
        </p>
        <h1>Bewaking</h1>
        <p class="muted">
          Onze agents controleren je internetgerichte assets automatisch, van buitenaf, zoals een buitenstaander ze ziet. Elke controle vergelijken ze met
          wat normaal is voor jouw assets. Ze melden alleen wat afwijkt, en zeggen erbij wat je kunt doen.
        </p>
        <p class="small">
          <QbicleKijktMee b={b} /> {b.ritmeZin} We proberen niets uit en loggen nergens op in. Wat we niet kunnen zien, zoals verkeer binnen je
          netwerk, staat er eerlijk bij: niet bewaakt is niet hetzelfde als in orde.
        </p>
      </div>

      <BewakingStandBlok b={b} />

      {b.achter.length ? (
        <section class="melding stack-xs" aria-labelledby="achter-kop">
          <p id="achter-kop">
            <strong>Niet gecontroleerd</strong>
          </p>
          <ul class="stappen">
            {b.achter.map((a) => (
              <li>
                {a.name}: laatste geslaagde controle {wanneer(a.laatstOk)}.
              </li>
            ))}
          </ul>
          <p class="small">
            Zolang we niet kunnen kijken, weten we niet of er iets veranderde. Dat is iets anders dan "in orde". Meestal ligt het aan onze kant of aan een
            tijdelijke storing; we proberen het automatisch opnieuw.
          </p>
        </section>
      ) : null}

      <section class="stack" id="afwijkend" aria-labelledby="afwijkend-kop">
        <h2 id="afwijkend-kop">Wat afwijkt van normaal</h2>
        {b.open.length === 0 ? (
          <p class={`melding ${laatst && !b.achter.length ? 'ok' : ''}`}>
            {!laatst
              ? 'Na de eerste controle leren we wat normaal is.'
              : b.achter.length
                ? 'Niets afwijkends bij wat we wel konden controleren. Een deel konden we te lang niet controleren (zie hierboven).'
                : 'Niets afwijkends. Alles wat we konden controleren is zoals normaal.'}
          </p>
        ) : (
          b.open.map((s) => <SignaalKaart s={s} org={org.id} magBeoordelen={b.magBeoordelen} />)
        )}
      </section>

      <NieuwsSectie b={b} />

      <section class="stack" aria-labelledby="agents-kop">
        <h2 id="agents-kop">Je agents</h2>
        <div class="tiles">
          {b.agents.map((a) => (
            <AgentTegel a={a} />
          ))}
        </div>
      </section>

      <div class="dash-cols">
        <section class="card" aria-labelledby="rondes-kop">
          <h2 id="rondes-kop">Wat de agents deden</h2>
          {b.rondes.length === 0 ? (
            <p class="small">Nog geen controles.</p>
          ) : (
            <ol class="timeline">
              {b.rondes.map((r) => (
                <li>
                  <span class="small">
                    {wanneer(r.at)} · {r.domein}
                  </span>
                  <span>{rondeTekst(r)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section class="card" aria-labelledby="rustig-kop">
          <h2 id="rustig-kop">Normale en afgehandelde veranderingen</h2>
          {b.rustig.length === 0 ? (
            <p class="small">Geen in de afgelopen 30 dagen.</p>
          ) : (
            <ul class="list">
              {b.rustig.map((s) => (
                <li class="list-item">
                  <span class="check" aria-hidden="true">✓</span>
                  <div class="stack-xs">
                    <p>{s.titel}</p>
                    <p class="small">
                      {s.asset.label} · {wanneer(s.afgehandeldAt ?? s.createdAt)} ·{' '}
                      {s.status === 'verwacht'
                        ? `bewuste wijziging${s.afgehandeldDoor ? ` (${s.afgehandeldDoor})` : ''}`
                        : s.status === 'vanzelf_hersteld'
                          ? 'vanzelf hersteld'
                          : 'normaal onderhoud'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {props.kanalen ? <MeldingenKaart orgId={org.id} info={props.kanalen} /> : null}
    </Layout>
  );
}
