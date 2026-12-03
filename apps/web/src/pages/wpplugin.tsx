import type { AssetDetail, Pakketgrens, WpKoppeling } from '@qbicle/platform';
import { bewaartermijnBericht, perSoort, PG_SOORTEN, termijnTekst } from '@qbicle/scanner';
import { Uitklapgroep } from './assettabs.tsx';
import { Controle, datum, datumTijd, PakketgrensKaart, Status } from '../layout.tsx';

/**
 * Sectie "WordPress" op de detailpagina van een website, gevuld door de Qbicle-plug-in voor
 * WordPress (alleen-lezen). Bovenaan de noodzakelijke updates in gewone taal, daaronder per
 * onderdeel: versie, veilig (bekend lek of niet) en of er een update nodig is.
 */

type Overzicht = NonNullable<AssetDetail['wordpress']>;
type Regel = Overzicht['regels'][number];
type Kind = 'ok' | 'warn' | 'crit' | 'unk';

const WIE: Record<Regel['wie'], string> = { webbouwer: 'webbouwer', hosting: 'hostingpartij' };

function regelKind(r: Regel): Kind {
  if (r.veilig === 'lek' || r.update === 'einde') return 'crit';
  if (r.update === 'nodig') return r.actief === false ? 'unk' : 'warn';
  if (r.update === 'onbekend' && r.veilig !== 'geen-bekend-lek') return 'unk';
  return 'ok';
}

function UpdatePill(props: { r: Regel }) {
  const { r } = props;
  if (r.update === 'einde') return <Status kind="crit">Geen updates meer</Status>;
  if (r.update === 'nodig') return <Status kind={r.actief === false ? 'unk' : 'warn'}>{r.naar ? `Update naar ${r.naar}` : 'Update nodig'}</Status>;
  if (r.update === 'actueel') return <Status kind="ok">Actueel</Status>;
  // Niet te zien én niet door de klant bij te werken: zeg bij wie het ligt (geen open actie, maar ook niet "in orde").
  if (r.beheer === 'hoster') return <Status kind="unk">Beheert je hoster</Status>;
  return <Status kind="unk">Niet te beoordelen</Status>;
}

function VeiligPill(props: { r: Regel }) {
  const { r } = props;
  if (r.soort !== 'wordpress' && r.soort !== 'plugin' && r.soort !== 'thema') return null;
  return r.veilig === 'lek' ? <Status kind="crit">Bekend lek</Status> : <Status kind="ok">Geen bekend lek</Status>;
}

function Rij(props: { r: Regel }) {
  const { r } = props;
  return (
    <li class="list-item">
      <span class={`dot lvl-${regelKind(r)}`} aria-hidden="true"></span>
      <div class="stack-xs">
        <div class="row">
          <p>
            <b>{r.naam}</b> {r.versie ? <code>{r.versie}</code> : <span class="small">versie niet zichtbaar</span>}
          </p>
          {r.actief === false ? <span class="badge">Staat uit</span> : null}
          <VeiligPill r={r} />
          <UpdatePill r={r} />
        </div>
        <p class="small">{r.uitleg}</p>
        <p class="small">
          Bijwerken door: {WIE[r.wie]}
          {r.ondersteundTot && r.update !== 'einde' ? ` · updates tot ${datum(r.ondersteundTot)}` : ''}
          {r.lekken.map((l) => (
            <span>
              {' · '}
              {l.bron ? (
                <a href={l.bron.url} rel="noopener noreferrer" target="_blank">
                  {l.id}
                </a>
              ) : (
                l.id
              )}
            </span>
          ))}
        </p>
      </div>
    </li>
  );
}

function Groep(props: { titel: string; regels: Regel[] }) {
  if (!props.regels.length) return null;
  const order: Record<Kind, number> = { crit: 0, warn: 1, ok: 2, unk: 3 };
  const regels = [...props.regels].sort((a, b) => order[regelKind(a)] - order[regelKind(b)] || Number(b.actief !== false) - Number(a.actief !== false));
  // Wat nodig is, staat al in het lijstje erboven; de volledige lijsten blijven dicht.
  return (
    <Uitklapgroep titel={props.titel} kinds={regels.map(regelKind)} open={false}>
      <ul class="list">
        {regels.map((r) => (
          <Rij r={r} />
        ))}
      </ul>
    </Uitklapgroep>
  );
}

