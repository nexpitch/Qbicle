/** @jsxImportSource hono/jsx */
import { BACKUP_PAKKETTEN, backupBerichtVoorPartner, type BackupOverzicht, type BackupStatus } from '@qbicle/platform';
import { controleTijd, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Back-up: is de back-up van vannacht gelukt?
 * Eén getal (hoe lang geleden de laatste geslaagde back-up), één zin, één knop.
 * Geen mails = grijs "Niet gecontroleerd", nooit groen.
 */

const STATUS_LABEL: Record<BackupStatus, string> = { geslaagd: 'Gelukt', waarschuwing: 'Gelukt met waarschuwing', mislukt: 'Mislukt', onbekend: 'Niet herkend' };
const STATUS_KLEUR: Record<BackupStatus, 'ok' | 'warn' | 'crit' | 'unk'> = { geslaagd: 'ok', waarschuwing: 'warn', mislukt: 'crit', onbekend: 'unk' };

export function BackupPage(props: { user: PageUser; org: NavOrg; o: BackupOverzicht; adres: string | null; magAdresZien: boolean }) {
  const { o, org } = props;
  const b = o.oordeel;
  const bericht = props.adres ? backupBerichtVoorPartner(props.adres, org.name) : null;
  const mailto = bericht ? `mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}` : null;
  const knop =
    b.niveau === 'crit' || b.niveau === 'warn'
      ? { tekst: 'Stuur naar mijn IT-partner', href: `mailto:?subject=${encodeURIComponent(`Back-up van ${org.name}: ${b.label.toLowerCase()}`)}&body=${encodeURIComponent(`Hoi,\n\nQbicle meldt over onze back-up: ${b.zin}\n\nKun je ernaar kijken?\n\nDank je!`)}` }
      : !b.gecontroleerd
        ? { tekst: 'Zo stel je het in', href: '#instellen' }
        : null;

  return (
    <Layout title="Back-up" user={props.user} org={org} active="backup">
      <section class="stack">
        <h1>Back-up</h1>
        <div class={`bw-stand bw-${b.niveau}`}>
          <p class="bw-getal" aria-label={`${b.getal} ${b.eenheid}`}>
            <b>{b.getal}</b>
            <span>{b.eenheid}</span>
          </p>
          <div class="bw-tekst">
            <Status kind={b.niveau}>{b.label}</Status>
            <p>{b.zin}</p>
          </div>
          {knop ? (
            <a class={`btn ${b.niveau === 'crit' ? '' : 'secondary'}`} href={knop.href}>
              {knop.tekst}
            </a>
          ) : null}
        </div>
        {b.laatsteMelding ? <p class="small muted">Laatste back-upmail ontvangen {controleTijd(b.laatsteMelding)}.</p> : null}
      </section>

      {b.taken.length > 1 ? (
        <section class="card stack" aria-labelledby="taken-kop">
          <h2 id="taken-kop">Per back-uptaak</h2>
          <ul class="list">
            {b.taken.map((t) => (
              <li class="list-item">
                <span class={`dot lvl-${t.niveau}`} aria-hidden="true"></span>
                <div class="stack-xs">
                  <p>
                    <b>{t.taak}</b> <span class="small muted">({BACKUP_PAKKETTEN[t.pakket]})</span>
                  </p>
                  <p class="small">{t.zin}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section class="card stack" id="instellen" aria-labelledby="instellen-kop">
        <div class="stack-xs">
          <h2 id="instellen-kop">{b.gecontroleerd ? 'Doorsturen' : 'Zo stel je het in'}</h2>
          <p class="small">
            Laat je back-uppakket zijn meldingen ook naar dit adres sturen. Wij lezen alleen het onderwerp en of de back-up gelukt is. Geen bijlagen, en de
            tekst gooien we meteen weg.
          </p>
        </div>
        {props.adres ? (
          <div class="kopieer-blok">
            <div class="kopieer-regel">
              <div class="row">
                <b>Jullie back-upadres</b>
                <button type="button" class="btn secondary klein" data-kopieer={props.adres}>
                  Kopieer
                </button>
              </div>
              <code class="kopieer-waarde">{props.adres}</code>
              <span class="small">Hoort alleen bij jullie organisatie. Deel het alleen met wie de back-up regelt.</span>
            </div>
          </div>
        ) : (
          <p class="small">
            {props.magAdresZien
              ? 'Het ontvangstadres is nog niet beschikbaar. Probeer het later opnieuw.'
              : 'Het adres zien alleen eigenaren en beheerders: wie het kent, kan meldingen sturen. Vraag een van hen om het in te stellen.'}
          </p>
        )}
        <ol class="small">
          <li>Open de meldingsinstellingen van je back-uppakket (of vraag je IT-partner dat te doen).</li>
          <li>Voeg het adres hierboven toe als extra ontvanger, voor geslaagde én mislukte back-ups.</li>
          <li>Na de volgende back-up zie je hier wanneer hij gelukt is.</li>
        </ol>
        {mailto ? (
          <div class="row">
            <a class="btn secondary" href={mailto}>
              Vraag het je IT-partner
            </a>
            <button type="button" class="btn secondary klein" data-kopieer={bericht!.tekst}>
              Kopieer het bericht
            </button>
          </div>
        ) : null}
        <details class="uitklap">
          <summary>Waar zit die instelling?</summary>
          <ul class="small">
            <li>
              <b>Veeam:</b> bij de back-uptaak onder Notifications (of algemeen onder E-mail Settings). Zet "Success", "Warning" en "Failure" aan.
            </li>
            <li>
              <b>Acronis:</b> bij het beschermingsplan of onder Instellingen, Meldingen. Kies meldingen voor geslaagde en mislukte back-ups.
            </li>
            <li>
              <b>Synology (Hyper Backup, Active Backup):</b> Configuratiescherm, Melding, E-mail. Zet bij Geavanceerd de back-upmeldingen aan.
            </li>
            <li>
              <b>QNAP (Hybrid Backup Sync):</b> Notification Center, voeg een regel toe voor Hybrid Backup Sync met dit adres.
            </li>
            <li>
              <b>MSP360:</b> bij het back-upplan onder Notification, kies "All backup events".
            </li>
            <li>
              <b>Ander pakket:</b> werkt meestal ook, zolang het onderwerp zegt of het gelukt is. Wat we niet herkennen, zie je hieronder als "Niet herkend".
            </li>
          </ul>
          <p class="small">
            Liever een doorstuurregel in je mailbox? Dat kan, maar Microsoft 365 blokkeert automatisch doorsturen naar buiten vaak. Een extra ontvanger in
            het back-uppakket werkt beter.
          </p>
        </details>
      </section>

      {o.recent.length ? (
        <details class="card more">
          <summary>Laatst ontvangen ({o.recent.length})</summary>
          <ul class="list">
            {o.recent.map((m) => (
              <li class="list-item">
                <span class={`dot lvl-${STATUS_KLEUR[m.status]}`} aria-hidden="true"></span>
                <div class="stack-xs">
                  <p class="small">
                    <b>{STATUS_LABEL[m.status]}</b> · {controleTijd(m.gemeldOp)}
                  </p>
                  <p class="small muted">{m.onderwerp}</p>
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <p class="small muted">
        Een geslaagde melding bewijst dat je back-uppakket meldde dat de back-up lukte. Of terugzetten werkt, zien we niet: test dat minstens één keer per
        jaar. We bewaren onderwerp en uitkomst 90 dagen.
      </p>
    </Layout>
  );
}

export function BackupUitPage(props: { user: PageUser; org: NavOrg }) {
  return (
    <Layout title="Back-up" user={props.user} org={props.org} active="backup">
      <section class="card stack">
        <h1>Back-up</h1>
        <p>Deze controle staat nog niet aan.</p>
      </section>
    </Layout>
  );
}
