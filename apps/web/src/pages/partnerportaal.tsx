/** @jsxImportSource hono/jsx */
import { BASIS_PAKKET, basisPakket, type Catalog, type PartnerCommissie, type PartnerPortaal, type PortaalKlant, type UitbetalingStatus } from '@qbicle/platform';
import { raw } from 'hono/html';
import { controleTijd, datum, datumTijd, euroKort, FormError, Layout, Status, type PageUser } from '../layout.tsx';

/**
 * Partnerportaal (vlag QBICLE_PARTNERPORTAAL): alle klanten van een IT-partner op één scherm.
 * Per klant één getal, één zin en één knop. "Niet gecontroleerd" is nooit "in orde".
 * Nu nog Qbicle-branded; white-label is een latere keuze (docs/partnerportaal.md).
 */

type Partner = { id: string; naam: string };

const STAND: Record<PortaalKlant['stand'], { kind: 'crit' | 'warn' | 'ok' | 'unk'; tekst: string }> = {
  urgent: { kind: 'crit', tekst: 'Urgent' },
  aandacht: { kind: 'warn', tekst: 'Aandacht' },
  rustig: { kind: 'ok', tekst: 'Rustig' },
  niet_gecontroleerd: { kind: 'unk', tekst: 'Niet gecontroleerd' },
  geen_toegang: { kind: 'unk', tekst: 'Alleen meekijken' },
};

const ACTIE: Record<string, string> = {
  'partner.klant_aangemaakt': 'Klant toegevoegd',
  'partner.toegang_verleend': 'Klant gaf toegang',
  'partner.toegang_ingetrokken': 'Toegang gestopt',
  'abonnement.gewijzigd': 'Abonnement gewijzigd',
  'abonnement.opgezegd': 'Abonnement opgezegd',
  'uitnodiging.verstuurd': 'Collega uitgenodigd',
  'uitnodiging.geaccepteerd': 'Uitnodiging geaccepteerd',
  'lid.rol_gewijzigd': 'Rol gewijzigd',
  'lid.verwijderd': 'Collega verwijderd',
  'org.aangemaakt': 'Partneraccount aangemaakt',
};

function abonnementTekst(k: PortaalKlant): string {
  if (k.gratisBasis) return 'Basis, gratis';
  if (!k.abonnementZichtbaar) return 'Abonnement niet zichtbaar';
  if (!k.pakket || !k.abonnementStatus || k.abonnementStatus === 'beeindigd') return 'Geen abonnement';
  const naam = k.pakket.naam.replace(/^Qbicle /, '');
  if (k.abonnementStatus === 'proef') return `${naam}, proef${k.proefTot ? ` tot ${datum(k.proefTot)}` : ''}`;
  if (k.abonnementStatus === 'opgezegd') return `${naam}, opgezegd`;
  if (k.abonnementStatus === 'achterstallig') return `${naam}, betaling nodig`;
  return naam;
}

function PartnerKop(props: { partner: Partner; titel: string; terug?: boolean }) {
  return (
    <div class="intro">
      {props.terug ? <a href={`/p/${props.partner.id}`}>← Terug naar je klanten</a> : <p class="eyebrow">Partnerportaal · {props.partner.naam}</p>}
      <h1>{props.titel}</h1>
    </div>
  );
}

/** Standaard voor een nieuwe klant: het eerste pakket met alles erin (MKB), niet het instappakket. */
function standaardPakket(c: { plans: { id: string; nietInbegrepen: unknown[] }[] }): string | undefined {
  return (c.plans.find((x) => x.nietInbegrepen.length === 0) ?? c.plans[0])?.id;
}

