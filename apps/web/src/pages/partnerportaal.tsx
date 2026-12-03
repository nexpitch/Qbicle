/** @jsxImportSource hono/jsx */
import {
  BASIS_PAKKET,
  basisPakket,
  PARTNER_ROL_NAAM,
  type Catalog,
  type PartnerAccount,
  type PartnerCommissie,
  zoekKlanten,
  beginVandaag,
  conceptBericht,
  volgendeStap,
  zoekAbonnementen,
  type PartnerLogboek,
  type PartnerLogFilter,
  partnerLogFilterActief,
  partnerLogFilterQuery,
  partnerLogSortering,
  pagineerLog,
  zoekLog,
  sorteerLog,
  leesLogSortering,
  LOG_SORTERINGEN,
  LOG_SORTERING_LABELS,
  PARTNERLOG_SOORTEN,
  PARTNERLOG_SOORT_LABELS,
  LOG_PERIODES,
  LOG_PERIODE_LABELS,
  type AboBetaalwijze,
  type AboSortering,
  type AboStatusFilter,
  type KlantFilter,
  type KlantSortering,
  type OnderdeelStand,
  type PartnerPortaal,
  type PortaalKlant,
  type PortaalOnderdeel,
  type Role,
  type TeDoen,
  type TeDoenActie,
  type UitbetalingStatus,
  URGENTIE_WOORDEN,
} from '@qbicle/platform';
import { raw } from 'hono/html';
import { GeblokkeerdLijst } from './account.tsx';
import { LogBladeren, LogTabel } from './logtabel.tsx';
import { controleTijd, datum, datumTijd, euroKort, FormError, Layout, Status, type PageUser } from '../layout.tsx';

/**
 * Partnerportaal (vlag QBICLE_PARTNERPORTAAL): alle klanten van een IT-partner op één scherm.
 * Per klant één getal, één zin en één knop. "Niet gecontroleerd" is nooit "in orde".
 * Nu nog Qbicle-branded; white-label is een latere keuze (docs/partnerportaal.md).
 */

type Partner = { id: string; naam: string; rol?: Role };

/** Voor de kop: Commissie en Account staan alleen in het menu van de eigenaar. */
const nav = (p: Partner) => ({ id: p.id, name: p.naam, eigenaar: p.rol === 'eigenaar' });

/** Klanten: Stand, Te doen en Abonnementen (Erik 1-12-2026: klantenbeheer los van geld en account). */
function KlantenNav(props: { base: string; actief: 'stand' | 'te-doen' | 'abonnementen' | 'logboek'; teDoen?: number }) {
  const item = (key: typeof props.actief, href: string, label: string) => (
    <a href={href} aria-current={props.actief === key ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <nav class="subnav pp-subnav" aria-label="Klanten">
      {item('stand', props.base, 'Stand')}
      {item('te-doen', `${props.base}/te-doen`, props.teDoen ? `Te doen (${props.teDoen})` : 'Te doen')}
      {item('abonnementen', `${props.base}/abonnementen`, 'Abonnementen')}
      {item('logboek', `${props.base}/logboek`, 'Logboek')}
    </nav>
  );
}

/** Account: Bedrijf, Gebruikers en rollen, Overeenkomst en logboek. Alleen de eigenaar. */
function PartnerAccountNav(props: { base: string; actief: 'bedrijf' | 'gebruikers' | 'overeenkomst' }) {
  const item = (key: typeof props.actief, href: string, label: string) => (
    <a href={href} aria-current={props.actief === key ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <nav class="subnav pp-subnav" aria-label="Account">
      {item('bedrijf', `${props.base}/account`, 'Bedrijf')}
      {item('gebruikers', `${props.base}/account/gebruikers`, 'Gebruikers en rollen')}
      {item('overeenkomst', `${props.base}/account/overeenkomst`, 'Overeenkomst en logboek')}
    </nav>
  );
}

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
  'lid.geblokkeerd': 'Collega geblokkeerd',
  'lid.gedeblokkeerd': 'Blokkade opgeheven',
  'org.aangemaakt': 'Partneraccount aangemaakt',
  'partner.bevestigd': 'Klant bevestigde jullie als IT-partner',
  'partner.gegevens_gewijzigd': 'Bedrijfsgegevens gewijzigd',
  'partner.iban_gewijzigd': 'Rekeningnummer gewijzigd',
  'partner.voorwaarden_geaccepteerd': 'Partnervoorwaarden geaccepteerd',
  'partner.actie_bijgewerkt': 'Actie bijgewerkt',
  'mfa.ingesteld': 'Tweestapsverificatie aangezet',
  'commissie.factuur_ingediend': 'Factuur ingediend',
  'org.gewijzigd': 'Partnergegevens gewijzigd',
  'abonnement.gestart': 'Abonnement gestart',
  'abonnement.geactiveerd': 'Abonnement actief',
  'uitnodiging.ingetrokken': 'Uitnodiging ingetrokken',
  'commissie.factuur_goedgekeurd': 'Factuur goedgekeurd door Qbicle',
  'commissie.factuur_afgewezen': 'Factuur afgewezen door Qbicle',
  'commissie.factuur_betaald': 'Factuur betaald',
};

const ACTIE_STATUS: Record<string, string> = { open: 'weer open', bezig: 'opgepakt', gedaan: 'afgevinkt', bevestigd: 'bevestigd', genegeerd: 'uitgesteld' };

/** Logboekregel in gewone taal. Een onbekende actie toont nooit de technische naam. */
export function partnerLogTekst(actie: string): string {
  if (ACTIE[actie]) return ACTIE[actie];
  if (actie.startsWith('commissie.')) return 'Commissie bijgewerkt';
  if (actie.startsWith('abonnement.')) return 'Abonnement bijgewerkt';
  return 'Wijziging';
}

function abonnementTekst(k: PortaalKlant): string {
  if (k.gratisBasis) return 'Basis, gratis';
  if (!k.abonnementZichtbaar) return 'De klant beheert het abonnement zelf';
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
      {props.terug ? <a href={`/p/${props.partner.id}`}>← Terug naar je klanten</a> : <p class="eyebrow">{props.partner.naam}</p>}
      <h1>{props.titel}</h1>
    </div>
  );
}

/** Standaard voor een nieuwe klant: het eerste pakket met alles erin (MKB), niet het instappakket. */
function standaardPakket(c: { plans: { id: string; nietInbegrepen: unknown[] }[] }): string | undefined {
  return (c.plans.find((x) => x.nietInbegrepen.length === 0) ?? c.plans[0])?.id;
}