export function WordPressPluginSectie(props: { w: Overzicht }) {
  const { w } = props;
  const basis = w.regels.filter((r) => r.soort !== 'plugin' && r.soort !== 'thema');
  const plugins = w.regels.filter((r) => r.soort === 'plugin');
  const themas = w.regels.filter((r) => r.soort === 'thema');
  const hoog = w.nodig.filter((n) => n.ernst === 'hoog').length;
  return (
    <section class="card stack" aria-labelledby="wp-kop" data-wordpress-plugin>
      <div class="stack-xs">
        <div class="row">
          <h2 id="wp-kop">WordPress</h2>
          <span class="badge">Via de Qbicle-plug-in · volledig zicht</span>
          {w.voorbeeld ? <span class="badge">Voorbeeld</span> : null}
        </div>
        <p class="small">
          Doorgegeven door de plug-in op {datumTijd(w.ontvangenOp)}. De plug-in leest alleen versies en instellingen, nooit inhoud of
          wachtwoorden, en verandert niets.
          {w.voorbeeld ? ' Dit is voorbeelddata: de plug-in is nog in ontwikkeling.' : ''}
        </p>
      </div>

      {w.nodig.length ? (
        <div class="stack-sm">
          <Controle
            stand="nog_niet"
            op={w.ontvangenOp}
            titel={`${w.nodig.length} noodzakelijke ${w.nodig.length === 1 ? 'update' : 'updates'}${hoog ? `, waarvan ${hoog} met voorrang` : ''}.`}
            tekst="Geef dit lijstje aan je webbouwer en hostingpartij."
          />
          <ol class="list">
            {w.nodig.map((n) => (
              <li class="list-item">
                <span class={`dot lvl-${n.ernst === 'hoog' ? 'crit' : 'warn'}`} aria-hidden="true"></span>
                <div class="stack-xs">
                  <p>{n.tekst}</p>
                  <p class="small">
                    {n.ernst === 'hoog' ? 'Met voorrang · ' : ''}
                    {WIE[n.wie] === 'webbouwer' ? 'Voor je webbouwer' : 'Voor je hostingpartij'}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <Controle stand="ok" op={w.ontvangenOp} titel="Geen noodzakelijke updates." tekst="WordPress, PHP, plug-ins en thema's zijn bijgewerkt en hebben geen bekend lek." />
      )}

      <Groep titel="WordPress en server" regels={basis} />
      <Groep titel={`Plug-ins (${w.aantal.plugins}${w.aantal.uit ? `, waarvan ${w.aantal.uit} uit` : ''})`} regels={plugins} />
      <Groep titel={`Thema's (${w.aantal.themas})`} regels={themas} />

      {w.autoUpdatesKern === false ? (
        <p class="melding">
          Automatische updates voor WordPress staan uit. Zet ze aan, dan komen kleine beveiligingsupdates voortaan vanzelf binnen.
        </p>
      ) : null}
      <p class="small">
        "Geen bekend lek" betekent dat onze lekbron niets meldt voor die versie. Dat is geen garantie dat het veilig is; bijwerken blijft de
        beste bescherming.
      </p>
    </section>
  );
}

/** Waar klanten en webbouwers de plug-in downloaden (zip met de map qbicle/). */
export const WP_PLUGIN_DOWNLOAD = '/downloads/qbicle-wordpress.zip';

const DAG_MS = 86_400_000;

function host(site: string): string {
  try {
    return new URL(site).hostname;
  } catch {
    return site;
  }
}

/** Kant-en-klaar bericht voor de webbouwer. {code}, {tot} en {origin} vult de browser in zodra de code er is. */
export function webbouwerBericht(site: string): { onderwerp: string; tekst: string } {
  const h = host(site);
  return {
    onderwerp: `Verzoek: Qbicle-plug-in installeren op ${h}`,
    tekst: [
      'Hoi,',
      '',
      `Wij gebruiken Qbicle om bij te houden welke updates onze website nodig heeft. Wil je de Qbicle-plug-in voor WordPress installeren op ${h}?`,
      '',
      `1. Download de plug-in: {origin}${WP_PLUGIN_DOWNLOAD}`,
      '2. Ga in WordPress naar Plugins > Nieuwe plug-in > Plug-in uploaden, kies het zip-bestand en activeer de plug-in.',
      `3. Ga naar Extra > Qbicle en vul deze koppelcode in: {code} (geldig tot {tot}, werkt één keer en alleen voor ${h}).`,
      '',
      "De plug-in is alleen-lezen. Hij geeft één keer per dag de versies van WordPress, PHP, plug-ins en thema's door, leest nooit inhoud, gebruikers of wachtwoorden en verandert niets. Onder Extra > Qbicle staat precies wat hij verstuurt.",
      '',
      'Alvast bedankt!',
    ].join('\n'),
  };
}

/**
 * Koppelen van de Qbicle-plug-in voor WordPress (bèta).
 *
 * Nog niet gekoppeld: één kaart direct onder de status bovenaan de websitepagina (Erik, 1-12-2026:
 * "moet echt bovenaan staan"), met één zin en één knop "Verbind WordPress". De knop maakt de
 * koppelcode; daarna staan downloaden, invullen en het kant-en-klare verzoek voor de webbouwer
 * er direct bij. Gekoppeld: status en ontkoppelen, in het tabblad WordPress.
 *
 * `secundair`: de statuskaart erboven heeft al de hoofdknop (één knop per scherm), dan is deze
 * knop secundair.
 */
export function WpKoppelSectie(props: {
  orgId: string;
  assetId: string;
  site: string;
  k: WpKoppeling;
  magBeheren: boolean;
  grens?: Pakketgrens | null;
  secundair?: boolean;
  now?: Date;
}) {
  const { k, site } = props;
  // Qbicle Start: geen plug-in. Een plug-in die al gekoppeld was, blijft hieronder zichtbaar en te ontkoppelen.
  if (props.grens && k.status === 'geen') return <PakketgrensKaart grens={props.grens} />;
  const now = props.now ?? new Date();
  const api = `/api/v1/organisaties/${props.orgId}/assets/${props.assetId}/wordpress`;
  const h = host(site);
  const bericht = webbouwerBericht(site);
  const stil = k.status === 'gekoppeld' && k.laatstGezien ? Math.floor((now.getTime() - new Date(k.laatstGezien).getTime()) / DAG_MS) : 0;

  if (k.status === 'gekoppeld') {
    return (
      <section class="card stack" aria-labelledby="wpk-kop" data-wp-koppel={k.status}>
        <div class="row">
          <h2 id="wpk-kop">Qbicle-plug-in voor WordPress</h2>
          <span class="badge">Bèta</span>
          <span class="badge">Gekoppeld</span>
        </div>
        {stil >= 2 ? (
          <p class="melding">
            We hebben al {stil} dagen niets van de plug-in ontvangen. Staat hij nog aan? WordPress voert de dagelijkse taak alleen uit als de site
            bezoekers heeft; onder Extra &gt; Qbicle kun je hem ook met de hand laten versturen.
          </p>
        ) : null}
        <p class="small">
          Gekoppeld op {datumTijd(k.gekoppeldOp)}
          {k.laatstGezien ? ` · laatst doorgegeven ${datumTijd(k.laatstGezien)}` : ' · nog niets ontvangen'}
          {k.pluginVersie ? ` · plug-in ${k.pluginVersie}` : ''}.
        </p>
        {props.magBeheren ? (
          <form
            data-api={api}
            data-method="DELETE"
            data-bevestig={`Plug-in ontkoppelen? Qbicle neemt dan niets meer aan van ${h} en het WordPress-overzicht verdwijnt. De plug-in zelf verwijder je in WordPress.`}
          >
            <button class="linkbtn small" type="submit">
              Ontkoppelen
            </button>
          </form>
        ) : null}
      </section>
    );
  }

  const wacht = k.status === 'wacht';
  const knopKlasse = wacht || props.secundair ? 'btn secondary' : 'btn';
  return (
    <section class="card wp-verbind stack-sm" id="wordpress-verbinden" aria-labelledby="wpk-kop" data-wp-koppel={k.status}>
      <div class="row">
        <p class="eyebrow">WordPress herkend</p>
        <span class="badge">Bèta</span>
        {wacht ? <span class="badge">Wacht op installatie</span> : null}
      </div>
      <h2 id="wpk-kop">Verbind WordPress voor een scherpere check</h2>
      <p>
        Van buiten zien we maar een deel. Met de Qbicle-plug-in zien we ook verborgen plug-ins, updates, back-ups en persoonsgegevens. Hij kijkt
        alleen mee en verandert niets.
      </p>
      {wacht ? (
        <p class="melding">
          Er staat een koppelcode klaar tot {datum(k.codeVerlooptOp)}. Zodra de plug-in op {h} staat en de code is ingevuld, zie je hier alles. Code
          kwijt? Maak een nieuwe; de oude vervalt dan.
        </p>
      ) : k.status === 'ingetrokken' ? (
        <p class="small">De plug-in is ontkoppeld. Wil je weer meekijken, verbind WordPress dan opnieuw.</p>
      ) : null}
      {props.magBeheren ? (
        <div class="stack-sm" data-code-blok>
          <form data-api={`${api}/koppelcode`} data-toon-veld="code" data-toon-in="wp-code" data-toon-tot="verlooptOp">
            <button class={knopKlasse} type="submit" data-bezig="Even geduld…">
              {wacht ? 'Nieuwe koppelcode maken' : 'Verbind WordPress'}
            </button>
          </form>
          <div class="stack-sm" data-met-code hidden>
            <ol class="stack-xs small">
              <li>
                <a href={WP_PLUGIN_DOWNLOAD} download>
                  Download de plug-in
                </a>{' '}
                en installeer hem in WordPress (Plugins &gt; Nieuwe plug-in &gt; Plug-in uploaden).
              </li>
              <li>Vul in WordPress onder Extra &gt; Qbicle deze koppelcode in.</li>
            </ol>
            <label class="small" for="wp-code">
              Koppelcode voor {h} (werkt één keer, 7 dagen geldig)
            </label>
            <div class="row">
              <input id="wp-code" class="mono" readonly hidden />
              <button type="button" class="btn secondary klein" data-kopieer-sjabloon="{code}">
                Kopieer code
              </button>
            </div>
            <p class="small">Bewaar of verstuur hem nu: we tonen de code maar één keer.</p>
            <p class="small">Geen toegang tot WordPress? Stuur je webbouwer het kant-en-klare verzoek, met de code erin.</p>
            <div class="row">
              <a class="btn" data-href-sjabloon={`mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`} href="#">
                Stuur naar je webbouwer
              </a>
              <button type="button" class="btn secondary klein" data-kopieer-sjabloon={bericht.tekst}>
                Kopieer het bericht
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p class="small">Een beheerder van je organisatie kan WordPress verbinden.</p>
      )}
      <details class="small">
        <summary>Wat geeft de plug-in door?</summary>
        <p>
          Eén keer per dag de versies van WordPress, PHP, plug-ins en thema's, en enkele instellingen zoals back-ups en beheerders zonder tweede
          stap. Nooit inhoud, namen of wachtwoorden. In WordPress onder Extra &gt; Qbicle staat precies wat hij verstuurt.
        </p>
        <p>
          <a href={WP_PLUGIN_DOWNLOAD} download>
            Download de plug-in
          </a>{' '}
          (zip, ook voor je webbouwer).
        </p>
      </details>
    </section>
  );
}

type Pg = NonNullable<Overzicht['persoonsgegevens']>;
type PgB = Pg['bronnen'][number];
const PG_KIND: Record<PgB['stand'], Kind> = { 'te-oud': 'warn', ok: 'ok', bewaren: 'unk' };
const n = (x: number) => x.toLocaleString('nl-NL');

function BronStatus(props: { b: PgB }) {
  const { b } = props;
  if (b.stand === 'te-oud') return <Status kind="warn">{`${b.ongeveer ? 'Minstens ' : ''}${n(b.ouder)} ouder dan ${termijnTekst(b.termijn!)}`}</Status>;
  if (b.stand === 'ok') return <Status kind="ok">Binnen de termijn</Status>;
  return <Status kind="unk">Bewaren</Status>;
}

const FORM_KEUZES = [1, 3, 6, 12, 18, 24, 36, 60, 84, 120];

/** Per formulier (of eigen tabel): naam, pagina, aantallen en een eigen termijn of die van de sectie. */
function FormulierTermijnen(props: { b: PgB; sectie: ReturnType<typeof perSoort>[number]; mag: boolean }) {
  const { b, sectie } = props;
  return (
    <div class="table-wrap">
      <table class="table">
        <caption class="small">Per {b.soort === 'eigen' ? 'tabel' : 'formulier'}</caption>
        <thead>
          <tr>
            <th scope="col">{b.soort === 'eigen' ? 'Tabel' : 'Formulier'}</th>
            <th class="num" scope="col">
              Opgeslagen
            </th>
            <th class="num" scope="col">
              Oudste
            </th>
            <th scope="col">Bewaren</th>
          </tr>
        </thead>
        <tbody>
          {b.formulieren!.map((f) => {
            const keuzes = f.eigenTermijn && f.termijn !== null && !FORM_KEUZES.includes(f.termijn) ? [...FORM_KEUZES, f.termijn].sort((a, z) => a - z) : FORM_KEUZES;
            return (
              <tr data-pg-formulier={f.sleutel}>
                <th scope="row">
                  <span class={`dot lvl-${PG_KIND[f.stand]}`} aria-hidden="true"></span> {f.naam}
                  {f.pagina ? <p class="small">{b.soort === 'eigen' ? f.pagina : `Pagina: ${f.pagina}`}</p> : null}
                  {f.ouder ? <p class="small">{`${n(f.ouder)} ouder dan ${termijnTekst(f.termijn!)}`}</p> : null}
                </th>
                <td class="num">{n(f.totaal)}</td>
                <td class="num">{f.oudste ? datum(f.oudste) : '–'}</td>
                <td>
                  <select class="pg-keuze" name={`form_${b.bron}__${f.id}`} aria-label={`Bewaartermijn voor ${f.naam}`} disabled={!props.mag}>
                    <option value="sectie" selected={!f.eigenTermijn}>
                      {`Standaard (${sectie.termijn === null ? 'niet opschonen' : termijnTekst(sectie.termijn)})`}
                    </option>
                    {keuzes.map((m) => (
                      <option value={String(m)} selected={f.eigenTermijn && f.termijn === m}>
                        {termijnTekst(m)}
                      </option>
                    ))}
                    <option value="bewaren" selected={f.eigenTermijn && f.termijn === null}>
                      Niet opschonen
                    </option>
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Eén sectie (soort gegevens) met een eigen bewaartermijn: aantal + eenheid, of "niet opschonen". */
function SectieTermijn(props: { x: ReturnType<typeof perSoort>[number]; mag: boolean }) {
  const { x } = props;
  const std = PG_SOORTEN[x.soort].standaard;
  const t = x.termijn ?? std ?? 12;
  const inJaren = t % 12 === 0;
  const id = `pg-${x.soort}`;
  return (
    <li class="list-item" data-pg-sectie={x.soort}>
      <span class={`dot lvl-${x.termijn === null ? 'unk' : x.ouder ? 'warn' : 'ok'}`} aria-hidden="true"></span>
      <div class="stack-sm">
        <div class="row">
          <h3 id={`${id}-kop`}>{x.label}</h3>
          <span class="small">{n(x.totaal)} opgeslagen</span>
        </div>
        <fieldset class="stack-xs pg-termijn" aria-labelledby={`${id}-kop`} disabled={!props.mag}>
          <div class="row">
            <label for={`${id}-aantal`}>Opschonen na</label>
            <input id={`${id}-aantal`} name={`aantal_${x.soort}`} type="number" min="1" max={inJaren ? '100' : '1200'} step="1" inputmode="numeric" value={String(inJaren ? t / 12 : t)} class="klein" />
            <select name={`eenheid_${x.soort}`} aria-label={`Eenheid voor ${x.label}`}>
              <option value="maanden" selected={!inJaren}>
                maanden
              </option>
              <option value="jaar" selected={inJaren}>
                jaar
              </option>
            </select>
            <label class="row">
              <input type="checkbox" name={`bewaren_${x.soort}`} value="1" checked={x.termijn === null} /> Niet opschonen
            </label>
          </div>
          <p class="small">
            Daarna: {x.actie}. {std === null ? 'Standaard: niet opschonen.' : `Standaard: ${termijnTekst(std)}.`}
            {x.zelfGekozen ? ' Je hebt deze termijn zelf ingesteld.' : ''}
          </p>
        </fieldset>
        <ul class="stack-xs">
          {x.bronnen.map((b) => (
            <li class="stack-xs">
              <div class="row">
                <p>
                  <b>{b.naam}</b>
                </p>
                <BronStatus b={b} />
              </div>
              <p class="small">{b.wat}</p>
              <p class="small">{b.uitleg}</p>
              {b.let_op ? <p class="melding">{b.let_op}</p> : null}
              {b.formulieren ? (
                <FormulierTermijnen b={b} sectie={x} mag={props.mag} />
              ) : x.soort === 'formulier' || x.soort === 'eigen' ? (
                <p class="small">Deze plug-in laat niet per formulier zien wat er is opgeslagen; de termijn van {x.label.toLowerCase()} geldt voor alles.</p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

/**
 * Persoonsgegevens die de website zelf bewaart, per soort en per jaar. Doel: bij een incident niet meer oude gegevens
 * kwijtraken dan nodig. Per sectie (formulieren, maillogs, nieuwsbrief, bestellingen, accounts, reacties) een eigen
 * termijn; opslaan, en dan één knop die het verzoek met precies die termijnen naar de webbouwer opent.
 */
export function PersoonsgegevensSectie(props: { pg: Pg; site: string; pagina: string; ontvangenOp: Date; voorbeeld: boolean; magBeheren?: boolean }) {
  const { pg } = props;
  const mag = props.magBeheren !== false;
  const m = props.pagina.match(/^\/o\/([^/]+)\/assets\/([^/?#]+)/);
  const api = m ? `/api/v1/organisaties/${m[1]}/assets/${m[2]}/wordpress/bewaartermijnen` : '';
  // Hooguit 7 kolommen: oudere jaren samen in de eerste ("t/m").
  const jaren = pg.jaren.slice(-7);
  const eerder = pg.jaren.length > jaren.length ? jaren[0]! : null;
  const telJaar = (b: PgB, j: number) => b.perJaar.find((x) => x.jaar === j)?.aantal ?? 0;
  const telEerder = (b: PgB) => (eerder === null ? 0 : b.perJaar.filter((x) => x.jaar <= eerder).reduce((s, x) => s + x.aantal, 0));
  const secties = perSoort(pg);
  const bericht = bewaartermijnBericht(props.site, pg);
  return (
    <section class="card stack" aria-labelledby="pg-kop" data-persoonsgegevens>
      <div class="stack-xs">
        <div class="row">
          <h2 id="pg-kop">Persoonsgegevens op je website</h2>
          <span class="badge">Bèta</span>
          {props.voorbeeld ? <span class="badge">Voorbeeld</span> : null}
        </div>
        <p class="small">
          Wat je website zelf bewaart, geteld door de plug-in op {datumTijd(props.ontvangenOp)}. We tellen alleen; de inhoud lezen of versturen we
          nooit. Hoe minder oude gegevens er staan, hoe minder er bij een inbraak of datalek kwijt kan raken.
        </p>
      </div>

      {pg.bronnen.length === 0 ? (
        <Controle stand="ok" op={props.ontvangenOp} titel="Je website bewaart zelf geen formulieren, bestellingen of maillogs." tekst="Van de plug-ins die we kennen. Gegevens in andere systemen (je mailbox, CRM) zien we hier niet." />
      ) : pg.teOud ? (
        <Controle
          stand="nog_niet"
          op={props.ontvangenOp}
          titel={`${n(pg.teOud)} ${pg.teOud === 1 ? 'gegeven is' : 'gegevens zijn'} ouder dan de bewaartermijn${pg.oudsteJaar ? `, het oudste uit ${pg.oudsteJaar}` : ''}.`}
          tekst="Kijk hieronder per onderdeel of de termijn klopt, en stuur het verzoek naar je webbouwer."
        />
      ) : (
        <Controle stand="ok" op={props.ontvangenOp} titel="Niets ouder dan de bewaartermijnen." tekst="Blijf automatisch opschonen, anders groeit het elk jaar weer aan." />
      )}

      {pg.bronnen.length ? (
        <div class="table-wrap">
          <table class="table">
            <caption class="small">Opgeslagen per jaar</caption>
            <thead>
              <tr>
                <th scope="col">Waar</th>
                {jaren.map((j) => (
                  <th class="num" scope="col">
                    {j === eerder ? `t/m ${j}` : j}
                  </th>
                ))}
                <th class="num" scope="col">
                  Totaal
                </th>
              </tr>
            </thead>
            <tbody>
              {pg.bronnen.map((b) => (
                <tr>
                  <th scope="row">
                    <span class={`dot lvl-${PG_KIND[b.stand]}`} aria-hidden="true"></span> {b.naam}
                  </th>
                  {jaren.map((j) => {
                    const v = j === eerder ? telEerder(b) : telJaar(b, j);
                    return <td class="num">{v ? n(v) : '–'}</td>;
                  })}
                  <td class="num">
                    <b>{n(b.totaal)}</b>
                  </td>
                </tr>
              )).flatMap((rij, i) => [
                rij,
                ...(pg.bronnen[i]!.formulieren ?? []).map((f) => (
                  <tr class="small">
                    <th scope="row">↳ {f.naam}</th>
                    {jaren.map((j) => {
                      const v = j === eerder ? f.perJaar.filter((x) => x.jaar <= j).reduce((s2, x) => s2 + x.aantal, 0) : (f.perJaar.find((x) => x.jaar === j)?.aantal ?? 0);
                      return <td class="num">{v ? n(v) : '–'}</td>;
                    })}
                    <td class="num">{n(f.totaal)}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      ) : null}

      {secties.length ? (
        <form class="stack" data-api={api} data-method="PUT" data-next-veld="mailto">
          <div class="stack-xs">
            <h3>Bewaartermijn per onderdeel</h3>
            <p class="small">
              Kies per onderdeel hoe lang je het bewaart, en waar nodig per formulier (een sollicitatie bewaar je bijvoorbeeld korter dan een
              offerteaanvraag). Bestellingen anonimiseren we pas na de fiscale bewaarplicht van 7 jaar, en bij de
              nieuwsbrief blijven actieve inschrijvingen altijd staan.
            </p>
          </div>
          <ul class="list">
            {secties.map((x) => (
              <SectieTermijn x={x} mag={mag} />
            ))}
          </ul>
          {mag ? (
            <div class="row">
              <button class="btn" type="submit" name="actie" value="webbouwer" data-bezig="Opslaan…">
                Opslaan en verzoek naar je webbouwer
              </button>
              <button class="btn secondary" type="submit" name="actie" value="opslaan" data-bezig="Opslaan…">
                Alleen opslaan
              </button>
              {bericht ? (
                <button type="button" class="btn secondary klein" data-kopieer={bericht.tekst}>
                  Kopieer het verzoek
                </button>
              ) : null}
            </div>
          ) : (
            <p class="small">Een beheerder van je organisatie kan de bewaartermijnen aanpassen.</p>
          )}
          <p class="small">
            Het verzoek bevat per onderdeel de termijn die je hier opslaat en hoe je webbouwer die instelt. Dit is geen juridisch advies: hoe lang
            je iets mag bewaren hangt af van waarvoor je het gebruikt. Twijfel je, vraag het je jurist of privacyadviseur.
          </p>
        </form>
      ) : null}

      {pg.zonderOpslag.length ? (
        <ul class="list">
          {pg.zonderOpslag.map((z) => (
            <li class="list-item">
              <span class="dot lvl-ok" aria-hidden="true"></span>
              <div class="stack-xs">
                <p>
                  <b>{z}</b>
                </p>
                <p class="small">Verstuurt formulieren alleen per e-mail en bewaart ze niet op de website. Ruim ze dan op in je mailbox.</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
