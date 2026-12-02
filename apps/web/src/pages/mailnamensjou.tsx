/** @jsxImportSource hono/jsx */
import type { AfzenderRegel, DomeinDmarc, MailNamensJou } from '@qbicle/platform';
import { datum, FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Mail namens jou (DMARC): wie verstuurt mail die van jullie lijkt te komen, en in drie stappen
 * naar "weigeren". Eén getal (onbekende afzenders deze week), één zin, één knop.
 * Niet gecontroleerd is nooit in orde; de technische gegevens staan achter "Technisch".
 */

const STATUS: Record<AfzenderRegel['status'], { kind: 'ok' | 'warn' | 'crit' | 'unk' | 'info'; tekst: string }> = {
  in_orde: { kind: 'ok', tekst: 'Klopt' },
  instellen: { kind: 'warn', tekst: 'Nog instellen' },
  vraag: { kind: 'warn', tekst: 'Is dit van jullie?' },
  nep: { kind: 'info', tekst: 'Niet van jullie' },
};

const procent = (a: AfzenderRegel) => (a.aantal ? Math.round((a.geslaagd / a.aantal) * 100) : 0);
const berichten = (n: number) => (n === 1 ? '1 bericht' : `${n.toLocaleString('nl-NL')} berichten`);

function Oordeel(props: { org: NavOrg; d: DomeinDmarc; a: AfzenderRegel; oordeel: 'van_ons' | 'niet_van_ons' | 'terug'; tekst: string; secundair?: boolean }) {
  const base = `/o/${props.org.id}`;
  return (
    <form data-api={`/api/v1/organisaties/${props.org.id}/mail-namens-jou/afzender`} data-next={`${base}/mail-namens-jou#${props.d.domein}`}>
      <input type="hidden" name="domainId" value={props.d.domainId} />
      <input type="hidden" name="sleutel" value={props.a.sleutel} />
      <input type="hidden" name="oordeel" value={props.oordeel} />
      <button class={`btn ${props.secundair ? 'secondary' : ''} klein`} type="submit" aria-label={`${props.tekst}: ${props.a.naam}`}>
        {props.tekst}
      </button>
      <FormError />
    </form>
  );
}

function Afzender(props: { org: NavOrg; d: DomeinDmarc; a: AfzenderRegel; magBeoordelen: boolean }) {
  const { a } = props;
  const s = STATUS[a.status];
  const wat = a.soort === 'onbekend' ? 'Onbekende afzender' : `Voor ${a.soortLabel}`;
  return (
    <li class="list-item dmarc-afzender" data-afzender={a.sleutel}>
      <span class={`dot lvl-${s.kind === 'info' ? 'unk' : s.kind}`} aria-hidden="true"></span>
      <div class="stack-xs">
        <p>
          <b>{a.naam}</b> <span class="small muted">{wat}</span>
        </p>
        <p class="small">
          {berichten(a.aantal)} in de afgelopen twee weken, {procent(a)}% kwam goed door de controle.
          {a.geweigerd ? ` ${berichten(a.geweigerd)} geweigerd door de ontvanger.` : ''}
          {a.inSpam ? ` ${berichten(a.inSpam)} in de spam.` : ''}
        </p>
        {a.status === 'vraag' ? (
          <p class="small">
            {a.soort === 'onbekend'
              ? 'Komt dit van een dienst die jullie gebruiken? Zo niet, dan doet iemand zich voor als jullie.'
              : `Gebruiken jullie ${a.naam}? Dan moet het nog goed ingesteld worden, anders komt die mail straks niet meer aan.`}
          </p>
        ) : null}
        {a.status === 'instellen' ? (
          <p class="small">
            <strong>Wat te doen:</strong> {a.instellen ?? 'Vraag wie deze mail verstuurt om DKIM-ondertekening voor jullie domein aan te zetten.'}
          </p>
        ) : null}
        {a.status === 'nep' ? <p class="small muted">Deze mail wordt geweigerd zodra stap 3 staat.</p> : null}
        {a.status === 'vraag' && props.magBeoordelen ? (
          <div class="row">
            <Oordeel org={props.org} d={props.d} a={a} oordeel="van_ons" tekst="Ja, van ons" />
            <Oordeel org={props.org} d={props.d} a={a} oordeel="niet_van_ons" tekst="Nee, niet van ons" secundair />
          </div>
        ) : null}
        {(a.status === 'nep' || (a.status === 'instellen' && a.oordeel === 'van_ons')) && props.magBeoordelen ? (
          <details class="small">
            <summary>Antwoord wijzigen</summary>
            <Oordeel org={props.org} d={props.d} a={a} oordeel="terug" tekst="Vraag het opnieuw" secundair />
          </details>
        ) : null}
        <details class="small">
          <summary>Technisch</summary>
          <p class="mono small">
            {a.ips.join(', ')}
            {a.ips.length >= 5 ? ' …' : ''} · sleutel {a.sleutel}
          </p>
        </details>
      </div>
      <Status kind={s.kind}>{s.tekst}</Status>
    </li>
  );
}

function Stappen(props: { stap: number | null }) {
  const nu = props.stap ?? 0;
  return (
    <ol class="dmarc-stappen" aria-label={`Stap ${Math.min(nu + 1, 3)} van 3`}>
      {['Rapporten aan', 'Verdacht naar spam', 'Nepmail weigeren'].map((t, i) => (
        <li class={i < nu ? 'klaar' : i === nu ? 'nu' : ''}>{t}</li>
      ))}
    </ol>
  );
}

/**
 * Handtekening (DKIM). Qbicle zoekt de naam eerst zelf (bekende mailpartijen en de DMARC-rapporten).
 * Alleen als dat niets oplevert, vragen we de klant om één naam: geen losse tool.
 */
function DkimNaam(props: { org: NavOrg; d: DomeinDmarc; magInvullen: boolean }) {
  const { d } = props;
  const opgegeven = d.dkim.namen.filter((n) => n.bron === 'opgegeven');
  return (
    <div class="stack-xs dkim-naam" id={`dkim-${d.domein}`}>
      <h3>Handtekening onder je mail (DKIM)</h3>
      <p class="small">
        {opgegeven.length
          ? `Ook onder ${opgegeven.map((n) => `"${n.selector}"`).join(', ')} vonden we geen sleutel. Controleer de spelling, of vraag je mailpartij welke naam ze gebruiken.`
          : d.rapporten
            ? 'We vonden de handtekening niet onder de namen van bekende mailpartijen, en ook niet in de rapporten. Dat betekent niet dat hij ontbreekt: hij heeft dan een eigen naam.'
            : 'We vonden de handtekening niet onder de namen van bekende mailpartijen. Zodra er rapporten binnenkomen, zoeken we daar de naam op. Weet je hem nu al? Vul hem in.'}
      </p>
      {props.magInvullen ? (
        <form class="row dkim-form" data-api={`/api/v1/organisaties/${props.org.id}/domeinen/${d.domainId}/dkim-selector`} data-next={`/o/${props.org.id}/mail-namens-jou#dkim-${d.domein}`}>
          <label class="grow">
            Naam van de handtekening (selector)
            <input type="text" name="selector" required maxlength={200} placeholder="bijvoorbeeld s1 of google" autocapitalize="none" spellcheck={false} />
          </label>
          <button class="btn" type="submit" data-bezig="We controleren het…">
            Controleer deze naam
          </button>
          <FormError />
        </form>
      ) : null}
      <details class="small">
        <summary>Waar vind ik die naam?</summary>
        <p class="small">
          Open een mail die jullie zelf verstuurd hebben en bekijk de kopregels (in Outlook: Bestand, Eigenschappen; in Gmail: Origineel weergeven). Zoek naar "DKIM-Signature". De naam staat achter <code>s=</code>. Je IT-partner of mailpartij weet hem ook.
        </p>
      </details>
    </div>
  );
}

function Domein(props: { org: NavOrg; d: DomeinDmarc; magBeoordelen: boolean }) {
  const { d } = props;
  const { plan } = d;
  const v = plan.volgende;
  const toonStap = v && plan.klaar;
  const open = d.afzenders.filter((a) => a.status !== 'in_orde');
  const rest = d.afzenders.filter((a) => a.status === 'in_orde');
  return (
    <section class="card stack" id={d.domein} aria-labelledby={`kop-${d.domein}`}>
      <div class="row between">
        <h2 id={`kop-${d.domein}`}>{d.domein}</h2>
        <Status kind={plan.stand}>{plan.label}</Status>
      </div>
      {plan.stap !== null ? <Stappen stap={plan.stap} /> : null}
      <p>{plan.zin}</p>
      {plan.wachtOp.length && plan.stap !== null ? (
        <ul class="small">
          {plan.wachtOp.map((w) => (
            <li>{w}</li>
          ))}
        </ul>
      ) : null}
      {toonStap ? (
        <div class="stack-xs dmarc-volgende" id={`stap-${d.domein}`}>
          <h3>
            Stap {v.naar} van 3: {v.titel}
          </h3>
          <p class="small">{v.uitleg}</p>
          <p class="small">
            Zet in de DNS van {d.domein} een TXT-record op <code>{v.naam}</code> met deze waarde. Staat er al een DMARC-record, vervang dat dan.
          </p>
          <pre class="mono small dmarc-record">{v.record}</pre>
          <div class="row">
            <button type="button" class="btn" data-kopieer={v.record}>
              Kopieer de waarde
            </button>
            <button type="button" class="btn secondary" data-kopieer={v.kopieertekst}>
              Kopieer bericht voor je IT-partner
            </button>
          </div>
        </div>
      ) : null}

      {d.bevestigd && d.dkim?.stand === 'onbekend' ? <DkimNaam org={props.org} d={d} magInvullen={props.magBeoordelen} /> : null}

      {open.length ? (
        <>
          <h3 id={`afzenders-${d.domein}`}>Wie verstuurde mail namens {d.domein}?</h3>
          <ul class="list">
            {open.map((a) => (
              <Afzender org={props.org} d={d} a={a} magBeoordelen={props.magBeoordelen} />
            ))}
          </ul>
        </>
      ) : null}
      {rest.length ? (
        <details class="more">
          <summary>Klopt ({rest.length})</summary>
          <ul class="list">
            {rest.map((a) => (
              <Afzender org={props.org} d={d} a={a} magBeoordelen={props.magBeoordelen} />
            ))}
          </ul>
        </details>
      ) : null}
      <details class="small">
        <summary>Technisch</summary>
        <p class="small">
          {d.rapporten} rapporten{d.rapporteurs.length ? ` van ${d.rapporteurs.join(', ')}` : ''}
          {d.laatsteRapport ? `, laatste over de periode tot ${datum(d.laatsteRapport)}` : ''}. Beleid nu: {plan.beleid ? <code>p={plan.beleid}</code> : 'geen'}.
        </p>
        {d.dkim?.namen.length ? (
          <p class="small">
            DKIM-namen die we extra controleren:{' '}
            {d.dkim.namen.map((n, i) => (
              <>
                {i ? ', ' : ''}
                <code>{n.selector}</code> ({n.bron === 'opgegeven' ? 'door jullie opgegeven' : 'uit de rapporten'})
              </>
            ))}
            .
          </p>
        ) : null}
      </details>
    </section>
  );
}

export function MailNamensJouPage(props: { user: PageUser; org: NavOrg; o: MailNamensJou; magBeoordelen: boolean }) {
  const { o, org } = props;
  const bevestigd = o.domeinen.filter((d) => d.bevestigd);
  const onbevestigd = o.domeinen.filter((d) => !d.bevestigd);
  const eerste = bevestigd.find((d) => d.plan.stap !== 3) ?? bevestigd[0];
  const vragen = bevestigd.some((d) => d.afzenders.some((a) => a.status === 'vraag'));

  let stand: { kind: 'ok' | 'warn' | 'crit' | 'unk'; getal: string; eenheid: string; label: string; zin: string; knop?: { tekst: string; href: string } };
  if (!o.adres) {
    stand = { kind: 'unk', getal: '–', eenheid: 'niet gecontroleerd', label: 'Nog niet beschikbaar', zin: 'Het ontvangen van rapporten staat nog niet aan. Niet gecontroleerd is niet hetzelfde als in orde.' };
  } else if (!eerste) {
    stand = { kind: 'unk', getal: '–', eenheid: 'niet gecontroleerd', label: 'Niet gecontroleerd', zin: 'We kijken alleen naar domeinen die bewezen van jullie zijn.', knop: { tekst: 'Domein bevestigen', href: `/o/${org.id}/assets?onderdeel=domeinen` } };
  } else if (eerste.plan.stap === null || eerste.plan.stap === 0 || (eerste.plan.stap === 1 && !eerste.rapporten)) {
    stand = { kind: eerste.plan.stand === 'crit' ? 'crit' : 'unk', getal: '–', eenheid: 'nog geen rapporten', label: eerste.plan.label, zin: eerste.plan.zin, ...(eerste.plan.volgende ? { knop: { tekst: 'Rapporten aanzetten', href: `#stap-${eerste.domein}` } } : {}) };
  } else {
    const n = o.onbekendDezeWeek;
    stand = {
      kind: eerste.plan.stap === 3 && !vragen ? 'ok' : 'warn',
      getal: String(n),
      eenheid: n === 1 ? 'onbekende afzender deze week' : 'onbekende afzenders deze week',
      label: eerste.plan.label,
      zin: n ? `Deze week ${n === 1 ? 'verstuurde één onbekende afzender' : `verstuurden ${n} onbekende afzenders`} mail namens ${eerste.domein}.` : eerste.plan.zin,
      ...(vragen
        ? { knop: { tekst: 'Bekijk de afzenders', href: `#afzenders-${eerste.domein}` } }
        : eerste.plan.klaar && eerste.plan.volgende
          ? { knop: { tekst: 'Volgende stap naar volledige bescherming', href: `#stap-${eerste.domein}` } }
          : {}),
    };
  }

  return (
    <Layout title="Mail namens jou" user={props.user} org={org} active="mail-namens-jou">
      <section class="stack">
        <h1>Mail namens jou</h1>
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
            <a class="btn" href={stand.knop.href}>
              {stand.knop.tekst}
            </a>
          ) : null}
        </div>
        {o.laatstOntvangen ? <p class="small muted">Laatste rapport ontvangen op {datum(o.laatstOntvangen)}.</p> : null}
      </section>

      {o.adres
        ? bevestigd.map((d) => <Domein org={org} d={d} magBeoordelen={props.magBeoordelen} />)
        : null}

      {onbevestigd.length ? (
        <section class="card stack">
          <h2>Nog niet bevestigd</h2>
          <p class="small">
            {onbevestigd.map((d) => d.domein).join(', ')}: bevestig eerst dat {onbevestigd.length === 1 ? 'dit domein' : 'deze domeinen'} van jullie {onbevestigd.length === 1 ? 'is' : 'zijn'}, dan
            helpen we ook daar.
          </p>
          <a class="btn secondary" href={`/o/${org.id}/assets?onderdeel=domeinen`}>
            Domein bevestigen
          </a>
        </section>
      ) : null}

      <p class="small muted">
        Mailservers zoals die van Google en Microsoft sturen elke dag een samenvatting: welke server mailde namens jullie, hoeveel berichten, en of die door de
        controle kwamen. Alleen die samenvattingen lezen we. Nooit de inhoud van mail en geen rapporten met kopieën van berichten.
        {o.adres ? (
          <>
            {' '}
            Rapporten gaan naar <span class="mono">{o.adres}</span>.
          </>
        ) : null}
      </p>
    </Layout>
  );
}

export function MailNamensJouUitPage(props: { user: PageUser; org: NavOrg }) {
  return (
    <Layout title="Mail namens jou" user={props.user} org={props.org} active="mail-namens-jou">
      <section class="card narrow stack">
        <h1>Mail namens jou: binnenkort</h1>
        <p>We gaan laten zien wie er mail verstuurt die van jullie lijkt te komen, en helpen in drie stappen naar volledige bescherming. Dit staat nog niet aan.</p>
      </section>
    </Layout>
  );
}
