/** @jsxImportSource hono/jsx */
import type { Catalog, PartnerPortaal, PortaalKlant } from '@qbicle/platform';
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

export function PartnerPortaalPage(props: { user: PageUser; pp: PartnerPortaal; now?: Date }) {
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
          <span class="small muted">{t.metAbonnement} met abonnement</span>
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
        <section class="card">
          <h2>Abonnementen</h2>
          <p class="groot-getal">
            {euroKort(t.maandprijsCenten)}
            <span class="kpi-unit"> per maand</span>
          </p>
          <p class="small">
            Lijstprijs van {t.metAbonnement} {t.metAbonnement === 1 ? 'abonnement' : 'abonnementen'}, excl. btw. <b>Voorbeeldbedrag:</b> partnerprijzen en wie factureert, kiezen we nog.
          </p>
          <p class="small muted">Pakket wijzigen of opzeggen doe je per klant via de link bij het pakket. Betalen doet de klant zelf.</p>
        </section>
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

export function KlantToevoegenPage(props: { user: PageUser; partner: Partner; catalog: Catalog }) {
  const base = `/p/${props.partner.id}`;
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
            {props.catalog.plans.map((pl, i) => (
              <label class="radio">
                <input type="radio" name="pakket" value={pl.id} checked={i === 0} />
                <span>
                  <b>{pl.naam}</b> · {euroKort(pl.maandprijsCenten.jaar)} p/m bij jaarbetaling <span class="muted">({pl.voorWie})</span>
                </span>
              </label>
            ))}
          </fieldset>
          <input type="hidden" name="interval" value="jaar" />
          <label class="veldlabel">
            E-mailadres van de eigenaar <span class="muted">(mag later)</span>
            <input name="eigenaarEmail" type="email" maxlength={254} autocomplete="off" />
          </label>
          <p class="small muted">
            De klant start met {props.catalog.proefDagen} dagen proef. Jij wordt beheerder en mag het abonnement beheren. De eigenaar krijgt een uitnodiging en kan je toegang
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
