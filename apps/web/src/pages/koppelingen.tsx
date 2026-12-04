/** @jsxImportSource hono/jsx */
import {
  AWS_ORGANISATIE_STAPPEN,
  CATEGORIEEN,
  inPakket,
  KOPPELINGEN,
  PARTIJ_SOORT_NAAM,
  PARTIJ_SOORTEN,
  vindKoppeling,
  type Koppeling,
  type KoppelingStand,
  type KoppelingStatus,
  type StapScherm,
  type Verdieping,
  type VoorbeeldBevinding,
} from '@qbicle/koppelingen';
import type { Child } from 'hono/jsx';
import type { CloudPartijenOverzicht, GeregistreerdePartij } from '@qbicle/platform';
import { Controle, datum, FormError, Layout, PakketgrensKaart, Status, Waarom, type NavOrg, type PageUser } from '../layout.tsx';
import type { Pakketgrens } from '@qbicle/platform';
import { AwsKoppelen, AzureKoppelen, CloudAssetsKaart, CloudflareKoppelen, TokenKoppelen, type CloudKoppelInfo } from './cloud.tsx';
import { M365ControlesKaart, M365Koppelen } from './microsoft365.tsx';
import { AppsToegangKaart, AppsToegangM365 } from './appstoegang.tsx';

/** Artikel in het helpcentrum per koppeling (de rest valt terug op 'waarom koppelen'). */
const HELP_ARTIKEL: Partial<Record<string, string>> = { 'google-workspace': 'google-workspace-koppelen', microsoft365: 'microsoft-365-koppelen' };

type Ctx = { user: PageUser; org: NavOrg };

const tijd = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }) : '';

export function KoppelingStatusBadge(props: { k: Koppeling; s: KoppelingStand | undefined; plan: string | null; grens?: Pakketgrens | null }) {
  const { k, s } = props;
  const status: KoppelingStatus = s?.status ?? 'niet_gekoppeld';
  if (status === 'actief') return <Status kind="ok">Actief</Status>;
  if (status === 'let_op') return <Status kind="warn">Actief, let op</Status>;
  if (status === 'wacht_op_it') return <Status kind="warn">Wacht op IT</Status>;
  if (status === 'fout') return <Status kind="crit">Werkt niet</Status>;
  if (status === 'ingetrokken') return <Status kind="unk">Ingetrokken</Status>;
  if (k.beschikbaarheid === 'binnenkort') return <Status kind="unk">{s?.interesse ? 'Binnenkort, we laten het weten' : 'Binnenkort'}</Status>;
  if (props.grens) return <Status kind="unk">Niet in je pakket</Status>;
  if (!inPakket(k, props.plan)) return <Status kind="unk">In Business</Status>;
  return <Status kind="unk">Niet gekoppeld</Status>;
}

function Urgentie(props: { u: VoorbeeldBevinding['urgentie'] }) {
  if (props.u === 'crit') return <Status kind="crit">Nu oppakken</Status>;
  if (props.u === 'warn') return <Status kind="warn">Binnenkort</Status>;
  return <Status kind="ok">In orde</Status>;
}

/** Waarden die IT moet kopiëren (Client-ID, rechten). Staat boven het stappenplan. */
function KopieerBlok(props: { v: Verdieping }) {
  return (
    <div class="kopieer-blok">
      {props.v.kopieer.map((x) => (
        <div class="kopieer-regel">
          <div class="row">
            <b>{x.label}</b>
            {x.waarde ? (
              <button type="button" class="btn secondary klein" data-kopieer={x.waarde}>
                Kopieer
              </button>
            ) : null}
          </div>
          {x.waarde ? <code class="kopieer-waarde">{x.waarde}</code> : null}
          <span class="small">{x.uitleg}</span>
        </div>
      ))}
    </div>
  );
}

