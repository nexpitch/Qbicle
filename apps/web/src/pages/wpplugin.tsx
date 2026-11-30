import type { AssetDetail, WpKoppeling } from '@qbicle/platform';
import { bewaartermijnBericht } from '@qbicle/scanner';
import { Uitklapgroep } from './assettabs.tsx';
import { Controle, datum, datumTijd, Status } from '../layout.tsx';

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
 * Koppelen van de Qbicle-plug-in voor WordPress (bèta): koppelcode maken, zelf installeren of het kant-en-klare
 * verzoek naar de webbouwer sturen, status (wacht / gekoppeld / laatst doorgegeven) en ontkoppelen.
 */
export function WpKoppelSectie(props: { orgId: string; assetId: string; site: string; k: WpKoppeling; magBeheren: boolean; now?: Date }) {
  const { k, site } = props;
  const now = props.now ?? new Date();
  const api = `/api/v1/organisaties/${props.orgId}/assets/${props.assetId}/wordpress`;
  const h = host(site);
  const bericht = webbouwerBericht(site);
  const stil = k.status === 'gekoppeld' && k.laatstGezien ? Math.floor((now.getTime() - new Date(k.laatstGezien).getTime()) / DAG_MS) : 0;

  const codeBlok = (
    <div class="stack-sm" data-code-blok>
      <form data-api={`${api}/koppelcode`} data-toon-veld="code" data-toon-in="wp-code" data-toon-tot="verlooptOp">
        <button class={k.status === 'wacht' ? 'btn secondary' : 'btn'} type="submit" data-bezig="Code maken…">
          {k.status === 'wacht' ? 'Nieuwe koppelcode maken' : 'Koppelcode maken'}
        </button>
      </form>
      <div class="stack-xs" data-met-code hidden>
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
  );

  return (
    <section class="card stack" aria-labelledby="wpk-kop" data-wp-koppel={k.status}>
      <div class="stack-xs">
        <div class="row">
          <h2 id="wpk-kop">Qbicle-plug-in voor WordPress</h2>
          <span class="badge">Bèta</span>
          {k.status === 'gekoppeld' ? <span class="badge">Gekoppeld</span> : k.status === 'wacht' ? <span class="badge">Wacht op installatie</span> : null}
        </div>
        <p class="small">
          De plug-in geeft één keer per dag de versies van WordPress, PHP, plug-ins en thema's door. Hij leest nooit inhoud, gebruikers of
          wachtwoorden, en verandert niets.
        </p>
      </div>

      {k.status === 'gekoppeld' ? (
        <div class="stack-sm">
          {stil >= 2 ? (
            <p class="melding">
              We hebben al {stil} dagen niets van de plug-in ontvangen. Staat hij nog aan? WordPress voert de dagelijkse taak alleen uit als de
              site bezoekers heeft; onder Extra &gt; Qbicle kun je hem ook met de hand laten versturen.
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
        </div>
      ) : (
        <div class="stack-sm">
          {k.status === 'wacht' ? (
            <p class="melding">
              Er staat een koppelcode klaar tot {datum(k.codeVerlooptOp)}. Zodra de plug-in op {h} is geïnstalleerd en de code is ingevuld, zie je
              hier alles. Code kwijt? Maak een nieuwe; de oude vervalt dan.
            </p>
          ) : k.status === 'ingetrokken' ? (
            <p class="small">De plug-in is ontkoppeld. Wil je weer meekijken, maak dan een nieuwe koppelcode.</p>
          ) : null}
          <ol class="stack-xs small">
            <li>
              <a href={WP_PLUGIN_DOWNLOAD} download>
                Download de plug-in
              </a>{' '}
              en installeer hem in WordPress (Plugins &gt; Nieuwe plug-in &gt; Plug-in uploaden).
            </li>
            <li>Maak hieronder een koppelcode en vul die in WordPress in onder Extra &gt; Qbicle.</li>
          </ol>
          <p class="small">Geen toegang tot WordPress? Maak de code en stuur je webbouwer het kant-en-klare verzoek.</p>
          {props.magBeheren ? codeBlok : <p class="small">Een beheerder van je organisatie kan de koppelcode maken.</p>}
        </div>
      )}
    </section>
  );
}

type Pg = NonNullable<Overzicht['persoonsgegevens']>;
const PG_KIND: Record<Pg['bronnen'][number]['stand'], Kind> = { 'te-oud': 'warn', ok: 'ok', info: 'unk' };
const termijnTekst = (m: number) => (m % 12 === 0 ? `${m / 12} jaar` : `${m} maanden`);
const n = (x: number) => x.toLocaleString('nl-NL');

/**
 * Persoonsgegevens die de website zelf bewaart, per bron en per jaar. Doel: bij een incident niet meer oude gegevens
 * kwijtraken dan nodig. De plug-in telt alleen; de termijn voor formulieren kiest de klant (6, 12 of 24 maanden).
 */
export function PersoonsgegevensSectie(props: { pg: Pg; site: string; pagina: string; ontvangenOp: Date; voorbeeld: boolean }) {
  const { pg } = props;
  // Hooguit 8 kolommen: oudere jaren samen in "eerder".
  const jaren = pg.jaren.slice(-7);
  const eerder = pg.jaren.length > jaren.length ? jaren[0]! : null;
  const telJaar = (b: Pg['bronnen'][number], j: number) => b.perJaar.find((x) => x.jaar === j)?.aantal ?? 0;
  const telEerder = (b: Pg['bronnen'][number]) => (eerder === null ? 0 : b.perJaar.filter((x) => x.jaar < eerder).reduce((s, x) => s + x.aantal, 0));
  const bericht = bewaartermijnBericht(props.site, pg);
  const mail = `mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst.replaceAll('{maanden}', String(pg.termijn)))}`;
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
          titel={`${n(pg.teOud)} ${pg.teOud === 1 ? 'gegeven is' : 'gegevens zijn'} ouder dan je bewaartermijn${pg.oudsteJaar ? `, het oudste uit ${pg.oudsteJaar}` : ''}.`}
          tekst="Vraag je webbouwer ze op te ruimen en automatisch opschonen in te stellen."
        />
      ) : (
        <Controle stand="ok" op={props.ontvangenOp} titel="Niets ouder dan je bewaartermijn." tekst="Blijf automatisch opschonen, anders groeit het elk jaar weer aan." />
      )}

      {pg.bronnen.length ? (
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th scope="col">Waar</th>
                {eerder !== null ? <th class="num" scope="col">Eerder</th> : null}
                {(eerder !== null ? jaren.slice(1) : jaren).map((j) => (
                  <th class="num" scope="col">
                    {j}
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
                  {eerder !== null ? <td class="num">{n(telEerder(b) + telJaar(b, eerder))}</td> : null}
                  {(eerder !== null ? jaren.slice(1) : jaren).map((j) => (
                    <td class="num">{telJaar(b, j) ? n(telJaar(b, j)) : '–'}</td>
                  ))}
                  <td class="num">
                    <b>{n(b.totaal)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <ul class="list">
        {pg.bronnen.map((b) => (
          <li class="list-item">
            <span class={`dot lvl-${PG_KIND[b.stand]}`} aria-hidden="true"></span>
            <div class="stack-xs">
              <div class="row">
                <p>
                  <b>{b.naam}</b>
                </p>
                {b.stand === 'te-oud' ? (
                  <Status kind="warn">{`${n(b.ouder)} ouder dan ${termijnTekst(b.termijn)}`}</Status>
                ) : b.stand === 'ok' ? (
                  <Status kind="ok">Binnen de termijn</Status>
                ) : (
                  <Status kind="unk">Ter informatie</Status>
                )}
              </div>
              <p class="small">{b.wat}</p>
              <p class="small">{b.uitleg}</p>
            </div>
          </li>
        ))}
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

      {pg.bronnen.some((b) => b.soort === 'formulier' || b.soort === 'maillog' || b.soort === 'bestelling') ? (
        <div class="todo stack-sm">
          <form method="get" action={props.pagina} class="row">
            <input type="hidden" name="tab" value="persoonsgegevens" />
            <label for="pg-termijn">Bewaartermijn voor formulieren en maillogs</label>
            <select id="pg-termijn" name="pg">
              {[6, 12, 24].map((m) => (
                <option value={String(m)} selected={m === pg.termijn}>
                  {termijnTekst(m)}
                </option>
              ))}
            </select>
            <button class="btn secondary klein" type="submit">
              Toepassen
            </button>
          </form>
          <div class="row">
            <a class="btn" href={mail}>
              Vraag je webbouwer een bewaartermijn van {termijnTekst(pg.termijn)} in te stellen
            </a>
            <button type="button" class="btn secondary klein" data-kopieer={bericht.tekst.replaceAll('{maanden}', String(pg.termijn))}>
              Kopieer het bericht
            </button>
          </div>
          <p class="small">
            {pg.bronnen.some((b) => b.soort === 'bestelling') ? 'Bestellingen meten we tegen 7 jaar, de fiscale bewaarplicht. ' : ''}Dit is geen juridisch advies: hoe lang je iets mag bewaren hangt af van
            waarvoor je het gebruikt. Twijfel je, vraag het je jurist of privacyadviseur.
          </p>
        </div>
      ) : null}
    </section>
  );
}
