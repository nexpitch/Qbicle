/** @jsxImportSource hono/jsx */
import { RITME_NAAM, type LosAdres, type OpenbaarLek, type DatalekBewijs, type DatalekInstelling, type DatalekLancering, type DatalekOverzicht, type DatalekRitme } from '@qbicle/platform';
import { Copy } from './dashboard.tsx';
import { FormError, Layout, PakketgrensKaart, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Datalekken: kwamen zakelijke mailadressen voor in een bekend datalek?
 * Eén getal (open adressen), één zin, één knop. Nooit wachtwoorden: die hebben we niet.
 * Bron alleen onderaan (ontwerpregel), maar wel zichtbaar: dat vraagt de licentie (CC BY 4.0).
 */
export function DatalekkenPage(props: { user: PageUser; org: NavOrg; o: DatalekOverzicht; magAfhandelen: boolean; lancering?: DatalekLancering | null; planning?: DatalekInstelling | null; gratis?: DatalekGratis | null; losseAdressen?: { adressen: LosAdres[]; magBeheren: boolean; max: number } | null; bronRegels?: BronRegelDomein[] }) {
  const { o, org } = props;
  const base = `/o/${org.id}`;
  const bevestigd = o.domeinen.filter((d) => d.bevestigd);
  const gecontroleerd = bevestigd.filter((d) => d.controle?.status === 'ok');
  const open = o.adressen.filter((a) => !a.afgehandeld);
  const klaar = o.adressen.filter((a) => a.afgehandeld);

  let stand: { kind: 'crit' | 'warn' | 'ok' | 'unk'; getal: string; eenheid: string; label: string; zin: string; knop?: { tekst: string; href: string } };
  if (!bevestigd.length) {
    stand = { kind: 'unk', getal: '–', eenheid: 'niet gecontroleerd', label: 'Niet gecontroleerd', zin: 'We zoeken alleen naar adressen van domeinen die bewezen van jullie zijn.', knop: { tekst: 'Domein bevestigen', href: `${base}/assets?onderdeel=domeinen` } };
  } else if (!gecontroleerd.length) {
    stand = { kind: 'unk', getal: '–', eenheid: 'niet gecontroleerd', label: 'Nog niet gecontroleerd', zin: 'De eerste controle staat ingepland. Niet gecontroleerd is niet hetzelfde als geen lekken.' };
  } else if (o.grens && o.open > 0) {
    // Qbicle Start: wel het getal, niet welke adressen. Eén zin, één knop naar het grotere pakket.
    stand = {
      kind: 'warn',
      getal: String(o.open),
      eenheid: o.open === 1 ? 'adres in een datalek' : 'adressen in een datalek',
      label: 'Let op',
      zin: o.grens.zin,
      ...(o.grens.upgrade ? { knop: { tekst: o.grens.upgrade.knop, href: o.grens.upgrade.url } } : {}),
    };
  } else if (open.length) {
    const inlog = open.some((a) => a.inlog);
    stand = {
      kind: inlog ? 'crit' : 'warn',
      getal: String(open.length),
      eenheid: open.length === 1 ? 'adres in een datalek' : 'adressen in een datalek',
      label: inlog ? 'Wachtwoorden wijzigen' : 'Let op phishing',
      zin: inlog
        ? 'Laat deze collega’s hun wachtwoord wijzigen en zet tweestapsverificatie aan voor de mail.'
        : 'Er lekten geen wachtwoorden, maar verwacht meer phishing op deze adressen.',
      knop: { tekst: 'Bekijk de adressen', href: '#adressen' },
    };
  } else {
    stand = { kind: 'ok', getal: '0', eenheid: 'open adressen', label: 'Niets open', zin: 'We vonden geen adressen in bekende datalekken die nog actie vragen. We kijken elke week opnieuw.' };
  }
  const nietGecontroleerd = bevestigd.length - gecontroleerd.length;

  return (
    <Layout title="Datalekken" user={props.user} org={org} active="datalekken">
      {props.lancering ? (
        <section class="card stack" data-datalek-testmodus>
          <div class="row">
            <h2>Testmodus: klanten zien dit nog niet</h2>
            <Status kind="warn">Test</Status>
          </div>
          <p class="small">Alleen jouw testdomeinen worden gecontroleerd. Voor klanten gaat de check pas aan na deze drie stappen:</p>
          <ol class="small">
            {props.lancering.stappen.map((x) => (
              <li>
                <b>{x.titel}</b>
                {x.klaar ? ' (klaar)' : ''}: {x.uitleg}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <section class="stack">
        <h1>Datalekken</h1>
        <div class={`bw-stand bw-${stand.kind}`}>
          <p class="bw-getal" aria-label={`${stand.getal} ${stand.eenheid}`}>
            <b>{stand.getal}</b>
            <span>{stand.eenheid}</span>
          </p>
          <div class="bw-tekst">
            <Status kind={stand.kind}>{stand.label}</Status>
            <p>{stand.zin}</p>
          </div>
          {stand.knop ? (
            <a class={`btn ${stand.kind === 'crit' ? '' : 'secondary'}`} href={stand.knop.href}>
              {stand.knop.tekst}
            </a>
          ) : null}
        </div>
        {nietGecontroleerd > 0 && gecontroleerd.length > 0 ? (
          <p class="small muted">
            {nietGecontroleerd === 1 ? 'Eén bevestigd domein' : `${nietGecontroleerd} bevestigde domeinen`} konden we nog niet controleren. Dat telt niet als “geen lekken”.
          </p>
        ) : null}
      </section>

      {open.length ? (
        <section class="card stack" id="adressen" aria-labelledby="adressen-kop">
          <h2 id="adressen-kop">Wat moet je doen?</h2>
          <ol class="small">
            <li>Laat de collega het wachtwoord wijzigen van de dienst die lekte, en overal waar hetzelfde wachtwoord gebruikt werd.</li>
            <li>Zet tweestapsverificatie aan voor de mail van dit adres.</li>
            <li>Klik daarna op “Gedaan”. Wij laten het adres dan los, tot het in een nieuw lek opduikt.</li>
          </ol>
          <ul class="list">
            {open.map((a) => (
              <li class="list-item datalek-item" data-datalek-adres={a.adres}>
                <span class={`dot lvl-${a.inlog ? 'crit' : 'warn'}`} aria-hidden="true"></span>
                <div class="stack-xs">
                  <p>
                    <b>{a.adres}</b>
                  </p>
                  {a.lekken.map((l) => (
                    <p class="small">
                      {l.titel}
                      {l.datum ? ` (${l.datum.slice(0, 4)})` : ''}: {l.gegevens.join(', ')}
                    </p>
                  ))}
                </div>
                {props.magAfhandelen ? (
                  <form data-api={`/api/v1/organisaties/${org.id}/datalekken/afgehandeld`} data-next={`${base}/datalekken`}>
                    <input type="hidden" name="adres" value={a.adres} />
                    <button class="btn secondary" type="submit" aria-label={`Gedaan: ${a.adres}`}>
                      Gedaan
                    </button>
                    <FormError />
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {props.losseAdressen ? <LosseAdressenKaart orgId={org.id} l={props.losseAdressen} /> : null}
      {props.bronRegels?.length ? <BronRegelKaart domeinen={props.bronRegels} /> : null}
      {props.planning ? <DatalekPlanningKaart orgId={org.id} i={props.planning} actief /> : null}
      {props.gratis ? <WachtwoordcheckKaart /> : null}
      {props.gratis ? <LekkenlijstKaart lekken={props.gratis.lekken} /> : null}

      {klaar.length ? (
        <details class="card more">
          <summary>Afgehandeld ({klaar.length})</summary>
          <ul class="list">
            {klaar.map((a) => (
              <li class="list-item">
                <span class="dot lvl-ok" aria-hidden="true"></span>
                <p class="small">{a.adres}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <p class="small muted">
        We tonen nooit wachtwoorden: die krijgen we niet. Lekken van gevoelige sites en spamlijsten laten we weg. We zoeken alleen op domeinen die
        bewezen van jullie zijn.
        {o.bron ? (
          <>
            {' '}
            Bron:{' '}
            <a href={o.bron.url} rel="noopener noreferrer">
              {o.bron.tekst}
            </a>
            .
          </>
        ) : null}
      </p>
    </Layout>
  );
}

const DATUM = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

/**
 * Automatisch controleren (Erik 2-12-2026): hoe vaak Qbicle zelf kijkt, en per domein wanneer de volgende keer is.
 * Tijdens de aankondiging (actief=false) kies je alvast; er gebeurt dan nog niets en er staan geen domeindatums.
 */
export function DatalekPlanningKaart(props: { orgId: string; i: DatalekInstelling; actief: boolean }) {
  const { i, orgId } = props;
  const api = `/api/v1/organisaties/${orgId}/datalekken`;
  const terug = `/o/${orgId}/datalekken`;
  return (
    <section class="card stack" id="planning" aria-labelledby="planning-kop" data-datalek-planning>
      <div class="row between">
        <h2 id="planning-kop">Automatisch controleren</h2>
        <Status kind={i.automatisch.ok && i.ritme !== 'op_verzoek' ? 'ok' : 'unk'}>{RITME_NAAM[i.ritme]}</Status>
      </div>
      {!i.automatisch.ok ? (
        <div class="stack-sm">
          <p class="small">{i.automatisch.zin} Je krijgt wel één eerste controle, en daarna een controle als je erom vraagt.</p>
          {i.automatisch.upgrade ? (
            <div class="row">
              <a class="btn secondary" href={i.automatisch.upgrade.url}>
                {i.automatisch.upgrade.knop}
              </a>
            </div>
          ) : null}
        </div>
      ) : i.magWijzigen ? (
        <form class="stack-sm" data-api={`${api}/instelling`} data-next={`${terug}#planning`}>
          <fieldset class="stack-xs">
            <legend class="small">Hoe vaak kijkt Qbicle zelf?</legend>
            {(['kwartaal', 'maand', 'op_verzoek'] as DatalekRitme[]).map((r) => (
              <label class="row small">
                <input type="radio" name="ritme" value={r} checked={i.ritme === r} />
                {RITME_NAAM[r]}
                {r === 'kwartaal' ? ' (aangeraden)' : ''}
              </label>
            ))}
          </fieldset>
          <label class="row small">
            <input type="checkbox" name="bijNieuwLek" checked={i.bijNieuwLek} />
            Eerder kijken als er een nieuw lek bekend wordt (hooguit eens per week)
          </label>
          <FormError />
          <div class="row">
            <button class="btn secondary" type="submit">
              Opslaan
            </button>
          </div>
        </form>
      ) : (
        <p class="small">{i.bijNieuwLek ? 'Ook eerder als er een nieuw lek bekend wordt.' : ''} Alleen eigenaren en beheerders kunnen dit wijzigen.</p>
      )}
      {props.actief && i.domeinen.length ? (
        <ul class="list">
          {i.domeinen.map((d) => (
            <li class="list-item" data-datalek-planning-domein={d.naam}>
              <span class={`dot lvl-${d.laatst ? 'ok' : 'unk'}`} aria-hidden="true"></span>
              <div class="row between">
                <div class="stack-xs">
                  <b>{d.naam}</b>
                  <p class="small muted">
                    {d.laatst ? `Laatst gecontroleerd op ${DATUM.format(d.laatst)}` : 'Nog niet gecontroleerd'}
                    {' · '}
                    {d.wachtrij
                      ? 'in de wachtrij, schuift door naar volgende maand'
                      : d.aangevraagd
                        ? 'aangevraagd, binnenkort'
                        : !d.volgende
                          ? 'volgende alleen als je erom vraagt'
                          : d.volgende.getTime() <= Date.now() + 60_000
                            ? 'volgende: binnenkort'
                            : `volgende rond ${DATUM.format(d.volgende)}`}
                  </p>
                </div>
                {d.magAanvragen && !d.aangevraagd ? (
                  <form data-api={`${api}/aanvragen`} data-next={`${terug}#planning`}>
                    <input type="hidden" name="domein" value={d.id} />
                    <button class="btn secondary" type="submit" aria-label={`Nu controleren: ${d.naam}`}>
                      Nu controleren
                    </button>
                    <FormError />
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <p class="small muted">
        {props.actief
          ? 'We kijken nooit vaker dan eens per week per domein. Niet gecontroleerd is niet hetzelfde als geen lekken.'
          : 'Je keuze geldt zodra de controle aan staat. Tot die tijd controleren we niets.'}
      </p>
    </section>
  );
}

/** Gratis, zonder HIBP-sleutel (QBICLE_DATALEK_GRATIS): wachtwoordcheck met k-anonimiteit en de openbare lekkenlijst. */
export interface DatalekGratis {
  lekken: OpenbaarLek[];
}

export function WachtwoordcheckKaart() {
  return (
    <section class="card stack" id="wachtwoord" aria-labelledby="wachtwoord-kop" data-wachtwoordcheck-kaart>
      <h2 id="wachtwoord-kop">Is een wachtwoord ooit gelekt?</h2>
      <p class="small">
        Typ een wachtwoord dat jullie gebruiken. Je browser rekent er een code van uit en stuurt alleen de eerste 5 tekens daarvan. Het wachtwoord zelf
        verlaat je browser nooit, ook niet naar Qbicle, en we bewaren niets.
      </p>
      <form class="stack-sm" data-wachtwoordcheck="/api/v1/wachtwoordcheck/" autocomplete="off">
        <label class="stack-xs small">
          Wachtwoord
          <input type="password" name="ww" required maxlength={200} autocomplete="off" spellcheck={false} />
        </label>
        <div class="row">
          <button class="btn secondary" type="submit">
            Controleer
          </button>
        </div>
        <p class="small" data-wachtwoordcheck-uitkomst aria-live="polite"></p>
      </form>
      <p class="small muted">
        Bron:{' '}
        <a href="https://haveibeenpwned.com/Passwords" rel="noopener noreferrer">
          Pwned Passwords van Have I Been Pwned
        </a>
        .
      </p>
    </section>
  );
}

export function LekkenlijstKaart(props: { lekken: OpenbaarLek[] }) {
  if (!props.lekken.length) return null;
  return (
    <section class="card stack" id="recente-lekken" aria-labelledby="recente-lekken-kop" data-lekkenlijst>
      <h2 id="recente-lekken-kop">Recente datalekken</h2>
      <p class="small">Gebruiken jullie een van deze diensten? Wijzig daar dan het wachtwoord, en overal waar hetzelfde wachtwoord gebruikt werd.</p>
      <ul class="list">
        {props.lekken.map((l) => (
          <li class="list-item">
            <span class={`dot lvl-${l.wachtwoorden ? 'crit' : 'warn'}`} aria-hidden="true"></span>
            <div class="stack-xs">
              <p>
                <b>{l.titel}</b>
                {l.website ? <span class="small muted"> · {l.website}</span> : null}
              </p>
              <p class="small">
                {l.datum ? `Lek uit ${l.datum.slice(0, 4)}, ` : ''}bekend sinds {DATUM.format(l.toegevoegd)}: {l.gegevens.join(', ')}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <p class="small muted">
        Gevoelige sites en spamlijsten laten we weg. Bron:{' '}
        <a href="https://haveibeenpwned.com" rel="noopener noreferrer">
          Have I Been Pwned
        </a>{' '}
        (CC BY 4.0).
      </p>
    </section>
  );
}

/** Losse adressen buiten een domein met TXT-record: pas na bevestiging via een link naar dat adres zelf. */
export function LosseAdressenKaart(props: { orgId: string; l: { adressen: LosAdres[]; magBeheren: boolean; max: number } }) {
  const { l, orgId } = props;
  const api = `/api/v1/organisaties/${orgId}/datalekken/adressen`;
  const terug = `/o/${orgId}/datalekken#losse-adressen`;
  if (!l.adressen.length && !l.magBeheren) return null;
  return (
    <section class="card stack" id="losse-adressen" aria-labelledby="losse-adressen-kop" data-losse-adressen>
      <h2 id="losse-adressen-kop">Losse adressen</h2>
      <p class="small">
        Een adres buiten jullie domein, zoals een Gmail van de eigenaar? We sturen eerst een bevestigingslink naar dat adres zelf. Pas na bevestiging
        controleren we het, een jaar lang.
      </p>
      {l.adressen.length ? (
        <ul class="list">
          {l.adressen.map((a) => (
            <li class="list-item" data-los-adres={a.stand}>
              <span class={`dot lvl-${a.stand !== 'bevestigd' ? 'unk' : a.lekken.length ? (a.inlog ? 'crit' : 'warn') : a.gecontroleerd ? 'ok' : 'unk'}`} aria-hidden="true"></span>
              <div class="row between">
                <div class="stack-xs">
                  <b>{a.adres}</b>
                  {a.stand === 'wacht_op_bevestiging' ? <p class="small muted">Wacht op bevestiging via de link in de mail. Niet gecontroleerd.</p> : null}
                  {a.stand === 'verlopen' ? <p class="small muted">Bevestiging verlopen na een jaar. Voeg het adres opnieuw toe. Niet gecontroleerd.</p> : null}
                  {a.stand === 'bevestigd' && !a.gecontroleerd ? <p class="small muted">Bevestigd. De eerste controle staat ingepland.</p> : null}
                  {a.stand === 'bevestigd' && a.gecontroleerd && !a.lekken.length ? <p class="small">Niet gevonden in bekende datalekken.</p> : null}
                  {a.lekken.map((x) => (
                    <p class="small">
                      {x.titel}
                      {x.datum ? ` (${x.datum.slice(0, 4)})` : ''}: {x.gegevens.join(', ')}
                    </p>
                  ))}
                </div>
                {l.magBeheren ? (
                  <form data-api={`${api}/${a.id}`} data-method="DELETE" data-next={terug}>
                    <button class="btn secondary" type="submit" aria-label={`Verwijderen: ${a.adres}`}>
                      Verwijderen
                    </button>
                    <FormError />
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {l.magBeheren && l.adressen.length < l.max ? (
        <form class="row" data-api={api} data-next={terug}>
          <label class="stack-xs small">
            Mailadres
            <input type="email" name="adres" required maxlength={320} autocomplete="off" />
          </label>
          <button class="btn secondary" type="submit">
            Bevestigingslink sturen
          </button>
          <FormError />
        </form>
      ) : null}
    </section>
  );
}

export function DatalekAdresBevestigdPage() {
  return (
    <Layout title="Adres bevestigd" minimal>
      <section class="card narrow stack">
        <h1>Bedankt, het adres is bevestigd</h1>
        <p>We controleren dit adres nu een jaar lang op bekende datalekken. Wachtwoorden zien we nooit. Intrekken kan bij de organisatie die het aanvroeg.</p>
      </section>
    </Layout>
  );
}

type BronRegelDomein = { naam: string; bronRegel?: { waarde: string; geverifieerd: boolean } };

/** Tweede TXT-regel voor de bron (HIBP Pro wil elk klantdomein zelf geverifieerd zien). Alleen de openbare waarde. */
function BronRegel(props: { naam: string; waarde: string }) {
  return (
    <div class="stack-xs" data-bron-regel={props.naam}>
      <p class="small">
        Onze bron voor datalekken, Have I Been Pwned, wil ook zelf zien dat het domein van jullie is. Zet deze tweede TXT-regel op <b>{props.naam}</b> zelf
        (naam: @ of leeg). Zodra we hem zien, laten we de bron controleren.
      </p>
      <Copy value={props.waarde} label="TXT-waarde voor Have I Been Pwned" />
    </div>
  );
}

/** Actieve pagina: domeinen die nog op de tweede regel wachten worden niet gecontroleerd. Dat zeggen we hardop. */
function BronRegelKaart(props: { domeinen: BronRegelDomein[] }) {
  return (
    <section class="card stack" aria-labelledby="bronregel-kop" data-bron-regels>
      <div class="row between">
        <h2 id="bronregel-kop">Nog één regel nodig</h2>
        <Status kind="unk">{props.domeinen.length === 1 ? '1 domein niet gecontroleerd' : `${props.domeinen.length} domeinen niet gecontroleerd`}</Status>
      </div>
      <ul class="list">
        {props.domeinen.map((d) => (
          <li class="list-item">
            <span class="dot lvl-unk" aria-hidden="true"></span>
            {d.bronRegel ? <BronRegel naam={d.naam} waarde={d.bronRegel.waarde} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

const BEWIJS: Record<DatalekBewijs, { kind: 'ok' | 'warn' | 'unk'; label: string; zin: string }> = {
  klaar: { kind: 'ok', label: 'Klaar', zin: 'Het TXT-record staat. Laat het staan: we kijken elke dag of het er nog is.' },
  txt_nodig: { kind: 'warn', label: 'TXT-record nodig', zin: 'Bevestigd via e-mail. Voor de datalekcheck vragen we het TXT-record met jullie Qbicle-code.' },
  txt_weg: { kind: 'warn', label: 'TXT-record weg', zin: 'We zagen het TXT-record de laatste dagen niet meer. Zet het terug.' },
  onbevestigd: { kind: 'unk', label: 'Nog bevestigen', zin: 'Zet het TXT-record met jullie Qbicle-code.' },
};

/**
 * Zolang de check niet aan staat: aankondiging "binnenkort beschikbaar" (QBICLE_DATALEK_AANKONDIGING), zonder getal
 * en zonder iets te beloven wat nog niet werkt. Wel wat de klant nu al kan klaarzetten: het TXT-record per domein.
 */
export function DatalekkenUitPage(props: { user: PageUser; org: NavOrg; aankondiging?: { verwacht: string } | null; domeinen?: { id: string; naam: string; bewijs: DatalekBewijs; bronRegel?: { waarde: string; geverifieerd: boolean } }[]; planning?: DatalekInstelling | null; gratis?: DatalekGratis | null; grens?: { zin: string; upgrade?: { knop: string; url: string } } | null }) {
  const { org } = props;
  const domeinen = props.domeinen ?? [];
  const klaar = domeinen.filter((d) => d.bewijs === 'klaar' && !d.bronRegel).length;
  return (
    <Layout title="Datalekken" user={props.user} org={org} active="datalekken">
      <div class="intro" data-datalek-binnenkort>
        <span class="eyebrow">
          Datalekken{props.aankondiging ? ` · binnenkort beschikbaar in Qbicle Business, ${props.aankondiging.verwacht}` : props.grens ? '' : ' · binnenkort'}
        </span>
        <h1>Staan jullie mailadressen in een bekend datalek?</h1>
        <p class="lead">
          {props.aankondiging && props.grens
            ? `Vanaf ${props.aankondiging.verwacht} controleert Qbicle Business of zakelijke mailadressen van je domein voorkomen in bekende datalekken. Jullie domeinen zijn niet gecontroleerd. De wachtwoordcheck hieronder kun je wel gebruiken.`
            : props.aankondiging
            ? 'We gaan controleren of zakelijke mailadressen van jullie domein voorkomen in bekende datalekken. Dan weet je wie een nieuw wachtwoord en tweestapsverificatie nodig heeft. Deze controle staat nog niet aan: er is nog niets gecontroleerd.'
            : props.grens
              ? 'Qbicle Business controleert of zakelijke mailadressen van jullie domein voorkomen in bekende datalekken. Jullie domeinen zijn niet gecontroleerd.'
              : 'We gaan controleren of zakelijke mailadressen van jullie domein voorkomen in bekende datalekken. Deze controle staat nog niet aan.'}
        </p>
      </div>
      {props.grens ? <PakketgrensKaart grens={props.grens} /> : null}

      {props.aankondiging && !props.grens ? (
        <section class="card stack" aria-labelledby="klaarzetten-kop">
          <div class="row between">
            <h2 id="klaarzetten-kop">Alvast klaarzetten</h2>
            {domeinen.length ? (
              <Status kind={klaar === domeinen.length ? 'ok' : 'unk'}>
                {klaar} van {domeinen.length} klaar
              </Status>
            ) : null}
          </div>
          <p class="small">
            Welke collega's in een lek staan, laten we alleen zien als bewezen is dat het domein van jullie is. Daarvoor zet je een TXT-record met jullie
            Qbicle-code in de DNS van het domein. Een bevestiging per e-mail is hiervoor niet genoeg.
          </p>
          {domeinen.length ? (
            <ul class="list">
              {domeinen.map((d) => (
                <li class="list-item" data-datalek-bewijs={d.bewijs}>
                  <span class={`dot lvl-${d.bronRegel ? "warn" : BEWIJS[d.bewijs].kind}`} aria-hidden="true"></span>
                  <div class="stack-xs">
                    <div class="row">
                      <b>{d.naam}</b>
                      {d.bronRegel ? <Status kind="warn">Nog één regel</Status> : <Status kind={BEWIJS[d.bewijs].kind}>{BEWIJS[d.bewijs].label}</Status>}
                    </div>
                    <p class="small">
                      {BEWIJS[d.bewijs].zin}{' '}
                      {d.bewijs === 'klaar' ? null : <a href={`/o/${org.id}/assets?onderdeel=domeinen#${d.bewijs === 'onbevestigd' ? 'domein' : 'txt'}-${d.naam}`}>Zo zet je het record</a>}
                    </p>
                    {d.bronRegel ? <BronRegel naam={d.naam} waarde={d.bronRegel.waarde} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <a class="btn secondary" href={`/o/${org.id}/assets?onderdeel=domeinen`}>
              Domein toevoegen
            </a>
          )}
        </section>
      ) : null}

      {props.gratis ? <WachtwoordcheckKaart /> : null}
      {props.gratis ? <LekkenlijstKaart lekken={props.gratis.lekken} /> : null}

      {props.aankondiging && props.planning && !props.grens ? <DatalekPlanningKaart orgId={org.id} i={props.planning} actief={false} /> : null}

      {props.aankondiging ? (
        <section class="card stack">
          <h2>Wat je straks ziet</h2>
          <ul class="small">
            <li>Eén getal: hoeveel adressen in een lek staan en nog actie vragen.</li>
            <li>Per adres welk lek, wanneer, en welk soort gegevens. Nooit wachtwoorden: die krijgen we niet.</li>
            <li>Lekken van gevoelige sites en spamlijsten laten we weg.</li>
            <li>Konden we iets niet controleren, dan staat er “niet gecontroleerd”, nooit “in orde”.</li>
          </ul>
          <p class="small muted">We verwachten de controle {props.aankondiging.verwacht} aan te zetten. We laten het je weten.</p>
        </section>
      ) : null}
    </Layout>
  );
}

/** Afmelden voor de weekmail: eerst een knop, zodat linkscanners in mailprogramma's niet per ongeluk afmelden. */
export function WeekmailAfmeldPage(props: { token: string; klaar?: string | null; mislukt?: boolean }) {
  return (
    <Layout title="Weekmail afmelden" minimal>
      <section class="card narrow stack">
        {props.mislukt ? (
          <>
            <h1>Deze link werkt niet meer</h1>
            <p>Je bent al afgemeld, of de link is ouder dan 90 dagen. Je kunt de weekmail ook uitzetten bij Meldingen (het belletje).</p>
          </>
        ) : props.klaar ? (
          <>
            <h1>Je bent afgemeld</h1>
            <p>{`We sturen geen weekmail meer naar ${props.klaar}. Belangrijke meldingen, zoals een certificaat dat verloopt, krijg je nog wel. Weer aanzetten kan bij Meldingen.`}</p>
          </>
        ) : (
          <>
            <h1>Geen weekmail meer?</h1>
            <p>Dan sturen we je op maandag niet meer het ene ding om op te pakken. Belangrijke meldingen krijg je nog wel.</p>
            <form data-api="/api/v1/weekmail/afmelden" data-next={`/weekmail/afmelden/${props.token}?klaar={adres}`}>
              <FormError />
              <input type="hidden" name="token" value={props.token} />
              <button class="btn" type="submit">
                Afmelden
              </button>
            </form>
          </>
        )}
      </section>
    </Layout>
  );
}