export function PartnerPortaalPage(props: { user: PageUser; pp: PartnerPortaal; now?: Date; commissie?: { openstaandCenten: number; drempelCenten: number; procent: number } | undefined }) {
  const { pp } = props;
  const t = pp.totalen;
  const base = `/p/${pp.partner.id}`;
  return (
    <Layout title="Partnerportaal" user={props.user} partner={{ id: pp.partner.id, name: pp.partner.naam }} active="partner">
      <div class="intro row between">
        <div>
          <p class="eyebrow">Partnerportaal · {pp.partner.naam}</p>
          <h1>Je klanten</h1>
          <p class="lead">
            {t.urgent > 0
              ? `${t.urgent} ${t.urgent === 1 ? 'klant vraagt' : 'klanten vragen'} nu om actie. De zwaarste staat bovenaan.`
              : t.nietGecontroleerd > 0
                ? 'Geen klant is urgent, maar niet elke klant is deze week gecontroleerd.'
                : t.klanten > 0
                  ? 'Geen klant is urgent. De zwaarste staat bovenaan.'
                  : 'Voeg je eerste klant toe. Daarna zie je hier al je klanten op één scherm.'}
          </p>
        </div>
        {pp.magKlantenToevoegen ? (
          <a class="btn" href={`${base}/klant-toevoegen`}>
            Klant toevoegen
          </a>
        ) : null}
      </div>

      <div class="kpis pp-kpis">
        <div class={`kpi kpi-main${t.urgent > 0 ? ' lvl-crit' : ''}`}>
          <span class="kpi-label">Urgent</span>
          <span class="kpi-value">{t.urgent}</span>
          <span class="small muted">
            {t.urgent === 1 ? 'klant' : 'klanten'} · {t.openActies} open {t.openActies === 1 ? 'actie' : 'acties'} in totaal
          </span>
        </div>
        <div class={`kpi kpi-main${t.nietGecontroleerd > 0 ? ' lvl-warn' : ''}`}>
          <span class="kpi-label">Niet gecontroleerd</span>
          <span class="kpi-value">{t.nietGecontroleerd}</span>
          <span class="small muted">{t.nietGecontroleerd === 1 ? 'klant' : 'klanten'} deze week</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Klanten</span>
          <span class="kpi-value">{t.klanten}</span>
          <span class="small muted">
            {t.metAbonnement} met abonnement · {props.pp.gratisBasis.gebruikt} gratis
          </span>
        </div>
      </div>

      {pp.klanten.length === 0 ? (
        <section class="card empty-state">
          <h2>Nog geen klanten</h2>
          <p>
            Voeg een klant toe, of laat een bestaande Qbicle-klant je toegang geven met je partner-ID: <code class="mono-wrap">{pp.partner.id}</code>
          </p>
        </section>
      ) : (
        <ol class="pp-lijst" aria-label="Je klanten, zwaarste eerst">
          {pp.klanten.map((k) => {
            const st = STAND[k.stand];
            const getal = k.stand === 'niet_gecontroleerd' || k.stand === 'geen_toegang' ? null : k.urgentie;
            return (
              <li class={`pp-klant lvl-${st.kind}`} data-klant={k.id}>
                <div class={`pp-getal pp-${st.kind}`} aria-label={getal === null ? st.tekst : `Urgentie ${getal} van 100`}>
                  {getal === null ? <span class="pp-vraag">?</span> : getal}
                </div>
                <div class="pp-tekst">
                  <h2 class="break">{k.naam}</h2>
                  <p class="pp-zin">{k.dezeWeek}</p>
                  <p class="small muted pp-meta">
                    <Status kind={st.kind}>{st.tekst}</Status>
                    <span>{k.laatsteControle ? `Gecontroleerd ${controleTijd(k.laatsteControle, props.now)}` : 'Nog geen controle'}</span>
                    <span>
                      {k.abonnementBeheren ? <a href={`/o/${k.id}/abonnement`}>{abonnementTekst(k)}</a> : abonnementTekst(k)}
                    </span>
                  </p>
                </div>
                <a class="btn secondary pp-knop" href={`/o/${k.id}/overzicht`}>
                  Openen
                </a>
              </li>
            );
          })}
        </ol>
      )}
      {pp.meerDanScherm ? <p class="small muted">Je ziet de eerste {pp.klanten.length} klanten. Zoeken en bladeren komen in een volgende versie.</p> : null}

      <div class="grid pp-onder">
        {props.commissie ? (
          <section class="card">
            <h2>Je commissie</h2>
            <p class="groot-getal">
              {euroKort(props.commissie.openstaandCenten)}
              <span class="kpi-unit"> openstaand</span>
            </p>
            <p class="small">
              {props.commissie.procent}% van wat je klanten betalen, excl. btw.{' '}
              {props.commissie.openstaandCenten >= props.commissie.drempelCenten
                ? 'Je kunt een factuur indienen.'
                : `Uitbetalen kan vanaf ${euroKort(props.commissie.drempelCenten)}; nog ${euroKort(props.commissie.drempelCenten - props.commissie.openstaandCenten)} te gaan.`}
            </p>
            <a class="btn secondary" href={`${base}/commissie`}>
              Commissie bekijken
            </a>
          </section>
        ) : (
          <section class="card">
            <h2>Abonnementen</h2>
            <p class="small">{t.metAbonnement} van je klanten hebben een abonnement. De klant betaalt zelf aan Qbicle.</p>
          </section>
        )}
        <section class="card">
          <h2>Laatst gedaan</h2>
          {pp.logboek.length === 0 ? (
            <p class="small muted">Nog niets.</p>
          ) : (
            <ul class="kort-lijst pp-log">
              {pp.logboek.map((l) => (
                <li>
                  <b>{ACTIE[l.actie] ?? l.actie}</b>
                  {l.klant ? <span> · {l.klant}</span> : null}
                  <span class="small muted">
                    {' '}
                    · {datumTijd(l.at)}
                    {l.door ? ` · ${l.door}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p class="small muted">
        Je partner-ID voor bestaande klanten: <code class="mono-wrap">{pp.partner.id}</code>. Een klant kan je toegang altijd zelf stoppen.
      </p>
    </Layout>
  );
}

export function KlantToevoegenPage(props: { user: PageUser; partner: Partner; catalog: Catalog; gratisBasis: { gebruikt: number; max: number } }) {
  const base = `/p/${props.partner.id}`;
  const basis = basisPakket(props.catalog);
  const gb = props.gratisBasis;
  const basisVol = gb.gebruikt >= gb.max;
  return (
    <Layout title="Klant toevoegen" user={props.user} partner={{ id: props.partner.id, name: props.partner.naam }} active="partner">
      <PartnerKop partner={props.partner} titel="Klant toevoegen" terug />
      <section class="card narrow-wide">
        <form class="stack" data-api={`/api/v1/partners/${props.partner.id}/klanten`} data-next={base}>
          <FormError />
          <label class="veldlabel">
            Bedrijfsnaam
            <input name="naam" required maxlength={120} autocomplete="organization" />
          </label>
          <fieldset class="stack-sm">
            <legend class="veldlabel">Pakket</legend>
            {props.catalog.plans.map((pl) => (
              <label class="radio">
                <input type="radio" name="pakket" value={pl.id} checked={pl.id === standaardPakket(props.catalog)} />
                <span>
                  <b>{pl.naam}</b> · {euroKort(pl.maandprijsCenten.jaar)} p/m bij jaarbetaling <span class="muted">({pl.voorWie})</span>
                </span>
              </label>
            ))}
            {gb.max > 0 ? (
              <label class="radio">
                <input type="radio" name="pakket" value={BASIS_PAKKET} disabled={basisVol} />
                <span>
                  <b>{basis.naam}</b> · gratis{' '}
                  <span class="muted">
                    ({basisVol ? `je hebt er al ${gb.gebruikt}, hooguit ${gb.max} tegelijk` : `${gb.gebruikt} van ${gb.max} gebruikt`})
                  </span>
                </span>
              </label>
            ) : null}
          </fieldset>
          <input type="hidden" name="interval" value="jaar" />
          <label class="veldlabel">
            E-mailadres van de eigenaar <span class="muted">(mag later)</span>
            <input name="eigenaarEmail" type="email" maxlength={254} autocomplete="off" />
          </label>
          <p class="small muted">
            Met een pakket start de klant met {props.catalog.proefDagen} dagen proef. {gb.max > 0 ? `${basis.naam} is gratis, zonder proef en zonder betaling. ` : ''}Jij wordt beheerder en mag het abonnement beheren. De eigenaar krijgt een uitnodiging en kan je toegang
            altijd stoppen.
          </p>
          <div class="row">
            <button class="btn" type="submit" data-bezig="Bezig…">
              Klant toevoegen
            </button>
            <a class="btn secondary" href={base}>
              Annuleren
            </a>
          </div>
        </form>
      </section>
    </Layout>
  );
}

export function PartnerMfaPage(props: {
  user: PageUser;
  partner: Partner;
  ingesteld: boolean;
  instellen: { sleutel: string; qrSvg: string } | null;
  terug: string;
}) {
  const p = props.partner;
  return (
    <Layout title="Tweestapsverificatie" user={props.user} partner={{ id: p.id, name: p.naam }} active="partner">
      <div class="intro">
        <p class="eyebrow">Partnerportaal · {p.naam}</p>
        <h1>{props.ingesteld ? 'Bevestig dat jij het bent' : 'Zet tweestapsverificatie aan'}</h1>
        <p class="lead">Als IT-partner kun je bij veel klanten tegelijk. Daarom vraagt Qbicle een code uit je authenticator-app.</p>
      </div>
      <section class="card narrow-wide">
        {props.ingesteld ? null : props.instellen ? (
          <ol class="steps">
            <li>
              <span>
                <b>Scan de QR-code</b> met een authenticator-app, zoals Microsoft Authenticator, Google Authenticator, 1Password of Bitwarden.
              </span>
            </li>
            <li>
              <span>
                {/* SVG komt uit de qrcode-bibliotheek, met alleen ons eigen otpauth-adres erin. */}
                <span class="qr pp-qr">{raw(props.instellen.qrSvg) /* nosemgrep: qbicle-geen-raw-html */}</span>
                <span class="small">
                  Lukt scannen niet? Vul deze sleutel in: <code class="mono-wrap">{props.instellen.sleutel.replace(/(.{4})/g, '$1 ').trim()}</code>
                </span>
              </span>
            </li>
            <li>
              <span>
                <b>Vul de code van 6 cijfers in</b> die de app laat zien.
              </span>
            </li>
          </ol>
        ) : (
          <form class="stack" data-api="/api/v1/mfa/instellen">
            <FormError />
            <p>Je hebt een authenticator-app op je telefoon nodig. Het instellen duurt een minuut.</p>
            <button class="btn" type="submit">
              Instellen
            </button>
          </form>
        )}
        {props.ingesteld || props.instellen ? (
          <form class="stack" data-api="/api/v1/mfa/code" data-next={props.terug}>
            <FormError />
            <label class="veldlabel">
              Code uit je app
              <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength={7} required />
            </label>
            <button class="btn" type="submit">
              Bevestigen
            </button>
          </form>
        ) : null}
        <p class="small muted">Telefoon kwijt? Neem contact op met Qbicle via Help. We zetten tweestapsverificatie dan opnieuw voor je klaar na een controle.</p>
      </section>
    </Layout>
  );
}

const UIT_STATUS: Record<UitbetalingStatus, { kind: 'ok' | 'warn' | 'crit' | 'info' | 'unk'; tekst: string }> = {
  ingediend: { kind: 'info', tekst: 'Ingediend' },
  goedgekeurd: { kind: 'warn', tekst: 'Goedgekeurd, wordt betaald' },
  afgewezen: { kind: 'crit', tekst: 'Afgewezen' },
  betaald: { kind: 'ok', tekst: 'Betaald' },
};

const maandNaam = (periode: string) =>
  new Date(`${periode}T12:00:00Z`).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

/**
 * Commissie van de partner (Erik 1-12-2026): 20% van wat klanten betalen, uitbetalen vanaf de drempel uit config (nu €150)
 * via een factuur die de eigenaar van de partner hier uploadt. Qbicle keurt goed en betaalt via de bank.
 */
export function CommissiePage(props: { user: PageUser; c: PartnerCommissie }) {
  const { c } = props;
  const base = `/p/${c.partner.id}`;
  const nogTeGaan = Math.max(0, c.drempelCenten - c.openstaandCenten);
  return (
    <Layout title="Commissie" user={props.user} partner={{ id: c.partner.id, name: c.partner.naam }} active="partner">
      <PartnerKop partner={c.partner} titel="Je commissie" terug />
      <p class="lead">
        Je krijgt {c.procent}% van wat je klanten aan Qbicle betalen, excl. btw. Uitbetalen kan vanaf {euroKort(c.drempelCenten)} openstaand.
      </p>
      {c.bevatTest ? <p class="melding">Dit zijn testbetalingen. In de echte omgeving tellen alleen echte betalingen mee.</p> : null}

      <div class="kpis pp-kpis">
        <div class={`kpi kpi-main${nogTeGaan === 0 && c.openstaandCenten > 0 ? '' : ' lvl-warn'}`}>
          <span class="kpi-label">Openstaand</span>
          <span class="kpi-value">{euroKort(c.openstaandCenten)}</span>
          <span class="small muted">{nogTeGaan > 0 ? `nog ${euroKort(nogTeGaan)} tot uitbetalen` : 'klaar om te factureren'}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Onderweg</span>
          <span class="kpi-value">{euroKort(c.onderwegCenten)}</span>
          <span class="small muted">ingediend of goedgekeurd</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">Uitbetaald</span>
          <span class="kpi-value">{euroKort(c.uitbetaaldCenten)}</span>
          <span class="small muted">totaal</span>
        </div>
      </div>

      <section class="card narrow-wide">
        <h2>Factuur indienen</h2>
        {c.magIndienen ? (
          <form class="stack" data-api={`/api/v1/partners/${c.partner.id}/commissie/facturen`} data-next={`${base}/commissie`}>
            <FormError />
            <p>
              Maak een factuur aan Nexpitch BV (handelsnaam Qbicle) voor <b>{euroKort(c.openstaandCenten)}</b> excl. btw, met als omschrijving "Partnercommissie Qbicle". Upload
              hem hier als pdf.
            </p>
            <label class="veldlabel">
              Je factuurnummer
              <input name="factuurnummer" required maxlength={60} autocomplete="off" />
            </label>
            <label class="veldlabel">
              Factuur (pdf, tot 5 MB)
              <input name="bestand" type="file" accept="application/pdf,.pdf" required data-base64 />
            </label>
            <button class="btn" type="submit" data-bezig="Uploaden…">
              Factuur indienen
            </button>
          </form>
        ) : !c.isEigenaar ? (
          <p class="small">De eigenaar van je partneraccount dient de factuur in.</p>
        ) : (
          <p class="small">
            {c.openstaandCenten > 0
              ? `Je kunt een factuur indienen zodra er ${euroKort(c.drempelCenten)} openstaat. Nu: ${euroKort(c.openstaandCenten)}.`
              : 'Er staat nog geen commissie open. Die ontstaat zodra een klant van je betaalt.'}
          </p>
        )}
      </section>

      {c.uitbetalingen.length ? (
        <section class="card">
          <h2>Je facturen</h2>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Ingediend</th>
                  <th>Factuurnummer</th>
                  <th class="num">Bedrag excl. btw</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {c.uitbetalingen.map((u) => (
                  <tr>
                    <td class="nowrap">{datum(u.ingediendOp)}</td>
                    <td>
                      <a href={`${base}/commissie/facturen/${u.id}.pdf`}>{u.factuurnummer}</a>
                      {u.test ? <span class="small muted"> (test)</span> : null}
                    </td>
                    <td class="num">{euroKort(u.bedragCenten)}</td>
                    <td>
                      <Status kind={UIT_STATUS[u.status].kind}>{UIT_STATUS[u.status].tekst}</Status>
                      {u.betaaldOp ? <span class="small muted"> op {datum(u.betaaldOp)}</span> : null}
                      {u.notitie ? <p class="small muted">{u.notitie}</p> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section class="card">
        <h2>Per maand en per klant</h2>
        {c.maanden.length === 0 ? (
          <p class="small muted">Nog geen commissie. Die ontstaat per betaalde factuur van een klant van je.</p>
        ) : (
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Maand</th>
                  <th>Klant</th>
                  <th class="num">Klant betaalde</th>
                  <th class="num">Jouw commissie</th>
                </tr>
              </thead>
              <tbody>
                {c.maanden.flatMap((m) => [
                  ...m.klanten.map((k, i) => (
                    <tr>
                      <td class="nowrap">{i === 0 ? maandNaam(m.periode) : ''}</td>
                      <td>
                        {k.naam}
                        {k.facturen > 1 ? <span class="small muted"> ({k.facturen} facturen)</span> : null}
                      </td>
                      <td class="num">{euroKort(k.basisCenten)}</td>
                      <td class="num">{euroKort(k.bedragCenten)}</td>
                    </tr>
                  )),
                  <tr class="pp-maandtotaal">
                    <td></td>
                    <td>
                      <b>Totaal {maandNaam(m.periode)}</b>
                    </td>
                    <td></td>
                    <td class="num">
                      <b>{euroKort(m.totaalCenten)}</b>
                    </td>
                  </tr>,
                ])}
              </tbody>
            </table>
          </div>
        )}
        <p class="small muted">Commissie telt per betaalde klantfactuur, in de maand van die factuur. Een jaarbetaling telt dus in één keer mee.</p>
      </section>
    </Layout>
  );
}
