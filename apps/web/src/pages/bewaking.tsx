/** @jsxImportSource hono/jsx */
import type { BewakingAgent, BewakingOverzicht, BewakingRonde, BewakingSignaal, FeitWaarde, Meldkanaal, NieuwsItem } from '@qbicle/platform';
import { FormError, Layout, Status, tijd, type NavOrg, type PageUser } from '../layout.tsx';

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
function wanneer(d: Date | string, now = new Date()): string {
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

export function BewakingKaart(props: { b: BewakingOverzicht; base: string }) {
  const { b, base } = props;
  const laatst = laatsteRonde(b);
  const alleenLeer = b.rondes.filter((r) => r.status === 'klaar').every((r) => r.leer);
  const actief = b.agents.filter((a) => a.status !== 'niet_actief');
  const top = b.open.slice(0, 3);
  return (
    <section class="card bewaking-kaart" id="bewaking" aria-labelledby="bewaking-kop">
      <div class="row between">
        <h2 id="bewaking-kop">Bewaking</h2>
        <span class="small">
          {laatst ? `Laatste controle ${wanneer(laatst.at)} · ${laatst.controles} controles` : 'Nog geen controle afgerond'}
        </span>
      </div>
      {top.length ? (
        <ul class="list">
          {top.map((s) => (
            <li class="list-item">
              <span class={`dot lvl-${s.ernst}`} aria-hidden="true"></span>
              <div class="stack-xs">
                <p>
                  <strong>{s.titel}</strong>
                </p>
                <p class="small">
                  {ERNST_LABEL[s.ernst]} · {s.asset.label} · {wanneer(s.createdAt)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : !laatst ? (
        <p class="small">Na de eerste controle leren we wat normaal is voor jouw assets.</p>
      ) : alleenLeer ? (
        <p class="melding">We hebben vastgelegd wat normaal is voor {b.bekendNormaal} assets. Vanaf de volgende controle melden we hier wat afwijkt.</p>
      ) : (
        <p class="melding ok">Rustig: niets afwijkends sinds de vorige controle.</p>
      )}
      {b.nieuws.stand ? (
        <p class="small">
          <a href={`${base}/bewaking#nieuws`}>Dreigingsnieuws</a>: {nieuwsZin(b.nieuws.items)}
        </p>
      ) : null}
      <ul class="agent-chips" aria-label="Je agents">
        {b.agents.map((a) => (
          <li class={`agent-chip ${a.status}`}>
            <span class={`dot ${a.status === 'niet_actief' ? '' : a.open ? 'lvl-warn' : 'lvl-ok'}`} aria-hidden="true"></span>
            {a.naam}
            <span class="sr-only">: {a.status === 'niet_actief' ? 'nog niet actief' : a.open ? `${a.open} afwijkingen` : 'rustig'}</span>
          </li>
        ))}
      </ul>
      <div class="row between">
        <span class="small">
          {actief.length} van {b.agents.length} agents actief · {b.agents[0]?.ritme.toLowerCase()}
        </span>
        <a class="btn secondary small-btn" href={`${base}/bewaking`}>
          {b.open.length ? 'Bekijk en beoordeel' : 'Bekijk de bewaking'}
        </a>
      </div>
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
        <p class="melding">De dagelijkse controle op nieuwe lekken is nog niet gelukt. Zodra die draait, zie je hier het antwoord.</p>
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

// Meldingen ------------------------------------------------------------------------------------

export interface KanalenInfo {
  kanalen: Meldkanaal[];
  kanMaken: boolean;
  kluis: boolean;
}

function MeldingenSectie(props: { org: string; k: KanalenInfo }) {
  const { k, org } = props;
  const api = `/api/v1/organisaties/${org}/meldkanalen`;
  return (
    <section class="card stack-sm" id="meldingen" aria-labelledby="meldingen-kop">
      <h2 id="meldingen-kop">Meldingen</h2>
      <p class="small">
        Mail aan eigenaren en beheerders staat altijd aan. Werken jullie of je IT-partner in Teams of Slack? Dan kan Qbicle daar ook melden. We sturen
        alleen de titel en een link, nooit technische details.
      </p>
      {k.kanalen.length ? (
        <ul class="list">
          {k.kanalen.map((c) => (
            <li class="list-item">
              <span class={`dot ${c.actief && !c.laatsteFout ? 'lvl-ok' : 'lvl-warn'}`} aria-hidden="true"></span>
              <div class="stack-xs">
                <p>
                  <strong>{c.naam}</strong> · {c.soort === 'teams' ? 'Teams' : 'Slack'} · {c.drempel === 'crit' ? 'alleen direct nakijken' : 'aandacht en direct nakijken'}
                </p>
                <p class="small">
                  {!c.actief
                    ? `Uitgezet na herhaalde fouten (${c.laatsteFout ?? 'onbekend'}). Verwijder en koppel opnieuw.`
                    : c.laatsteFout
                      ? `Laatste bericht kwam niet aan: ${c.laatsteFout}.`
                      : c.laatstOkAt
                        ? `Werkt · laatst ${wanneer(c.laatstOkAt)} · adres eindigt op …${c.adresEind}`
                        : `Adres eindigt op …${c.adresEind}`}
                </p>
              </div>
              {k.kanMaken ? (
                <form data-api={`${api}/${c.id}`} data-method="DELETE" data-bevestig="Dit kanaal ontkoppelen?">
                  <button class="btn secondary small-btn" type="submit">
                    Ontkoppelen
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!k.kanMaken ? (
        <p class="small">Een eigenaar of beheerder kan Teams of Slack koppelen.</p>
      ) : !k.kluis ? (
        <p class="small">Teams en Slack zijn op deze server nog niet ingeschakeld.</p>
      ) : (
        <details>
          <summary>Teams of Slack koppelen</summary>
          <form class="stack-sm" data-api={api}>
            <FormError />
            <fieldset class="row">
              <legend class="small">Waar</legend>
              <label>
                <input type="radio" name="soort" value="teams" checked /> Teams
              </label>
              <label>
                <input type="radio" name="soort" value="slack" /> Slack
              </label>
            </fieldset>
            <label class="stack-xs">
              Webhook-adres
              <input id="kanaal-adres" name="adres" type="url" required autocomplete="off" placeholder="https://..." />
              <span class="small">
                Teams: maak in het kanaal een workflow "Post to a channel when a webhook request is received". Slack: maak een Incoming Webhook. Plak het
                adres hier. We sturen meteen een testbericht.
              </span>
            </label>
            <label class="stack-xs">
              Naam (optioneel)
              <input id="kanaal-naam" name="naam" maxlength={80} placeholder="Bijvoorbeeld: IT-partner" />
            </label>
            <label class="stack-xs">
              Wat melden
              <select id="kanaal-drempel" name="drempel">
                <option value="warn">Aandacht en direct nakijken</option>
                <option value="crit">Alleen direct nakijken</option>
              </select>
            </label>
            <button class="btn small-btn" type="submit">
              Koppelen en testbericht sturen
            </button>
          </form>
        </details>
      )}
    </section>
  );
}

// Pagina ----------------------------------------------------------------------------------

function SignaalKaart(props: { s: BewakingSignaal; org: string; magBeoordelen: boolean }) {
  const { s } = props;
  const api = `/api/v1/organisaties/${props.org}/bewaking/${s.id}`;
  return (
    <article class={`finding lvl-${s.ernst}`}>
      <div class="row between">
        <h3>{s.titel}</h3>
        <Status kind={ERNST_KIND[s.ernst]}>{s.status === 'niet_herkend' ? 'Niet herkend' : ERNST_LABEL[s.ernst]}</Status>
      </div>
      <p>{s.uitleg}</p>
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
            <dt>Controles</dt>
            <dd>{a.controles} in de laatste ronde</dd>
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

/** Vraag Qbicle: uitleg in gewone taal over je eigen situatie. Alleen-lezen. */
function VraagSectie(props: { org: string; aan: boolean }) {
  const voorbeelden = ['Wat moet ik deze week als eerste doen?', 'Waarom staat mijn score zo hoog?', 'Raakt het laatste nieuws ons?'];
  return (
    <section class="card stack-sm" id="vraag" aria-labelledby="vraag-kop">
      <h2 id="vraag-kop">Vraag Qbicle</h2>
      {!props.aan ? (
        <p class="small">Vraag Qbicle staat op deze server nog niet aan.</p>
      ) : (
        <>
          <p class="small">
            Stel een vraag over je eigen situatie. Qbicle antwoordt in gewone taal, alleen op basis van wat we bij jullie zagen. Het kan niets
            wijzigen, en we bewaren je vraag niet.
          </p>
          <form class="stack-sm" data-api={`/api/v1/organisaties/${props.org}/vraag`} data-toon-veld="tekst" data-toon-in="vraag-antwoord" data-bezig="Even nadenken…">
            <FormError />
            <label class="stack-xs">
              Je vraag
              <input name="vraag" type="text" required minlength={3} maxlength={500} autocomplete="off" placeholder={voorbeelden[0]} list="vraag-voorbeelden" />
            </label>
            <datalist id="vraag-voorbeelden">
              {voorbeelden.map((v) => (
                <option value={v} />
              ))}
            </datalist>
            <div>
              <button class="btn" type="submit">
                Vraag
              </button>
            </div>
          </form>
          <p id="vraag-antwoord" class="melding vraag-antwoord" aria-live="polite" hidden></p>
          <p class="small muted">Antwoorden worden gemaakt door een AI-model. Twijfel je, vraag het dan je IT-partner.</p>
        </>
      )}
    </section>
  );
}

export function BewakingPage(props: Ctx & { b: BewakingOverzicht; kanalen?: KanalenInfo; vraagAan?: boolean }) {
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
          {laatst ? `Laatste controle ${wanneer(laatst.at)}.` : 'Nog geen controle afgerond.'} We proberen niets uit en loggen nergens op in. Wat
          een agent niet kan zien, staat er eerlijk bij.
        </p>
      </div>

      <section class="stack" aria-labelledby="afwijkend-kop">
        <h2 id="afwijkend-kop">Wat afwijkt van normaal</h2>
        {b.open.length === 0 ? (
          <p class={`melding ${laatst ? 'ok' : ''}`}>
            {laatst ? 'Niets afwijkends. Alles wat we konden controleren is zoals normaal.' : 'Na de eerste controle leren we wat normaal is.'}
          </p>
        ) : (
          b.open.map((s) => <SignaalKaart s={s} org={org.id} magBeoordelen={b.magBeoordelen} />)
        )}
      </section>

      <VraagSectie org={org.id} aan={Boolean(props.vraagAan)} />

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
      {props.kanalen ? <MeldingenSectie org={org.id} k={props.kanalen} /> : null}
    </Layout>
  );
}