export function PartnerPortaalPage(props: { user: PageUser; pp: PartnerPortaal; now?: Date; zoek?: { zoek?: string; filter?: KlantFilter; soort?: string; sortering?: KlantSortering } }) {
  const { pp } = props;
  const lijst = zoekKlanten(pp.klanten, props.zoek ?? {});
  // Slimme hulp op vaste regels (Erik 2-12-2026: geen AI voor nu). Alleen zonder zoekopdracht of filter.
  const zonderFilter = !props.zoek || (!(props.zoek.zoek ?? '').trim() && (props.zoek.filter ?? 'alle') === 'alle' && (props.zoek.soort ?? 'alle') === 'alle');
  const begin = zonderFilter ? beginVandaag(pp.klanten) : [];
  const stapVan = (k: PortaalKlant) => volgendeStap(k);
  const berichtVan = (k: PortaalKlant) => (pp.rol === 'lezer' ? null : conceptBericht(k, { partner: pp.partner.naam }));
  // Alleen de soorten die echt voorkomen, in vaste volgorde.
  const soorten = [...new Map(pp.klanten.map((k) => [k.soort, k.soortNaam])).entries()];
  const t = pp.totalen;
  const base = `/p/${pp.partner.id}`;
  const onbevestigd = pp.klanten.filter((k) => !k.bevestigd).length;
  return (
    <Layout title="Klanten" user={props.user} partner={nav({ ...pp.partner, rol: pp.rol })} active="partner">
      <div class="intro row between">
        <div>
          <p class="eyebrow">{pp.partner.naam}</p>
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
      <KlantenNav base={base} actief="stand" teDoen={t.openActies} />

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
            {t.metAbonnement} met abonnement · {pp.gratisBasis.gebruikt} gratis
          </span>
        </div>
      </div>

      {onbevestigd ? (
        <p class="melding small">
          {onbevestigd === 1 ? '1 klant moet' : `${onbevestigd} klanten moeten`} nog bevestigen dat jullie hun IT-partner zijn. Dat vraagt Qbicle de eigenaar van de klant bij het
          inloggen. Tot die tijd werk je gewoon door.
        </p>
      ) : null}

      {pp.klanten.length === 0 ? (
        <section class="card empty-state">
          <h2>Nog geen klanten</h2>
          <p>
            Voeg een klant toe, of laat een bestaande Qbicle-klant je toegang geven met je partner-ID: <code class="mono-wrap">{pp.partner.id}</code>
          </p>
        </section>
      ) : (
        <>
          {begin.length ? (
            <section class="card pp-begin" aria-labelledby="pp-begin-kop">
              <p class="eyebrow">Slimme hulp</p>
              <h2 id="pp-begin-kop">Begin vandaag bij {begin.length === 1 ? 'deze klant' : `deze ${begin.length} klanten`}</h2>
              <ol class="pp-begin-lijst">
                {begin.map((b) => (
                  <li>
                    <div>
                      <b class="break">{b.klant.naam}</b>
                      <br />
                      <span class="small">{b.reden}</span>
                    </div>
                    <a class="btn secondary klein" href={`/o/${b.klant.id}/acties`}>
                      Openen
                    </a>
                  </li>
                ))}
              </ol>
              <p class="small muted">Op volgorde van wat de controle vond: eerst urgent, dan wat niet meer gecontroleerd is, dan de meeste open acties. Jij bepaalt wat je doet.</p>
            </section>
          ) : null}
          <form class="pp-zoekbalk" method="get" action={base} role="search">
            <label class="pp-zoek">
              <span class="sr-only">Zoek een klant</span>
              <input type="search" name="zoek" value={props.zoek?.zoek ?? ''} placeholder="Zoek een klant" maxlength={120} autocomplete="off" />
            </label>
            <label>
              <span class="sr-only">Toon</span>
              <select name="filter" aria-label="Toon">
                {FILTERS.map(([v, l]) => (
                  <option value={v} selected={(props.zoek?.filter ?? 'alle') === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span class="sr-only">Soort klant</span>
              <select name="soort" aria-label="Soort klant">
                <option value="alle">Alle soorten</option>
                {soorten.map(([v, l]) => (
                  <option value={v} selected={props.zoek?.soort === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span class="sr-only">Sorteer op</span>
              <select name="sortering" aria-label="Sorteer op">
                {SORTERINGEN.map(([v, l]) => (
                  <option value={v} selected={(props.zoek?.sortering ?? 'urgentie') === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <button class="btn secondary" type="submit">
              Toon
            </button>
          </form>
          <OnderdeelLegenda />
          {lijst.length === 0 ? (
            <p class="melding small">
              Geen klanten gevonden. <a href={base}>Toon alle klanten</a>
            </p>
          ) : (
            <ol class="pp-lijst" aria-label={`Je klanten (${lijst.length})`}>
              {lijst.map((k) => {
                const st = STAND[k.stand];
                const getal = k.stand === 'niet_gecontroleerd' || k.stand === 'geen_toegang' ? null : k.urgentie;
                return (
                  <li class={`pp-klant pp-klant-rij lvl-${st.kind}`} data-klant={k.id}>
                    <div class={`pp-getal pp-${st.kind}`} aria-label={getal === null ? st.tekst : `Urgentie ${getal} van 100`}>
                      {getal === null ? <span class="pp-vraag">?</span> : getal}
                    </div>
                    <div class="pp-tekst">
                      <h2 class="break">{k.naam}</h2>
                      <p class="pp-zin">{k.dezeWeek}</p>
                      {stapVan(k) ? (
                        <p class="small pp-stap">
                          <b>Volgende stap:</b> {stapVan(k)}
                        </p>
                      ) : null}
                      <p class="small muted pp-meta">
                        <Status kind={st.kind}>{st.tekst}</Status>
                        <span class={`pp-soort pp-soort-${k.soort}`}>{k.soortNaam}</span>
                        <span>{k.laatsteControle ? `Gecontroleerd ${controleTijd(k.laatsteControle, props.now)}` : 'Nog geen controle'}</span>
                        {k.openActies ? <span>{k.openActies === 1 ? '1 open actie' : `${k.openActies} open acties`}</span> : null}
                        {k.bevestigd ? null : <span>Klant moet nog bevestigen</span>}
                      </p>
                    </div>
                    <ul class="pp-onderdelen" aria-label={`Stand per onderdeel bij ${k.naam}`}>
                      {k.onderdelen.map((o) => (
                        <li class={`pp-od pp-od-${o.stand}`} title={onderdeelTitel(o)}>
                          <span class="pp-od-icoon" aria-hidden="true">
                            {OD[o.stand].icoon}
                          </span>
                          <span class="pp-od-naam">{o.label}</span>
                          <span class="sr-only">: {onderdeelTitel(o)}</span>
                        </li>
                      ))}
                    </ul>
                    <a class="btn secondary pp-knop" href={`/o/${k.id}/overzicht`}>
                      Openen
                    </a>
                    {berichtVan(k) ? (
                      <details class="more pp-bericht">
                        <summary>Concept-bericht aan de klant</summary>
                        <label>
                          <span class="small muted">Pas aan en verstuur het zelf. Qbicle verstuurt niets.</span>
                          <textarea rows={8} spellcheck={true}>{berichtVan(k)}</textarea>
                        </label>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
      {pp.meerDanScherm ? <p class="small muted">Je ziet de eerste {pp.klanten.length} klanten. Zoeken en bladeren komen in een volgende versie.</p> : null}

      <section class="card pp-onder">
        <h2>Laatst gedaan</h2>
        {pp.logboek.length === 0 ? (
          <p class="small muted">Nog niets.</p>
        ) : (
          <LogTabel
            bijschrift="Laatst gedaan in jullie partneraccount"
            rijen={pp.logboek.map((l) => ({ at: l.at, wie: l.door, wieLeeg: 'Qbicle', klant: l.klant, wat: <b>{partnerLogTekst(l.actie)}</b> }))}
          />
        )}
      </section>
      <p class="small muted">
        Je partner-ID voor bestaande klanten: <code class="mono-wrap">{pp.partner.id}</code>. Een klant kan je toegang altijd zelf stoppen.
      </p>
    </Layout>
  );
}

const FILTERS: [KlantFilter, string][] = [
  ['alle', 'Alle klanten'],
  ['urgent', 'Urgent'],
  ['aandacht', 'Aandacht'],
  ['niet_gecontroleerd', 'Niet gecontroleerd'],
  ['rustig', 'Rustig'],
  ['onbevestigd', 'Moet nog bevestigen'],
  ['gratis', 'Gratis basis'],
];
const SORTERINGEN: [KlantSortering, string][] = [
  ['urgentie', 'Urgentie, zwaarste eerst'],
  ['naam', 'Naam, A tot Z'],
  ['controle', 'Langst niet gecontroleerd'],
  ['acties', 'Meeste open acties'],
  ['soort', 'Soort klant'],
];

/** Kleur én vorm én tekst: nooit alleen kleur (toegankelijk bij kleurenblindheid). */
const OD: Record<OnderdeelStand, { icoon: string; tekst: string }> = {
  crit: { icoon: '◆', tekst: 'urgent' },
  warn: { icoon: '▲', tekst: 'aandacht' },
  ok: { icoon: '●', tekst: 'in orde' },
  leeg: { icoon: '–', tekst: 'niets in beeld' },
  onbekend: { icoon: '?', tekst: 'niet gecontroleerd' },
};

function onderdeelTitel(o: PortaalOnderdeel): string {
  const t = `${o.label}: ${OD[o.stand].tekst}`;
  if (o.stand === 'leeg' || o.stand === 'onbekend') return t;
  return o.metProblemen ? `${t} (${o.metProblemen} van ${o.aantal} vragen aandacht)` : `${t} (${o.aantal})`;
}

function OnderdeelLegenda() {
  return (
    <p class="small muted pp-legenda">
      {(['crit', 'warn', 'ok', 'leeg', 'onbekend'] as OnderdeelStand[]).map((s) => (
        <span class={`pp-od pp-od-${s}`}>
          <span class="pp-od-icoon" aria-hidden="true">
            {OD[s].icoon}
          </span>
          {OD[s].tekst.replace(/^./, (c) => c.toUpperCase())}
        </span>
      ))}
    </p>
  );
}

/** Urgentie van een actie: dezelfde woorden als de klant ziet (URGENTIE_WOORDEN). */
const NIVEAU: Record<string, { kind: 'crit' | 'warn' | 'ok' | 'unk' | 'info'; tekst: string }> = {
  crit: { kind: 'crit', tekst: URGENTIE_WOORDEN.crit.tekst },
  warn: { kind: 'warn', tekst: URGENTIE_WOORDEN.warn.tekst },
  info: { kind: 'info', tekst: URGENTIE_WOORDEN.info.tekst },
  ok: { kind: 'ok', tekst: URGENTIE_WOORDEN.ok.tekst },
  unk: { kind: 'unk', tekst: URGENTIE_WOORDEN.unk.tekst },
};

/** Wie deed wat, in één zin, zoals de klant het ook ziet. */
function wieTekst(a: TeDoenActie['actie']): string | null {
  if (a.nogNietOpgelost) return `Afgevinkt${a.doneBy ? ` door ${a.doneBy}` : ''}, maar de scan ziet het nog. Kijk het na.`;
  if (a.status === 'gedaan') return `Afgevinkt${a.doneBy ? ` door ${a.doneBy}` : ''}${a.doneAt ? ` op ${datumTijd(a.doneAt)}` : ''}. De volgende scan controleert het.`;
  if (a.status === 'bezig') return `Opgepakt${a.updatedBy ? ` door ${a.updatedBy}` : ''}${a.updatedVia ? '' : ' (bij de klant zelf)'}${a.updatedAt ? `, sinds ${datumTijd(a.updatedAt)}` : ''}.`;
  return null;
}

function TeDoenRegel(props: { r: TeDoenActie }) {
  const { r } = props;
  const a = r.actie;
  const nv = a.nogNietOpgelost ? { kind: 'crit' as const, tekst: 'Nog niet opgelost' } : (NIVEAU[a.level] ?? NIVEAU.unk!);
  const wie = wieTekst(a);
  const assets = a.assets.slice(0, 3).map((x) => x.label);
  return (
    <li class={`pp-actie lvl-${nv.kind}`} data-klant={r.klant.id} data-actie={a.key}>
      <div class="pp-tekst">
        <p class="small muted pp-meta">
          <b class="break">{r.klant.naam}</b>
          <Status kind={nv.kind}>{nv.tekst}</Status>
          {assets.length ? (
            <span class="break">
              {assets.join(', ')}
              {a.assets.length > 3 ? ` en ${a.assets.length - 3} meer` : ''}
            </span>
          ) : null}
        </p>
        <h2>
          <a href={`/o/${r.klant.id}/acties`}>{a.title}</a>
        </h2>
        {wie ? <p class="small">{wie}</p> : <p class="small muted">{a.why}</p>}
      </div>
      <div class="pp-knoppen">
        {r.magWerken ? <ActieKnoppen api={`/api/v1/organisaties/${r.klant.id}/acties/${a.key}`} status={a.status} titel={a.title} klant={r.klant.naam} /> : null}
        <a class="small" href={`/o/${r.klant.id}/acties`}>
          Bekijk bij klant
        </a>
      </div>
    </li>
  );
}

/**
 * Oppakken, afvinken en terugzetten (Erik 1-12-2026: "je kunt ook een fout maken").
 * Eén hoofdknop per stap, nooit twee knoppen die na een klik van plek wisselen. Afvinken vraagt
 * een bevestiging; terugzetten kan altijd, en van afgevinkt terug vraagt een reden voor het logboek.
 */
function ActieKnoppen(props: { api: string; status: string; titel: string; klant: string }) {
  const { api, status } = props;
  if (status === 'open') {
    return (
      <form class="row nowrap" data-api={api}>
        <FormError />
        <input type="hidden" name="assignedTo" value="it-partner" />
        <button class="btn" type="submit" name="status" value="bezig">
          Oppakken
        </button>
      </form>
    );
  }
  if (status === 'bezig') {
    return (
      <div class="stack-xs">
        <form class="row nowrap" data-api={api}>
          <FormError />
          <button class="btn" type="submit" name="status" value="gedaan" data-bevestig={`"${props.titel}" bij ${props.klant} afvinken? De volgende scan controleert of het echt is opgelost.`}>
            Afvinken
          </button>
        </form>
        <form data-api={api}>
          <input type="hidden" name="assignedTo" value="" />
          <button class="linkknop small" type="submit" name="status" value="open" data-bevestig="Terugzetten naar open? Dan pakt niemand dit meer op.">
            Terugzetten
          </button>
        </form>
      </div>
    );
  }
  if (status === 'gedaan') {
    return (
      <details class="more">
        <summary>Toch niet gedaan?</summary>
        <form data-api={api} class="stack-xs">
          <FormError />
          <input type="hidden" name="status" value="bezig" />
          <label>
            Waarom? (komt in het logboek)
            <textarea name="terugReden" rows={2} required minlength={3} maxlength={500} placeholder="Bijvoorbeeld: per ongeluk afgevinkt."></textarea>
          </label>
          <button class="btn secondary klein" type="submit">
            Terugzetten
          </button>
        </form>
      </details>
    );
  }
  return null;
}

/**
 * Te doen: alle acties van alle klanten op één lijst, zwaarste eerst. Oppakken en afvinken
 * gaan via de gewone actie-API van de klant, dus de klant ziet het meteen bij Acties, met de
 * naam van de partner erbij. Afvinken is een melding: alleen de volgende scan zet Bevestigd.
 */
export function TeDoenPage(props: { user: PageUser; td: TeDoen }) {
  const { td } = props;
  const base = `/p/${td.partner.id}`;
  const magWerken = td.rol !== 'lezer';
  return (
    <Layout title="Te doen" user={props.user} partner={nav({ ...td.partner, rol: td.rol })} active="partner">
      <div class="intro">
        <p class="eyebrow">{td.partner.naam}</p>
        <h1>Te doen</h1>
        <p class="lead">
          {td.open.length
            ? `${td.open.length} ${td.open.length === 1 ? 'actie wacht' : 'acties wachten'} bij je klanten. De zwaarste staat bovenaan.`
            : 'Er wacht nu niets bij je klanten.'}
        </p>
      </div>
      <KlantenNav base={base} actief="te-doen" teDoen={td.open.length} />
      {magWerken ? (
        <p class="small muted">
          Oppakken laat de klant zien dat jullie ermee bezig zijn. Afvinken betekent: volgens jullie is het opgelost. De volgende scan controleert dat; pas dan staat het op
          Bevestigd. Uitstellen beslist de klant zelf.
        </p>
      ) : (
        <p class="melding small">Je kijkt mee. Oppakken en afvinken doet een IT-beheerder of de eigenaar van je partneraccount.</p>
      )}

      {td.open.length ? (
        <ol class="pp-lijst" aria-label="Open acties, zwaarste eerst">
          {td.open.map((r) => (
            <TeDoenRegel r={r} />
          ))}
        </ol>
      ) : (
        <section class="card empty-state">
          <h2>Niets te doen</h2>
          <p>Zodra een scan bij een klant iets vindt, staat het hier.</p>
        </section>
      )}

      {td.wachtOpScan.length ? (
        <section class="pp-onder">
          <h2>Afgevinkt, wacht op de scan</h2>
          <ol class="pp-lijst" aria-label="Afgevinkt, wacht op de scan">
            {td.wachtOpScan.map((r) => (
              <TeDoenRegel r={r} />
            ))}
          </ol>
        </section>
      ) : null}
      {td.zonderStand ? (
        <p class="small muted">
          Bij {td.zonderStand} {td.zonderStand === 1 ? 'klant kijk' : 'klanten kijk'} je alleen mee: hun acties staan hier niet.
        </p>
      ) : null}
    </Layout>
  );
}

/** Abonnementen van je klanten. Bedragen alleen voor de eigenaar; wijzigen alleen met toestemming van de klant. */
const ABO_STATUS: [AboStatusFilter, string][] = [
  ['alle', 'Alle statussen'],
  ['betaald', 'Betaald'],
  ['proef', 'Proef'],
  ['gratis', 'Gratis basis'],
  ['geen', 'Geen abonnement'],
  ['zelf', 'Klant beheert zelf'],
];
const ABO_BETAALWIJZE: [AboBetaalwijze, string][] = [
  ['alle', 'Maand en jaar'],
  ['maand', 'Per maand'],
  ['jaar', 'Per jaar'],
];

export type AboZoek = { zoek?: string; pakket?: string; status?: AboStatusFilter; betaalwijze?: AboBetaalwijze; sortering?: AboSortering };

export function AbonnementenPage(props: { user: PageUser; pp: PartnerPortaal; zoek?: AboZoek }) {
  const { pp } = props;
  const base = `/p/${pp.partner.id}`;
  const t = pp.totalen;
  const z = props.zoek ?? {};
  const lijst = zoekAbonnementen(pp.klanten, z);
  const pakketten = [...new Map(pp.klanten.map((k) => [k.soort, k.soortNaam])).entries()];
  const geld = pp.geldZichtbaar;
  const procent = pp.commissieProcent;
  const commissie = (c: number) => (procent === null ? 0 : Math.round((c * procent) / 100));
  const totaal = lijst.reduce((s, k) => s + (k.maandprijsCenten ?? 0), 0);
  const gefilterd = lijst.length !== pp.klanten.length;
  const sorteringen: [AboSortering, string][] = [
    ['naam', 'Naam A-Z'],
    ['pakket', 'Pakket, duurste eerst'],
    ...(geld ? ([['bedrag', 'Bedrag, hoogste eerst'], ['commissie', 'Commissie, hoogste eerst']] as [AboSortering, string][]) : []),
  ];
  return (
    <Layout title="Abonnementen" user={props.user} partner={nav({ ...pp.partner, rol: pp.rol })} active="partner">
      <div class="intro">
        <p class="eyebrow">{pp.partner.naam}</p>
        <h1>Abonnementen</h1>
        <p class="lead">
          {t.metAbonnement} van je {t.klanten} klanten {t.metAbonnement === 1 ? 'heeft' : 'hebben'} een abonnement
          {pp.gratisBasis.max > 0 ? `, ${pp.gratisBasis.gebruikt} van ${pp.gratisBasis.max} gratis basisaccounts in gebruik` : ''}. De klant betaalt zelf aan Qbicle.
        </p>
      </div>
      <KlantenNav base={base} actief="abonnementen" />
      {pp.klanten.length ? (
        <>
          <form class="pp-zoekbalk" method="get" action={`${base}/abonnementen`} role="search">
            <label class="pp-zoek">
              <span class="sr-only">Zoek een klant</span>
              <input type="search" name="zoek" value={z.zoek ?? ''} placeholder="Zoek een klant" maxlength={120} autocomplete="off" />
            </label>
            <label>
              <span class="sr-only">Pakket</span>
              <select name="pakket" aria-label="Pakket">
                <option value="alle">Alle pakketten</option>
                {pakketten.map(([v, l]) => (
                  <option value={v} selected={z.pakket === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span class="sr-only">Status</span>
              <select name="status" aria-label="Status">
                {ABO_STATUS.map(([v, l]) => (
                  <option value={v} selected={(z.status ?? 'alle') === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span class="sr-only">Betaalwijze</span>
              <select name="betaalwijze" aria-label="Betaalwijze">
                {ABO_BETAALWIJZE.map(([v, l]) => (
                  <option value={v} selected={(z.betaalwijze ?? 'alle') === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span class="sr-only">Sorteer op</span>
              <select name="sortering" aria-label="Sorteer op">
                {sorteringen.map(([v, l]) => (
                  <option value={v} selected={(z.sortering ?? 'naam') === v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <button class="btn secondary" type="submit">
              Toon
            </button>
          </form>
          {lijst.length === 0 ? (
            <p class="melding small">
              Geen klanten gevonden. <a href={`${base}/abonnementen`}>Toon alle abonnementen</a>
            </p>
          ) : (
            <section class="card">
              {gefilterd ? (
                <p class="small muted" aria-live="polite">
                  {lijst.length} van {pp.klanten.length} klanten, totaal hieronder alleen voor deze selectie · <a href={`${base}/abonnementen`}>filters wissen</a>
                </p>
              ) : null}
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Klant</th>
                      <th>Pakket</th>
                      <th>Betaalwijze</th>
                      {geld ? <th class="num">Lijstprijs p/m</th> : null}
                      {geld && procent !== null ? <th class="num">Jouw commissie p/m</th> : null}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lijst.map((k) => (
                      <tr>
                        <td class="break">{k.naam}</td>
                        <td>{abonnementTekst(k)}</td>
                        <td>{k.betaalwijze === 'maand' ? 'Per maand' : k.betaalwijze === 'jaar' ? 'Per jaar' : <span class="muted">–</span>}</td>
                        {geld ? <td class="num">{k.maandprijsCenten === null ? '–' : euroKort(k.maandprijsCenten)}</td> : null}
                        {geld && procent !== null ? <td class="num">{k.maandprijsCenten === null || k.abonnementStatus === 'proef' ? '–' : euroKort(commissie(k.maandprijsCenten))}</td> : null}
                        <td>
                          {k.abonnementBeheren ? (
                            <a href={`/o/${k.id}/abonnement`}>Wijzigen</a>
                          ) : (
                            <span class="small muted" title="Vraag de eigenaar of jullie het abonnement mogen beheren.">
                              Klant beheert zelf
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {geld ? (
                    <tfoot>
                      <tr>
                        <td>
                          <b>Totaal</b>
                        </td>
                        <td></td>
                        <td></td>
                        <td class="num">
                          <b>{euroKort(totaal)}</b>
                        </td>
                        {procent !== null ? (
                          <td class="num">
                            <b>{euroKort(commissie(lijst.reduce((s, k) => s + (k.abonnementStatus === 'proef' ? 0 : (k.maandprijsCenten ?? 0)), 0)))}</b>
                          </td>
                        ) : null}
                        <td></td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
              <p class="small muted">
                Lijstprijzen excl. btw. Jaarcontracten staan als bedrag per maand. Een proef levert nog geen commissie op. Een pakket wijzigen kan alleen als de klant je dat toestaat; staat er Klant beheert zelf, vraag de eigenaar dan om toestemming. Betalen doet de klant altijd zelf.
              </p>
            </section>
          )}
        </>
      ) : (
        <section class="card empty-state">
          <p>Nog geen klanten.</p>
        </section>
      )}
    </Layout>
  );
}

export function KlantToevoegenPage(props: { user: PageUser; partner: Partner; catalog: Catalog; gratisBasis: { gebruikt: number; max: number } }) {
  const base = `/p/${props.partner.id}`;
  const basis = basisPakket(props.catalog);
  const gb = props.gratisBasis;
  const basisVol = gb.gebruikt >= gb.max;
  return (
    <Layout title="Klant toevoegen" user={props.user} partner={nav(props.partner)} active="partner">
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
    <Layout title="Tweestapsverificatie" user={props.user} partner={nav(p)} active="partner">
      <div class="intro">
        <p class="eyebrow">{p.naam}</p>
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
    <Layout title="Commissie" user={props.user} partner={{ id: c.partner.id, name: c.partner.naam, eigenaar: c.isEigenaar }} active="partner-commissie">
      <PartnerKop partner={c.partner} titel="Commissie en uitbetalingen" />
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

// Account (alleen de eigenaar van de partner) -------------------------------------------

const ROL_UITLEG: Record<Role, string> = {
  eigenaar: 'Alles: klanten, commissie en facturen, bedrijfsgegevens, collega\'s en rollen.',
  beheerder: 'Klanten en hun stand, acties oppakken en afvinken, klant toevoegen, pakket wijzigen als de klant dat toestaat. Geen bedragen.',
  lezer: 'Alleen kijken: klanten en hun stand.',
};

function AccountKop(props: { a: PartnerAccount; titel: string; lead?: string; actief: 'bedrijf' | 'gebruikers' | 'overeenkomst' }) {
  const base = `/p/${props.a.partner.id}`;
  return (
    <>
      <div class="intro">
        <p class="eyebrow">Account · {props.a.partner.naam}</p>
        <h1>{props.titel}</h1>
        {props.lead ? <p class="lead">{props.lead}</p> : null}
      </div>
      <PartnerAccountNav base={base} actief={props.actief} />
    </>
  );
}

const ibanKort = (iban: string) => iban.replace(/(.{4})/g, '$1 ').trim();

export function PartnerAccountPage(props: { user: PageUser; a: PartnerAccount; q?: Record<string, string | undefined> }) {
  const { a } = props;
  const pr = a.profiel;
  const base = `/p/${a.partner.id}`;
  const veld = (naam: keyof typeof pr & string, label: string, extra: Record<string, unknown> = {}) => (
    <label class="veldlabel">
      {label}
      <input name={naam} value={(pr[naam] as string | null) ?? ''} {...extra} />
    </label>
  );
  return (
    <Layout title="Account" user={props.user} partner={{ id: a.partner.id, name: a.partner.naam, eigenaar: true }} active="partner-account">
      <AccountKop a={a} titel="Bedrijf" actief="bedrijf" lead="Je bedrijfsgegevens, je contactpersoon voor klanten en het rekeningnummer voor je commissie." />
      <form class="stack" data-api={`/api/v1/partners/${a.partner.id}/account`} data-method="PUT" data-next={`${base}/account?opgeslagen=1`}>
        <FormError />
        <div class="grid pp-account">
          <section class="card stack">
            <h2>Bedrijfsgegevens</h2>
            <p class="small">
              Bedrijfsnaam: <b class="break">{a.partner.naam}</b>
            </p>
            {veld('kvk', 'KvK-nummer', { inputmode: 'numeric', maxlength: 8, pattern: '[0-9]{8}', autocomplete: 'off' })}
            {veld('btwNummer', 'Btw-nummer', { maxlength: 20, autocomplete: 'off' })}
            {veld('adres', 'Adres', { maxlength: 200, autocomplete: 'street-address' })}
            <div class="row">
              {veld('postcode', 'Postcode', { maxlength: 10, autocomplete: 'postal-code' })}
              {veld('plaats', 'Plaats', { maxlength: 100, autocomplete: 'address-level2' })}
            </div>
            {veld('website', 'Website', { maxlength: 200, placeholder: 'vandijk-it.nl' })}
          </section>
          <section class="card stack">
            <h2>Contact voor je klanten</h2>
            <p class="small muted">Dit ziet je klant op zijn overzicht bij "Je IT-partner".</p>
            {veld('contactNaam', 'Contactpersoon', { maxlength: 120, autocomplete: 'name' })}
            {veld('contactTelefoon', 'Telefoon', { maxlength: 30, type: 'tel', autocomplete: 'tel' })}
            {veld('contactEmail', 'E-mailadres', { maxlength: 254, type: 'email', autocomplete: 'email' })}
            <h2>Uitbetaling commissie</h2>
            {veld('iban', 'IBAN', { maxlength: 42, autocomplete: 'off', placeholder: 'NL00 BANK 0123 4567 89', value: pr.iban ? ibanKort(pr.iban) : '' })}
            {veld('ibanNaam', 'Ten name van', { maxlength: 120, autocomplete: 'off' })}
            {veld('factuurEmail', 'E-mailadres voor facturen en uitbetalingen', { maxlength: 254, type: 'email', autocomplete: 'off' })}
            <p class="small muted">Wijzig je het IBAN, dan krijgen alle eigenaren een mail. Zo merk je het als iemand anders dit probeert.</p>
          </section>
        </div>
        <div class="row">
          <button class="btn" type="submit" data-bezig="Opslaan…">
            Opslaan
          </button>
          {pr.bijgewerkt ? (
            <span class="small muted">
              Laatst gewijzigd {datumTijd(pr.bijgewerkt.op)}
              {pr.bijgewerkt.door ? ` door ${pr.bijgewerkt.door}` : ''}
            </span>
          ) : null}
        </div>
      </form>
    </Layout>
  );
}

export function PartnerGebruikersPage(props: { user: PageUser; a: PartnerAccount; q?: Record<string, string | undefined> }) {
  const { a } = props;
  const eigenaren = a.gebruikers.filter((g) => g.rol === 'eigenaar').length;
  const rollen: Role[] = ['eigenaar', 'beheerder', 'lezer'];
  return (
    <Layout title="Gebruikers en rollen" user={props.user} partner={{ id: a.partner.id, name: a.partner.naam, eigenaar: true }} active="partner-account">
      <AccountKop a={a} titel="Gebruikers en rollen" actief="gebruikers" lead="Wie bij jullie in Qbicle werkt, en wat elke rol mag. Er is altijd minstens één Eigenaar." />
      <section class="card">
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Gebruiker</th>
                <th>Rol</th>
                <th>Tweestapsverificatie</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {a.gebruikers.map((g) => {
                const zelf = g.email.toLowerCase() === props.user.email.toLowerCase();
                const laatsteEigenaar = g.rol === 'eigenaar' && eigenaren <= 1;
                return (
                  <tr data-gebruiker={g.email}>
                    <td>
                      {g.naam ? (
                        <>
                          {g.naam}
                          <br />
                          <span class="small">{g.email}</span>
                        </>
                      ) : (
                        g.email
                      )}
                      {zelf ? <span class="small"> (jij)</span> : null}
                    </td>
                    <td>
                      {zelf || laatsteEigenaar ? (
                        PARTNER_ROL_NAAM[g.rol]
                      ) : (
                        <form class="row nowrap" data-api={`/api/v1/organisaties/${a.partner.id}/leden/${g.userId}`} data-method="PATCH">
                          <FormError />
                          <select name="role" aria-label={`Rol van ${g.email}`}>
                            {rollen.map((r) => (
                              <option value={r} selected={g.rol === r}>
                                {PARTNER_ROL_NAAM[r]}
                              </option>
                            ))}
                          </select>
                          <button class="btn secondary small-btn" type="submit">
                            Wijzig
                          </button>
                        </form>
                      )}
                    </td>
                    <td>{g.mfa ? <Status kind="ok">Aan</Status> : <Status kind="warn">Nog niet</Status>}</td>
                    <td class="num">
                      {!zelf && !laatsteEigenaar ? (
                        <form
                          data-api={`/api/v1/organisaties/${a.partner.id}/leden/${g.userId}/blokkeren`}
                          data-bevestig={`${g.email} blokkeren? Deze persoon kan direct niet meer bij jullie klanten. Je kunt dit later terugzetten.`}
                        >
                          <FormError />
                          <button class="linkbtn" type="submit">
                            Blokkeren
                          </button>
                        </form>
                      ) : laatsteEigenaar ? (
                        <span class="small">Enige eigenaar</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {a.geblokkeerd.length ? <GeblokkeerdLijst orgId={a.partner.id} orgNaam={a.partner.naam} lijst={a.geblokkeerd} rolNaam={(r) => PARTNER_ROL_NAAM[r]} /> : null}
        {a.uitnodigingen.length ? (
          <>
            <h3>Uitnodigingen die nog openstaan</h3>
            <div class="table-wrap">
              <table class="table">
                <tbody>
                  {a.uitnodigingen.map((i) => (
                    <tr>
                      <td>{i.email}</td>
                      <td>{PARTNER_ROL_NAAM[i.role]}</td>
                      <td class="small">Geldig tot {datum(i.expiresAt)}</td>
                      <td class="num">
                        <form data-api={`/api/v1/organisaties/${a.partner.id}/uitnodigingen/${i.id}`} data-method="DELETE">
                          <FormError />
                          <button class="linkbtn" type="submit">
                            Intrekken
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
        <form class="stack invite" data-api={`/api/v1/organisaties/${a.partner.id}/uitnodigingen`}>
          <FormError />
          <h3>Collega uitnodigen</h3>
          <div class="row">
            <label class="grow">
              E-mailadres
              <input type="email" name="email" required maxlength={254} placeholder="naam@jullie-bedrijf.nl" />
            </label>
            <label>
              Rol
              <select name="role">
                {rollen.map((r) => (
                  <option value={r} selected={r === 'beheerder'}>
                    {PARTNER_ROL_NAAM[r]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button class="btn" type="submit">
            Uitnodigen
          </button>
        </form>
      </section>
      <section class="card">
        <h2>Wat mag elke rol?</h2>
        <dl class="pp-rollen">
          {rollen.map((r) => (
            <>
              <dt>{PARTNER_ROL_NAAM[r]}</dt>
              <dd class="small">{ROL_UITLEG[r]}</dd>
            </>
          ))}
        </dl>
        <p class="small muted">
          Tweestapsverificatie is voor iedereen verplicht: wie bij jullie werkt, kan bij al jullie klanten. Gaat iemand weg, blokkeer die persoon dan: die kan direct nergens meer bij,
          en het logboek van wat die deed blijft staan.
        </p>
      </section>
    </Layout>
  );
}

/** Regels per pagina in het logboek onder Overeenkomst en logboek. */
export const ACCOUNTLOG_PER_PAGINA = 25;

export function PartnerOvereenkomstPage(props: { user: PageUser; a: PartnerAccount; q?: Record<string, string | undefined> }) {
  const { a } = props;
  const v = a.profiel.voorwaarden;
  const actueel = v?.versie === a.voorwaardenVersie;
  const q = props.q ?? {};
  const zoek = (q.zoek ?? '').trim().slice(0, 100);
  const sortering = leesLogSortering(q);
  const alle = a.logboek.map((l) => {
    const naar = l.actie === 'partner.actie_bijgewerkt' && typeof l.detail?.naar === 'string' ? ACTIE_STATUS[l.detail.naar] : undefined;
    return { at: l.at, wie: l.door, klant: (l.subject ? a.klantNamen[l.subject] : undefined) ?? null, wat: `${partnerLogTekst(l.actie)}${naar ? `: ${naar}` : ''}` };
  });
  const regels = sorteerLog(
    zoekLog(alle, zoek, (r) => [r.wat, r.klant, r.wie]),
    sortering,
    { klant: (r) => r.klant, wie: (r) => r.wie },
  );
  const blad = pagineerLog(regels, q.pagina, ACCOUNTLOG_PER_PAGINA);
  const pad = `/p/${a.partner.id}/account/overeenkomst`;
  const url = (w: { zoek?: string | null; sortering?: string | null; pagina?: number | null }) => {
    const u = new URLSearchParams();
    const z = 'zoek' in w ? w.zoek : zoek;
    const s2 = 'sortering' in w ? w.sortering : sortering;
    if (z) u.set('zoek', z);
    if (s2 && s2 !== 'nieuw') u.set('sortering', s2);
    if (w.pagina && w.pagina > 1) u.set('pagina', String(w.pagina));
    const t = u.toString();
    return `${pad}${t ? `?${t}` : ''}#logboek`;
  };
  return (
    <Layout title="Overeenkomst en logboek" user={props.user} partner={{ id: a.partner.id, name: a.partner.naam, eigenaar: true }} active="partner-account">
      <AccountKop
        a={a}
        titel="Overeenkomst en logboek"
        actief="overeenkomst"
        lead={v ? `Je accepteerde de partnervoorwaarden (versie ${v.versie}) op ${datum(v.op)}.` : 'Je hebt de partnervoorwaarden nog niet geaccepteerd.'}
      />
      <section class="card stack">
        <h2>Partnervoorwaarden</h2>
        {v ? (
          <p class="small">
            Versie {v.versie} · geaccepteerd{v.door ? ` door ${v.door}` : ''} op {datum(v.op)}.
          </p>
        ) : null}
        {actueel ? null : (
          <form class="stack-sm" data-api={`/api/v1/partners/${a.partner.id}/voorwaarden`}>
            <FormError />
            <p class="small">
              {v ? 'Er is een nieuwe versie. ' : ''}De voorwaarden regelen onder meer de commissie, hoe je met gegevens van klanten omgaat en dat je klant je toegang altijd kan
              stoppen.
            </p>
            <button class="btn" type="submit">
              Voorwaarden accepteren (versie {a.voorwaardenVersie})
            </button>
          </form>
        )}
        <p class="small muted">De partnervoorwaarden zijn nog een concept en worden voor de livegang door een jurist nagelopen.</p>
      </section>
      <section class="card stack" id="logboek" aria-labelledby="logboek-kop">
        <h2 id="logboek-kop">Logboek</h2>
        <p class="small muted">Alles wat jullie in Qbicle deden, nieuwste eerst. Het logboek kan niemand wijzigen. Het is het bewijs van wat jullie voor je klanten deden.</p>
        {alle.length >= 7 || zoek ? (
          <form class="pp-zoekbalk" method="get" action={`${pad}#logboek`} role="search">
            {sortering !== 'nieuw' ? <input type="hidden" name="sortering" value={sortering} /> : null}
            <label class="pp-zoek">
              <span class="sr-only">Zoeken in het logboek</span>
              <input type="search" name="zoek" value={zoek} placeholder="Zoek op klant, naam of actie" maxlength={100} autocomplete="off" />
            </label>
            <button class="btn secondary" type="submit">
              Zoeken
            </button>
          </form>
        ) : null}
        {alle.length === 0 ? (
          <p class="small muted">Nog niets.</p>
        ) : regels.length === 0 ? (
          <p class="small muted">
            Niets gevonden voor "{zoek}". <a href={url({ zoek: null, pagina: null })}>Zoeken wissen</a>
          </p>
        ) : (
          <>
            {zoek ? (
              <p class="lijst-teller small" role="status">
                <span>
                  <b>
                    {regels.length} van {alle.length}
                  </b>{' '}
                  gebeurtenissen
                </span>
                <a class="btn secondary klein" href={url({ zoek: null, pagina: null })}>
                  Zoeken wissen
                </a>
              </p>
            ) : null}
            <LogTabel
              bijschrift="Logboek van jullie partneraccount"
              sortering={sortering}
              sorteerUrl={(x) => url({ sortering: x, pagina: null })}
              rijen={blad.regels.map((r) => ({ at: r.at, wie: r.wie, wieLeeg: 'Qbicle', klant: r.klant, wat: <b>{r.wat}</b> }))}
            />
            <LogBladeren p={blad} url={(n) => url({ pagina: n })} />
            <p class="small muted">Tijden in Nederlandse tijd. Wat jullie team bij klanten afvinkte of oppakte, staat per actie onder Klanten, Logboek.</p>
          </>
        )}
      </section>
    </Layout>
  );
}


/** Regels per pagina in het partnerlogboek. */
export const PARTNERLOG_PER_PAGINA = 50;

/**
 * Logboek van de partner: wie van het team deed wanneer wat bij welke klant. Alleen-toevoegen.
 * Tabel Wanneer | Wie | Klant | Wat (datum en tijd vooraan, nieuwste eerst), sorteren via de
 * kolomkoppen, zoeken, filteren op klant, medewerker, soort en periode, bladeren per 50,
 * en een csv-download met dezelfde filters en sortering.
 */
export function PartnerLogboekPage(props: { user: PageUser; l: PartnerLogboek; f: PartnerLogFilter; query: string; pagina?: number }) {
  const { l, f } = props;
  const base = `/p/${l.partner.id}`;
  const gefilterd = partnerLogFilterActief(f);
  const sortering = partnerLogSortering(f);
  const blad = pagineerLog(l.regels, props.pagina, PARTNERLOG_PER_PAGINA);
  const url = (extra: Record<string, string | number | null>) => `${base}/logboek${partnerLogFilterQuery(f, extra)}`;
  return (
    <Layout title="Logboek" user={props.user} partner={nav({ ...l.partner, rol: l.rol })} active="partner">
      <div class="intro row between">
        <div>
          <p class="eyebrow">{l.partner.naam}</p>
          <h1>Logboek</h1>
          <p class="lead">Wie van jullie team wanneer iets oppakte, afvinkte of terugzette, per klant. Het logboek kan niemand wijzigen.</p>
        </div>
        <a class="btn secondary" href={`${base}/logboek.csv${props.query}`} download>
          {gefilterd ? 'Exporteer deze selectie als csv' : 'Download csv'}
        </a>
      </div>
      <KlantenNav base={base} actief="logboek" />
      <form class="pp-zoekbalk" method="get" action={`${base}/logboek`} role="search">
        <label class="pp-zoek">
          <span class="sr-only">Zoeken</span>
          <input type="search" name="zoek" value={f.zoek ?? ''} placeholder="Zoek op klant, naam of actie" maxlength={120} autocomplete="off" />
        </label>
        <label>
          <span class="sr-only">Klant</span>
          <select name="klant" aria-label="Klant">
            <option value="alle">Alle klanten</option>
            {l.klanten.map((k) => (
              <option value={k.id} selected={f.klant === k.id}>
                {k.naam}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span class="sr-only">Medewerker</span>
          <select name="wie" aria-label="Medewerker">
            <option value="alle">Iedereen van het team</option>
            {l.medewerkers.map((m) => (
              <option value={m} selected={f.wie === m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span class="sr-only">Soort</span>
          <select name="soort" aria-label="Soort">
            <option value="alle">Alle soorten</option>
            {PARTNERLOG_SOORTEN.map((x) => (
              <option value={x} selected={f.soort === x}>
                {PARTNERLOG_SOORT_LABELS[x]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span class="sr-only">Periode</span>
          <select name="periode" aria-label="Periode">
            {[...LOG_PERIODES].reverse().map((v) => (
              <option value={String(v)} selected={(f.periode ?? 365) === v}>
                {LOG_PERIODE_LABELS[v]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span class="sr-only">Sorteren</span>
          <select name="sortering" aria-label="Sorteren">
            {LOG_SORTERINGEN.map((x) => (
              <option value={x} selected={sortering === x}>
                {LOG_SORTERING_LABELS[x]}
              </option>
            ))}
          </select>
        </label>
        <button class="btn secondary" type="submit">
          Toon
        </button>
      </form>
      {l.regels.length === 0 ? (
        <section class="card empty-state">
          <p>{l.totaal === 0 ? 'In deze periode heeft jullie team nog niets bij klanten bijgewerkt.' : 'Niets gevonden met deze filters.'}</p>
          {gefilterd ? <a href={`${base}/logboek`}>Filter wissen</a> : null}
        </section>
      ) : (
        <section class="card stack">
          <p class="lijst-teller small" role="status">
            <span>
              <b>{gefilterd ? `${l.regels.length} van ${l.totaal}` : l.totaal}</b> {l.totaal === 1 ? 'gebeurtenis' : 'gebeurtenissen'}
              {l.afgekapt ? ' · alleen de nieuwste worden getoond; kies een kortere periode' : ''}
            </span>
            {gefilterd ? (
              <a class="btn secondary klein" href={`${base}/logboek`}>
                Filter wissen
              </a>
            ) : null}
          </p>
          <LogTabel
            bijschrift="Logboek van jullie team, per klant"
            sortering={sortering}
            sorteerUrl={(x) => url({ sortering: x === 'nieuw' ? null : x, pagina: null })}
            rijen={blad.regels.map((r) => ({
              at: r.at,
              wie: r.wie,
              wieLeeg: 'Verwijderde gebruiker',
              klant: r.klant.naam,
              wat: (
                <>
                  <b>{r.wat}</b>: {r.actie}
                  {r.toelichting ? <span class="small muted"> · {r.toelichting}</span> : null}
                </>
              ),
            }))}
          />
          <LogBladeren p={blad} url={(n) => url({ pagina: n === 1 ? null : n })} />
          <p class="small muted">
            Tijden in Nederlandse tijd. Alleen wat jullie team via het partnerportaal deed; wat de klant zelf doet, staat in het logboek van de klant.
          </p>
        </section>
      )}
    </Layout>
  );
}
