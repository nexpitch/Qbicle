/** @jsxImportSource hono/jsx */
import type { ConnectorApparaat } from '@qbicle/devices';
import type { NetwerkConnector, NetwerkenOverzicht } from '@qbicle/platform';
import { Controle, datum, datumTijd, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Apparaten binnen: wat de Qbicle Connector per netwerk ziet (bèta, achter de vlag QBICLE_CONNECTOR=aan).
 *
 * Eén getal, één zin, één knop: bovenaan hoeveel apparaten aandacht vragen, daaronder per netwerk de
 * apparaten (eerst wat aandacht vraagt), en de installatie voor de IT-partner.
 */

type Ctx = { user: PageUser; org: NavOrg };
type Kind = 'ok' | 'warn' | 'crit' | 'unk';
const DAG_MS = 86_400_000;

/** Image van de Connector. Publiceren in een registry volgt; tot dan bouwt de IT-partner hem uit de repo. */
export const CONNECTOR_IMAGE = process.env.QBICLE_CONNECTOR_IMAGE ?? 'ghcr.io/nexpitch/qbicle-connector:0.1';

export function installatieCommando(code = '{code}'): string {
  return [
    'docker run -d --name qbicle-connector \\',
    '  --network host --restart unless-stopped \\',
    '  -v qbicle-connector:/data \\',
    `  -e QBICLE_KOPPELCODE=${code} \\`,
    `  ${CONNECTOR_IMAGE}`,
  ].join('\n');
}

function itBericht(org: string, netwerk: string): { onderwerp: string; tekst: string } {
  return {
    onderwerp: `Verzoek: Qbicle Connector installeren (${netwerk})`,
    tekst: [
      'Hoi,',
      '',
      `Wij (${org}) gebruiken Qbicle om bij te houden welke apparaten in ons netwerk risico lopen. Wil je de Qbicle Connector installeren in het netwerk "${netwerk}"?`,
      '',
      'Het is één Docker-container per netwerk, op een apparaat dat altijd aan staat (Linux-server, NAS met Docker of een Raspberry Pi). Hij moet met --network host draaien om het netwerk te zien:',
      '',
      installatieCommando(),
      '',
      'De koppelcode {code} is geldig tot {tot} en werkt één keer.',
      '',
      'De Connector kijkt alleen mee: hij leest de ARP-tabel, Bonjour-aankondigingen en het modem via UPnP (zonder wachtwoord). Hij scant geen poorten, logt nergens in, ziet geen inhoud van verkeer en stuurt geen MAC-adressen naar Qbicle. Hij praat alleen uitgaand via HTTPS. Met "docker exec qbicle-connector qbicle-connector toon" zie je precies wat hij verstuurt.',
      '',
      'Alvast bedankt!',
    ].join('\n'),
  };
}

const RISICO_KIND: Record<ConnectorApparaat['risico'], Kind> = { hoog: 'crit', midden: 'warn', laag: 'warn', onbekend: 'unk', geen: 'ok' };
const RISICO_TEKST: Record<ConnectorApparaat['risico'], string> = {
  hoog: 'Direct oppakken',
  midden: 'Aandacht nodig',
  laag: 'Klein punt',
  onbekend: 'Onbekend apparaat',
  geen: 'Niets gevonden',
};

function aandacht(a: ConnectorApparaat): boolean {
  return a.risico === 'hoog' || a.risico === 'midden';
}

function CodeBlok(props: { api: string; knop: string; secundair?: boolean; org: string; netwerk: string; naamVeld?: boolean; id: string }) {
  const bericht = itBericht(props.org, props.netwerk);
  return (
    <div class="stack-sm" data-code-blok>
      <form data-api={props.api} data-toon-veld="code" data-toon-in={`code-${props.id}`} data-toon-tot="verlooptOp" class="stack-sm">
        {props.naamVeld ? (
          <label class="stack-xs">
            <span>Naam van het netwerk</span>
            <input name="naam" required maxlength={80} placeholder="Bijvoorbeeld Kantoor Utrecht" />
          </label>
        ) : null}
        <FormError />
        <button class={props.secundair ? 'btn secondary' : 'btn'} type="submit" data-bezig="Code maken…">
          {props.knop}
        </button>
      </form>
      <div class="stack-xs" data-met-code hidden>
        <label class="small" for={`code-${props.id}`}>
          Koppelcode (werkt één keer, 24 uur geldig)
        </label>
        <div class="row">
          <input id={`code-${props.id}`} class="mono" readonly hidden />
          <button type="button" class="btn secondary klein" data-kopieer-sjabloon="{code}">
            Kopieer code
          </button>
        </div>
        <p class="small">Bewaar of verstuur hem nu: we tonen de code maar één keer.</p>
        <p class="small">Installeren op een Linux-server, NAS of Raspberry Pi met Docker:</p>
        <pre class="mono klein-blok" data-sjabloon-tekst={installatieCommando()}>{installatieCommando()}</pre>
        <div class="row">
          <button type="button" class="btn secondary klein" data-kopieer-sjabloon={installatieCommando()}>
            Kopieer de opdracht
          </button>
          <a class="btn" data-href-sjabloon={`mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`} href="#">
            Stuur naar je IT-partner
          </a>
          <button type="button" class="btn secondary klein" data-kopieer-sjabloon={bericht.tekst}>
            Kopieer het bericht
          </button>
        </div>
      </div>
    </div>
  );
}

function ApparaatRij(props: { a: ConnectorApparaat }) {
  const { a } = props;
  return (
    <tr data-apparaat={a.id}>
      <td>
        <b>{a.type}</b>
        <br />
        <span class="small">{a.zekerheid === 'Vastgesteld' ? 'Vastgesteld' : a.zekerheid === 'Vermoedelijk' ? 'Vermoedelijk' : 'Type onbekend'}</span>
      </td>
      <td>
        {a.naam ?? <span class="small">geen naam</span>}
        {a.os ? (
          <>
            <br />
            <span class="small">{a.os}</span>
          </>
        ) : null}
      </td>
      <td>
        {a.fabrikant ?? <span class="small">onbekend</span>}
        {a.model ? (
          <>
            <br />
            <span class="small">{a.model}</span>
          </>
        ) : null}
      </td>
      <td class="nowrap">{a.ip}</td>
      <td>
        <Status kind={RISICO_KIND[a.risico]}>{RISICO_TEKST[a.risico]}</Status>
        {a.bevindingen.length ? (
          <ul class="small">
            {a.bevindingen.map((b) => (
              <li>{b}</li>
            ))}
          </ul>
        ) : null}
        <details>
          <summary class="small">Waarom</summary>
          <p class="small">
            {a.redenen.length ? a.redenen.join('; ') : a.waaromOnbekend ?? 'Te weinig aanwijzingen.'}
            {a.waaromOnbekend && a.redenen.length ? ` ${a.waaromOnbekend}` : ''}
          </p>
          <p class="small">
            Bron: {a.bronnen.join(', ') || 'onbekend'}
            {a.privacyMac ? ' · privacy-MAC-adres' : a.macPrefix ? ` · fabrikantcode ${a.macPrefix}` : ''}
            {a.laatstGezien ? ` · gezien ${datumTijd(a.laatstGezien)}` : ''}
          </p>
        </details>
      </td>
    </tr>
  );
}

function NetwerkKaart(props: { n: NetwerkConnector; orgId: string; orgNaam: string; o: NetwerkenOverzicht; now: Date }) {
  const { n, o, now } = props;
  const api = `/api/v1/organisaties/${props.orgId}/netwerken/${n.id}`;
  const ov = n.overzicht;
  const stil = n.laatstGezien ? Math.floor((now.getTime() - new Date(n.laatstGezien).getTime()) / DAG_MS) : 0;
  const apparaten = [...(ov?.apparaten ?? [])];
  const volgorde: ConnectorApparaat['risico'][] = ['hoog', 'midden', 'laag', 'onbekend', 'geen'];
  apparaten.sort((a, b) => volgorde.indexOf(a.risico) - volgorde.indexOf(b.risico) || Number(Boolean(b.rand)) - Number(Boolean(a.rand)));
  const nAandacht = apparaten.filter(aandacht).length;
  const nOnbekend = apparaten.filter((a) => a.zekerheid === 'Onbekend').length;
  const modem = ov?.netwerk.modem;

  return (
    <section class="card stack" aria-labelledby={`net-${n.id}`} data-netwerk={n.status}>
      <div class="row between">
        <div class="stack-xs">
          <div class="row">
            <h2 id={`net-${n.id}`}>{n.naam}</h2>
            {n.status === 'gekoppeld' ? <span class="badge">Gekoppeld</span> : n.status === 'wacht' ? <span class="badge">Wacht op installatie</span> : <span class="badge">Code verlopen</span>}
            {n.scanopdracht ? <span class="badge">Scanopdracht tot {datum(n.scanopdracht.tot)}</span> : null}
          </div>
          {n.status === 'gekoppeld' ? (
            <p class="small">
              {n.subnet ?? ''} · Connector {n.connectorVersie ?? ''} · gekoppeld op {datum(n.gekoppeldOp)}
              {n.laatstGezien ? ` · laatst doorgegeven ${datumTijd(n.laatstGezien)}` : ' · nog niets ontvangen'}
            </p>
          ) : null}
        </div>
      </div>

      {n.status !== 'gekoppeld' ? (
        <div class="stack-sm">
          {n.status === 'wacht' ? (
            <p class="melding">
              Er staat een koppelcode klaar tot {datumTijd(n.codeVerlooptOp)}. Zodra de Connector draait en de code heeft gebruikt, zie je hier de apparaten. Code
              kwijt? Maak een nieuwe; de oude vervalt dan.
            </p>
          ) : (
            <p class="melding">De koppelcode is verlopen of nog niet gemaakt. Maak een nieuwe code en geef die aan de Connector.</p>
          )}
          {o.magBeheren ? <CodeBlok api={`${api}/koppelcode`} knop="Nieuwe koppelcode maken" secundair org={props.orgNaam} netwerk={n.naam} id={n.id} /> : null}
        </div>
      ) : !ov ? (
        <Controle stand="bezig" titel="De Connector is gekoppeld; het eerste overzicht komt binnen een paar minuten." />
      ) : (
        <div class="stack">
          {stil >= 1 ? (
            <p class="melding warn">
              We hebben al {stil === 1 ? 'een dag' : `${stil} dagen`} niets van de Connector ontvangen. Staat het apparaat waarop hij draait nog aan? Controleer
              met "docker ps" of de container qbicle-connector draait.
            </p>
          ) : null}
          <Controle
            stand={nAandacht ? 'fout' : ov.netwerk.poortenUitgelezen ? 'ok' : 'nog_niet'}
            op={n.overzichtOp}
            titel={
              nAandacht
                ? `${nAandacht} van ${apparaten.length} apparaten ${nAandacht === 1 ? 'vraagt' : 'vragen'} aandacht.`
                : `${apparaten.length} apparaten gevonden, geen bekende problemen${ov.netwerk.poortenUitgelezen ? ' en geen open poorten' : ''}.`
            }
            tekst={`${ov.zoeken === 'scanopdracht' ? 'Met scanopdracht gezocht.' : 'Alleen meegekeken; stille apparaten kunnen ontbreken.'}${nOnbekend ? ` ${nOnbekend} apparaten konden we niet herkennen.` : ''}`}
          />

          <dl class="feiten">
            <div>
              <dt>Modem of router</dt>
              <dd>
                {modem ? [modem.provider ? `van ${modem.provider}` : null, modem.fabrikant, modem.model].filter(Boolean).join(' · ') || 'Onbekend model' : 'Niet uitgelezen'}
              </dd>
            </div>
            <div>
              <dt>Internetadres</dt>
              <dd>{ov.netwerk.wanIps.join(', ') || 'Niet uitgelezen'}</dd>
            </div>
            <div>
              <dt>Open poorten via UPnP</dt>
              <dd>
                {!ov.netwerk.poortenUitgelezen
                  ? 'Niet gecontroleerd (het modem gaf de lijst niet)'
                  : ov.netwerk.poorten?.length
                    ? `${ov.netwerk.poorten.length} open: ${ov.netwerk.poorten.map((p) => `${p.protocol.toUpperCase()} ${p.buiten} naar ${p.naarIp}`).join(', ')}`
                    : 'Geen'}
              </dd>
            </div>
            <div>
              <dt>Lekken en end-of-life per apparaat</dt>
              <dd>Niet gecontroleerd: de bron per merk en model volgt. Niet gecontroleerd telt nooit als in orde.</dd>
            </div>
          </dl>

          {apparaten.length ? (
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Naam</th>
                    <th>Fabrikant</th>
                    <th>Adres</th>
                    <th>Uitkomst</th>
                  </tr>
                </thead>
                <tbody>
                  {apparaten.map((a) => (
                    <ApparaatRij a={a} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {ov.meldingen.length ? (
            <details>
              <summary class="small">Wat de Connector niet kon zien ({ov.meldingen.length})</summary>
              <ul class="small">
                {ov.meldingen.map((m) => (
                  <li>{m}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}

      {n.status === 'gekoppeld' ? <ScanopdrachtBlok n={n} o={o} api={api} /> : null}

      {o.magBeheren ? (
        <form
          data-api={api}
          data-method="DELETE"
          data-bevestig={`Netwerk "${n.naam}" verwijderen? De Connector kan dan niets meer doorgeven en de apparatenlijst verdwijnt. Stop daarna ook de container (docker rm -f qbicle-connector).`}
        >
          <button class="linkbtn small" type="submit">
            Netwerk verwijderen
          </button>
        </form>
      ) : null}
    </section>
  );
}

function ScanopdrachtBlok(props: { n: NetwerkConnector; o: NetwerkenOverzicht; api: string }) {
  const { n, o, api } = props;
  if (!o.scanopdrachtBeschikbaar) return null;
  if (n.scanopdracht) {
    return (
      <div class="stack-xs">
        <p class="small">
          Scanopdracht gegeven op {datum(n.scanopdracht.op)}, loopt tot {datum(n.scanopdracht.tot)}. De Connector tikt elk adres in {n.subnet} één keer aan en vraagt
          apparaten om hun eigen beschrijving. Geen poortscan, niet inloggen, geen kwetsbaarheden uitproberen.
        </p>
        {o.magScanopdracht ? (
          <form data-api={`${api}/scanopdracht`} data-method="DELETE">
            <button class="linkbtn small" type="submit">
              Scanopdracht intrekken
            </button>
          </form>
        ) : null}
      </div>
    );
  }
  if (!o.magScanopdracht) return <p class="small">Een beheerder kan een scanopdracht geven, zodat de Connector ook stille apparaten vindt.</p>;
  return (
    <details class="stack-sm">
      <summary class="small">Ook stille apparaten vinden (scanopdracht)</summary>
      <form data-api={`${api}/scanopdracht`} class="stack-sm">
        <p class="small">
          Met een scanopdracht tikt de Connector elk adres in {n.subnet} één keer aan, zodat ook apparaten die even niets doen in de lijst komen, en vraagt hij apparaten
          om hun eigen beschrijving (merk en model). Hij scant geen poorten, logt nergens in en probeert geen kwetsbaarheden uit. De opdracht loopt 90 dagen en kun je
          altijd intrekken. Qbicle legt vast wie hem gaf.
        </p>
        <label class="row">
          <input type="checkbox" name="akkoord" required />
          <span class="small">Dit is ons eigen netwerk en ik ben bevoegd deze opdracht te geven.</span>
        </label>
        <FormError />
        <button class="btn secondary" type="submit" data-bezig="Opdracht geven…">
          Scanopdracht geven
        </button>
      </form>
    </details>
  );
}

export function ApparatenPage(props: Ctx & { o: NetwerkenOverzicht; now?: Date }) {
  const { org, o } = props;
  const now = props.now ?? new Date();
  const alle = o.netwerken.flatMap((n) => n.overzicht?.apparaten ?? []);
  const nAandacht = alle.filter(aandacht).length;
  const gekoppeld = o.netwerken.filter((n) => n.status === 'gekoppeld').length;
  return (
    <Layout title="Apparaten" user={props.user} org={org} active="apparaten">
      <div class="intro">
        <div class="row">
          <span class="eyebrow">Apparaten in je netwerk</span>
          <span class="badge">Bèta</span>
        </div>
        <h1>{alle.length ? (nAandacht ? `${nAandacht} ${nAandacht === 1 ? 'apparaat vraagt' : 'apparaten vragen'} aandacht` : `${alle.length} apparaten, niets dringends`) : 'Wat hangt er aan je netwerk?'}</h1>
        <p class="lead">
          De Qbicle Connector draait in je eigen netwerk en kijkt alleen mee: welke apparaten er zijn, welk modem je hebt en welke poorten open staan naar internet. Hij
          ziet geen inhoud van verkeer en stuurt geen MAC-adressen of wachtwoorden door.
        </p>
      </div>

      {o.netwerken.length === 0 ? (
        <section class="card stack" aria-labelledby="nieuw-kop">
          <h2 id="nieuw-kop">Netwerk toevoegen</h2>
          <ol class="stack-xs small">
            <li>Geef het netwerk een naam en maak een koppelcode.</li>
            <li>Laat de Connector installeren op een apparaat dat altijd aan staat (Linux-server, NAS of Raspberry Pi met Docker). De opdracht staat klaar om te kopiëren of naar je IT-partner te sturen.</li>
            <li>Binnen een paar minuten zie je hier de apparaten.</li>
          </ol>
          {o.magBeheren ? (
            <CodeBlok api={`/api/v1/organisaties/${org.id}/netwerken`} knop="Koppelcode maken" naamVeld org={org.name} netwerk="ons netwerk" id="nieuw" />
          ) : (
            <p class="small">Een beheerder van je organisatie kan een netwerk toevoegen.</p>
          )}
        </section>
      ) : (
        <>
          {o.netwerken.map((n) => (
            <NetwerkKaart n={n} orgId={org.id} orgNaam={org.name} o={o} now={now} />
          ))}
          {o.magBeheren ? (
            <details class="card stack">
              <summary>
                <b>Nog een netwerk toevoegen</b> <span class="small">(één Connector per netwerk, bijvoorbeeld per vestiging)</span>
              </summary>
              <CodeBlok api={`/api/v1/organisaties/${org.id}/netwerken`} knop="Koppelcode maken" naamVeld org={org.name} netwerk="ons netwerk" id="extra" />
            </details>
          ) : null}
        </>
      )}
      <p class="small">
        {gekoppeld ? `${gekoppeld} ${gekoppeld === 1 ? 'netwerk' : 'netwerken'} gekoppeld. ` : ''}De Connector geeft elk uur door wat hij ziet. Actief zoeken doet hij alleen met
        een scanopdracht van een beheerder.
      </p>
    </Layout>
  );
}
