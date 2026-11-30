import type { AssetDetail } from '@qbicle/platform';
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
  return (
    <div class="stack-sm">
      <h3>{props.titel}</h3>
      <ul class="list">
        {regels.map((r) => (
          <Rij r={r} />
        ))}
      </ul>
    </div>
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