/** Uitklapper "Meer uitleg per stap": standaard dicht, de korte stappen blijven leidend. */
function VerdiepingUitklap(props: { k: Koppeling; v: Verdieping; metMail: boolean }) {
  const { k, v } = props;
  return (
    <details class="uitklap verdieping">
      <summary>Meer uitleg per stap</summary>
      <h3>Eerst een paar woorden uitgelegd</h3>
      <dl class="begrippen">
        {v.begrippen.map((b) => (
          <>
            <dt>{b.term}</dt>
            <dd>{b.uitleg}</dd>
          </>
        ))}
      </dl>
      <h3>Wat je per stap ziet</h3>
      <ol class="steps verdieping-stappen">
        {k.stappen.map((st, i) => (
          <li>
            <span>
              <b>{st}</b>
              <span class="small">{v.perStap[i]?.jeZiet}</span>
              {v.perStap[i]?.letOp ? <span class="small let-op">Let op: {v.perStap[i]!.letOp}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      <h3>Lukt het niet?</h3>
      <ul class="fouten">
        {v.fouten.map((f) => (
          <li>
            <b>{f.probleem}</b>
            <span class="small">{f.oplossing}</span>
          </li>
        ))}
      </ul>
      <h3>Weer intrekken</h3>
      <ol class="uitleg">
        {v.intrekken.map((x) => (
          <li>{x}</li>
        ))}
      </ol>
      {props.metMail ? (
        <>
          <h3>Mail voor je IT-beheerder</h3>
          <p class="small">Doe je het niet zelf? Kopieer deze mail, maak hierboven een link voor IT en plak die op de plek van [link].</p>
          <div class="mail-voorbeeld">
            <p>
              <b>Onderwerp:</b> {v.mail.onderwerp}
            </p>
            <pre>{v.mail.tekst}</pre>
          </div>
          <button type="button" class="btn secondary klein" data-kopieer={`Onderwerp: ${v.mail.onderwerp}\n\n${v.mail.tekst}`}>
            Kopieer mail
          </button>
        </>
      ) : null}
      <p class="small gecontroleerd">{v.gecontroleerd}</p>
    </details>
  );
}

const ICOON_PAD: Record<StapScherm['icoon'], string> = {
  kopieer: 'M9 9h10v10H9z M5 15V5h10',
  inloggen: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4 M10 17l5-5-5-5 M15 12H3',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  delegatie: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  toevoegen: 'M12 5v14 M5 12h14',
  controleren: 'M20 6L9 17l-5-5',
  downloaden: 'M12 3v12 M7 10l5 5 5-5 M5 21h14',
  plakken: 'M9 4h6v3H9z M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2',
  sleutel: 'M15 7a4 4 0 1 1-3.9 5H9l-1 1-1-1-1 1-1-1 2-2h4.1A4 4 0 0 1 15 7z',
};

function Icoon(props: { naam: StapScherm['icoon'] }) {
  return (
    <svg class="stap-icoon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d={ICOON_PAD[props.naam]} />
    </svg>
  );
}

/** Schematische weergave van het scherm: waar je klikt. Bewust geen kopie van het echte scherm. */
function MiniScherm(props: { sc: StapScherm }) {
  const { sc } = props;
  return (
    <div class="mini-scherm" role="img" aria-label={`Schets van ${sc.app}: ${sc.elementen.filter((e) => e.klik).map((e) => `klik op ${e.tekst}`).join(', ')}`}>
      <div class="mini-balk">
        <span class="mini-stip" />
        <span class="mini-stip" />
        <span class="mini-stip" />
        <span class="mini-app">{sc.app}</span>
      </div>
      {sc.pad?.length ? (
        <div class="mini-pad">
          {sc.pad.map((x, i) => (
            <>
              {i ? <span class="mini-pijl">›</span> : null}
              <span class={i === sc.pad!.length - 1 ? 'huidig' : ''}>{x}</span>
            </>
          ))}
        </div>
      ) : null}
      <div class="mini-inhoud">
        {sc.elementen.map((e) => (
          <span class={`mini-${e.soort}${e.klik ? ' klik' : ''}`}>
            {e.tekst}
            {e.klik ? <span class="mini-hier">klik</span> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Korte stappen; met schermen erbij per stap een icoon en een schets van waar je klikt. */
function StappenLijst(props: { k: Koppeling }) {
  const sch = props.k.verdieping?.schermen;
  return (
    <>
      <ol class={sch ? 'steps met-scherm' : 'steps'}>
        {props.k.stappen.map((st, i) => (
          <li>
            {sch?.[i] ? (
              <span class="stap-met-scherm">
                <span class="stap-tekst">
                  <Icoon naam={sch[i]!.icoon} />
                  <span>{st}</span>
                </span>
                <MiniScherm sc={sch[i]!} />
              </span>
            ) : (
              <span>{st}</span>
            )}
          </li>
        ))}
      </ol>
      {sch ? <p class="small">De schetsen zijn schematisch en geen schermafbeeldingen van {props.k.naam}. Bij jullie kan het er iets anders uitzien.</p> : null}
    </>
  );
}

/** "Koppel de Google Workspace van jouwbedrijf.nl": persoonlijk, met de geverifieerde domeinen van de organisatie. */
function DomeinIntro(props: { orgId: string; intro: NonNullable<Verdieping['domeinIntro']>; domeinen: string[] }) {
  const { intro, domeinen } = props;
  const vul = (t: string, d: string) => t.replaceAll('{domein}', d);
  if (!domeinen.length) {
    return (
      <section class="card domein-intro">
        <h2>{vul(intro.titel, 'jullie domein')}</h2>
        <p>
          Verifieer eerst het domein van jullie mail onder <a href={`/o/${props.orgId}/assets?onderdeel=domeinen`}>Domeinen</a>. Qbicle koppelt alleen een Google Workspace
          waarvan het hoofddomein bij jullie hoort.
        </p>
      </section>
    );
  }
  const eerste = domeinen[0]!;
  return (
    <section class="card domein-intro">
      <h2>{vul(intro.titel, domeinen.length === 1 ? eerste : domeinen.join(' of '))}</h2>
      <p>{vul(intro.uitleg, eerste)}</p>
      {domeinen.length > 1 ? (
        <p class="small">
          Jullie hebben meer domeinen bevestigd. Het hoofddomein van jullie Google Workspace (het domein van de eerste beheerder) moet één daarvan
          zijn: {domeinen.join(', ')}.
        </p>
      ) : null}
    </section>
  );
}

function Testmodus() {
  return (
    <p class="melding testmodus" role="note">
      <b>Testmodus.</b> Koppelingen worden nog niet echt gemaakt. Je kunt de hele route proberen: er wordt niets met Google, Microsoft, AWS,
      Cloudflare of je netwerk verbonden en de uitkomsten zijn voorbeelden.
    </p>
  );
}

export function KoppelingenPage(props: Ctx & { standen: KoppelingStand[]; plan: string | null; grens?: Pakketgrens | null; partijen?: CloudPartijenOverzicht | undefined; meldingen?: Child }) {
  const { org, plan } = props;
  const byId = new Map(props.standen.map((s) => [s.id, s]));
  const actief = props.standen.filter((s) => s.status === 'actief' || s.status === 'let_op').length;
  return (
    <Layout title="Koppelingen" user={props.user} org={org} active="koppelingen">
      <div class="intro">
        <span class="eyebrow">Alleen-lezen toegang</span>
        <h1>Koppelingen</h1>
        <p class="lead">
          Van buiten zien we wat iedereen op internet ziet. Met een koppeling kijken we ook naar de instellingen erachter: wie beheerder is, of
          MFA aan staat, of opslag openbaar is. Altijd alleen-lezen, nooit de inhoud van mails of bestanden, en je trekt het met één klik weer in.
        </p>
      </div>
      {props.meldingen ?? null}
      {props.grens ? <PakketgrensKaart grens={props.grens} /> : null}

      <Testmodus />

      <section class="niveaus" aria-label="Wat Qbicle ziet">
        <div class="niveau">
          <span class="eyebrow">Altijd</span>
          <h3>Van buiten</h3>
          <p class="small">Domeinen, mail, websites, open poorten en softwareversies. Hier is geen toegang voor nodig.</p>
          <Status kind="ok">Actief</Status>
        </div>
        <div class="niveau">
          <span class="eyebrow">Met toestemming van IT</span>
          <h3>Koppelingen</h3>
          <p class="small">Alleen-lezen toegang tot de instellingen van je clouddiensten en netwerkapparatuur.</p>
          <Status kind={actief > 0 ? 'ok' : 'unk'}>{actief === 1 ? '1 actief' : `${actief} actief`}</Status>
        </div>
        <div class="niveau">
          <span class="eyebrow">In je netwerk</span>
          <h3>Qbicle Connector</h3>
          <p class="small">Een kleine app op kantoor die NAS, printers en camera’s herkent. Zie hieronder bij Netwerk.</p>
        </div>
      </section>

      {CATEGORIEEN.map((cat) => {
        const items = KOPPELINGEN.filter((k) => k.categorie === cat.id);
        return (
          <section class="stack" aria-labelledby={`cat-${cat.id}`}>
            <div class="row between">
              <div class="stack-tight">
                <h2 id={`cat-${cat.id}`}>{cat.naam}</h2>
                <p class="small">{cat.uitleg}</p>
              </div>
              {cat.id === 'cloud' ? (
                <a class="btn" href={`/o/${org.id}/koppelingen/cloud`}>
                  Cloud koppelen
                </a>
              ) : null}
            </div>
            <div class="koppel-grid">
              {items.map((k) => (
                <a class={`card koppel-kaart${k.beschikbaarheid === 'binnenkort' ? ' later' : ''}`} href={`/o/${org.id}/koppelingen/${k.id}`}>
                  <div class="row between">
                    <h3>{k.naam}</h3>
                    <KoppelingStatusBadge k={k} s={byId.get(k.id)} plan={plan} grens={props.grens ?? null} />
                  </div>
                  <p class="small">{k.kort}</p>
                  <p class="meta">
                    {k.methode} · {k.duur}
                    {k.pakket === 'business' ? ' · Business' : ''}
                  </p>
                </a>
              ))}
            </div>
            {cat.id === 'cloud' && props.partijen ? <AnderePartijen orgId={org.id} o={props.partijen} /> : null}
          </section>
        );
      })}

      <section class="card">
        <h2>Hoe we met je gegevens omgaan</h2>
        <ul class="plain">
          <li>We vragen alleen leesrechten. Wijzigen of iets “voor je oplossen” kunnen we niet.</li>
          <li>We lezen instellingen en aantallen, nooit de inhoud van mails, bestanden, chats of databases.</li>
          <li>Sleutels en tokens staan versleuteld en zijn ook voor Qbicle-medewerkers niet in te zien.</li>
          <li>Elke keer dat we gegevens ophalen, staat in het logboek van de koppeling.</li>
          <li>Intrekken kan hier met één klik, en ook bij de dienst zelf. Opgehaalde instellingen wissen we binnen 30 dagen.</li>
        </ul>
      </section>
    </Layout>
  );
}

const ZEKERHEID_KIND = { zeker: 'ok', waarschijnlijk: 'warn', mogelijk: 'unk' } as const;
const LAND: Record<string, string> = { NL: 'Nederland', BE: 'België', DE: 'Duitsland', FR: 'Frankrijk', DK: 'Denemarken', LT: 'Litouwen', US: 'Verenigde Staten', TW: 'Taiwan' };

function PartijControleBadge(props: { g: GeregistreerdePartij }) {
  const { g } = props;
  const k = g.partij?.koppeling ? vindKoppeling(g.partij.koppeling) : undefined;
  if (g.controle === 'via_koppeling') return <Status kind="ok">Gecontroleerd via {k?.naam ?? 'koppeling'}</Status>;
  if (g.controle === 'koppeling_mogelijk') return <Status kind="unk">Niet gecontroleerd, koppeling mogelijk</Status>;
  return <Status kind="unk">Niet gecontroleerd</Status>;
}

/** Lokale en andere partijen: registreren (catalogus of "Anders, namelijk"), plus wat de scan herkende. */
function AnderePartijen(props: { orgId: string; o: CloudPartijenOverzicht }) {
  const { orgId, o } = props;
  const api = `/api/v1/organisaties/${orgId}/cloudpartijen`;
  const gekozen = new Set(o.geregistreerd.map((g) => g.partij?.id).filter(Boolean));
  return (
    <div class="card stack andere-partijen" id="andere-partijen">
      <div class="stack-tight">
        <h3>Andere partijen, ook lokaal</h3>
        <p class="small">
          Staan je servers, website, back-ups of bestanden ook bij een andere partij, zoals TransIP, Leaseweb, Hetzner of een NAS op kantoor? Leg
          die hier vast. Voor de meeste partijen bestaat geen koppeling om instellingen te lezen. Dan kijken we alleen van buiten en staat er
          eerlijk <b>Niet gecontroleerd</b>: dat betekent niet dat het in orde is.
        </p>
      </div>

      {o.suggesties.length ? (
        <div class="stack-sm">
          <h4>Gezien in je scan</h4>
          <ul class="partij-lijst">
            {o.suggesties.map((h) => (
              <li class="partij-rij">
                <div class="stack-tight grow">
                  <div class="row">
                    <b>{h.partij.naam}</b>
                    <Status kind={ZEKERHEID_KIND[h.zekerheid]}>{h.zekerheid === 'zeker' ? 'Zeker' : h.zekerheid === 'waarschijnlijk' ? 'Waarschijnlijk' : 'Mogelijk'}</Status>
                  </div>
                  <p class="small">Gezien aan: {h.bewijs.join('; ')}.</p>
                  {h.zekerheid === 'mogelijk' ? (
                    <p class="small muted">Alleen het netwerk wijst hierop. Je hostingpartij kan ook een ruimte bij {h.partij.naam} huren.</p>
                  ) : null}
                </div>
                {o.magWijzigen ? (
                  <div class="row">
                    <form data-api={api}>
                      <FormError />
                      <input type="hidden" name="partijId" value={h.partij.id} />
                      <input type="hidden" name="herkend" value="ja" />
                      <button class="btn secondary" type="submit">
                        Ja, gebruiken we
                      </button>
                    </form>
                    <form data-api={`${api}/afwijzen`}>
                      <FormError />
                      <input type="hidden" name="partijId" value={h.partij.id} />
                      <button class="btn secondary" type="submit">
                        Hoort niet bij ons
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {o.geregistreerd.length ? (
        <ul class="partij-lijst">
          {o.geregistreerd.map((g) => (
            <li class="partij-rij">
              <div class="stack-tight grow">
                <div class="row">
                  <b>{g.naam}</b>
                  <PartijControleBadge g={g} />
                </div>
                <p class="meta">
                  {PARTIJ_SOORT_NAAM[g.soort]}
                  {g.partij?.land ? ` · ${LAND[g.partij.land] ?? g.partij.land}` : ''}
                  {g.waarvoor ? ` · ${g.waarvoor}` : ''}
                  {g.bron === 'herkend' ? ' · herkend in scan' : ' · zelf toegevoegd'}
                </p>
                {g.controle === 'niet_gecontroleerd' ? (
                  <p class="small">
                    We zien alleen wat van buiten zichtbaar is, zoals websites en open diensten op je eigen domeinen. Instellingen, back-ups en wie er
                    toegang heeft, controleren we hier niet. Vraag dat na bij {g.naam} of je IT-partner.
                  </p>
                ) : g.controle === 'koppeling_mogelijk' && g.partij?.koppeling ? (
                  <p class="small">
                    <a href={`/o/${orgId}/koppelingen/${g.partij.koppeling}`}>Koppel {vindKoppeling(g.partij.koppeling)?.naam}</a> om de instellingen
                    alleen-lezen te laten controleren.
                  </p>
                ) : null}
                {g.partij?.notitie ? <p class="small muted">{g.partij.notitie}</p> : null}
              </div>
              {o.magWijzigen ? (
                <form data-api={`${api}/${g.id}`} data-method="DELETE" data-bevestig={`${g.naam} uit je lijst halen?`}>
                  <FormError />
                  <button class="btn secondary" type="submit">
                    Verwijderen
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p class="small muted">Nog geen andere partijen vastgelegd.</p>
      )}

      {o.magWijzigen ? (
        <form class="stack-sm partij-form" data-api={api}>
          <FormError />
          <h4>Partij toevoegen</h4>
          <div class="grid">
            <label>
              Partij
              <select name="partijId" required>
                <option value="">Kies een partij</option>
                {PARTIJ_SOORTEN.map((soort) => {
                  const lijst = o.catalogus.filter((c) => c.soort === soort && !gekozen.has(c.id));
                  return lijst.length ? (
                    <optgroup label={PARTIJ_SOORT_NAAM[soort]}>
                      {lijst.map((c) => (
                        <option value={c.id}>{c.naam}</option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
                <option value="anders">Anders, namelijk …</option>
              </select>
            </label>
            <label>
              Waarvoor gebruiken jullie het? <span class="hint">Optioneel, bijv. website, back-ups of boekhouding</span>
              <input type="text" name="waarvoor" maxlength={200} />
            </label>
          </div>
          <div class="grid anders-velden">
            <label>
              Anders, namelijk <span class="hint">Alleen invullen als de partij niet in de lijst staat</span>
              <input type="text" name="eigenNaam" maxlength={120} placeholder="Bijv. de naam van je lokale IT-bedrijf of datacenter" />
            </label>
            <label>
              Wat voor dienst?
              <select name="soort">
                {PARTIJ_SOORTEN.map((soort) => (
                  <option value={soort} selected={soort === 'hosting'}>
                    {PARTIJ_SOORT_NAAM[soort]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div class="row">
            <button class="btn" type="submit">
              Toevoegen
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function Acties(props: { orgId: string; k: Koppeling; s: KoppelingStand; plan: string | null; grens?: Pakketgrens | null; magWijzigen: boolean; beta?: boolean; cloud?: CloudKoppelInfo | undefined }) {
  const { orgId, k, s } = props;
  const base = `/api/v1/organisaties/${orgId}/koppelingen/${k.id}`;
  if (!props.magWijzigen) return <p class="small">Alleen een eigenaar of beheerder van je account kan koppelingen starten of intrekken.</p>;

  if (k.beschikbaarheid === 'binnenkort') {
    return s.interesse ? (
      <p class="melding ok">We laten het je weten zodra {k.naam} beschikbaar is.</p>
    ) : (
      <form data-api={`${base}/interesse`}>
        <FormError />
        <p class="small">Deze koppeling komt na versie 1.0. Laat weten dat je hem wilt gebruiken; dat helpt ons kiezen wat eerst komt.</p>
        <button class="btn secondary" type="submit">
          Laat me weten wanneer het kan
        </button>
      </form>
    );
  }
  // Qbicle Start: geen koppelingen. Een koppeling die al liep (na een overstap) kun je nog intrekken.
  if (props.grens && (s.status === 'niet_gekoppeld' || s.status === 'ingetrokken')) return <PakketgrensKaart grens={props.grens} />;
  if (!inPakket(k, props.plan)) {
    return (
      <div class="stack">
        <p class="small">{k.naam} zit in Qbicle Business, samen met de inventaris van je netwerk en apparaten.</p>
        <a class="btn secondary" href={`/o/${orgId}/abonnement`}>
          Pakket bekijken
        </a>
      </div>
    );
  }
  if ((s.status === 'niet_gekoppeld' || s.status === 'ingetrokken') && props.beta && k.beta && s.betaToestemming?.versie !== k.beta.versie) {
    return (
      <form class="stack beta-toestemming" data-api={`${base}/beta-toestemming`}>
        <FormError />
        <h3>Toestemming voor de bèta</h3>
        <ul class="check">
          {k.beta.punten.map((x) => (
            <li>{x}</li>
          ))}
        </ul>
        <input type="hidden" name="versie" value={k.beta.versie} />
        <label class="checkbox">
          <input type="checkbox" name="akkoord" value="ja" required /> Ik heb dit gelezen en geef namens onze organisatie toestemming voor deze alleen-lezen koppeling.
        </label>
        <div class="row">
          <button class="btn" type="submit">
            Toestemming geven
          </button>
        </div>
        <p class="small">We leggen vast wie toestemming gaf, wanneer en voor welke versie van deze tekst.</p>
      </form>
    );
  }
  if (s.status === 'niet_gekoppeld' || s.status === 'ingetrokken') {
    return (
      <form data-api={`${base}/starten`}>
        {props.beta && s.betaToestemming ? (
          <p class="small">
            Toestemming voor de bèta gegeven door {s.betaToestemming.door} op {tijd(s.betaToestemming.op)}.
          </p>
        ) : null}
        <FormError />
        <button class="btn" type="submit">
          {s.status === 'ingetrokken' ? 'Opnieuw koppelen' : 'Koppeling starten'}
        </button>
      </form>
    );
  }
  const intrekken = (
    <form
      data-api={`${base}/intrekken`}
      data-bevestig={`${k.naam} intrekken? Qbicle wist de sleutels direct en kan daarna niets meer lezen.`}
    >
      <FormError />
      <button class="btn danger" type="submit">
        Koppeling intrekken
      </button>
    </form>
  );
  if (s.status === 'wacht_op_it' || s.status === 'fout') {
    const cloudBlok =
      k.id === 'aws' && props.cloud ? (
        <AwsKoppelen orgId={orgId} info={props.cloud} s={s} />
      ) : k.id === 'cloudflare' ? (
        <CloudflareKoppelen orgId={orgId} s={s} />
      ) : k.id === 'azure' && props.cloud ? (
        <AzureKoppelen orgId={orgId} info={props.cloud} />
      ) : k.id === 'microsoft365' && props.cloud ? (
        <M365Koppelen orgId={orgId} info={props.cloud} mislukt={props.cloud.toestemmingMislukt} />
      ) : k.id === 'hetzner' || k.id === 'digitalocean' ? (
        <TokenKoppelen orgId={orgId} id={k.id} s={s} />
      ) : k.id === 'google-search-console' && props.beta ? (
        <SearchConsoleKoppelen orgId={orgId} serviceAccount={props.cloud?.serviceAccount ?? null} />
      ) : null;
    return (
      <div class="stack">
        {cloudBlok}
        <form class="stack" data-api={`${base}/deellink`} data-toon-veld="link" data-toon-in="deellink">
          <FormError />
          <p class="small">Doe je dit niet zelf? Stuur het stappenplan naar je IT-beheerder of IT-partner. De link werkt 7 dagen en toont geen gegevens van je bedrijf.</p>
          <div class="row">
            <button class="btn secondary" type="submit">
              Link voor IT maken
            </button>
          </div>
          <input id="deellink" class="mono" type="text" readonly hidden aria-label="Link voor je IT-beheerder" />
        </form>
        {props.beta ? null : (
        <form class="testbox stack" data-api={`${base}/test-toestemming`}>
          <FormError />
          <p class="small">
            <b>Testmodus:</b> doe alsof IT de stappen heeft doorlopen.
          </p>
          <div class="row">
            <button class="btn" type="submit" name="uitkomst" value="gelukt">
              Toestemming gegeven
            </button>
            <button class="btn secondary" type="submit" name="uitkomst" value="te_veel_rechten">
              Met te veel rechten
            </button>
            <button class="btn secondary" type="submit" name="uitkomst" value="mislukt">
              Mislukt
            </button>
          </div>
        </form>
        )}
        {intrekken}
      </div>
    );
  }
  if (k.id === 'google-search-console' && props.beta) {
    return (
      <div class="stack">
        <form data-api={`${base}/controleren`}>
          <FormError />
          <button class="btn secondary" type="submit" data-bezig="Bezig met lezen…">
            Opnieuw lezen
          </button>
        </form>
        {intrekken}
      </div>
    );
  }
  return intrekken;
}

/** Google Search Console (bèta): het adres van het Qbicle-account kopiëren en daarna Controleren. */
function SearchConsoleKoppelen(props: { orgId: string; serviceAccount: string | null }) {
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/google-search-console`;
  return (
    <div class="stack koppel-blok">
      {props.serviceAccount ? (
        <div class="kopieer-regel">
          <div class="row">
            <b>Voeg dit adres toe in Search Console, recht “Beperkt”</b>
            <button type="button" class="btn secondary klein" data-kopieer={props.serviceAccount}>
              Kopieer
            </button>
          </div>
          <code class="kopieer-waarde">{props.serviceAccount}</code>
        </div>
      ) : (
        <p class="melding warn">Qbicle heeft het Google-account voor Search Console nog niet ingesteld. Dit ligt aan ons, niet aan jullie.</p>
      )}
      <div class="row">
        <a class="btn secondary" href="https://search.google.com/search-console/users" target="_blank" rel="noopener noreferrer">
          Search Console openen
        </a>
      </div>
      <form class="stack" data-api={`${api}/controleren`}>
        <FormError />
        <div class="row">
          <button class="btn" type="submit" data-bezig="Bezig met lezen bij Google…">
            Controleren
          </button>
        </div>
        <p class="small">We lezen alleen websites van domeinen die je in Qbicle bevestigd hebt.</p>
      </form>
    </div>
  );
}

const SC_STAND: Record<'ok' | 'aandacht' | 'info' | 'niet', { kind: 'ok' | 'warn' | 'info' | 'unk'; label: string }> = {
  ok: { kind: 'ok', label: 'In orde' },
  aandacht: { kind: 'warn', label: 'Nakijken' },
  info: { kind: 'info', label: 'Ter info' },
  niet: { kind: 'unk', label: 'Niet gecontroleerd' },
};

/** Googles eigen antwoord per website, ook wat niet te lezen was. */
function SearchConsoleKaart(props: { s: KoppelingStand }) {
  const u = props.s.searchConsole;
  if (!u) return null;
  return (
    <section class="card">
      <h2>Wat Google zegt</h2>
      {u.leeg ? <p class="melding warn">{u.leeg}</p> : null}
      {u.eigendommen.map((e) => (
        <div class="stack">
          <h3>{e.voorpagina}</h3>
          <ul class="bevindingen">
            {e.punten.map((pt) => (
              <li>
                <Status kind={SC_STAND[pt.stand].kind}>{SC_STAND[pt.stand].label}</Status>
                <span>
                  <b>{pt.zin}</b>
                  {pt.uitleg}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p class="small">Bron: Google Search Console. We tonen wat Google zelf meldt en geven geen advies over je plek in Google.</p>
    </section>
  );
}

/** AWS bij "hele organisatie": dezelfde koppeling, andere stappen. */
function weergave(k: Koppeling, cloud: CloudKoppelInfo | undefined): Koppeling {
  if (k.id === 'google-search-console' && cloud?.serviceAccount && k.verdieping) {
    const adres = cloud.serviceAccount;
    return { ...k, verdieping: { ...k.verdieping, kopieer: k.verdieping.kopieer.map((x) => ({ ...x, waarde: adres, uitleg: 'Dit adres is van Qbicle, niet van jullie. Voeg het toe met het recht "Beperkt".' })) } };
  }
  if (k.id !== 'aws' || cloud?.awsSoort !== 'organisatie' || !k.verdieping) return k;
  return {
    ...k,
    stappen: AWS_ORGANISATIE_STAPPEN.map((x) => x.tekst),
    verdieping: { ...k.verdieping, schermen: AWS_ORGANISATIE_STAPPEN.map((x) => x.scherm), perStap: [] },
  };
}

export function KoppelingDetailPage(props: Ctx & { k: Koppeling; s: KoppelingStand; plan: string | null; grens?: Pakketgrens | null; magWijzigen: boolean; domeinen?: string[] | undefined; beta?: boolean; cloud?: CloudKoppelInfo | undefined }) {
  const { org, s } = props;
  const k = weergave(props.k, props.cloud);
  const beta = Boolean(props.beta && k.beta);
  const nodig = new Set(k.rechten.map((r) => r.naam));
  const extra = s.verleendeRechten.filter((r) => !nodig.has(r));
  const actief = s.status === 'actief' || s.status === 'let_op';
  return (
    <Layout title={k.naam} user={props.user} org={org} active="koppelingen">
      <a href={`/o/${org.id}/koppelingen`}>← Alle koppelingen</a>
      <div class="intro">
        <div class="row">
          <h1>{k.naam}</h1>
          <KoppelingStatusBadge k={k} s={s} plan={props.plan} grens={props.grens ?? null} />
          {beta ? <span class="beta-label">Bèta</span> : null}
        </div>
        <p class="lead">
          {k.kort} {HELP_ARTIKEL[k.id] ? <Waarom artikel={HELP_ARTIKEL[k.id]!}>Hoe werkt dit?</Waarom> : <Waarom artikel="dekking">Waarom koppelen?</Waarom>}
        </p>
      </div>
      {beta ? (
        <p class="melding beta" role="note">
          <b>Bèta.</b> Jullie organisatie doet mee aan de gesloten bèta van {k.naam}. Je geeft eerst toestemming; die leggen we vast en je kunt hem
          altijd intrekken. De dagelijkse uitlezing wordt nu afgebouwd: tot die klaar is, zie je hier nog voorbeelden of eerlijk “niet gecontroleerd”.
        </p>
      ) : (
        <Testmodus />
      )}
      {k.verdieping?.domeinIntro && props.domeinen ? <DomeinIntro orgId={org.id} intro={k.verdieping.domeinIntro} domeinen={props.domeinen} /> : null}

      <div class="koppel-detail">
        <div class="stack">
          <section class="card">
            <h2>Status</h2>
            {s.melding ? <p class={`melding ${s.status === 'fout' ? 'crit' : 'warn'}`}>{s.melding}</p> : null}
            {s.status === 'ingetrokken' && k.id === 'google-search-console' ? (
              <p class="melding warn">Qbicle leest niet meer. Haal ook het Qbicle-account weg in Search Console, dan heeft Qbicle helemaal geen toegang meer: {k.intrekkenBijDienst}</p>
            ) : null}
            {s.status === 'wacht_op_it' ? (
              <Controle stand="niet" titel="Nog niets uitgelezen: we wachten op toestemming." tekst="Zodra je IT-beheerder de stappen heeft doorlopen, lezen we direct uit en zie je hier de uitkomst." />
            ) : null}
            <dl class="kv">
              {s.gestartOp ? (
                <>
                  <dt>Gestart</dt>
                  <dd>{tijd(s.gestartOp)}</dd>
                </>
              ) : null}
              {s.gekoppeldOp ? (
                <>
                  <dt>Gekoppeld</dt>
                  <dd>{tijd(s.gekoppeldOp)}</dd>
                </>
              ) : null}
              {s.laatsteRonde ? (
                <>
                  <dt>Laatst gelezen</dt>
                  <dd>{tijd(s.laatsteRonde)} (elke dag opnieuw)</dd>
                </>
              ) : null}
              {s.ingetrokkenOp ? (
                <>
                  <dt>Ingetrokken</dt>
                  <dd>{tijd(s.ingetrokkenOp)}</dd>
                </>
              ) : null}
              <dt>Wie geeft toestemming</dt>
              <dd>{k.wie}</dd>
              <dt>Hoe lang duurt het</dt>
              <dd>{k.duur}</dd>
            </dl>
            <Acties orgId={org.id} k={k} s={s} plan={props.plan} grens={props.grens ?? null} magWijzigen={props.magWijzigen} beta={beta} cloud={props.cloud} />
          </section>

          {actief && s.controles ? <M365ControlesKaart s={s} /> : null}
          {actief && k.id === 'microsoft365' && props.cloud?.appsToestemmingsLink ? (
            <AppsToegangM365 orgId={org.id} s={s} link={props.cloud.appsToestemmingsLink} mislukt={props.cloud.appsMislukt} />
          ) : actief && k.id !== 'microsoft365' && s.appsToegang ? (
            <AppsToegangKaart a={s.appsToegang} />
          ) : null}

          {actief ? (
            <section class="card">
              <h2>Wat we vonden</h2>
              {s.laatsteRonde ? (
                s.bevindingen.length ? (
                  <Controle
                    stand="nog_niet"
                    op={s.laatsteRonde}
                    titel={`${s.bevindingen.length} ${s.bevindingen.length === 1 ? 'punt vraagt' : 'punten vragen'} aandacht.`}
                    tekst="We lezen elke dag opnieuw."
                  />
                ) : (
                  <Controle stand="ok" op={s.laatsteRonde} titel="Niets gevonden dat aandacht nodig heeft." tekst="We lezen elke dag opnieuw." />
                )
              ) : (
                <Controle stand="bezig" titel="Gekoppeld. We lezen nu voor het eerst uit." tekst="Dat kan een paar minuten duren. Ververs de pagina straks." />
              )}
              <ul class="bevindingen">
                {s.bevindingen.map((b) => (
                  <li>
                    <Urgentie u={b.urgentie} />
                    <span>
                      <b>{b.titel}</b>
                      {b.actie}
                    </span>
                  </li>
                ))}
              </ul>
              <p class="small">{beta ? 'Straks staan deze bevindingen ook in je overzicht en actielijst.' : 'Voorbeelden in testmodus. Straks staan deze bevindingen ook in je overzicht en actielijst.'}</p>
            </section>
          ) : null}

          {actief && s.searchConsole ? <SearchConsoleKaart s={s} /> : null}
          {actief && s.assets ? <CloudAssetsKaart k={k} s={s} /> : null}

          <section class="card">
            <h2>Stappenplan voor je IT-beheerder</h2>
            {k.verdieping ? <KopieerBlok v={k.verdieping} /> : null}
            <StappenLijst k={k} />
            {k.verdieping ? <VerdiepingUitklap k={k} v={k.verdieping} metMail /> : null}
            <p class="small">Intrekken bij de dienst zelf: {k.intrekkenBijDienst}</p>
          </section>
        </div>

        <div class="stack">
          <section class="card">
            <h2>Wat we zien</h2>
            <ul class="check">
              {k.zien.map((z) => (
                <li>{z}</li>
              ))}
            </ul>
            <h3>Wat we niet zien</h3>
            <ul class="kruis">
              {k.nietZien.map((z) => (
                <li>{z}</li>
              ))}
            </ul>
          </section>
          <section class="card">
            <h2>Rechten die we vragen</h2>
            <p class="small">Alleen lezen. Dit is precies de lijst die je IT-beheerder in het toestemmingsscherm ziet.</p>
            <ul class="rechten">
              {k.rechten.map((r) => (
                <li>
                  <code>{r.naam}</code>
                  <span class="small">{r.uitleg}</span>
                  {actief ? (
                    <Status kind={s.verleendeRechten.includes(r.naam) ? 'ok' : 'warn'}>{s.verleendeRechten.includes(r.naam) ? 'Gegeven' : 'Ontbreekt'}</Status>
                  ) : null}
                </li>
              ))}
              {extra.map((r) => (
                <li>
                  <code>{r}</code>
                  <span class="small">Niet nodig voor Qbicle. Haal dit recht weg bij de dienst.</span>
                  <Status kind="warn">Te veel</Status>
                </li>
              ))}
            </ul>
          </section>
          {s.logboek.length ? (
            <section class="card">
              <h2>Logboek</h2>
              <ul class="logboek">
                {s.logboek.map((l) => (
                  <li>
                    <span class="mono small">{tijd(l.tijd)}</span>
                    <span>{l.tekst}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </Layout>
  );
}

/** Openbare pagina voor de IT-beheerder (via deellink). Toont geen gegevens van de klant. */
export function ItStappenplanPage(props: { k: Koppeling; verlooptOp: Date }) {
  const { k } = props;
  return (
    <Layout title={`Stappenplan ${k.naam}`} minimal>
      <div class="intro">
        <span class="eyebrow">Voor de IT-beheerder</span>
        <h1>{k.naam} koppelen aan Qbicle</h1>
        <p class="lead">
          Een klant van je vraagt je om Qbicle alleen-lezen toegang te geven tot {k.naam}. Qbicle leest daarmee instellingen om
          beveiligingsrisico’s te vinden, nooit de inhoud van mails of bestanden.
        </p>
      </div>
      <Testmodus />
      <div class="koppel-detail">
        <div class="stack">
          <section class="card">
            <h2>Zo doe je het</h2>
            <p class="small">
              Nodig: {k.wie}. Duurt {k.duur}.
            </p>
            {k.verdieping ? <KopieerBlok v={k.verdieping} /> : null}
            <StappenLijst k={k} />
            {k.verdieping ? <VerdiepingUitklap k={k} v={k.verdieping} metMail={false} /> : null}
            <p class="small">Weer intrekken: {k.intrekkenBijDienst}</p>
          </section>
        </div>
        <div class="stack">
          <section class="card">
            <h2>Rechten</h2>
            <ul class="rechten">
              {k.rechten.map((r) => (
                <li>
                  <code>{r.naam}</code>
                  <span class="small">{r.uitleg}</span>
                </li>
              ))}
            </ul>
            <h3>Wat Qbicle niet ziet</h3>
            <ul class="kruis">
              {k.nietZien.map((z) => (
                <li>{z}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <p class="small">Deze link werkt tot en met {datum(props.verlooptOp)}.</p>
    </Layout>
  );
}
