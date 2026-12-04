/** @jsxImportSource hono/jsx */
import type { Scanopdracht, ScanopdrachtDetail, ScanDoel, ScanRun } from '@qbicle/platform';
import { PROFIELEN, type BewijsMethode, type PoortBevinding, type Soort } from '@qbicle/poortscan';
import { FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';
import { Copy } from './dashboard.tsx';

type Ctx = { user: PageUser; org: NavOrg };

const NL = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
const NL_TIJD = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

const SOORT: Record<Soort, string> = {
  eigen: 'Eigen bereik',
  cloud: 'Cloud',
  hosting: 'Hosting',
  cdn: 'Gedeelde dienst (CDN of websitebouwer)',
  provider: 'Internetaansluiting (provider)',
  onbekend: 'Onbekend',
};
const STATUS: Record<Scanopdracht['status'], { kind: 'ok' | 'warn' | 'crit' | 'unk'; tekst: string }> = {
  concept: { kind: 'warn', tekst: 'Nog niet getekend' },
  actief: { kind: 'ok', tekst: 'Actief' },
  verlopen: { kind: 'unk', tekst: 'Verlopen' },
  ingetrokken: { kind: 'unk', tekst: 'Ingetrokken' },
};
const METHODE: Record<BewijsMethode, string> = {
  'ripe-mail': 'Bevestiging door het RIPE-contact',
  'ripe-domein': 'RIPE-contact op je eigen domein',
  ptr: 'Reverse DNS onder je eigen domein',
  webbestand: 'Bestand op de webserver',
};
const URG: Record<PoortBevinding['urgentie'], { kind: 'crit' | 'warn' | 'ok'; tekst: string }> = {
  crit: { kind: 'crit', tekst: 'Nu dichtzetten' },
  warn: { kind: 'warn', tekst: 'Nalopen' },
  info: { kind: 'ok', tekst: 'Ter info' },
};

function venster(o: Pick<Scanopdracht, 'uurVan' | 'uurTot'>): string {
  return o.uurVan === o.uurTot ? 'hele dag' : `${o.uurVan}:00 tot ${o.uurTot}:00`;
}

/** Als de vlag uit staat: uitleggen waarom het er nog niet is. */
export function PoortscanUitPage(props: Ctx) {
  return (
    <Layout title="Open poorten" user={props.user} org={props.org} active="poortscan">
      <div class="intro">
        <span class="eyebrow">Open poorten · binnenkort</span>
        <h1>Laat zien welke deuren van buiten open staan</h1>
        <p class="lead">
          Met jouw schriftelijke toestemming controleert Qbicle je eigen IP-adressen op open poorten, zoals extern bureaublad of een database die
          op internet staat. We zetten dit aan zodra de juridische toets van de scanopdracht klaar is.
        </p>
      </div>
      <section class="card">
        <h2>Tot die tijd</h2>
        <p class="small">
          Koppel je router onder <a href={`/o/${props.org.id}/koppelingen`}>Koppelingen</a>. Dan lezen we de doorgestuurde poorten uit zonder iets van buiten
          te scannen.
        </p>
      </section>
    </Layout>
  );
}

export function PoortscanPage(props: Ctx & { opdrachten: Scanopdracht[]; magBeheren: boolean }) {
  const { org } = props;
  return (
    <Layout title="Open poorten" user={props.user} org={org} active="poortscan">
      <div class="intro">
        <span class="eyebrow">Open poorten</span>
        <h1>Welke deuren staan van buiten open?</h1>
        <p class="lead">
          Jij geeft toestemming, wij kijken alleen of er wordt opengedaan. Geen inlogpogingen, geen aanvallen. Alleen adressen die echt van jou zijn.
        </p>
      </div>
      <div class="row between">
        <p class="small">
          {props.opdrachten.length} {props.opdrachten.length === 1 ? 'scanopdracht' : 'scanopdrachten'}
        </p>
        {props.magBeheren ? (
          <a class="btn" href={`/o/${org.id}/poortscan/nieuw`}>
            Nieuwe scanopdracht
          </a>
        ) : null}
      </div>
      {props.opdrachten.length === 0 ? (
        <section class="card leeg">
          <h2>Nog geen scanopdracht</h2>
          <ol class="steps">
            <li>
              <div>
                <b>Adressen opgeven</b>
                <span class="small">Wij zoeken op van wie elk adres is en halen gedeelde adressen eruit.</span>
              </div>
            </li>
            <li>
              <div>
                <b>Laten zien dat ze van jou zijn</b>
                <span class="small">Via reverse DNS, een bestandje op je server of een mail aan het RIPE-contact.</span>
              </div>
            </li>
            <li>
              <div>
                <b>Lezen wat er gebeurt en tekenen</b>
                <span class="small">Een eigenaar van het bedrijf tekent. Intrekken kan altijd.</span>
              </div>
            </li>
          </ol>
        </section>
      ) : (
        <div class="koppel-grid">
          {props.opdrachten.map((o) => {
            const klaar = o.doelen.filter((d) => d.klaar).length;
            return (
              <a class="card systeem-kaart" href={`/o/${org.id}/poortscan/${o.id}`}>
                <div class="row between">
                  <h3>{o.naam}</h3>
                  <Status kind={STATUS[o.status].kind}>{STATUS[o.status].tekst}</Status>
                </div>
                <p class="meta">
                  {o.doelen.length} {o.doelen.length === 1 ? 'adres' : 'adressen'} · {klaar} met bewijs · {o.frequentie} · {venster(o)}
                </p>
                <p class="small">
                  {NL.format(o.vanaf)} tot {NL.format(o.tot)}
                </p>
              </a>
            );
          })}
        </div>
      )}
    </Layout>
  );
}

export function NieuweScanopdrachtPage(props: Ctx & { vandaag: string; overDrieMaanden: string }) {
  const { org } = props;
  const uren = Array.from({ length: 24 }, (_, i) => i);
  return (
    <Layout title="Nieuwe scanopdracht" user={props.user} org={org} active="poortscan">
      <a href={`/o/${org.id}/poortscan`}>← Open poorten</a>
      <div class="intro">
        <h1>Nieuwe scanopdracht</h1>
        <p class="lead">Geef de vaste IP-adressen van je eigen internetaansluiting of servers. Je tekent pas als alles klopt.</p>
      </div>
      <form class="stack" data-api={`/api/v1/organisaties/${org.id}/poortscan`} data-next={`/o/${org.id}/poortscan/{id}`}>
        <FormError />
        <fieldset class="card">
          <h2>Welke adressen?</h2>
          <label>
            Naam
            <input type="text" name="naam" required maxlength={120} placeholder="Bijvoorbeeld Kantoor Utrecht" />
          </label>
          <label>
            IP-adressen
            <span class="hint">Eén per regel. Een klein bereik mag ook, tot 16 adressen (bijv. 81.204.12.16/29). Geen domeinnamen.</span>
            <textarea name="adressen" required rows={4} maxlength={4000} placeholder={'81.204.12.18\n2a02:a440:1:2::10'}></textarea>
          </label>
        </fieldset>
        <fieldset class="card">
          <h2>Wanneer en hoe vaak?</h2>
          <div class="grid">
            <label>
              Vanaf
              <input type="date" name="vanaf" required value={props.vandaag} />
            </label>
            <label>
              Tot en met <span class="hint">Hooguit een jaar.</span>
              <input type="date" name="tot" required value={props.overDrieMaanden} />
            </label>
          </div>
          <div class="grid">
            <label>
              Hoe vaak
              <select name="frequentie">
                <option value="eenmalig">Eén keer</option>
                <option value="maandelijks" selected>
                  Elke maand
                </option>
                <option value="wekelijks">Elke week</option>
              </select>
            </label>
            <label>
              Welke poorten
              <select name="profiel">
                <option value="basis" selected>
                  Basis: {PROFIELEN.basis.length} poorten waar het bij MKB meestal misgaat
                </option>
                <option value="uitgebreid">Uitgebreid: {PROFIELEN.uitgebreid.length} poorten, ook NAS, VPN en camera's</option>
              </select>
            </label>
          </div>
          <div class="grid">
            <label>
              Tijdvenster van <span class="hint">Nederlandse tijd. Buiten werktijd is het rustigst.</span>
              <select name="uurVan">
                {uren.map((u) => (
                  <option value={String(u)} selected={u === 22}>
                    {u}:00
                  </option>
                ))}
              </select>
            </label>
            <label>
              tot
              <select name="uurTot">
                {uren.map((u) => (
                  <option value={String(u)} selected={u === 6}>
                    {u}:00
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
        <div class="row">
          <button class="btn" type="submit">
            Adressen controleren
          </button>
          <span class="small">We zoeken op van wie de adressen zijn. Er wordt nog niets gescand.</span>
        </div>
      </form>
    </Layout>
  );
}

function DoelStatus(props: { d: ScanDoel }) {
  const { d } = props;
  if (d.regel === 'uitsluiten') return <Status kind="crit">Uitgesloten</Status>;
  if (d.klaar) return <Status kind="ok">Bewijs in orde</Status>;
  if (d.regel === 'bevestiging' && !d.bevestigd) return <Status kind="warn">Bevestiging nodig</Status>;
  return <Status kind="warn">Bewijs nodig</Status>;
}

function BewijsKnop(props: { api: string; methode: BewijsMethode; label: string; next: string; secondary?: boolean }) {
  return (
    <form data-api={props.api} data-next={props.next}>
      <FormError />
      <input type="hidden" name="methode" value={props.methode} />
      <button class={props.secondary ? 'btn secondary small-btn' : 'btn small-btn'} type="submit">
        {props.label}
      </button>
    </form>
  );
}

function DoelKaart(props: { o: ScanopdrachtDetail; d: ScanDoel; orgId: string; domeinVoorbeeld: string }) {
  const { o, d } = props;
  const api = `/api/v1/organisaties/${props.orgId}/poortscan/${o.id}/adressen/${d.id}`;
  const terug = `/o/${props.orgId}/poortscan/${o.id}`;
  const bewerkbaar = o.status === 'concept' && o.magBeheren;
  return (
    <article class="card stack-sm">
      <div class="row between">
        <h3>
          <code>{d.adres}</code>
        </h3>
        <DoelStatus d={d} />
      </div>
      <p class="meta">
        {SOORT[d.soort]}
        {d.partij ? ` · ${d.partij}` : ''}
        {d.ptr.length ? ` · ${d.ptr[0]}` : ''}
      </p>
      <p class="small">{d.uitleg}</p>
      {d.klaar && d.bewijsMethode ? (
        <p class="small">
          Bewijs: {METHODE[d.bewijsMethode]}
          {d.bewijsAt ? `, ${NL.format(d.bewijsAt)}` : ''}.
        </p>
      ) : null}

      {bewerkbaar && d.regel === 'bevestiging' ? (
        <form class="stack-sm" data-api={`${api}/eigen-server`} data-next={terug}>
          <FormError />
          <label class="vink">
            <input type="checkbox" name="bevestigd" checked={d.bevestigd} />
            Dit is een eigen server of VPS met een vast, eigen IP-adres (niet gedeeld met andere klanten), en {d.partij ?? 'de partij'} staat scans van eigen servers toe.
          </label>
          <button class="btn secondary small-btn" type="submit">
            Opslaan
          </button>
        </form>
      ) : null}

      {bewerkbaar && d.regel !== 'uitsluiten' && !d.klaar && (d.regel !== 'bevestiging' || d.bevestigd) ? (
        <details class="uitklap" open>
          <summary>Laat zien dat dit adres van jou is</summary>
          <div class="stack">
            {d.methodes.includes('ptr') ? (
              <div class="stack-sm">
                <b>Reverse DNS</b>
                <p class="small">
                  Laat je provider of hoster de PTR-naam van {d.adres} instellen op een naam onder je bevestigde domein, bijvoorbeeld{' '}
                  <code>server.{props.domeinVoorbeeld}</code>, en zorg dat die naam terugwijst naar dit adres.
                </p>
                <BewijsKnop api={`${api}/bewijs`} methode="ptr" label="Reverse DNS controleren" next={terug} secondary />
              </div>
            ) : null}
            {d.methodes.includes('webbestand') ? (
              <div class="stack-sm">
                <b>Bestand op de webserver</b>
                <p class="small">Zet dit bestand op de webserver die op dit adres draait (poort 80):</p>
                <Copy value={d.webbestand.url} label="adres van het bestand" />
                <p class="small">met precies deze regel als inhoud:</p>
                <Copy value={d.webbestand.inhoud} label="inhoud" />
                <BewijsKnop api={`${api}/bewijs`} methode="webbestand" label="Bestand controleren" next={terug} secondary />
              </div>
            ) : null}
            {d.methodes.includes('ripe-mail') && d.ripeMails.length ? (
              <form class="stack-sm" data-api={`${api}/bewijs`} data-next={terug}>
                <b>Mail aan het RIPE-contact</b>
                <p class="small">RIPE noemt deze contactadressen voor dit bereik. Wie de mail leest, bevestigt dat jullie dit adres beheren.</p>
                <FormError />
                <input type="hidden" name="methode" value="ripe-mail" />
                <select name="mailNaar">
                  {d.ripeMails.map((m) => (
                    <option value={m}>{m}</option>
                  ))}
                </select>
                <button class="btn secondary small-btn" type="submit">
                  Bevestigingsmail sturen
                </button>
                {d.mailNaar ? <p class="small">Laatst gestuurd naar {d.mailNaar}. De link is 72 uur geldig.</p> : null}
              </form>
            ) : null}
          </div>
        </details>
      ) : null}
    </article>
  );
}

function Bevindingen(props: { b: PoortBevinding[] }) {
  if (!props.b.length) return <p class="small">Geen open poorten gevonden van de poorten die we bekeken.</p>;
  return (
    <ul class="poortlijst">
      {props.b.map((x) => (
        <li>
          <div class="row">
            <Status kind={URG[x.urgentie].kind}>{URG[x.urgentie].tekst}</Status>
            <b>
              {x.dienst} open op {x.adres}
            </b>
            <span class="tag">poort {x.poort}</span>
          </div>
          <span class="small">{x.betekenis}</span>
          <span class="small">
            <b>Wat te doen:</b> {x.actie}
          </span>
          {x.banner ? (
            <span class="small muted">
              Dienst meldde zich als: <code>{x.banner}</code>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const RUN: Record<ScanRun['status'], string> = {
  gepland: 'Gepland',
  bezig: 'Bezig',
  klaar: 'Klaar',
  gestopt: 'Gestopt',
  overgeslagen: 'Overgeslagen',
  mislukt: 'Mislukt',
};

export function ScanopdrachtPage(props: Ctx & { o: ScanopdrachtDetail; domeinVoorbeeld: string }) {
  const { org, o } = props;
  const klaar = o.doelen.filter((d) => d.klaar).length;
  const uit = o.doelen.filter((d) => d.regel === 'uitsluiten').length;
  const laatste = o.runs.find((r) => r.status === 'klaar' || r.status === 'gestopt');
  const gepland = o.runs.find((r) => r.status === 'gepland');
  return (
    <Layout title={o.naam} user={props.user} org={org} active="poortscan">
      <a href={`/o/${org.id}/poortscan`}>← Open poorten</a>
      <div class="intro">
        <div class="row">
          <h1>{o.naam}</h1>
          <Status kind={STATUS[o.status].kind}>{STATUS[o.status].tekst}</Status>
        </div>
        <p class="lead">
          {o.doelen.length} {o.doelen.length === 1 ? 'adres' : 'adressen'}: {klaar} met bewijs{uit ? `, ${uit} uitgesloten` : ''}. {o.frequentie === 'eenmalig' ? 'Eén keer' : o.frequentie === 'wekelijks' ? 'Elke week' : 'Elke maand'},{' '}
          {venster(o)}, van {NL.format(o.vanaf)} tot {NL.format(o.tot)}.
        </p>
      </div>

      {laatste ? (
        <section class="card stack">
          <div class="row between">
            <h2>Wat we vonden</h2>
            <span class="small">
              {laatste.finishedAt ? NL_TIJD.format(laatste.finishedAt) : ''} · {laatste.pogingen} verbindingen
            </span>
          </div>
          <Bevindingen b={laatste.bevindingen} />
        </section>
      ) : null}

      <section class="stack">
        <h2>1. Adressen en bewijs</h2>
        {o.doelen.map((d) => (
          <DoelKaart o={o} d={d} orgId={org.id} domeinVoorbeeld={props.domeinVoorbeeld} />
        ))}
      </section>

      <section class="card stack">
        <h2>2. Wat er gebeurt</h2>
        <dl class="facts">
          <dt>Omvang</dt>
          <dd>
            {o.impact.poortenPerAdres} poorten per adres, {o.impact.verbindingen} verbindingen in totaal
          </dd>
          <dt>Snelheid</dt>
          <dd>Hooguit {o.impact.perSeconde} verbindingen per seconde, 2 tegelijk per adres</dd>
          <dt>Duur</dt>
          <dd>Ongeveer {o.impact.minuten} {o.impact.minuten === 1 ? 'minuut' : 'minuten'} per keer</dd>
          {o.bronIps.length ? (
            <>
              <dt>Vanaf</dt>
              <dd>{o.bronIps.join(', ')}</dd>
            </>
          ) : null}
        </dl>
        <div class="dash-cols">
          <div class="stack-sm">
            <b>Wat we doen</b>
            <ul class="uitleg small">
              {o.impact.wat.map((t) => (
                <li>{t}</li>
              ))}
            </ul>
          </div>
          <div class="stack-sm">
            <b>Wat we nooit doen</b>
            <ul class="uitleg small">
              {o.impact.nooit.map((t) => (
                <li>{t}</li>
              ))}
            </ul>
          </div>
        </div>
        <div class="melding warn stack-sm">
          <b>Kans op hinder</b>
          <ul class="uitleg small">
            {o.impact.risico.map((t) => (
              <li>{t}</li>
            ))}
          </ul>
        </div>
        <div class="stack-sm">
          <b>Ons advies</b>
          <ul class="uitleg small">
            {o.impact.advies.map((t) => (
              <li>{t}</li>
            ))}
          </ul>
        </div>
      </section>

      {o.status === 'concept' ? (
        <section class="card stack">
          <h2>3. Toestemming geven</h2>
          {o.nietKlaar ? <p class="melding">{o.nietKlaar}</p> : null}
          <details class="uitklap">
            <summary>De volledige tekst van de scanopdracht</summary>
            <pre class="small tekst-opdracht">{o.tekst}</pre>
          </details>
          {o.magTekenen ? (
            <form class="stack" data-api={`/api/v1/organisaties/${org.id}/poortscan/${o.id}/tekenen`} data-next={`/o/${org.id}/poortscan/${o.id}`}>
              <FormError />
              <fieldset class="stack kaal" disabled={Boolean(o.nietKlaar)}>
                <div class="grid">
                  <label>
                    Je volledige naam
                    <input type="text" name="naam" required maxlength={200} />
                  </label>
                  <label>
                    Functie
                    <input type="text" name="functie" required maxlength={200} placeholder="Bijvoorbeeld directeur-eigenaar" />
                  </label>
                </div>
                <label class="vink">
                  <input type="checkbox" name="bevoegd" required />
                  Ik ben bevoegd om namens {org.name} deze opdracht te geven.
                </label>
                <label class="vink">
                  <input type="checkbox" name="impactGelezen" required />
                  Ik heb gelezen wat er gebeurt, ook dat oude apparatuur in zeldzame gevallen kan haperen.
                </label>
                <label class="vink">
                  <input type="checkbox" name="akkoord" required />
                  De adressen met bewijs zijn van ons of worden door ons beheerd, en ik geef toestemming voor deze scans.
                </label>
                <div class="row">
                  <button class="btn" type="submit">
                    Scanopdracht tekenen
                  </button>
                  <span class="small">Je krijgt een kopie per mail. Intrekken kan altijd.</span>
                </div>
              </fieldset>
            </form>
          ) : (
            <p class="small">Alleen een eigenaar van {org.name} kan tekenen. Jij kunt de adressen en het bewijs alvast klaarzetten.</p>
          )}
        </section>
      ) : null}

      {o.getekend ? (
        <section class="card stack-sm">
          <h2>Toestemming</h2>
          <p class="small">
            Getekend door {o.getekend.naam} ({o.getekend.functie}) op {NL_TIJD.format(o.getekend.at)}, versie {o.getekend.voorwaardenVersie}.
            {gepland ? ` Volgende scan: ${NL_TIJD.format(gepland.geplandOp)} (binnen het tijdvenster).` : ''}
          </p>
          {o.runs.length ? (
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Wanneer</th>
                    <th>Status</th>
                    <th class="num">Verbindingen</th>
                    <th class="num">Open</th>
                    <th>Logboek</th>
                  </tr>
                </thead>
                <tbody>
                  {o.runs.map((r) => (
                    <tr>
                      <td class="nowrap">{NL_TIJD.format(r.startedAt ?? r.geplandOp)}</td>
                      <td>{RUN[r.status]}{r.melding ? <span class="small muted"> · {r.melding}</span> : null}</td>
                      <td class="num">{r.pogingen}</td>
                      <td class="num">{r.bevindingen.length}</td>
                      <td>{r.pogingen ? <a href={`/api/v1/organisaties/${org.id}/poortscan-runs/${r.id}/log`}>Elke verbinding</a> : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {(o.status === 'actief' || o.status === 'concept') && o.magBeheren ? (
        <section class="card danger-zone stack-sm">
          <h2>Intrekken</h2>
          <p class="small">Stopt meteen: geplande scans vervallen en een lopende scan stopt bij de volgende poort.</p>
          <form data-api={`/api/v1/organisaties/${org.id}/poortscan/${o.id}/intrekken`} data-next={`/o/${org.id}/poortscan/${o.id}`} data-bevestig="Scanopdracht intrekken? Er wordt daarna niets meer gescand.">
            <FormError />
            <button class="btn secondary" type="submit">
              Scanopdracht intrekken
            </button>
          </form>
        </section>
      ) : null}
    </Layout>
  );
}

export function ScanadresBevestigdPage() {
  return (
    <Layout title="Bedankt" minimal>
      <section class="card narrow stack-sm">
        <h1>Bedankt, het adres is bevestigd</h1>
        <p>
          De organisatie kan het adres nu opnemen in haar scanopdracht. Er wordt pas gescand als een eigenaar van die organisatie de opdracht tekent, en
          alleen binnen de afgesproken periode en tijden.
        </p>
      </section>
    </Layout>
  );
}
