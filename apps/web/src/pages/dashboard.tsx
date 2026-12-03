/** @jsxImportSource hono/jsx */
import type {
  AssetDetail,
  AssetFindingDetail,
  AssetOplossingen,
  FindingOplossing,
  BillingOverview,
  Dashboard,
  DashboardAction,
  DashboardAsset,
  DnsHostResult,
  Domain,
  DomainImpact,
  DomainOverview,
  DomainScanInfo,
  DomeinStand,
  Level,
  SysteemRegister,
  TrendPoint,
} from '@qbicle/platform';
import { actiesFilterUrl, URGENTIE_WOORDEN, PLATFORM_KEUZES, platformLabel, type PlatformKeuze, type WebPartner, type WebsitePlatform } from '@qbicle/platform';
import { ASSET_GROUPS, AUTO_DNS_CHECK_MINUTES, DEMO_DOMAIN, dekkingVoor, dnsControleTekst, FOR_WHO_LABELS, TXT_LABEL, ZELF_TE_DOEN, type Dekking, type DekkingOverzicht } from '@qbicle/platform';
import type { Child } from 'hono/jsx';
import { KOPPELINGEN, type KoppelingStand } from '@qbicle/koppelingen';
import { LijstBediening, LijstGroep } from './lijstbediening.tsx';
import { ASSET_INDELINGEN, ASSET_SORTERINGEN, ASSET_STATUS, ASSET_STATUSSEN, filterAssets, groepeerAssets, groepZin, heeftLijstFilter, sorteerAssets, statusVan, telPerStatus, type LijstFilter } from '@qbicle/platform';
import { Controle, controleTijd, datum, datumTijd, euroKort, FormError, Layout, tijd, Status, Waarom, type NavOrg, type PageUser } from '../layout.tsx';
import { DomeinScanBlok } from './scan.tsx';
import { Gemeten, OplosBlok } from './oplossen.tsx';
import { ChecklistVoortgang } from './acties.tsx';
import type { Checklist, Pakketgrens, Startgids } from '@qbicle/platform';
import { StartgidsKaart } from './startgids.tsx';
import { ontwerpV08Aan } from '../ontwerp.ts';
import { groetVoor, VandaagGedaan, VerdeeldeBalk } from './overzicht-v08.tsx';
import { QbicleKijktMee } from './bewaking.tsx';
import type { BewakingOverzicht } from '@qbicle/platform';
import { ShodanBron, VIA_SHODAN_DNS } from './bron.tsx';
import { softwareSamenvatting, WebProfielSectie } from './webprofiel.tsx';
import { AssetTabs, kiesTab, type AssetOnderdeel } from './assettabs.tsx';
import { ToegankelijkheidSectie, toegankelijkheidTab } from './toegankelijkheid.tsx';
import { VindbaarheidSectie, vindbaarheidTab } from './vindbaarheid.tsx';
import { WpSignalenSectie } from './wpsignalen.tsx';
import { PersoonsgegevensSectie, WordPressPluginSectie, WpKoppelSectie } from './wpplugin.tsx';
import { MailbeschermingSectie, NagemaaktKeuze } from './mailbescherming.tsx';
import type { NagemaaktBeoordeling, NagemaaktOverzicht, WpKoppeling } from '@qbicle/platform';
import type { NagemaaktDomein } from '@qbicle/scanner';
import type { MailbeschermingRegel } from '@qbicle/koppelingen';

/**
 * Het klantdashboard (Licht-stijl, designsysteem in static/qbicle.css): bovenaan de
 * stand van zaken (scanring, één zin, één knop), dan direct aandacht, alles in beeld
 * als tegels, en de geschiedenis ingeklapt. Alles server-side; geen inline stijl of script (CSP).
 */

type Ctx = { user: PageUser; org: NavOrg };

const LEVEL_LABEL: Record<Level, string> = { crit: 'Urgent', warn: 'Aandacht', unk: 'Onbekend', info: 'Ter info', ok: 'In orde' };
const CERTAINTY_LABEL: Record<string, string> = {
  vastgesteld: 'Gemeten',
  opgegeven: 'Door jou opgegeven',
  mogelijk: 'Mogelijk',
  onbekend: 'Niet vast te stellen',
};
const CERTAINTY_UITLEG: Record<string, string> = {
  vastgesteld: 'We hebben dit zelf gemeten. Dat zegt hoe zeker de meting is, niet hoe groot het risico is.',
  opgegeven: 'Dit heb je zelf aan ons doorgegeven.',
  mogelijk: 'We zien sterke aanwijzingen, maar konden het niet helemaal vaststellen.',
  onbekend: 'We konden dit niet controleren. Dat betekent niet dat het in orde is.',
};
const EXPOSURE_LABEL: Record<string, string> = {
  internet: 'Bereikbaar vanaf internet',
  cloud: 'In de cloud',
  intern: 'Alleen in het eigen netwerk',
  onbekend: 'Onbekend',
};

function bandLevel(key: string): Level {
  return key === 'direct' || key === 'hoog' ? 'crit' : key === 'aandacht' ? 'warn' : 'ok';
}

function kort(d: Date | string): string {
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
}

/** Kalenderdag in Nederlandse tijd, voor "vandaag" en "gisteren". */
function dag(d: Date | string): string {
  return new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
}

function wanneer(d: Date | string, now = new Date()): string {
  const t = tijd(d);
  if (dag(d) === dag(now)) return `vandaag ${t}`;
  if (dag(d) === dag(new Date(now.getTime() - 86400000))) return `gisteren ${t}`;
  return `${kort(d)} ${t}`;
}

// Dashboard ---------------------------------------------------------------------------------

/**
 * Een extra sectie onder "Alles in beeld", naast de assetsoorten: bijvoorbeeld
 * koppelingen of het register bedrijfskritische systemen. De route bouwt hem op,
 * zodat elk onderdeel zijn eigen gegevens aanlevert zonder dat deze pagina ze kent.
 */
export interface DashSection {
  key: string;
  label: string;
  uitleg: string;
  count: number;
  /** null: nog niets om te beoordelen (grijs, "nog niet gekoppeld" e.d.). */
  level: Level | null;
  /** Korte status op de tegel, bijvoorbeeld "2 met aandacht" of "Nog niet gekoppeld". */
  status: string;
  /** Detailpagina van dit onderdeel (klik op de tegel). */
  href: string;
  /** Eén duidelijke knop: Bekijk, Koppel of Voeg toe. */
  knop: { label: string; href: string };
  /** Eén regel uitleg onder het aantal. */
  toelichting: string;
  /** Wat het getal telt ("systemen", "koppelingen"). */
  eenheid: [string, string];
}

export function DashboardPage(
  props: Ctx & { d: Dashboard; b: BillingOverview | null; demo: boolean; extra?: DashSection[]; gekoppeld?: string[]; alBekend?: boolean; checklist?: Checklist; gids?: Startgids; magWijzigen?: boolean; bewaking?: Child; bewakingData?: BewakingOverzicht; itPartner?: { kaart: Child; bovenaan: boolean } },
) {
  const { d, org, b } = props;
  const base = `/o/${org.id}`;
  const dek = dekkingVoor(d, props.gekoppeld ?? [], base);
  // Ontwerp v0.8 stap 2 (docs/ontwerp-v08.md): indeling van klantdemo v2, alleen met de vlag en bewakingsgegevens.
  const v08 = ontwerpV08Aan(org.id) && Boolean(props.bewakingData);
  const bw = props.bewakingData;
  return (
    <Layout title="Overzicht" user={props.user} org={org} active="overzicht">
      <div class="dash-head">
        <div class="intro">
          {v08 ? <p class="groet">{groetVoor()}</p> : null}
          <h1>{org.name}</h1>
          {v08 && bw ? (
            <p class="small">
              <QbicleKijktMee b={bw} />
            </p>
          ) : null}
          {d.perDomein.length ? <DomeinenKort perDomein={d.perDomein} base={base} /> : null}
          <p class="small">
            {d.lastScanAt ? `Laatst bijgewerkt ${wanneer(d.lastScanAt)}` : 'Nog geen scan afgerond'}
            {` · ${scanPlanText(d)}`}
          </p>
        </div>
      </div>

      {props.alBekend ? (
        <p class="melding ok" role="status">
          Je had al een organisatie met de naam <b class="break">{org.name}</b>. We hebben geen tweede aangemaakt: je werkt gewoon verder in deze. Je pakket
          wijzig je bij <a href={`${base}/abonnement`}>Abonnement</a>.
        </p>
      ) : null}

      {b?.toegang === 'betaling_nodig' ? (
        <p class="melding warn">
          Je proef is voorbij.{' '}
          {b.magBeheren ? <a href={`${base}/abonnement`}>Betaal om je overzicht te houden.</a> : 'Vraag de eigenaar van het account om te betalen.'}
        </p>
      ) : null}

      <VoorbeeldMelding namen={d.domains.namen} base={base} magVerwijderen={props.demo} />

      {/* Nog te bevestigen IT-partner: bovenaan, zodat de eigenaar het meteen ziet. */}
      {props.itPartner?.bovenaan ? props.itPartner.kaart : null}

      {/* Vóór de eerste scan is Aan de slag de stand van zaken: niet twee keer "Voeg je domein toe". */}
      {d.hasData || !props.gids ? <Stand d={d} dek={dek} base={base} zonderKerncijfers={v08} /> : null}
      {v08 && bw && d.hasData ? <VandaagGedaan b={bw} base={base} /> : null}
      {v08 && d.hasData ? <VerdeeldeBalk d={d} base={base} /> : null}
      {props.gids ? <StartgidsKaart g={props.gids} orgId={org.id} magWijzigen={Boolean(props.magWijzigen)} /> : null}

      {d.meldingen.length ? <Waarschuwingen meldingen={d.meldingen} /> : null}

      {d.hasData ? (
        <div class="ov-rij">
          <AandachtKort d={d} base={base} checklist={props.checklist} />
          <VerloopCard trend={d.trend} />
        </div>
      ) : props.gids ? (
        props.demo ? <DemoForm base={base} /> : null
      ) : (
        <EmptyState base={base} demo={props.demo} />
      )}

      {v08 && d.hasData ? null : (props.bewaking ?? null)}

      {props.itPartner && !props.itPartner.bovenaan ? props.itPartner.kaart : null}

      <AllesCard d={d} base={base} extra={props.extra ?? []} dek={dek} />

      {d.hasData ? (
        <div class="ov-rij drie">
          <ChangesCard d={d} base={base} />
          <VervalCard d={d} base={base} />
          <ActivityCard d={d} base={base} />
        </div>
      ) : null}
      {d.hasData && props.demo ? <DemoForm base={base} again /> : null}
    </Layout>
  );
}

/**
 * Eén zin over de domeinen in de kop, met één link. Geen lijst met namen: die
 * staat op de pagina Domeinen (Erik, 30-11). In orde = bevestigd, gescand en
 * niets open; niet gecontroleerd telt nooit als in orde.
 */
export function domeinenZin(perDomein: DomeinStand[]): { getal: string; rest: string; level: Level } {
  const n = perDomein.length;
  const urgent = perDomein.filter((x) => x.stand === 'urgent').length;
  const aandacht = urgent + perDomein.filter((x) => x.stand === 'aandacht').length;
  const inOrde = perDomein.filter((x) => x.stand === 'in_orde').length;
  const dom = n === 1 ? 'domein' : 'domeinen';
  if (aandacht) return { getal: aandacht === n ? String(n) : `${aandacht} van de ${n}`, rest: `${dom} ${aandacht === 1 ? 'vraagt' : 'vragen'} aandacht`, level: urgent ? 'crit' : 'warn' };
  if (inOrde === n) return { getal: String(n), rest: `${dom} in orde`, level: 'ok' };
  if (inOrde === 0) return { getal: String(n), rest: `${dom} nog niet gecontroleerd`, level: 'unk' };
  return { getal: `${inOrde} van de ${n}`, rest: `${dom} in orde`, level: 'unk' };
}

function DomeinenKort(props: { perDomein: DomeinStand[]; base: string }) {
  const z = domeinenZin(props.perDomein);
  return (
    <p class="kop-domeinen">
      <span class={`kd-${z.level}`}>
        <b>{z.getal}</b> {z.rest}
      </span>
      <a href={`${props.base}/assets?onderdeel=domeinen`}>Bekijk domeinen</a>
    </p>
  );
}

/** "Volgende controle 4 dec 09:30", in de kop en in elke lege sectie. */
function scanPlanText(d: Dashboard): string {
  const p = d.scanPlan;
  if (p.status === 'geen_domein') return 'Voeg een domein toe om te starten';
  if (p.status === 'niet_bevestigd') return 'Eerste scan zodra je domein is bevestigd';
  if (p.status === 'bezig') return 'Scan loopt nu';
  if (p.status === 'eerste') return 'Eerste scan staat in de wachtrij';
  return `Volgende controle ${p.volgende && p.volgende.getTime() > Date.now() ? wanneer(p.volgende) : 'binnenkort'}`;
}

function volgendeStap(d: Dashboard, dek: DekkingOverzicht, base: string): Dashboard['nextStep'] {
  const s = d.nextStep;
  // Niets gevonden is geen "alles in orde" zolang we maar een deel bekeken hebben.
  if (s.title === 'Alles in orde' && dek.onvolledig) {
    const eerste = dek.onderdelen.find((o) => o.dekking !== 'volledig' && o.actie);
    return {
      title: 'Maak je beeld compleet',
      text: `In wat we bekeken vonden we niets dat je nu moet oppakken. Maar we controleerden pas ${dek.volledig} van de ${dek.totaal} onderdelen volledig. ${eerste ? `${eerste.nietGekeken ?? ''}` : ''}`.trim(),
      href: eerste?.actie?.href ?? `${base}/koppelingen`,
      label: eerste?.actie?.label ?? 'Naar koppelingen',
    };
  }
  return s;
}

function Delta(props: { now: number; before: number | null }) {
  if (props.before === null) return <span class="small">Nog geen vergelijking</span>;
  const diff = props.now - props.before;
  if (diff === 0) return <span class="small">Gelijk aan 30 dagen geleden</span>;
  // Lager is beter: een daling is groen.
  return (
    <span class={`delta ${diff < 0 ? 'down' : 'up'}`}>
      <span aria-hidden="true">{diff < 0 ? '▼' : '▲'}</span> {Math.abs(diff)} {diff < 0 ? 'lager' : 'hoger'} dan 30 dagen geleden
    </span>
  );
}

/**
 * Het label bij het getal. De urgentie telt alles bij elkaar op, dus veel kleine punten kunnen
 * samen boven 75 komen terwijl geen enkele actie urgent is. Dan zeggen we niet "Direct oppakken"
 * (en kleuren we niet rood), maar "Veel open punten" (Erik, 30-11).
 */
export function bandVoorStand(b: { key: string; label: string }, level: Level, urgenteActie: boolean): { label: string; level: Level } {
  if (level !== 'crit' || urgenteActie) return { label: b.label, level };
  return { label: b.key === 'direct' ? 'Veel open punten' : b.label, level: 'warn' };
}

/** Org-id uit de basis-URL "/o/<id>", voor actiesFilterUrl uit @qbicle/platform. */
const orgVan = (base: string) => base.replace(/^\/o\//, '');

/** Open acties per urgentie, zoals ze samen het getal maken. Onbekend telt mee bij ter info. */
export function actiesPerUrgentie(actions: Pick<DashboardAction, 'level'>[]): { crit: number; warn: number; info: number } {
  const crit = actions.filter((a) => a.level === 'crit').length;
  const warn = actions.filter((a) => a.level === 'warn').length;
  return { crit, warn, info: actions.length - crit - warn };
}

/**
 * De ene zin bij het getal (ontwerpregel 1). Zegt wat het getal is, welke kant goed is en
 * waar het vandaan komt, zodat ring, acties en cijfers één verhaal zijn (Erik, 1-12).
 */
export function scoreZin(urgentie: number, acties: number): string {
  if (!acties) return `Urgentie ${urgentie} van 100. We vonden niets dat je nu moet oppakken.`;
  return `Hoe hoger, hoe eerder je iets moet doen. Dit getal komt uit je ${acties === 1 ? 'ene open actie' : `${acties} open acties`}.`;
}

/**
 * Stand van zaken als één verhaal (Erik 1-12: "je ziet een cirkel, maar wat is dit?").
 * Links het getal met één zin; rechts de actie die het getal het meest verlaagt, met hoeveel;
 * onderaan de open acties per urgentie, samen het getal, elk klikbaar naar de gefilterde lijst.
 * De ring heeft nog maar één betekenis: hoe vol, hoe urgenter. Dekking per onderdeel staat
 * bij de tegels (gearceerd), niet meer in de ring.
 */
function Stand(props: { d: Dashboard; dek: DekkingOverzicht; base: string; zonderKerncijfers?: boolean }) {
  const { d, dek, base } = props;
  const s = volgendeStap(d, dek, base);
  const band = bandLevel(d.band.key);
  // Een lage score bij een onvolledig beeld is geen geruststelling.
  const geruststellend = band === 'ok' || band === 'unk';
  const eerlijk = bandVoorStand(d.band, band, d.actions.some((x) => x.level === 'crit'));
  const lvl: Level = geruststellend && dek.onvolledig ? 'unk' : eerlijk.level;
  const bandLabel = geruststellend && dek.onvolledig ? 'Nog onvolledig beeld' : eerlijk.label;
  const a = s.actie;
  const top = a ? d.actions.find((x) => x.key === a.key) : undefined;
  const na = top?.urgentieNa;
  const daalt = d.hasData && na !== undefined && na < d.urgency;
  const eerste = a?.assets[0];
  return (
    <section class="stand" aria-labelledby="volgende-stap">
      <div class="stand-score">
        <p class="eyebrow">Urgentie</p>
        <Ring urgentie={d.hasData ? d.urgency : null} level={lvl} band={bandLabel} />
        {d.hasData ? (
          <div class="stand-band">
            <Status kind={lvl}>{bandLabel}</Status>
            <Delta now={d.urgency} before={d.urgencyBefore} />
          </div>
        ) : null}
        {d.hasData ? <p class="ring-uitleg">{scoreZin(d.urgency, d.actions.length)}</p> : <p class="ring-uitleg">Na je eerste scan staat hier hoe urgent het is.</p>}
        {d.hasData ? <Waarom artikel="score-uitleg">Hoe rekenen we dit?</Waarom> : null}
      </div>
      <div class="stand-tekst">
        {a ? (
          <p class="stand-kop">
            <span class="eyebrow">{daalt ? 'Dit verlaagt je urgentie het meest' : a.totaal > 1 ? `Belangrijkste actie, 1 van ${a.totaal}` : 'Je enige actie'}</span>
          </p>
        ) : null}
        <h2 id="volgende-stap">{s.title}</h2>
        {daalt ? (
          <p class="stand-effect">
            Lost je dit op, dan daalt je urgentie van <b>{d.urgency}</b> naar <b>{na}</b>.
          </p>
        ) : null}
        {a ? <p class="stand-waarom">{a.waarom}</p> : null}
        {a && eerste ? (
          <p class="stand-voor">
            Gaat over{' '}
            <a class="break" href={`${base}/assets/${eerste.id}`}>
              {eerste.label}
            </a>
            <span>{` (${eerste.soort.toLowerCase()}, ${(EXPOSURE_LABEL[eerste.exposure] ?? 'onbekend').toLowerCase()})`}</span>
            {a.assets.length > 1 ? ` en ${a.assets.length - 1} meer` : ''}
            {top ? ` · ${ZELF_TE_DOEN.has(top.key) ? 'Kun je zelf' : FOR_WHO_LABELS[top.forWho]}` : ''}
          </p>
        ) : s.voor ? (
          <p class="stand-voor">
            Gaat over <b class="break">{s.voor}</b>
          </p>
        ) : null}
        {a ? null : <p>{s.text}</p>}
        <div class="stand-knoppen">
          <a class="btn" href={s.href}>
            {s.label}
          </a>
          {a && a.totaal > 1 ? <a href={actiesFilterUrl(orgVan(base))}>Alle {a.totaal} acties</a> : null}
        </div>
      </div>
      {d.hasData && !props.zonderKerncijfers ? <Kerncijfers d={d} base={base} /> : null}
    </section>
  );
}

/** Eén meter: hoe voller de boog, hoe urgenter. Kleur volgt de band; geen tweede betekenis. */
function Ring(props: { urgentie: number | null; level: Level; band: string }) {
  const R = 66;
  const C = 2 * Math.PI * R;
  const deel = props.urgentie === null ? 0 : Math.max(0, Math.min(100, props.urgentie)) / 100;
  const label = props.urgentie === null ? 'Nog geen urgentie: er is nog niets gecontroleerd.' : `Urgentie ${props.urgentie} van 100: ${props.band.toLowerCase()}. Hoe hoger, hoe eerder je iets moet doen.`;
  return (
    <div class="ring">
      <svg viewBox="0 0 168 168" role="img" aria-label={label}>
        <circle class="ring-spoor" cx="84" cy="84" r={R} />
        {deel > 0 ? (
          <circle
            class={`ring-meter lvl-${props.level}`}
            cx="84"
            cy="84"
            r={R}
            stroke-dasharray={`${(C * deel).toFixed(2)} ${C.toFixed(2)}`}
            transform="rotate(-90 84 84)"
          />
        ) : null}
        <text class="ring-getal" x="84" y="94" text-anchor="middle">
          {props.urgentie === null ? '–' : String(props.urgentie)}
        </text>
        <text class="ring-eenheid" x="84" y="116" text-anchor="middle">
          {props.urgentie === null ? 'nog geen score' : 'van 100'}
        </text>
      </svg>
    </div>
  );
}

/** Dag en maand, voor de as van een grafiek. */
function asDatum(d: Date | string): string {
  return kort(d);
}

/**
 * Verloop over 12 weken als twee kleine grafieken onder elkaar (elk een eigen as, geen dubbele as):
 * de urgentie (lijn, 0 tot 100) en het aantal open acties (staafjes). Eén reeks per grafiek,
 * dus geen legenda; de kop noemt hem. Zweven toont de waarde, een tabel staat eronder.
 */
function VerloopCard(props: { trend: TrendPoint[] }) {
  const t = props.trend;
  const W = 640;
  const pad = { l: 44, r: 40, t: 12, b: 24 };
  const iw = W - pad.l - pad.r;
  const x = (i: number) => pad.l + (t.length <= 1 ? iw : (i / (t.length - 1)) * iw);
  const ticks = t.length > 2 ? [0, Math.floor((t.length - 1) / 2), t.length - 1] : t.map((_, i) => i);
  const asLabels = (H: number) =>
    ticks.map((i) => (
      <text class="trend-axis" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === t.length - 1 ? 'end' : 'middle'}>
        {asDatum(t[i]!.at)}
      </text>
    ));

  // Urgentie: lijn.
  const H1 = 150;
  const ih1 = H1 - pad.t - pad.b;
  const y1 = (v: number) => pad.t + ih1 - (v / 100) * ih1;
  const path = t.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y1(p.urgency).toFixed(1)}`).join(' ');
  const area = t.length ? `${path} L${x(t.length - 1).toFixed(1)},${y1(0)} L${x(0).toFixed(1)},${y1(0)} Z` : '';
  const last = t.at(-1);

  // Open acties: staafjes met afgeronde bovenkant, vanaf de basislijn.
  const H2 = 120;
  const ih2 = H2 - pad.t - pad.b;
  const maxA = Math.max(4, ...t.map((p) => p.acties));
  const stap = Math.max(1, Math.ceil(maxA / 2));
  const top = stap * 2;
  const y2 = (v: number) => pad.t + ih2 - (v / top) * ih2;
  const slot = t.length > 1 ? iw / (t.length - 1) : iw;
  const bw = Math.max(6, Math.min(22, slot - 6));
  const bx = (i: number) => Math.min(Math.max(x(i) - bw / 2, pad.l), W - pad.r - bw);
  const r = Math.min(4, bw / 2);
  const bar = (i: number, v: number) => {
    const h = y2(0) - y2(v);
    if (h <= 0) return '';
    const x0 = bx(i);
    const rr = Math.min(r, h);
    return `M${x0},${y2(0)} V${y2(v) + rr} Q${x0},${y2(v)} ${x0 + rr},${y2(v)} H${x0 + bw - rr} Q${x0 + bw},${y2(v)} ${x0 + bw},${y2(v) + rr} V${y2(0)} Z`;
  };

  return (
    <section class="card verloop" id="verloop" aria-labelledby="verloop-kop">
      <div class="row between">
        <h2 id="verloop-kop">Verloop</h2>
        <span class="small">laatste 12 weken</span>
      </div>
      {t.length < 2 ? (
        <p class="leeg-grafiek">
          Na de volgende wekelijkse controle zie je hier hoe je urgentie en het aantal open acties veranderen. We tonen alleen wat we echt gemeten hebben.
        </p>
      ) : (
        <>
          <figure class="grafiek">
            <figcaption>
              <b>Urgentie</b> <span class="small">0 tot 100, lager is beter</span>
            </figcaption>
            <svg class="trend" viewBox={`0 0 ${W} ${H1}`} role="img" aria-label={`Urgentie van ${t[0]!.urgency} naar ${last!.urgency} in ${t.length - 1} weken`}>
              {[50, 100].map((v) => (
                <g>
                  <line class="trend-grid" x1={pad.l} x2={W - pad.r} y1={y1(v)} y2={y1(v)} />
                  <text class="trend-axis" x={pad.l - 6} y={y1(v) + 4} text-anchor="end">
                    {v}
                  </text>
                </g>
              ))}
              <line class="trend-base" x1={pad.l} x2={W - pad.r} y1={y1(0)} y2={y1(0)} />
              <path class="trend-area" d={area} />
              <path class="trend-line" d={path} />
              {asLabels(H1)}
              {t.map((p, i) => (
                <g class="trend-pt">
                  <circle class="trend-hit" cx={x(i)} cy={y1(p.urgency)} r="12">
                    <title>{`Week van ${asDatum(p.at)}: urgentie ${p.urgency}`}</title>
                  </circle>
                  <circle class="trend-dot" cx={x(i)} cy={y1(p.urgency)} r="4" />
                </g>
              ))}
              <circle class="trend-end" cx={x(t.length - 1)} cy={y1(last!.urgency)} r="5" />
              <text class="trend-endlabel" x={x(t.length - 1) + 9} y={y1(last!.urgency) + 4}>
                {last!.urgency}
              </text>
            </svg>
          </figure>
          <figure class="grafiek">
            <figcaption>
              <b>Open acties</b> <span class="small">aantal per week</span>
            </figcaption>
            <svg class="trend" viewBox={`0 0 ${W} ${H2}`} role="img" aria-label={`Open acties van ${t[0]!.acties} naar ${last!.acties}`}>
              {[stap, top].map((v) => (
                <g>
                  <line class="trend-grid" x1={pad.l} x2={W - pad.r} y1={y2(v)} y2={y2(v)} />
                  <text class="trend-axis" x={pad.l - 6} y={y2(v) + 4} text-anchor="end">
                    {v}
                  </text>
                </g>
              ))}
              {t.map((p, i) => (
                <g class="staaf">
                  <path class={`staaf-vul${i === t.length - 1 ? ' nu' : ''}`} d={bar(i, p.acties)} />
                  <rect class="trend-hit" x={bx(i) - 3} y={pad.t} width={bw + 6} height={ih2}>
                    <title>{`Week van ${asDatum(p.at)}: ${meervoud(p.acties, 'open actie', 'open acties')}`}</title>
                  </rect>
                </g>
              ))}
              <line class="trend-base" x1={pad.l} x2={W - pad.r} y1={y2(0)} y2={y2(0)} />
              <text class="trend-endlabel" x={bx(t.length - 1) + bw + 6} y={y2(last!.acties) + 4}>
                {last!.acties}
              </text>
              {asLabels(H2)}
            </svg>
          </figure>
          <details class="more">
            <summary>Toon als tabel</summary>
            <table class="table">
              <thead>
                <tr>
                  <th>Week</th>
                  <th class="num">Urgentie</th>
                  <th class="num">Open acties</th>
                </tr>
              </thead>
              <tbody>
                {t.map((p) => (
                  <tr>
                    <td>{datum(p.at)}</td>
                    <td class="num">{p.urgency}</td>
                    <td class="num">{p.acties}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

function ChangesCard(props: { d: Dashboard; base: string }) {
  const { d } = props;
  return (
    <section class="card" id="veranderd" aria-labelledby="veranderd-kop">
      <h2 id="veranderd-kop">Veranderingen</h2>
      <p class="small">De afgelopen 30 dagen</p>
      {d.resolved.length === 0 && d.added.length === 0 ? <p class="small">Geen veranderingen in de afgelopen 30 dagen.</p> : null}
      {d.resolved.length ? (
        <div class="stack-sm">
          <p class="kpi-label">Opgelost ({d.resolved.length})</p>
          <ul class="list">
            {d.resolved.slice(0, 3).map((r) => (
              <li class="list-item">
                <span class="check" aria-hidden="true">✓</span>
                <div class="stack-xs">
                  <p>{r.title}</p>
                  <p class="small">
                    <a href={`${props.base}/assets/${r.asset.id}`}>{r.asset.label}</a> · {wanneer(r.at)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {d.added.length ? (
        <div class="stack-sm">
          <p class="kpi-label">Nieuw gevonden ({d.added.length})</p>
          <ul class="list">
            {d.added.slice(0, 3).map((r) => (
              <li class="list-item">
                <span class="dot lvl-warn" aria-hidden="true"></span>
                <div class="stack-xs">
                  <p>{r.title}</p>
                  <p class="small">
                    <a href={`${props.base}/assets/${r.asset.id}`}>{r.asset.label}</a> · {wanneer(r.at)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function ActivityCard(props: { d: Dashboard; base: string }) {
  if (!props.d.activity.length) return null;
  return (
    <section class="card" aria-labelledby="activiteit-kop">
      <div class="row between">
        <h2 id="activiteit-kop">Activiteit</h2>
        <a class="small" href={`${props.base}/logboek`}>
          Hele logboek
        </a>
      </div>
      <ul class="timeline">
        {props.d.activity.slice(0, 6).map((a) => (
          <li>
            <span class="small">{wanneer(a.at)}</span>
            {a.href ? <a href={a.href}>{a.text}</a> : <span>{a.text}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * De open acties per urgentie: samen maken ze het getal (Erik 1-12: de blokken hadden geen
 * verband). Elk blok is één knop naar Acties, gefilterd op precies die acties. Opgelost staat
 * erbij als voortgang en opent de veranderingen.
 */
export function kerncijferItems(d: Dashboard, base: string): { getal: number; label: string; sub: string; href: string; lvl: Level | 'opgelost' }[] {
  const n = actiesPerUrgentie(d.actions);
  return [
    { getal: n.crit, label: 'nu doen', sub: n.crit ? 'deze week oppakken' : 'niets dringends', href: actiesFilterUrl(orgVan(base), { urgentie: 'crit' }), lvl: 'crit' },
    { getal: n.warn, label: 'binnenkort', sub: 'in de komende weken', href: actiesFilterUrl(orgVan(base), { urgentie: 'warn' }), lvl: 'warn' },
    { getal: n.info, label: 'mag wachten', sub: 'als je toch bezig bent', href: actiesFilterUrl(orgVan(base), { urgentie: 'info' }), lvl: 'info' },
    { getal: d.counts.resolved, label: 'opgelost', sub: 'in 30 dagen', href: '#veranderd', lvl: 'opgelost' },
  ];
}

function Kerncijfers(props: { d: Dashboard; base: string }) {
  const { d, base } = props;
  const items = kerncijferItems(d, base);
  return (
    <div class="stand-acties">
      <p class="stand-acties-kop">
        {d.actions.length ? (
          <>
            Je <a href={actiesFilterUrl(orgVan(base))}>{meervoud(d.actions.length, 'open actie', 'open acties')}</a>, samen goed voor de {d.urgency}
          </>
        ) : (
          'Geen open acties'
        )}
      </p>
      <ul class="kerncijfers" aria-label="Open acties per urgentie">
        {items.map((k) => (
          <li>
            <a href={k.href} class={`kc kc-${k.lvl}${k.getal ? '' : ' kc-nul'}`}>
              <b>{k.getal}</b>
              <span>{k.label}</span>
              <small>{k.sub}</small>
              <span class="kc-pijl" aria-hidden="true">
                →
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Korte zin onder het dekkingsgetal: wat er nog mist, zonder geruststellende taal. */
export function dekkingSub(dek: DekkingOverzicht): string {
  const delen = [dek.deels ? `${dek.deels} gedeeltelijk` : '', dek.niet ? `${dek.niet} nog niet` : ''].filter(Boolean);
  return delen.length ? delen.join(', ') : 'alle onderdelen';
}

/** Waarschuwingen: kort, één regel per melding, met één link. Urgent eerst. */
function Waarschuwingen(props: { meldingen: Dashboard['meldingen'] }) {
  const order: Record<Level, number> = { crit: 0, warn: 1, unk: 2, info: 3, ok: 4 };
  const lijst = [...props.meldingen].sort((x, y) => order[x.level] - order[y.level]);
  return (
    <section class="waarschuwingen" aria-label="Waarschuwingen">
      <ul>
        {lijst.map((m) => (
          <li class={`wl-${m.level}`}>
            <span class={`dot lvl-${m.level}`} aria-hidden="true"></span>
            <p>{m.text}</p>
            {m.href ? (
              <a class="small" href={m.href}>
                {m.linkText ?? 'Bekijken'}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Wat nu aandacht vraagt: maximaal vijf korte regels; de details staan op de pagina Acties. */
function AandachtKort(props: { d: Dashboard; base: string; checklist?: Checklist }) {
  const { d, base } = props;
  const top = d.actions.slice(0, 5);
  return (
    <section class="card aandacht-kort" id="acties" aria-labelledby="aandacht-kop">
      <div class="row between">
        <h2 id="aandacht-kop">Wat nu aandacht vraagt</h2>
        {d.actions.length ? <a href={`${base}/acties`}>Alle {meervoud(d.actions.length, 'actie', 'acties')}</a> : null}
      </div>
      {props.checklist && (props.checklist.summary.total || props.checklist.summary.genegeerd) ? (
        <ChecklistVoortgang s={props.checklist.summary} href={`${base}/acties`} />
      ) : null}
      {top.length === 0 ? (
        <p class="melding ok">We vonden niets dat je nu moet oppakken. We blijven alles bewaken.</p>
      ) : (
        <ol class="kort-lijst">
          {top.map((a) => (
            <li>
              <a href={a.assets[0] ? `${base}/assets/${a.assets[0].id}?uitleg=${encodeURIComponent(a.key)}#uitleg` : `${base}/acties`}>
                <Status kind={a.level}>{URGENTIE_WOORDEN[a.level].tekst}</Status>
                <span class="kort-titel">{a.title}</span>
                <span class="kort-meta">
                  {a.assets[0] ? <span class="kort-asset">{a.assets[0].label}</span> : null}
                  {a.assets.length > 1 ? ` en ${a.assets.length - 1} meer` : ''}
                  {' · '}
                  {ZELF_TE_DOEN.has(a.key) ? 'Kun je zelf' : FOR_WHO_LABELS[a.forWho]}
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
      {d.actions.length > top.length ? (
        <a class="btn secondary klein" href={`${base}/acties`}>
          Bekijk alle acties
        </a>
      ) : null}
    </section>
  );
}

function dagenTot(op: Date, now = new Date()): number {
  return Math.round((new Date(dag(op)).getTime() - new Date(dag(now)).getTime()) / 86400000);
}

/** Aankomende einddatums, eerstvolgende eerst. Alleen wat we echt gezien hebben. */
function VervalCard(props: { d: Dashboard; base: string }) {
  const lijst = props.d.vervaldatums.slice(0, 5);
  return (
    <section class="card" aria-labelledby="verval-kop">
      <h2 id="verval-kop">Binnenkort verlopen</h2>
      <p class="small">Certificaten (het slotje in de browser)</p>
      {lijst.length === 0 ? (
        <p class="small">We kennen nog geen einddatums. Na de volgende controle zie je hier wanneer certificaten verlopen.</p>
      ) : (
        <ul class="list">
          {lijst.map((v) => {
            const n = dagenTot(v.op);
            const lvl: Level = n <= 14 ? 'crit' : n <= 30 ? 'warn' : 'ok';
            return (
              <li class="list-item">
                <span class={`dot lvl-${lvl}`} aria-hidden="true"></span>
                <div class="stack-xs">
                  <p>
                    <a href={`${props.base}/assets/${v.asset.id}`}>{v.asset.label}</a>
                  </p>
                  <p class="small">
                    {n < 0 ? `Verlopen op ${datum(v.op)}` : n === 0 ? 'Verloopt vandaag' : `Verloopt over ${meervoud(n, 'dag', 'dagen')}, op ${datum(v.op)}`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Wat een asset is, in één korte regel. Zo lijken "nexpitch.com" (het domein: DNS en
 * e-mailinstellingen) en "nexpitch.com" (de website erop) niet meer op een dubbele regel.
 */
export function assetUitleg(a: { type: string; label: string; ookAls?: string[] | undefined; mx?: { host: string }[] | undefined; inlog?: { omschrijving: string } | undefined; gevondenVia?: string | undefined }): string {
  const basis = assetUitlegBasis(a);
  return a.inlog ? `${basis}${basis ? '. ' : ''}${a.inlog.omschrijving} bereikbaar vanaf internet` : basis;
}

function assetUitlegBasis(a: { type: string; label: string; ookAls?: string[] | undefined; mx?: { host: string }[] | undefined; gevondenVia?: string | undefined }): string {
  if (a.type === 'website' && a.ookAls?.length) {
    return `De website op https://${a.label}. Ook bereikbaar als ${a.ookAls.join(', ')}: die naam stuurt door naar hier, dus we tellen alles één keer.`;
  }
  switch (a.type) {
    case 'domein':
      return 'Het domein zelf: DNS, e-mailbeveiliging en registratie';
    case 'website':
      return `De website op ${/^https?:\/\//.test(a.label) ? a.label : `https://${a.label}`}`;
    case 'subdomein':
      return a.gevondenVia === 'certificaatlogboek'
        ? 'Een naam onder je domein, gevonden in de openbare certificaatlogboeken'
        : a.gevondenVia === VIA_SHODAN_DNS
          ? 'Een naam onder je domein, gevonden in openbare DNS-gegevens'
          : 'Een naam onder je domein';
    case 'certificaat':
      return 'Het beveiligingscertificaat (slotje) van deze naam';
    case 'mailserver':
      return a.mx?.length
        ? `De maildienst van je domein, met ${a.mx.length === 1 ? 'één mailserver' : `${a.mx.length} mailservers`} (MX-records)`
        : 'De server die mail voor je domein ontvangt';
    case 'host':
      return 'Een server of adres dat bij je domein hoort';
    case 'dienst':
      return 'Een dienst die vanaf internet bereikbaar is';
    default:
      return '';
  }
}

/** Label met het platform van een website: "WordPress", "Wix", "Platform onbekend". */
export function PlatformChip(props: { w: WebsitePlatform }) {
  const { w } = props;
  const soort = w.status !== 'herkend' ? 'onbekend' : w.beheer === 'platform' ? 'beheer-platform' : 'zelf';
  const titel = w.status === 'herkend' ? `Platform: ${w.naam}${w.extra ? ` (${w.extra})` : ''}${w.bron ? `. Gezien aan: ${w.bron}` : ''}` : w.updates;
  return (
    <span class={`platform-chip ${soort}`} title={titel}>
      {platformLabel(w)}
    </span>
  );
}

const TYPE_ICOON: Record<string, string> = { domein: 'domeinen', subdomein: 'domeinen', website: 'websites', certificaat: 'websites', mailserver: 'mail', host: 'servers', dienst: 'servers' };

function AssetTable(props: { assets: DashboardAsset[]; base: string }) {
  return (
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Soort</th>
            <th class="hide-sm">Bereikbaar</th>
            <th class="hide-sm">Laatst gezien</th>
            <th class="num">Open</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {props.assets.map((a) => (
            <tr>
              <td>
                <a href={`${props.base}/assets/${a.id}`}>{a.label}</a>
                {a.platform ? <PlatformChip w={a.platform} /> : null}
                {assetUitleg(a) ? <span class="asset-uitleg">{assetUitleg(a)}</span> : null}
              </td>
              <td>
                <span class="asset-soort">
                  <TileIcon name={TYPE_ICOON[a.type] ?? a.group} />
                  {a.typeLabel}
                </span>
              </td>
              <td class="hide-sm">{EXPOSURE_LABEL[a.exposure] ?? a.exposure}</td>
              <td class="hide-sm">{kort(a.lastSeen)}</td>
              <td class="num">{a.openFindings}</td>
              <td>
                <Status kind={a.level}>{ASSET_STATUS[statusVan(a.level)].label}</Status>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const DEKKING_STATUS: Record<Dekking, string> = { niet: 'Niet gecontroleerd', deels: 'Gedeeltelijk', volledig: 'Geen problemen gevonden' };

/** Eenvoudige lijn-iconen per onderdeel (SVG-attributen, geen inline stijl). */
function TileIcon(props: { name: string }) {
  const paths: Record<string, string> = {
    domeinen: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3',
    websites: 'M3 5h18v14H3zM3 9h18M6 7h.01M8.5 7h.01',
    mail: 'M3 6h18v12H3zM3 7l9 6l9-6',
    servers: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
    cloud: 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2A4.5 4.5 0 0 0 7 18',
    netwerk: 'M4 15h16v5H4zM8 17.5h.01M12 15V9M8.5 8.5a5 5 0 0 1 7 0M6 6a8.5 8.5 0 0 1 12 0',
    apparaten: 'M5 5h14v10H5zM3 19h18M10 15v4M14 15v4',
    koppelingen: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
    systemen: 'M12 3l9 5l-9 5l-9-5zM3 13l9 5l9-5M3 17.5l9 5l9-5',
  };
  return (
    <svg class="tile-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[props.name] ?? paths.systemen!} />
    </svg>
  );
}

interface TileProps {
  id: string;
  label: string;
  href: string;
  level: Level | null;
  status: string;
  aantal: string;
  toelichting: string;
  nietGekeken?: string | null;
  knop: { label: string; href: string; primair?: boolean };
  /** Hoe volledig we dit onderdeel bekeken; niet volledig = gearceerd, zodat het nooit op "in orde" lijkt. */
  dekking?: Dekking;
  /** Open acties van dit onderdeel, met een eigen knop naar de gefilterde Acties-pagina. */
  acties?: { aantal: number; href: string };
}

/**
 * Een tegel per onderdeel: icoon, naam, eerlijke status, aantal, één knop. De hele tegel opent
 * het onderdeel (pijl bij de naam laat zien dat hij klikbaar is); het aantal open acties opent
 * Acties, gefilterd op dit onderdeel. Niet volledig gecontroleerd: gearceerde rand bovenaan.
 */
function Tile(p: TileProps) {
  const dek = p.dekking && p.dekking !== 'volledig' ? ` dek-${p.dekking}` : '';
  return (
    <article class={`tile${p.level ? ` lvl-${p.level}` : ' lvl-none'}${dek}`} id={`tegel-${p.id}`}>
      <div class="tile-top">
        <span class="tile-ico">
          <TileIcon name={p.id} />
        </span>
        {p.level ? <Status kind={p.level}>{p.status}</Status> : <span class="tile-niet">{p.status}</span>}
      </div>
      <h3>
        <a class="tile-link" href={p.href}>
          {p.label}
          <span class="tile-pijl" aria-hidden="true">
            →
          </span>
        </a>
      </h3>
      <p class="tile-num">
        {p.aantal}
        {p.acties ? (
          <>
            {' · '}
            <a class={`tile-acties${p.acties.aantal ? '' : ' nul'}`} href={p.acties.href}>
              {meervoud(p.acties.aantal, 'open actie', 'open acties')}
            </a>
          </>
        ) : null}
      </p>
      <p class="small">{p.toelichting}</p>
      {p.nietGekeken ? <p class="small tile-mist">{p.nietGekeken}</p> : null}
      <a class={`btn ${p.knop.primair ? '' : 'secondary '}tile-btn`} href={p.knop.href}>
        {p.knop.label}
      </a>
    </article>
  );
}

const meervoud = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

/** Eerlijke status van een onderdeel: dezelfde voor de tegel en voor zijn boog in de scanring. */
function tegelStatus(g: Dashboard['groups'][number], o: DekkingOverzicht['onderdelen'][number]): { level: Level | null; status: string } {
  if (g.withIssues) return { level: g.level, status: 'Aandacht nodig' };
  if (o.dekking === 'volledig') {
    return g.level === 'unk' ? { level: 'unk', status: 'Deels onbekend' } : { level: 'ok', status: DEKKING_STATUS.volledig };
  }
  return { level: o.dekking === 'deels' ? 'unk' : null, status: DEKKING_STATUS[o.dekking] };
}

/**
 * Alles in beeld: de onderdelen als tegels. Bovenaan één klikbaar getal (hoeveel volledig
 * gecontroleerd) en een balk met legenda; de uitleg over "niet gecontroleerd" staat op de
 * tegel zelf (gearceerd + wat we nog niet zagen + knop), niet meer als losse alinea (Erik 1-12).
 */
function AllesCard(props: { d: Dashboard; base: string; extra: DashSection[]; dek: DekkingOverzicht }) {
  const { d, base, dek } = props;
  const pct = (n: number) => `${Math.round((n / dek.totaal) * 100)}`;
  return (
    <section class="card alles" aria-labelledby="alles-kop">
      <div class="alles-kop">
        <div>
          <h2 id="alles-kop">Alles in beeld</h2>
          <p class="small">
            Je {dek.totaal} onderdelen. Klik op een onderdeel om te zien wat erbij hoort.
            {d.counts.assets ? (
              <>
                {' '}
                <a href={`${base}/assets`}>Wat we voor je bewaken ({d.counts.assets})</a>
              </>
            ) : null}
          </p>
        </div>
        <a class="alles-dekking" href={`${base}/dekking`}>
          <b class={dek.onvolledig ? 'kc-unk' : undefined}>
            {dek.volledig}/{dek.totaal}
          </b>
          <span>onderdelen volledig gecontroleerd</span>
          <small>{dekkingSub(dek)} · wat telt mee →</small>
        </a>
      </div>
      <div class="dekking" role="group" aria-label={`We hebben ${dek.volledig} van de ${dek.totaal} onderdelen volledig gecontroleerd${dek.deels ? `, ${dek.deels} gedeeltelijk` : ''}${dek.niet ? ` en ${dek.niet} nog niet` : ''}.`}>
        <svg class="dekking-bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
          <rect class="db-niet" x="0" y="0" width="100" height="8" />
          <rect class="db-deels" x="0" y="0" width={pct(dek.volledig + dek.deels)} height="8" />
          <rect class="db-vol" x="0" y="0" width={pct(dek.volledig)} height="8" />
        </svg>
        <p class="small dekking-legenda">
          <span class="lg lg-vol"></span>volledig gecontroleerd <span class="lg lg-deels"></span>gedeeltelijk <span class="lg lg-niet"></span>nog niet. Gearceerd is
          nooit "in orde".
        </p>
      </div>
      <div class="tiles">
        {d.groups.map((g) => {
          const o = dek.onderdelen.find((x) => x.key === g.key)!;
          const inGroep = new Set(d.assets.filter((a) => a.group === g.key).map((a) => a.id));
          const acties = d.actions.filter((a) => a.assets.some((x) => inGroep.has(x.id))).length;
          const detail = `${base}/assets?soort=${g.key}`;
          const { level, status } = tegelStatus(g, o);
          const knop =
            g.withIssues || !o.actie
              ? { label: 'Bekijk', href: detail }
              : { label: o.actie.label, href: o.actie.href, primair: o.dekking === 'niet' && !g.count };
          const leeg = !g.count && o.dekking === 'niet';
          return (
            <Tile
              id={g.key}
              label={g.label}
              href={detail}
              level={level}
              status={status}
              aantal={leeg ? 'Nog niets in beeld' : meervoud(g.count, 'asset', 'assets')}
              {...(leeg ? {} : { acties: { aantal: acties, href: actiesFilterUrl(orgVan(base), { onderdeel: g.key }) } })}
              dekking={o.dekking}
              toelichting={o.gekeken}
              nietGekeken={g.withIssues ? null : o.nietGekeken}
              knop={knop}
            />
          );
        })}
        {props.extra.map((x) => (
          <Tile id={x.key} label={x.label} href={x.href} level={x.level} status={x.status} aantal={meervoud(x.count, x.eenheid[0], x.eenheid[1])} toelichting={x.toelichting} knop={x.knop} />
        ))}
      </div>
    </section>
  );
}

/**
 * Voorbeelddata staat tussen je eigen gegevens: zeg dat bovenaan, in één zin, met één knop
 * om het weg te halen. Anders lijkt "TP-Link Deco" of "vpn.voorbeeldbedrijf.example" iets van
 * jezelf (Erik, 30-11). Telt mee in alle cijfers, dus ook dat zeggen we.
 */
export function VoorbeeldMelding(props: { namen: string[]; base: string; magVerwijderen?: boolean }) {
  if (!props.namen.includes(DEMO_DOMAIN)) return null;
  const eigen = props.namen.filter((n) => n !== DEMO_DOMAIN);
  return (
    <div class="melding testmodus stand-voorbeeld" role="note">
      <p>
        <b>Je ziet voorbeelddata.</b> Alles bij <b class="break">{DEMO_DOMAIN}</b>, met de apparaten en het netwerk erbij, is verzonnen en telt mee in de
        cijfers op deze pagina.{' '}
        {eigen.length ? (
          <>
            Je eigen {eigen.length === 1 ? 'domein' : 'domeinen'}: <span class="break">{eigen.join(', ')}</span>.
          </>
        ) : null}
      </p>
      {props.magVerwijderen ? (
        <form data-api={`/api/v1/organisaties${props.base.slice(2)}/demodata`} data-method="DELETE" data-bevestig="Voorbeelddata weghalen? Je eigen domeinen blijven gewoon staan.">
          <FormError />
          <button class="btn secondary" type="submit">
            Voorbeelddata weghalen
          </button>
        </form>
      ) : null}
    </div>
  );
}

function DemoForm(props: { base: string; again?: boolean }) {
  const api = `/api/v1/organisaties${props.base.slice(2)}/demodata`;
  const vul = (
    <form data-api={api}>
      <FormError />
      <button class={props.again ? 'linkbtn small' : 'btn secondary'} type="submit">
        {props.again ? 'Voorbeelddata opnieuw vullen' : 'Vul met voorbeelddata'}
      </button>
    </form>
  );
  if (!props.again) return vul;
  // Naast je eigen domeinen: voorbeeldbedrijf.example (met een WordPress-website) erbij zetten of weer weghalen.
  return (
    <div class="demo-again row">
      {vul}
      <form data-api={api} data-method="DELETE" data-bevestig="Voorbeelddata weghalen? Je eigen domeinen blijven gewoon staan.">
        <FormError />
        <button class="linkbtn small" type="submit">
          Voorbeelddata verwijderen
        </button>
      </form>
    </div>
  );
}

function EmptyState(props: { base: string; demo: boolean }) {
  return (
    <section class="card empty-state">
      <h2>Hier komt je overzicht</h2>
      <p class="muted">
        Zodra je domein is bevestigd, zoeken we alles wat van buitenaf zichtbaar is: domeinen, websites, mail, servers en clouddiensten. Met
        het Business-pakket komen daar je netwerkapparatuur en apparaten bij. Hieronder zie je al welke onderdelen we gaan bewaken.
      </p>
      {props.demo ? (
        <div class="stack-sm">
          <p class="small">Testomgeving: vul het dashboard met een voorbeeldbedrijf om te zien hoe het werkt.</p>
          <DemoForm base={props.base} />
        </div>
      ) : null}
    </section>
  );
}

// Alle assets -------------------------------------------------------------------------------

export function AssetsPage(props: Ctx & { children?: unknown; d: Dashboard; filter: LijstFilter; gekoppeld?: string[]; magDomeinToevoegen?: boolean; domeinMeldingen?: Child; domeinBeheer?: Child; mail?: { nagemaakt: NagemaaktOverzicht[]; oordelen: Map<string, NagemaaktBeoordeling>; google: { gekoppeld: boolean; regels?: MailbeschermingRegel[] } } }) {
  const { d, org, filter } = props;
  const base = `/o/${org.id}`;
  const pad = `${base}/assets`;
  const group = ASSET_GROUPS.find((g) => g.key === filter.onderdeel);
  const o = group ? dekkingVoor(d, props.gekoppeld ?? [], base).onderdelen.find((x) => x.key === group.key) : undefined;
  const list = filterAssets(d.assets, filter);
  // Tellers per chip: wat je zou zien als je die chip kiest (de andere filters blijven staan).
  const perStatus = telPerStatus(filterAssets(d.assets, { ...filter, status: undefined }));
  const zonderOnderdeel = filterAssets(d.assets, { ...filter, onderdeel: undefined });
  const perGroep = (k: string) => zonderOnderdeel.filter((a) => a.group === k).length;
  const ingedeeld = !group && filter.indeling !== 'lijst';
  const groepen = ingedeeld ? groepeerAssets(list, filter.sortering) : [];
  const gesorteerd = ingedeeld ? [] : sorteerAssets(list, filter.sortering);
  const leeg = o && o.dekking === 'niet' ? 'Nog niet gecontroleerd, dus hier staat nog niets.' : 'Hier hebben we nog niets van in beeld.';
  // Domeinen horen bij Assets (geen los menu-item meer): toevoegen, bevestigen en beheren gebeurt in Assets › Domeinen.
  const domeinenPad = `${pad}?onderdeel=domeinen`;
  const domeinWeergave = !group || group.key === 'domeinen';
  const alsAsset = new Set(d.assets.filter((a) => a.type === 'domein').map((a) => a.label.toLowerCase()));
  const wachtend = domeinWeergave && !filter.status && !filter.zoek ? (d.perDomein ?? []).filter((x) => (x.stand === 'onbevestigd' || x.stand === 'niet_gescand') && !alsAsset.has(x.naam.toLowerCase())) : [];
  return (
    <Layout title={group ? `${group.label} · Assets` : 'Assets'} user={props.user} org={org} active="assets" bron={list.some((a) => a.gevondenVia === VIA_SHODAN_DNS) ? <ShodanBron /> : undefined}>
      <div class="intro">
        <p class="small">
          <a href={`${base}/overzicht`}>Overzicht</a> / {group ? <a href={pad}>Assets</a> : 'Assets'}
          {group ? ` / ${group.label}` : ''}
        </p>
        <div class="row between">
          <h1>{group ? group.label : 'Wat we voor je bewaken'}</h1>
          {domeinWeergave && props.magDomeinToevoegen ? (
            <a class="btn secondary" href={`${domeinenPad}#domein-toevoegen`}>
              Domein toevoegen
            </a>
          ) : null}
        </div>
        <p class="lead">
          {group?.key === 'domeinen'
            ? 'Vanuit je domein vinden we je websites, mail en servers. We scannen alleen domeinen waarvan je hebt bevestigd dat ze van jullie zijn.'
            : group
              ? group.uitleg
              : bewaakZin(d)}
        </p>
      </div>
      {props.domeinMeldingen as any}
      <VoorbeeldMelding namen={d.domains.namen} base={base} />
      {o ? (
        <section class={`card dekking-kaart dk-${o.dekking}`} aria-labelledby="dekking-kop">
          <div class="row between">
            <h2 id="dekking-kop">Wat we gecontroleerd hebben</h2>
            <span class="tile-niet">{{ niet: 'Niet gecontroleerd', deels: 'Gedeeltelijk gecontroleerd', volledig: 'Volledig gecontroleerd' }[o.dekking]}</span>
          </div>
          <p>{o.gekeken}</p>
          {o.nietGekeken ? <p class="muted">{o.nietGekeken}</p> : null}
          {o.actie ? (
            <a class="btn" href={o.actie.href}>
              {o.actie.label}
            </a>
          ) : null}
        </section>
      ) : null}
      {group?.key === 'mail' && props.mail ? <MailbeschermingSectie d={d} base={base} google={props.mail.google} nagemaakt={props.mail.nagemaakt} oordelen={props.mail.oordelen} orgId={org.id} /> : null}
      <section class="card stack assetlijst" aria-label="Assets">
        <LijstBediening
          pad={pad}
          filter={filter}
          zoek={{ label: 'Zoeken in je assets', placeholder: 'Zoek op naam, soort of platform' }}
          rijen={[
            {
              param: 'onderdeel',
              label: 'Onderdeel',
              alles: 'Alles',
              alleAantal: zonderOnderdeel.length,
              opties: d.groups.filter((g) => g.count > 0 || g.key === filter.onderdeel).map((g) => ({ waarde: g.key, label: g.label, aantal: perGroep(g.key) })),
            },
            {
              param: 'status',
              label: 'Status',
              alles: 'Elke status',
              opties: ASSET_STATUSSEN.filter((s) => perStatus[s] > 0 || s === filter.status).map((s) => ({ waarde: s, label: ASSET_STATUS[s].label, aantal: perStatus[s] })),
            },
          ]}
          keuzes={[
            ...(group ? [] : [{ param: 'indeling' as const, label: 'Indelen', opties: ASSET_INDELINGEN, standaard: 'onderdeel' }]),
            { param: 'sortering' as const, label: 'Sorteren', opties: ASSET_SORTERINGEN, standaard: 'belangrijk' },
          ]}
          teller={{ getoond: list.length, totaal: group ? d.assets.filter((a) => a.group === group.key).length : d.assets.length, een: 'asset', meer: 'assets' }}
        />
        {wachtend.length && ingedeeld ? (
          <LijstGroep
            id="domeinen-wachtend"
            naam="Domeinen die nog wachten"
            aantal={wachtend.length}
            zin={wachtend.some((x) => x.stand === 'onbevestigd') ? 'Bevestig dat ze van jullie zijn, dan scannen we ze.' : 'De eerste scan komt eraan.'}
          >
            <WachtendeDomeinen domeinen={wachtend} pad={domeinenPad} />
          </LijstGroep>
        ) : (
          <WachtendeDomeinen domeinen={wachtend} pad={domeinenPad} />
        )}
        {!list.length && wachtend.length ? null : !list.length ? (
          <p class="small">{heeftLijstFilter({ ...filter, onderdeel: undefined }) ? 'Niets gevonden met dit filter.' : leeg}</p>
        ) : ingedeeld ? (
          groepen.map((g) => (
            <LijstGroep id={g.key} naam={g.label} aantal={g.assets.length} zin={groepZin(g)} urgent={g.urgent}>
              <AssetTable assets={g.assets} base={base} />
            </LijstGroep>
          ))
        ) : (
          <AssetTable assets={gesorteerd} base={base} />
        )}
        {d.assets.some((a) => a.level === 'unk') && !filter.status ? <p class="small muted">Wat we niet kunnen zien staat er bewust bij, als “niet gecontroleerd”. Dat betekent niet dat het in orde is.</p> : null}
      </section>
      {props.domeinBeheer as any}
      {props.children as any}
    </Layout>
  );
}

/**
 * Eén zin bij "Wat we voor je bewaken": hoeveel onderdelen, onder hoeveel domeinen, en
 * dat ontdekte onderdelen (subdomeinen, websites, mail) niet extra meetellen in het pakket.
 */
export function bewaakZin(d: Pick<Dashboard, 'assets' | 'domains'>): string {
  const n = d.assets.length;
  const domeinen = d.domains.verified;
  const inlog = d.assets.filter((a) => a.inlog && a.inlog.soort !== 'sso').length;
  const nietGezien = d.assets.filter((a) => a.level === 'unk').length;
  return (
    `${meervoud(n, 'onderdeel', 'onderdelen')} onder ${meervoud(domeinen, 'bevestigd domein', 'bevestigde domeinen')}. ` +
    (inlog ? `${meervoud(inlog, 'inlogpagina is', 'inlogpagina’s zijn')} bereikbaar vanaf internet. ` : '') +
    (nietGezien ? `Bij ${nietGezien} konden we niet alles controleren; dat betekent niet dat het in orde is. ` : '') +
    'Alles wat we onder een bevestigd domein vinden, telt niet extra mee in je pakket.'
  );
}

// Detail per asset --------------------------------------------------------------------------

function FindingCard(props: {
  f: AssetFindingDetail;
  o?: FindingOplossing;
  orgId: string;
  assetId: string;
  open?: boolean;
  /** Stappenplan direct open: alleen als je via "Bekijk" bij een actie op deze bevinding komt. */
  stappenOpen?: boolean;
  anker?: boolean;
  domainId?: string | null;
  nagemaakt?: { x: NagemaaktDomein; oordeel?: NagemaaktBeoordeling };
}) {
  const { f, o } = props;
  // Ingeklapt tot één regel; de bevinding waar je vandaan komt (of de belangrijkste) staat open.
  return (
    <details class={`finding lvl-${f.level}`} id={props.anker ? 'uitleg' : undefined} open={props.open}>
      <summary>
        <Status kind={f.level}>{LEVEL_LABEL[f.level]}</Status>
        <span class="finding-titel">
          <b>{f.title}</b>
          {f.action ? <span class="small">Wat te doen: {f.action.title}</span> : null}
        </span>
      </summary>
      <div class="finding-body">
        <p class="small">
          <span title={CERTAINTY_UITLEG[f.certainty]}>{CERTAINTY_LABEL[f.certainty]}</span> · gezien sinds {datumTijd(f.firstSeen)}
        </p>
        <p>{f.detail}</p>
        {f.bewijs ? (
          <details class="bewijs">
            <summary class="small">Wat we zagen · gemeten {datumTijd(f.bewijs.gemetenOp)}</summary>
            {f.bewijs.meting ? <p class="small">{f.bewijs.meting}</p> : null}
            {f.bewijs.waarden.length ? (
              <dl class="dl bewijs-waarden">
                {f.bewijs.waarden.map((w) => (
                  <>
                    <dt>{w.label}</dt>
                    <dd>
                      <code>{w.waarde}</code>
                    </dd>
                  </>
                ))}
              </dl>
            ) : null}
            <p class="small muted">Zo kun jij of je IT-partner het zelf nagaan. Klopt het niet? Laat het ons weten via support.</p>
          </details>
        ) : null}
        <div class="as-leguit" data-leg-uit={f.id} hidden>
          <button class="btn secondary" type="button">
            Leg uit
          </button>
          <div class="as-uitleg" role="status" aria-live="polite" hidden></div>
        </div>
        {f.certainty === 'mogelijk' || f.certainty === 'onbekend' ? <p class="small">{CERTAINTY_UITLEG[f.certainty]}</p> : null}
        {props.nagemaakt ? (
          <NagemaaktKeuze x={props.nagemaakt.x} oordeel={props.nagemaakt.oordeel} orgId={props.orgId} next={`/o/${props.orgId}/assets/${props.assetId}`} />
        ) : null}
        {f.action?.forWho === 'platform' ? (
          <div class="todo">
            <p class="kpi-label">{FOR_WHO_LABELS.platform}</p>
            <p class="small">
              {f.platform ?? 'Je platform'} bepaalt deze instelling; je kunt hem zelf niet veranderen. Daarom telt hij niet mee in je score.
            </p>
          </div>
        ) : f.action && o?.gids ? (
          <OplosBlok f={{ id: f.id, action: f.action }} o={o} orgId={props.orgId} assetId={props.assetId} open={props.stappenOpen} domainId={props.domainId} />
        ) : f.action ? (
          <div class="todo">
            <p class="kpi-label">Wat te doen · {FOR_WHO_LABELS[f.action.forWho]}</p>
            <p>
              <b>{f.action.title}</b>
            </p>
            <p class="small">{f.action.why}</p>
          </div>
        ) : null}
        {f.vulns.length ? (
          <ul class="vulns">
            {f.vulns.map((v) => (
              <li>
                <code>{v.cveId}</code>
                {v.cvss !== null ? <span class="small">CVSS {v.cvss.toFixed(1)}</span> : null}
                {v.inKev ? <Status kind="crit">Wordt actief misbruikt</Status> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {f.sources.length ? (
          <div class="sources">
            <span class="small">Bron:</span>
            {f.sources.map((s) => (
              <a href={s.url} rel="noopener noreferrer" target="_blank">
                {s.name}
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </details>
  );
}

const KRITIEK_REDEN: Record<string, string> = {
  klant: 'Je hebt aangegeven dat jullie hierop draaien.',
  mail: 'Zonder mail ligt het werk stil, dus dit telt als bedrijfskritisch.',
  'inlog-op-afstand': 'Hier loggen medewerkers van buitenaf in. Dat is de ingang die aanvallers het vaakst proberen, dus dit telt als bedrijfskritisch.',
  systeem: 'Dit is het webadres van een systeem uit je lijst met bedrijfssystemen.',
};

/**
 * "Draait jullie bedrijf hierop?" Eén zin en één knop. Bedrijfskritische assets wegen zwaarder
 * in het getal (scoremodel v0.9, alleen met QBICLE_SCORE_CONTEXT).
 */
export function KritiekVraag(props: { k: { aan: boolean; reden: string | null; klant: 'ja' | 'nee' | null }; api: string; terug: string }) {
  const { k } = props;
  const knop = (waarde: 'ja' | 'nee' | 'automatisch', label: string) => (
    <button class="btn secondary keuzeknop" type="submit" name="kritiek" value={waarde}>
      {label}
    </button>
  );
  return (
    <form class="keuzevraag keuzevraag-rij kritiek-vraag" data-api={props.api} data-next={props.terug}>
      <FormError />
      <span class="keuzevraag-tekst">
        {k.aan ? (
          <>
            <strong>Bedrijfskritisch.</strong> {KRITIEK_REDEN[k.reden ?? ''] ?? ''} Problemen hier wegen zwaarder in je getal.
          </>
        ) : k.klant === 'nee' ? (
          <>Je hebt aangegeven dat dit niet bedrijfskritisch is.</>
        ) : (
          <>Draait jullie bedrijf hierop? Dan wegen problemen hier zwaarder in je getal.</>
        )}
      </span>
      <span class="keuzevraag-knoppen">
        {k.aan ? knop('nee', 'Niet bedrijfskritisch') : knop('ja', 'Ja, we draaien hierop')}
        {k.klant ? knop('automatisch', 'Laat Qbicle het bepalen') : null}
      </span>
    </form>
  );
}

/** Domeinnaam uit de titel van een bevinding "<domein> lijkt op ...". */
export function nagemaaktDomeinUitTitel(title: string): string | null {
  return /^(\S+) lijkt op /.exec(title)?.[1]?.toLowerCase() ?? null;
}

/**
 * "Deze site draait op Wix. Klopt dat?" Eén regel: vraag en de knoppen Klopt / Klopt niet bij elkaar
 * (patroon `keuzevraag`, docs/designsysteem.md). "Klopt niet" opent eronder een keuzelijst.
 * De keuze geldt per website en gaat voor op de herkenning. Daarna één regel met "Wijzigen".
 */
export function PlatformVraag(props: { w: WebsitePlatform; keuze: PlatformKeuze | null; api: string; terug: string }) {
  const { w, keuze } = props;
  const lijst = (
    <form class="row keuzevraag-form" data-api={props.api} data-next={props.terug}>
      <FormError />
      <input type="hidden" name="actie" value="keuze" />
      <label class="sr-only" for="platform-keuze">
        Waar draait de website?
      </label>
      <select id="platform-keuze" name="keuze" required>
        <option value="">Kies…</option>
        {PLATFORM_KEUZES.map((k) => (
          <option value={k.key} selected={keuze?.keuze === k.key}>
            {k.label}
          </option>
        ))}
        {keuze ? <option value="herkennen">Weet ik niet, laat Qbicle het herkennen</option> : null}
      </select>
      <button class="btn secondary keuzeknop" type="submit">
        Opslaan
      </button>
    </form>
  );
  if (keuze) {
    return (
      <details class="keuzevraag platform-vraag">
        <summary class="keuzevraag-tekst">Platform door jou opgegeven · Wijzigen</summary>
        {lijst}
      </details>
    );
  }
  if (w.status !== 'herkend') {
    return (
      <div class="keuzevraag platform-vraag">
        <p class="keuzevraag-tekst">Weet jij op welk platform deze website draait? Dan weten we beter wat jij zelf kunt doen.</p>
        {lijst}
      </div>
    );
  }
  return (
    <div class="keuzevraag platform-vraag">
      <form class="keuzevraag-rij" data-api={props.api} data-next={props.terug}>
        <FormError />
        <span class="keuzevraag-tekst">
          Deze site draait {w.zekerheid === 'waarschijnlijk' ? 'waarschijnlijk ' : ''}op {w.naam}. Klopt dat?
        </span>
        <span class="keuzevraag-knoppen">
          <button class="btn secondary keuzeknop" type="submit" name="actie" value="klopt">
            Klopt
          </button>
          <details class="keuzevraag-meer">
            <summary class="btn secondary keuzeknop" aria-controls="platform-lijst">
              Klopt niet
            </summary>
          </details>
        </span>
      </form>
      <div class="keuzevraag-lijst" id="platform-lijst">
        {lijst}
      </div>
    </div>
  );
}

/** Eén zin over het platform en wie de updates doet, zonder gekleurd blok: het label staat al naast de naam. */
function platformZin(w: WebsitePlatform): string {
  if (w.status !== 'herkend') return `${platformLabel(w)}. ${w.updates}`;
  const naam = w.naam === 'Eigen server' || w.naam === 'Hostingpartij' ? (w.naam === 'Eigen server' ? 'een eigen server' : 'een hostingpartij') : w.naam;
  const waar = w.naam === 'Hostingpartij' ? 'Staat bij ' : w.zekerheid === 'waarschijnlijk' ? 'Draait waarschijnlijk op ' : 'Draait op ';
  return `${waar}${naam}${w.extra ? ` (${w.extra})` : ''}. ${w.updates}`;
}

/**
 * Detailpagina van één asset (website, domein, server, mail ...). Bovenaan één status: één getal,
 * één zin, één knop. Daaronder de onderdelen als tabbladen met elk één regel status; de details
 * staan pas open na een klik. Kleur alleen voor wat aandacht vraagt.
 */
export function AssetPage(
  props: Ctx & {
    a: AssetDetail;
    opl?: AssetOplossingen;
    uitleg?: string;
    tab?: string;
    nagemaakt?: Map<string, { x: NagemaaktDomein; oordeel?: NagemaaktBeoordeling }>;
    wp?: { k: WpKoppeling; magBeheren: boolean; grens?: Pakketgrens | null };
    /** Partners van de klant die helpen met websites of vindbaarheid (partnersoort webbouw/marketing). */
    webPartners?: WebPartner[];
  },
) {
  const { a, org } = props;
  // Vanuit "Direct aandacht" (?uitleg=actie): die bevinding staat open, anders de eerste (belangrijkste).
  const gekozen = props.uitleg ? a.open.findIndex((f) => f.action?.key === props.uitleg) : -1;
  const openIdx = gekozen >= 0 ? gekozen : 0;
  const base = `/o/${org.id}`;
  const pagina = `${base}/assets/${a.asset.id}`;
  const group = ASSET_GROUPS.find((g) => g.key === a.asset.group);
  const w = a.wordpress;
  const viaPlugin = w ? Object.fromEntries(w.regels.filter((r) => r.key && r.versie).map((r) => [r.key!, r.versie])) : undefined;
  const items: AssetOnderdeel[] = [];

  // 1. Te doen: de open bevindingen, ingeklapt tot één regel; eerder opgelost onderaan, ook ingeklapt.
  const n = a.open.length;
  const urgent = a.open.filter((f) => f.level === 'crit').length;
  items.push({
    key: 'te-doen',
    titel: 'Te doen',
    stand: n ? (urgent ? 'crit' : 'warn') : 'ok',
    status: n ? `${n} open${urgent ? `, ${urgent} urgent` : ''}` : 'Niets open',
    inhoud: (
      <section class="card stack" aria-labelledby="bev-kop">
        <h2 id="bev-kop">Te doen</h2>
        {props.opl?.netOpgelost.map((o) => (
          <p class="melding ok hercontrole" role="status">
            <span class="stack-xs">
              {o.volgendeStap ? (
                <span>
                  ✓ <b>Stap klaar: {o.klaar}.</b> Volgende stap: {o.volgendeStap.charAt(0).toLowerCase() + o.volgendeStap.slice(1)}. Dat staat hieronder.
                </span>
              ) : (
                <span>
                  ✓ <b>Opgelost: {o.klaar}.</b> Goed gedaan!
                </span>
              )}
              {o.gemeten ? <Gemeten regels={o.gemeten} /> : null}
            </span>
          </p>
        ))}
        {n ? (
          <div class="stack-sm">
            {a.open.map((f, i) => (
              <FindingCard
                f={f}
                o={props.opl?.perBevinding.get(f.id)}
                orgId={org.id}
                assetId={a.asset.id}
                open={i === openIdx}
                stappenOpen={i === gekozen}
                anker={i === openIdx}
                domainId={props.opl?.domainId}
                nagemaakt={props.nagemaakt?.get(nagemaaktDomeinUitTitel(f.title) ?? '')}
              />
            ))}
          </div>
        ) : (
          <p>Hier staat niets open van wat we gecontroleerd hebben.</p>
        )}
        {a.closed.length ? (
          <details class="eerder-opgelost">
            <summary>Eerder opgelost ({a.closed.length})</summary>
            <ul class="list">
              {a.closed.map((f) => (
                <li class="list-item">
                  <span class="check" aria-hidden="true">✓</span>
                  <div class="stack-xs">
                    <p>{f.title}</p>
                    <p class="small">{f.resolvedAt ? `Opgelost ${datumTijd(f.resolvedAt)}` : `Geaccepteerd ${datumTijd(f.acceptedAt)}`}</p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    ),
  });

  // Nog niet verbonden met de plug-in (en het pakket heeft hem): "Verbind WordPress" staat bovenaan,
  // direct onder de status, niet weggestopt in een tabblad (Erik, 1-12-2026).
  const wpBoven = Boolean(props.wp && props.wp.k.status !== 'gekoppeld' && !props.wp.grens);

  // 2. WordPress via de plug-in: wat de plug-in doorgeeft, en koppelen/ontkoppelen.
  if (w || props.wp) {
    const k = props.wp?.k;
    const hoog = w ? w.nodig.filter((x) => x.ernst === 'hoog').length : 0;
    const st: Pick<AssetOnderdeel, 'stand' | 'status'> = w
      ? w.nodig.length
        ? { stand: hoog ? 'crit' : 'warn', status: `${w.nodig.length} ${w.nodig.length === 1 ? 'update' : 'updates'} nodig` }
        : { stand: 'ok', status: 'Geen updates nodig' }
      : k?.status === 'wacht'
        ? { stand: 'niet', status: 'Wacht op de plug-in' }
        : k?.status === 'gekoppeld'
          ? { stand: 'niet', status: 'Nog niets ontvangen' }
          : { stand: 'niet', status: 'Niet gecontroleerd' };
    items.push({
      key: 'wordpress',
      titel: 'WordPress',
      ...st,
      inhoud: (
        <>
          {w ? <WordPressPluginSectie w={w} /> : null}
          {w ? <WpSignalenSectie c={w.controles} op={w.ontvangenOp} /> : null}
          {props.wp && !wpBoven ? (
            <WpKoppelSectie orgId={org.id} assetId={a.asset.id} site={a.asset.label} k={props.wp.k} magBeheren={props.wp.magBeheren} grens={props.wp.grens ?? null} />
          ) : null}
          {wpBoven && !w ? (
            <section class="card stack-sm">
              <div class="row">
                <h2>WordPress via de plug-in</h2>
                <span class="tile-niet">Niet gecontroleerd</span>
              </div>
              <p>Updates van plug-ins, back-ups en instellingen zien we pas als WordPress verbonden is. Niet gecontroleerd betekent niet dat het in orde is.</p>
              <p>
                <a class="btn secondary" href="#wpk-kop">
                  Naar Verbind WordPress
                </a>
              </p>
            </section>
          ) : null}
        </>
      ),
    });
  }

  // 3. Persoonsgegevens: alleen te zien met de plug-in; zonder plug-in eerlijk "niet gecontroleerd".
  const pg = w?.persoonsgegevens;
  if (w && pg) {
    items.push({
      key: 'persoonsgegevens',
      titel: 'Persoonsgegevens',
      stand: pg.teOud ? 'warn' : 'ok',
      status: pg.teOud ? `${pg.teOud.toLocaleString('nl-NL')} te lang bewaard` : pg.bronnen.length ? 'Niets te lang bewaard' : 'Bewaart zelf niets',
      inhoud: <PersoonsgegevensSectie pg={pg} site={a.asset.label} pagina={pagina} ontvangenOp={w.ontvangenOp} voorbeeld={w.voorbeeld} />,
    });
  } else if (w || props.wp) {
    items.push({
      key: 'persoonsgegevens',
      titel: 'Persoonsgegevens',
      stand: 'niet',
      status: 'Niet gecontroleerd',
      inhoud: (
        <section class="card stack" aria-labelledby="pg-kop">
          <h2 id="pg-kop">Persoonsgegevens op je website</h2>
          <p>
            {w
              ? 'De plug-in geeft nog niet door welke persoonsgegevens je website zelf bewaart. Werk de plug-in bij naar de nieuwste versie.'
              : 'We zien nog niet welke persoonsgegevens je website zelf bewaart, zoals formulieren, maillogs en bestellingen. Dat kan alleen met de Qbicle-plug-in.'}
          </p>
          <p class="small">Niet gecontroleerd betekent niet dat het in orde is.</p>
          {w ? null : (
            <a class="btn secondary" href={wpBoven ? '#wpk-kop' : '?tab=wordpress#wpk-kop'}>
              Verbind WordPress
            </a>
          )}
        </section>
      ),
    });
  }

  // 4. Software en server (website) of software en firmware (apparaat, server).
  const eolNu = a.components.filter((c) => c.eolDate && new Date(c.eolDate) < new Date()).length;
  const software = a.components.length ? (
    <section class="card" aria-labelledby="software-kop">
      <h2 id="software-kop">Software en firmware</h2>
      <ul class="list">
        {a.components.map((c) => {
          const eol = c.eolDate && new Date(c.eolDate) < new Date();
          return (
            <li class="list-item">
              <span class={`dot lvl-${eol ? 'crit' : c.eolDate ? 'ok' : 'unk'}`} aria-hidden="true"></span>
              <div class="stack-xs">
                <p>
                  {c.product} {c.version ? <code>{c.version}</code> : null}
                </p>
                <p class="small">
                  {c.vendor ?? ''}
                  {c.eolDate ? ` · ${eol ? 'geen updates meer sinds' : 'updates tot'} ${datum(c.eolDate)}` : ' · niet bekend tot wanneer er updates komen'}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  ) : null;
  if (a.webProfiel) {
    const s = softwareSamenvatting(a.webProfiel, viaPlugin);
    items.push({
      key: 'software',
      titel: 'Software en server',
      stand: s.kind,
      status: s.tekst,
      inhoud: (
        <>
          <WebProfielSectie p={a.webProfiel} metPlugin={!!w} viaPlugin={viaPlugin} />
          {software}
        </>
      ),
    });
  } else if (a.components.length) {
    items.push({
      key: 'software',
      titel: 'Software en firmware',
      stand: eolNu ? 'crit' : 'info',
      status: eolNu ? `${eolNu} zonder updates` : `${a.components.length} ${a.components.length === 1 ? 'onderdeel' : 'onderdelen'} in beeld`,
      inhoud: software,
    });
  }

  // 4b. Toegankelijkheid (alleen websites). Eigen status; telt niet mee in de urgentiescore.
  if (a.asset.type === 'website') {
    items.push({
      key: 'toegankelijkheid',
      titel: 'Toegankelijkheid',
      ...toegankelijkheidTab(a.toegankelijkheid),
      inhoud: <ToegankelijkheidSectie r={a.toegankelijkheid} site={a.asset.label} rapportHref={a.toegankelijkheid ? `${pagina}/toegankelijkheid` : undefined} />,
    });
  }

  // 4c. Vindbaar voor zoekmachines en AI (alleen websites, achter vlag QBICLE_VINDBAARHEID).
  // Telt niet mee in de urgentiescore. Ook zichtbaar als er al een rapport is van een eerdere scan.
  if (a.asset.type === 'website' && (a.vindbaarheid || ['aan', '1', 'true'].includes((process.env.QBICLE_VINDBAARHEID ?? '').toLowerCase()))) {
    items.push({
      key: 'vindbaarheid',
      titel: 'Vindbaarheid',
      ...vindbaarheidTab(a.vindbaarheid),
      inhoud: <VindbaarheidSectie r={a.vindbaarheid} site={a.asset.label} partners={props.webPartners} />,
    });
  }

  // 5. Mailservers (alleen bij mail).
  const mx = a.asset.mx ?? [];
  if (mx.length) {
    items.push({
      key: 'mailservers',
      titel: 'Mailservers',
      stand: 'info',
      status: `${mx.length} ${mx.length === 1 ? 'record' : 'records'}, één maildienst`,
      inhoud: (
        <section class="card" aria-labelledby="mx-kop">
          <h2 id="mx-kop">Mailservers (MX-records)</h2>
          <p class="small">Eén maildienst, met {mx.length === 1 ? 'één record' : `${mx.length} records`} in de DNS. Lage prioriteit = eerste keus; de rest is reserve.</p>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th class="num">Prioriteit</th>
                  <th>Server</th>
                </tr>
              </thead>
              <tbody>
                {mx.map((r) => (
                  <tr>
                    <td class="num">{r.priority ?? '–'}</td>
                    <td class="mono break">{r.host}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ),
    });
  }

  // 6. Gegevens: altijd, als laatste.
  items.push({
    key: 'gegevens',
    titel: 'Gegevens',
    stand: 'info',
    status: `${a.asset.typeLabel} · ${(EXPOSURE_LABEL[a.asset.exposure] ?? a.asset.exposure).toLowerCase()}`,
    inhoud: (
      <section class="card" aria-labelledby="gegevens-kop">
        <h2 id="gegevens-kop">Gegevens</h2>
        <dl class="facts">
          <dt>Soort</dt>
          <dd>{a.asset.typeLabel}</dd>
          <dt>Bereikbaar</dt>
          <dd>{EXPOSURE_LABEL[a.asset.exposure] ?? a.asset.exposure}</dd>
          <dt>Eerst gezien</dt>
          <dd>{datumTijd(a.asset.firstSeen)}</dd>
          <dt>Laatst gezien</dt>
          <dd>{datumTijd(a.asset.lastSeen)}</dd>
          <dt>Gevonden via</dt>
          <dd>{a.asset.source === 'demo' ? 'Voorbeelddata' : a.asset.source}</dd>
        </dl>
      </section>
    ),
  });

  const actief = kiesTab(items, props.tab ?? (props.uitleg ? 'te-doen' : undefined));

  // De status bovenaan: één getal (open punten), één zin (wat nu het belangrijkste is), één knop.
  const eerste = a.open[0];
  const elders = items.find((o) => o.key !== 'te-doen' && (o.stand === 'crit' || o.stand === 'warn'));
  const niet = items.filter((o) => o.stand === 'niet');
  let zin: string;
  let sub: string | null = null;
  let knop: { href: string; label: string } | null = null;
  if (eerste) {
    zin = `Belangrijkst nu: ${eerste.action?.title ?? eerste.title}`;
    sub = [eerste.action ? `${FOR_WHO_LABELS[eerste.action.forWho]}.` : '', n > 1 ? `Nog ${n - 1} ${n - 1 === 1 ? 'ander punt' : 'andere punten'} onder Te doen.` : '']
      .filter(Boolean)
      .join(' ');
    knop = { href: '?tab=te-doen#uitleg', label: 'Bekijk wat je moet doen' };
  } else if (elders) {
    zin = `Geen open punten, wel aandacht nodig bij ${elders.titel.toLowerCase()}: ${elders.status.toLowerCase()}.`;
    knop = { href: `?tab=${elders.key}#onderdelen`, label: `Bekijk ${elders.titel.toLowerCase()}` };
  } else if (niet.length) {
    zin = 'Geen open punten gevonden, maar nog niet alles is gecontroleerd.';
    sub = `Niet gecontroleerd: ${niet.map((o) => o.titel.toLowerCase()).join(' en ')}. Dat betekent niet dat het in orde is.`;
    const viaPluginTab = niet.some((o) => o.key === 'wordpress' || o.key === 'persoonsgegevens') && props.wp;
    // Staat "Verbind WordPress" er direct onder, dan is dat de ene knop; geen tweede knop die ernaar wijst.
    knop = viaPluginTab
      ? wpBoven
        ? null
        : { href: '?tab=wordpress#wpk-kop', label: 'Volledig zicht met de plug-in' }
      : { href: `?tab=${niet[0]!.key}#onderdelen`, label: `Bekijk ${niet[0]!.titel.toLowerCase()}` };
  } else {
    zin = 'Niets open. Alles wat we konden controleren is in orde.';
  }

  return (
    <Layout title={a.asset.label} user={props.user} org={org} active="assets" bron={a.asset.gevondenVia === VIA_SHODAN_DNS ? <ShodanBron /> : undefined}>
      <div class="intro">
        <p class="small">
          <a href={`${base}/overzicht`}>Overzicht</a> / <a href={`${base}/assets?soort=${a.asset.group}`}>{group?.label ?? 'Assets'}</a>
        </p>
        <div class="row">
          <h1 class="break">{a.asset.label}</h1>
          {a.asset.platform ? <PlatformChip w={a.asset.platform} /> : null}
        </div>
      </div>
      <section class="card asset-status" aria-labelledby="asset-status-zin">
        <p class={`asset-status-getal lvl-${n ? a.asset.level : 'ok'}`}>
          {n}
          <span>{n === 1 ? 'punt open' : 'punten open'}</span>
        </p>
        <div class="stack-sm">
          <h2 id="asset-status-zin">{zin}</h2>
          {sub ? <p class="small">{sub}</p> : null}
          {knop ? (
            <p>
              <a class="btn" href={knop.href} data-tab-link>
                {knop.label}
              </a>
            </p>
          ) : null}
          <p class="small muted">
            {a.asset.platform ? `${platformZin(a.asset.platform)} ` : ''}Laatst bekeken {datumTijd(a.asset.lastSeen)}.
          </p>
          {(a.asset.platform && a.asset.platform.status !== 'niet-bekeken') || a.bedrijfskritisch ? (
            <div class="keuzevragen">
              {a.asset.platform && a.asset.platform.status !== 'niet-bekeken' ? (
                <PlatformVraag w={a.asset.platform} keuze={a.platformKeuze} api={`/api/v1/organisaties/${org.id}/assets/${a.asset.id}/platform`} terug={`/o/${org.id}/assets/${a.asset.id}`} />
              ) : null}
              {a.bedrijfskritisch ? (
                <KritiekVraag k={a.bedrijfskritisch} api={`/api/v1/organisaties/${org.id}/assets/${a.asset.id}/kritiek`} terug={`/o/${org.id}/assets/${a.asset.id}`} />
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
      {wpBoven && props.wp ? (
        <WpKoppelSectie orgId={org.id} assetId={a.asset.id} site={a.asset.label} k={props.wp.k} magBeheren={props.wp.magBeheren} secundair={Boolean(knop)} />
      ) : null}
      <AssetTabs items={items} actief={actief} />
    </Layout>
  );
}


// Kopiëren ----------------------------------------------------------------------------------------

/** Waarde met een kopieerknop erachter; app.js zet hem op het klembord en meldt "Gekopieerd". */
export function Copy(props: { value: string; label: string }) {
  return (
    <span class="copy">
      <code class="break">{props.value}</code>
      <button type="button" class="copy-btn" data-kopieer={props.value} aria-label={`Kopieer ${props.label}`} title={`Kopieer ${props.label}`}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
          <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <span class="copy-ok" aria-hidden="true">Gekopieerd</span>
      </button>
    </span>
  );
}

/** De TXT-regel, met kopieerknoppen en de korte naam voor partijen die het domein zelf aanvullen. */
function DnsRecord(props: { name: string; value: string; withType?: boolean; providerNaam?: string | null }) {
  return (
    <dl class="facts">
      {props.withType ? (
        <>
          <dt>Type</dt>
          <dd>
            <Copy value="TXT" label="type" />
          </dd>
        </>
      ) : null}
      <dt>Naam</dt>
      <dd class="stack-xs">
        <Copy value={props.name} label="naam" />
        <span class="small">
          {props.providerNaam ? `Bij ${props.providerNaam} vul` : 'Vult je provider het domein zelf aan (zoals Wix, Strato of TransIP)? Vul'} je alleen in:{' '}
        </span>
        <Copy value={TXT_LABEL} label="korte naam" />
      </dd>
      <dt>Waarde</dt>
      <dd>
        <Copy value={props.value} label="waarde" />
      </dd>
    </dl>
  );
}

// Domeinen -------------------------------------------------------------------------------------

/** Laatste DNS-controle van een nog niet bevestigd domein: altijd zichtbaar, ook vóór de eerste klik. */
function DnsControleStatus(props: { d: Domain; autoActief: boolean }) {
  const { d } = props;
  if (!d.lastDnsCheck) {
    return (
      <Controle
        stand="niet"
        titel="Nog niet gecontroleerd."
        tekst={
          props.autoActief
            ? `Staat de regel erin? Klik op de knop. We kijken ook zelf, elke ${AUTO_DNS_CHECK_MINUTES} minuten.`
            : 'Staat de regel erin? Klik dan op de knop.'
        }
      />
    );
  }
  const t = dnsControleTekst(d.lastDnsCheck.result, { autoActief: props.autoActief, domein: d.name });
  return <Controle stand={t.stand} titel={t.titel} tekst={t.tekst} op={d.lastDnsCheck.at} />;
}

/**
 * "Wat is van ons?" (Erik, 30-11): in één oogopslag welke domeinen zeker van jullie
 * zijn, welke nog bevestigd moeten worden en welke je als "niet van ons" hebt
 * gemarkeerd. Wat Qbicle zelf vindt, komt nooit vanzelf bij "van ons".
 */
function WatIsVanOns(props: { domains: Domain[]; ov: DomainOverview }) {
  const { domains, ov } = props;
  const bevestigd = domains.filter((d) => d.verified);
  const open = domains.filter((d) => !d.verified);
  if (!domains.length && !ov.nietVanOns.length) return null;
  const herkomst = (naam: string) => (ov.gevondenDoorQbicle.has(naam) ? 'gevonden door Qbicle, door jullie als eigen gemarkeerd' : 'zelf toegevoegd');
  return (
    <section class="card vanons" aria-labelledby="vanons-kop">
      <h2 id="vanons-kop">Wat is van ons?</h2>
      <div class="vanons-tellers">
        <span><b>{bevestigd.length}</b> van ons, bevestigd</span>
        <span><b>{open.length}</b> nog te bevestigen</span>
        <span><b>{ov.nietVanOns.length}</b> niet van ons</span>
      </div>
      <div class="vanons-groepen">
        <div>
          <h3><Status kind="ok">Van ons, bevestigd</Status></h3>
          {bevestigd.length ? (
            <ul>
              {bevestigd.map((d) => (
                <li>
                  <a class="mono" href={`#domein-${d.name}`}>{d.name}</a>
                  <span class="small muted">via {d.verificationMethod === 'email' ? 'e-mail' : 'DNS'}, {datum(d.verifiedAt)} · {herkomst(d.name)}</span>
                </li>
              ))}
            </ul>
          ) : <p class="small muted">Nog geen.</p>}
        </div>
        <div>
          <h3><Status kind="warn">Nog te bevestigen</Status></h3>
          {open.length ? (
            <ul>
              {open.map((d) => (
                <li>
                  <a class="mono" href={`#domein-${d.name}`}>{d.name}</a>
                  <span class="small muted">{herkomst(d.name)}. Telt pas mee en wordt pas gescand na bevestiging.</span>
                </li>
              ))}
            </ul>
          ) : <p class="small muted">Niets open.</p>}
        </div>
        <div>
          <h3><Status kind="unk">Niet van ons</Status></h3>
          {ov.nietVanOns.length ? (
            <ul>
              {ov.nietVanOns.map((n) => (
                <li>
                  <span class="mono">{n.domein}</span>
                  <span class="small muted">{n.bron === 'nagemaakt' ? 'lijkt op jullie domein; we blijven kijken' : 'voorgesteld door Qbicle, afgewezen'} · {datum(n.op)}</span>
                </li>
              ))}
            </ul>
          ) : <p class="small muted">Geen.</p>}
        </div>
      </div>
    </section>
  );
}

/**
 * Domeinbeheer als deel van Assets › Domeinen (Erik 2-12-2026: één plek per ding, geen los menu-item).
 * 'meldingen' komt boven de lijst (na toevoegen, verplaatsen, verwijderen), 'beheer' eronder:
 * bevestigen, scans, suggesties en toevoegen.
 */
export function DomeinenBeheer(
  props: Ctx & {
    domains: Domain[];
    magBeheren: boolean;
    sent?: boolean;
    /** Lokale testmodus: er gaat geen echte mail uit, de link staat in de Terminal. */
    testMail?: boolean;
    verwijderd?: string;
    overview: DomainOverview;
    added?: { aantal: number; bestaatAl: number; ongeldig: string };
    elders?: { domein: string; waar: { organizationId: string; organizationName: string; domainId: string; magVerplaatsen: boolean } | undefined }[];
    bevestigdElders?: string[];
    verplaatst?: string | undefined;
    scans?: { workerActief: boolean; domains: Map<string, DomainScanInfo> };
    magScannen?: boolean;
    deel: 'meldingen' | 'beheer';
  },
) {
  const ov = props.overview;
  const over = ov.gebruikt > ov.limiet;
  const { org } = props;
  const api = `/api/v1/organisaties/${org.id}/domeinen`;
  return (
    <>
      {props.deel === 'meldingen' ? (
      <>
      {props.verwijderd ? (
        <p class="melding ok" role="status">
          <b class="break">{props.verwijderd}</b> is verwijderd en wordt niet meer gescand. In het logboek staat wie dat deed en wanneer.
        </p>
      ) : null}
      {props.sent && props.testMail ? (
        <p class="melding warn">
          Testmodus: er is geen echte mail verstuurd. De bevestigingslink staat in het Terminal-venster waarin je Qbicle hebt gestart.
        </p>
      ) : props.sent ? (
        <p class="melding ok">De bevestigingslink is verstuurd. Open de mail en klik op de link.</p>
      ) : null}
      {props.verplaatst ? <p class="melding ok">{props.verplaatst} is naar deze organisatie verplaatst, met de scans en bevindingen.</p> : null}
      {props.added ? (
        <p class={`melding ${props.added.ongeldig || props.elders?.length || props.bevestigdElders?.length ? 'warn' : 'ok'}`}>
          {props.added.aantal === 1 ? '1 domein toegevoegd' : `${props.added.aantal} domeinen toegevoegd`}
          {props.added.bestaatAl ? `, ${props.added.bestaatAl} stond${props.added.bestaatAl === 1 ? '' : 'en'} er al` : ''}
          {props.added.ongeldig ? `. Niet herkend als domein: ${props.added.ongeldig}` : ''}
          {props.elders?.length || props.bevestigdElders?.length ? '. Niet toegevoegd, zie hieronder waarom' : ''}.
        </p>
      ) : null}
      {props.elders?.length || props.bevestigdElders?.length ? (
        <section class="card stack-sm" aria-labelledby="elders-kop">
          <h2 id="elders-kop">Staat al ergens anders</h2>
          <p class="small">Een domein kan maar in één organisatie staan, zodat het nooit dubbel wordt gescand of geteld.</p>
          <ul class="elders-lijst">
            {(props.elders ?? []).map((e) =>
              e.waar ? (
                <li class="stack-sm">
                  <p>
                    <b>{e.domein}</b> staat in je organisatie{' '}
                    <a href={`/o/${e.waar.organizationId}/assets?onderdeel=domeinen`}>{e.waar.organizationName}</a>.
                  </p>
                  {e.waar.magVerplaatsen && props.magBeheren ? (
                    <form class="stack-sm" data-api={`/api/v1/organisaties/${org.id}/domeinen/verplaatsen`} data-next={`/o/${org.id}/assets?onderdeel=domeinen&verplaatst=${encodeURIComponent(e.domein)}`}>
                      <FormError />
                      <input type="hidden" name="domeinId" value={e.waar.domainId} />
                      <label class="vink">
                        <input type="checkbox" name="bevestigd" value="ja" required />
                        <span>
                          Ja, haal {e.domein} weg bij {e.waar.organizationName} en zet het hier. De bevestiging, scans en bevindingen gaan mee.
                        </span>
                      </label>
                      <div>
                        <button class="btn secondary small-btn" type="submit">
                          Verplaats naar {org.name}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p class="small">Vraag de eigenaar of beheerder van {e.waar.organizationName} om het te verplaatsen.</p>
                  )}
                </li>
              ) : null,
            )}
            {(props.bevestigdElders ?? []).map((d) => (
              <li>
                <p>
                  <b>{d}</b> is al bevestigd door een ander bedrijf in Qbicle. Is het van jullie? Neem contact op met support, dan zoeken we het samen uit. Wie
                  dat is, laten we om privacyredenen niet zien.
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      </>
      ) : null}
      {props.deel === 'beheer' ? (
      <>
      <WatIsVanOns domains={props.domains} ov={ov} />
      <div class="row between">
        <p class="small">
          {ov.gebruikt} van {ov.limiet} domeinen in je pakket{ov.plan ? '' : ' (zonder abonnement)'}. Alleen bevestigde domeinen tellen mee{ov.extraDomeinenMogelijk ? ` · extra domein ${euroKort(ov.extraDomeinCenten)} per maand` : ''}
        </p>
      </div>
      {over ? (
        <p class="melding warn">
          Je hebt {ov.extra} {ov.extra === 1 ? 'domein' : 'domeinen'} meer dan in je pakket zit. Elk extra domein kost {euroKort(ov.extraDomeinCenten)} per maand (excl. btw) en wordt gewoon bewaakt.
        </p>
      ) : null}
      {[...props.domains].sort((a, b) => Number(Boolean(b.verified)) - Number(Boolean(a.verified))).map((d) => (
        <section class="card" id={`domein-${d.name}`}>
          <div class="row between">
            <h2 class="break">{d.name}</h2>
            <div class="row">
              {d.verified ? <Status kind="ok">Bevestigd</Status> : <Status kind="warn">Nog bevestigen</Status>}
              {props.magBeheren ? (
                <a class="small" href={`/o/${org.id}/domeinen/${d.id}/beheren`}>
                  Wijzigen of verwijderen
                </a>
              ) : null}
            </div>
          </div>
          {d.verified ? (
            <>
              <p class="small">Bevestigd op {datumTijd(d.verifiedAt)} via {d.verificationMethod === 'email' ? 'e-mail' : 'DNS'}.</p>
              {props.magBeheren ? (
                // Via mail bevestigd: voor de datalekcheck is het TXT-record nodig (Erik 2-12-2026). Via DNS: de regel terugvinden.
                <details class="small" id={`txt-${d.name}`} data-txt-record>
                  <summary>{d.verificationMethod === 'email' ? 'TXT-record zetten (nodig voor de datalekcheck)' : 'Jullie TXT-record'}</summary>
                  <div class="stack-sm">
                    <p class="small">
                      {d.verificationMethod === 'email'
                        ? 'Je bevestigde dit domein via e-mail. Voor de datalekcheck vragen we ook deze TXT-regel: die bewijst dat jullie de DNS beheren.'
                        : 'Laat deze regel staan. We kijken elke dag of hij er nog is; zonder deze regel stopt onder meer de datalekcheck.'}
                    </p>
                    <DnsRecord name={d.instructions.dns.name} value={d.instructions.dns.value} withType />
                    {d.verificationMethod === 'email' ? (
                      <form class="stack-sm" data-api={`${api}/${d.id}/verificatie/dns`} data-controle="Bezig met controleren…">
                        <div class="row">
                          <button class="btn secondary" type="submit">
                            Controleer de DNS-regel
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                </details>
              ) : null}
              {(() => {
                const sm = ov.summaries.get(d.id);
                return sm ? (
                  <div class="row domain-stats">
                    <span>
                      <b>{sm.assets}</b> assets
                    </span>
                    <span>
                      <b>{sm.openFindings}</b> open bevindingen
                    </span>
                  </div>
                ) : null;
              })()}
              {props.scans ? (
                <DomeinScanBlok
                  orgId={org.id}
                  domainId={d.id}
                  info={props.scans.domains.get(d.id)}
                  magScannen={Boolean(props.magScannen)}
                  workerActief={props.scans.workerActief}
                />
              ) : null}
            </>
          ) : props.magBeheren ? (
            <div class="grid">
              <div class="stack-sm">
                <h3>Via DNS (aangeraden)</h3>
                <p class="small">
                  Zet deze TXT-regel bij je domeinbeheerder, of stuur hem naar je IT-partner. Het kan een uur duren voor hij zichtbaar is.{' '}
                  <Waarom artikel="domein-bevestigen">Hulp nodig?</Waarom>
                </p>
                <p class="small">
                  <a href={`/o/${org.id}/domeinen/${d.id}/waar`}>Weet je niet waar je domein staat? Wij zoeken het op.</a>
                </p>
                <DnsRecord name={d.instructions.dns.name} value={d.instructions.dns.value} withType />
                <form
                  class="stack-sm"
                  data-api={`${api}/${d.id}/verificatie/dns`}
                  data-controle="Bezig met controleren…"
                  data-controle-tekst={`We vragen de DNS van ${d.name} op, ook direct bij je domeinbeheerder.`}
                >
                  <DnsControleStatus d={d} autoActief={Boolean(props.scans?.workerActief)} />
                  <div class="row">
                    <button class="btn" type="submit">
                      Controleer de DNS-regel
                    </button>
                  </div>
                </form>
              </div>
              <div class="stack-sm">
                <h3>Via e-mail</h3>
                <p class="small">We sturen een bevestigingslink naar een adres op @{d.name}. Kies een beheeradres of vul je eigen adres in.</p>
                {d.pendingEmail ? (
                  <Controle
                    stand="nog_niet"
                    titel={`Link verstuurd naar ${d.pendingEmail.address}, nog niet bevestigd.`}
                    tekst={`Verstuurd ${controleTijd(d.pendingEmail.sentAt)}, geldig tot ${datumTijd(d.pendingEmail.expiresAt)}. Niets ontvangen? Kijk in de spam of stuur hem opnieuw.`}
                  />
                ) : null}
                <form class="stack mail-verif" data-api={`${api}/${d.id}/verificatie/email`} data-next={`/o/${org.id}/assets?onderdeel=domeinen&mail=verstuurd`}>
                  <FormError />
                  <label>
                    Adres
                    <select name="address">
                      {d.instructions.emailAddresses.map((e) => (
                        <option value={e}>{e}</option>
                      ))}
                      <option value="ander">Ander adres op @{d.name}…</option>
                    </select>
                  </label>
                  <label class="eigen-adres">
                    Jouw adres
                    <span class="hint">Moet eindigen op @{d.name}.</span>
                    <input type="email" name="eigenAdres" autocomplete="email" placeholder={`naam@${d.name}`} />
                  </label>
                  <button class="btn secondary" type="submit" data-bezig="Versturen…">
                    Stuur bevestigingslink
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <p class="small">Een beheerder of de eigenaar van het account kan dit domein bevestigen.</p>
          )}
        </section>
      ))}
      {props.magBeheren && ov.suggesties.length ? (
        <section class="card">
          <h2>Hoort dit ook bij jullie?</h2>
          <p class="small">
            Deze domeinen kwamen we tegen bij jullie bevestigde domeinen, en er draait iets op. Zijn ze van jullie, voeg ze dan toe; je bevestigt daarna zelf met domeinbewijs dat ze van jullie zijn.
          </p>
          <ul class="list suggesties">
            {ov.suggesties.map((sug) => (
              <li class="stack-sm">
                <strong>{sug.domein}</strong>
                <span class="small">
                  {sug.redenen.join(' ')} {sug.dienst}
                </span>
                <div class="row">
                  <form data-api={`${api}/lijst`} data-next={`/o/${org.id}/assets?onderdeel=domeinen&toegevoegd={aantal}&bestaat={bestaatAl}&elders={eldersTekst}&bevestigd={bevestigdTekst}`}>
                    <input type="hidden" name="domeinen" value={sug.domein} />
                    <button class="btn secondary" type="submit">
                      + Toevoegen
                    </button>
                  </form>
                  <form data-api={`${api}/suggesties/afwijzen`} data-next={`/o/${org.id}/assets?onderdeel=domeinen`}>
                    <input type="hidden" name="domein" value={sug.domein} />
                    <button class="linkbtn" type="submit">
                      Niet van ons
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {props.magBeheren ? (
        <section class="card narrow" id="domein-toevoegen">
          <h2>{props.domains.length ? 'Meer domeinen toevoegen' : 'Domein toevoegen'}</h2>
          <form class="stack" data-api={`${api}/lijst`} data-next={`/o/${org.id}/assets?onderdeel=domeinen&toegevoegd={aantal}&bestaat={bestaatAl}&ongeldig={ongeldigTekst}&elders={eldersTekst}&bevestigd={bevestigdTekst}`}>
            <FormError />
            <label>
              Domeinnamen
              <span class="hint">Eén of meer, bijvoorbeeld jouwbedrijf.nl en jouwwebshop.nl. Je kunt een hele lijst plakken; scheid met een komma of nieuwe regel.</span>
              <textarea name="domeinen" rows={4} required autocomplete="off" placeholder={'jouwbedrijf.nl\njouwwebshop.nl'}></textarea>
            </label>
            <button class="btn" type="submit">
              Toevoegen
            </button>
          </form>
        </section>
      ) : null}
      </>
      ) : null}
    </>
  );
}

// Waar staat mijn domein? ----------------------------------------------------------------------

const STAND_KIND: Record<DomeinStand['stand'], Level> = { urgent: 'crit', aandacht: 'warn', in_orde: 'ok', niet_gescand: 'unk', onbevestigd: 'unk' };
const STAND_LABEL: Record<DomeinStand['stand'], string> = {
  urgent: 'Urgent',
  aandacht: 'Aandacht',
  in_orde: 'In orde',
  niet_gescand: 'Nog niet gecontroleerd',
  onbevestigd: 'Nog bevestigen',
};

/**
 * Domeinen die nog geen asset zijn: nog niet bevestigd, of bevestigd maar nog niet gescand. Ze staan in
 * Assets › Domeinen, zodat je elk domein op één plek terugvindt (Erik 2-12-2026), met de vervolgstap erbij.
 */
function WachtendeDomeinen(props: { domeinen: DomeinStand[]; pad: string }) {
  if (!props.domeinen.length) return null;
  return (
    <div class="table-wrap">
      <table class="table domein-tabel wachtende-domeinen" aria-label="Domeinen die nog wachten">
        <thead>
          <tr>
            <th>Domein</th>
            <th>Status</th>
            <th>Wat nu</th>
          </tr>
        </thead>
        <tbody>
          {props.domeinen.map((x) => (
            <tr>
              <td>
                <a class="break" href={`${props.pad}#domein-${x.naam}`}>
                  {x.naam}
                </a>
              </td>
              <td>
                <Status kind={STAND_KIND[x.stand]}>{STAND_LABEL[x.stand]}</Status>
              </td>
              <td>
                {x.stand === 'onbevestigd' ? (
                  <a href={`${props.pad}#domein-${x.naam}`}>Bevestig dat dit domein van jullie is</a>
                ) : (
                  <span class="small">Wacht op de eerste scan</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ZEKERHEID_KIND: Record<string, Level> = { waarschijnlijk: 'ok', mogelijk: 'warn', onbekend: 'unk' };
const ZEKERHEID_LABEL: Record<string, string> = { waarschijnlijk: 'Waarschijnlijk', mogelijk: 'Mogelijk', onbekend: 'Niet gevonden' };

function doorstuurMail(r: DnsHostResult, orgName: string): string {
  const subject = `Graag een DNS-regel toevoegen voor ${r.domain}`;
  const body = [
    'Hoi,',
    '',
    `Wil je voor ${r.domain} deze TXT-regel toevoegen in de DNS${r.dnsBeheer.naam ? ` (die lijkt bij ${r.dnsBeheer.naam} te staan)` : ''}?`,
    '',
    `Type: TXT`,
    `Naam: ${r.instructions.dns.name}`,
    `Waarde: ${r.instructions.dns.value}`,
    '',
    `Hiermee bevestigen we bij Qbicle dat ${r.domain} van ${orgName} is, zodat Qbicle de beveiliging van onze internetsystemen kan bewaken. De regel verandert niets aan de website of de mail.`,
    '',
    'Dank je wel!',
  ].join('\n');
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function WaarStaatDomeinPage(props: Ctx & { domainId: string; r: DnsHostResult }) {
  const { r, org } = props;
  const p = r.dnsBeheer.provider;
  return (
    <Layout title={`Waar staat ${r.domain}?`} user={props.user} org={org} active="assets">
      <div class="intro">
        <p class="small">
          <a href={`/o/${org.id}/overzicht`}>Overzicht</a> / <a href={`/o/${org.id}/assets`}>Assets</a> / <a href={`/o/${org.id}/assets?onderdeel=domeinen`}>Domeinen</a>
        </p>
        <h1 class="break">Waar staat {r.domain}?</h1>
        <p class="lead">We hebben openbare gegevens opgezocht: de naamservers, de registratie van de domeinnaam en de mailservers. We hebben niets bij je domein veranderd.</p>
      </div>
      <section class="card next-step">
        <div class="row between">
          <p class="eyebrow">DNS-beheer</p>
          <Status kind={ZEKERHEID_KIND[r.dnsBeheer.zekerheid]!}>{ZEKERHEID_LABEL[r.dnsBeheer.zekerheid]}</Status>
        </div>
        <h2>{r.dnsBeheer.naam ? `Je DNS staat ${r.dnsBeheer.zekerheid === 'waarschijnlijk' ? 'waarschijnlijk' : 'mogelijk'} bij ${r.dnsBeheer.naam}` : 'We weten niet zeker waar je DNS staat'}</h2>
        <p class="muted">{r.dnsBeheer.reden}</p>
        {p ? (
          <div class="stack-sm">
            <h3>Zo zet je de regel erin bij {p.naam}</h3>
            <ol class="steps-plain">
              {p.stappen.map((st) => (
                <li>{st}</li>
              ))}
            </ol>
            <p class="small">Menunamen kunnen iets anders heten. Kom je er niet uit, stuur de regel dan door.</p>
          </div>
        ) : null}
        <DnsRecord name={r.instructions.dns.name} value={r.instructions.dns.value} withType providerNaam={p?.naam ?? null} />
        <div class="row">
          {p ? (
            <a class="btn" href={p.inlog} rel="noopener noreferrer" target="_blank">
              Inloggen bij {p.naam}
            </a>
          ) : null}
          <a class={p ? 'btn secondary' : 'btn'} href={doorstuurMail(r, org.name)}>
            Stuur de regel naar je IT-partner of webbouwer
          </a>
          <a class="btn secondary" href={`/o/${org.id}/assets?onderdeel=domeinen`}>
            Terug naar domeinen
          </a>
        </div>
      </section>
      <section class="card">
        <h2>Wat we vonden</h2>
        <dl class="facts">
          <dt>Naamservers</dt>
          <dd>{r.nameservers.length ? r.nameservers.join(', ') : 'Niet gevonden'}</dd>
          <dt>Domeinnaam geregistreerd via</dt>
          <dd>
            {r.registrar.naam ?? 'Niet gevonden'}
            {r.registrar.naam ? <span class="small"> · hier betaal je meestal voor de domeinnaam</span> : null}
          </dd>
          <dt>Mail loopt via</dt>
          <dd>{r.mail.provider ? r.mail.provider.naam : r.mail.servers.length ? r.mail.servers.join(', ') : 'Geen mailservers gevonden'}</dd>
        </dl>
        <p class="small">Registratie en DNS-beheer kunnen bij verschillende partijen liggen. De DNS pas je aan bij de partij van de naamservers.</p>
      </section>
    </Layout>
  );
}

// Secties naast de assets ------------------------------------------------------------------

/** Koppelingen als sectie op het overzicht: wat gekoppeld is, met status en bevindingen. */
export function koppelingenSectie(standen: KoppelingStand[], plan: string | null, base: string, grens: { zin: string; upgrade?: { knop: string; url: string } } | null = null): DashSection {
  const byId = new Map(standen.map((s) => [s.id, s]));
  const inGebruik = standen.filter((s) => s.status !== 'niet_gekoppeld' && s.status !== 'ingetrokken');
  const worst = (s: KoppelingStand): Level =>
    s.status === 'fout' || s.bevindingen.some((b) => b.urgentie === 'crit')
      ? 'crit'
      : s.status === 'let_op' || s.status === 'wacht_op_it' || s.bevindingen.some((b) => b.urgentie === 'warn')
        ? 'warn'
        : 'ok';
  const levels = inGebruik.map(worst);
  const aandacht = levels.filter((l) => l !== 'ok').length;
  const level: Level | null = !inGebruik.length ? null : levels.includes('crit') ? 'crit' : levels.includes('warn') ? 'warn' : 'ok';
  return {
    key: 'koppelingen',
    label: 'Koppelingen',
    uitleg: 'Microsoft 365, cloud en router: de instellingen achter je systemen',
    count: inGebruik.length,
    level,
    status: !inGebruik.length ? (grens ? 'Niet in je pakket' : 'Nog niet gekoppeld') : aandacht ? 'Aandacht nodig' : 'Geen problemen gevonden',
    href: `${base}/koppelingen`,
    knop: inGebruik.length
      ? { label: 'Bekijk', href: `${base}/koppelingen` }
      : grens?.upgrade
        ? { label: grens.upgrade.knop, href: grens.upgrade.url }
        : { label: 'Koppeling kiezen', href: `${base}/koppelingen` },
    toelichting: inGebruik.length
      ? inGebruik
          .map((s) => KOPPELINGEN.find((x) => x.id === s.id)?.naam)
          .filter(Boolean)
          .join(', ')
      : grens
        ? grens.zin
        : 'Alleen-lezen koppelingen laten ons ook MFA, beheerders en openbare opslag zien.',
    eenheid: ['koppeling', 'koppelingen'],
  };
}

// Domein wijzigen of verwijderen --------------------------------------------------------------

export function DomeinBeherenPage(props: Ctx & { impact: DomainImpact; overview: DomainOverview }) {
  const { org, impact: im, overview: ov } = props;
  const d = im.domain;
  const api = `/api/v1/organisaties/${org.id}/domeinen/${d.id}`;
  const back = `/o/${org.id}/assets?onderdeel=domeinen`;
  const extraNa = Math.max(0, ov.gebruikt - 1 - ov.limiet);
  return (
    <Layout title={`${d.name} beheren`} user={props.user} org={org} active="assets">
      <div class="intro">
        <p class="small">
          <a href={`/o/${org.id}/overzicht`}>Overzicht</a> / <a href={`/o/${org.id}/assets`}>Assets</a> / <a href={back}>Domeinen</a> / {d.name}
        </p>
        <h1 class="break">{d.name}</h1>
        <p class="small">
          Toegevoegd op {datumTijd(d.createdAt)} · {d.verified ? `bevestigd op ${datumTijd(d.verifiedAt)}` : 'nog niet bevestigd'}
          {im.lastScanAt ? ` · laatste scan ${datumTijd(im.lastScanAt)}` : ''}
        </p>
      </div>

      <section class="card stack-sm" aria-labelledby="naam-kop">
        <h2 id="naam-kop">Naam aanpassen</h2>
        <p class="small">
          Voor een tikfout of een verkeerde extensie. Een andere naam is een ander domein: {d.verified ? 'je moet hem opnieuw bevestigen, en ' : ''}
          {im.assets ? `de ${im.assets} assets van ${d.name} gaan naar het archief.` : 'je krijgt een nieuwe code voor de DNS-regel.'}
        </p>
        <form class="stack" data-api={api} data-method="PATCH" data-next={back}>
          <FormError />
          <label>
            Domeinnaam
            <input type="text" name="naam" value={d.name} required autocomplete="off" spellcheck={false} />
          </label>
          <div>
            <button class="btn secondary" type="submit">
              Naam opslaan
            </button>
          </div>
        </form>
      </section>

      <section class="card stack-sm danger-zone" aria-labelledby="weg-kop">
        <h2 id="weg-kop">Domein verwijderen</h2>
        <p class="melding crit" role="note">
          <b>Let op, dit kun je niet ongedaan maken.</b> Wat er gebeurt als je {d.name} verwijdert:
        </p>
        <ul class="gevolgen">
          <li>We scannen {d.name} en de subdomeinen niet meer. Je krijgt er ook geen meldingen meer over.</li>
          <li>
            {im.scans ? `De scangeschiedenis (${im.scans} ${im.scans === 1 ? 'scan' : 'scans'}) wordt gewist.` : 'Er is nog geen scangeschiedenis.'}
          </li>
          <li>
            {im.assets
              ? `${im.assets} ${im.assets === 1 ? 'asset gaat' : 'assets gaan'} naar het archief${im.openFindings ? `, met ${im.openFindings} open ${im.openFindings === 1 ? 'bevinding' : 'bevindingen'}` : ''}. Ze tellen niet meer mee in je overzicht en urgentie.`
              : 'Er hangen nog geen assets aan dit domein.'}
          </li>
          <li>
            {ov.extra > 0
              ? `Je hebt nu ${ov.extra} extra ${ov.extra === 1 ? 'domein' : 'domeinen'} boven je pakket. Daarna ${extraNa}: dat scheelt ${euroKort(ov.extraDomeinCenten)} per maand vanaf de volgende verlenging.`
              : 'Je abonnement en prijs veranderen niet.'}
          </li>
          {d.verified ? <li>Voeg je het later weer toe, dan moet je het opnieuw bevestigen.</li> : null}
          <li>In het logboek staat wie het domein heeft verwijderd en wanneer.</li>
        </ul>
        <form class="stack" data-api={api} data-method="DELETE" data-next={`${back}?verwijderd=${encodeURIComponent(d.name)}`}>
          <label>
            <span>
              Typ <b class="break">{d.name}</b> om te bevestigen
            </span>
            <input
              type="text"
              name="bevestiging"
              required
              autocomplete="off"
              spellcheck={false}
              placeholder={d.name}
              data-typ-bevestig={d.name}
              aria-describedby="weg-hint"
            />
          </label>
          <p class="veld-hint" id="weg-hint" aria-live="polite">
            Typ de volledige naam{d.name.includes('.') ? `, met ${d.name.slice(d.name.indexOf('.'))} erachter` : ''}. Hoofdletters maken niet uit.
          </p>
          <FormError />
          <div>
            <button class="btn danger" type="submit">
              {d.name} definitief verwijderen
            </button>
          </div>
        </form>
      </section>
      <p>
        <a href={back}>Terug naar domeinen</a>
      </p>
    </Layout>
  );
}

/** Sectie "Systemen" in Alles in beeld: register van bedrijfskritische systemen. */
export function systemenSectie(reg: SysteemRegister, base: string): DashSection {
  const worst = (s: SysteemRegister['systemen'][number]): Level =>
    s.beoordeling.acties.some((a) => a.urgentie === 'crit') ? 'crit' : s.beoordeling.acties.length ? 'warn' : 'ok';
  const levels = reg.systemen.map(worst);
  const aandacht = levels.filter((l) => l !== 'ok').length;
  const level: Level | null = !reg.systemen.length ? null : levels.includes('crit') ? 'crit' : levels.includes('warn') ? 'warn' : 'ok';
  return {
    key: 'systemen',
    label: 'Systemen',
    uitleg: 'Software waar je bedrijf op draait: ERP, CRM, boekhouding, webshop',
    count: reg.systemen.length,
    level,
    status: !reg.systemen.length ? 'Nog niets vastgelegd' : aandacht ? 'Aandacht nodig' : 'Geen problemen gevonden',
    href: `${base}/systemen`,
    knop: reg.systemen.length ? { label: 'Bekijk', href: `${base}/systemen` } : { label: 'Systeem toevoegen', href: `${base}/systemen/nieuw` },
    toelichting: reg.systemen.length
      ? reg.systemen.map((s) => s.naam).slice(0, 4).join(', ') + (reg.systemen.length > 4 ? ' en meer' : '')
      : 'Leg vast welke software onmisbaar is, wie de eigenaar is en wat er gebeurt bij uitval.',
    eenheid: ['systeem', 'systemen'],
  };
}

// Wat we gecontroleerd hebben (dekking) --------------------------------------------------------

const DEKKING_KOP: Record<Dekking, string> = { volledig: 'Volledig gecontroleerd', deels: 'Gedeeltelijk gecontroleerd', niet: 'Nog niet gecontroleerd' };
const DEKKING_LEEG: Record<Dekking, string> = { volledig: 'Nog geen onderdeel helemaal.', deels: 'Geen.', niet: 'Geen.' };

/**
 * Doorklik van het kerncijfer "x/7 onderdelen volledig gecontroleerd" (Erik 30-11: "wat zijn
 * die 7?"). Dezelfde dekkingVoor() als de tegel, dus dezelfde aantallen. Per onderdeel: welke
 * assets erin zitten, wat we bekeken, wat ontbreekt en de ene knop die het beter maakt.
 */
export function DekkingPage(props: Ctx & { d: Dashboard; gekoppeld: string[] }) {
  const { d, org } = props;
  const base = `/o/${org.id}`;
  const dek = dekkingVoor(d, props.gekoppeld, base);
  const volgorde: Dekking[] = ['niet', 'deels', 'volledig'];
  return (
    <Layout title="Wat we gecontroleerd hebben" user={props.user} org={org} active="overzicht">
      <div class="intro">
        <p class="small">
          <a href={`${base}/overzicht`}>Overzicht</a> / Wat we gecontroleerd hebben
        </p>
        <h1>
          {dek.volledig} van de {dek.totaal} onderdelen volledig gecontroleerd
        </h1>
        <p class="lead">
          We delen alles wat van jullie aan internet hangt in {dek.totaal} onderdelen in. Een onderdeel telt pas als volledig als we alle controles
          hebben gedaan die erbij horen. Niet gecontroleerd betekent niet dat het in orde is.
        </p>
      </div>
      <section class="card dekking" aria-label="Samenvatting">
        <p>
          <b>{dek.volledig}</b> volledig, <b>{dek.deels}</b> gedeeltelijk, <b>{dek.niet}</b> nog niet. Samen {meervoud(d.counts.assets, 'asset', 'assets')}.
        </p>
      </section>
      {volgorde.map((stand) => {
        const lijst = dek.onderdelen.filter((o) => o.dekking === stand);
        return (
          <section class="dekking-groep" aria-labelledby={`dk-${stand}`} id={`dekking-${stand}`}>
            <h2 id={`dk-${stand}`}>
              {DEKKING_KOP[stand]} <span class="muted">({lijst.length})</span>
            </h2>
            {lijst.length ? null : <p class="small muted">{DEKKING_LEEG[stand]}</p>}
            {lijst.map((o) => {
              const g = ASSET_GROUPS.find((x) => x.key === o.key)!;
              const assets = d.assets.filter((a) => a.group === o.key);
              const open = assets.reduce((n, a) => n + a.openFindings, 0);
              return (
                <article class={`card dekking-kaart dk-${o.dekking}`} id={`onderdeel-${o.key}`}>
                  <div class="row between">
                    <h3 class="asset-soort">
                      <TileIcon name={o.key} />
                      {g.label}
                    </h3>
                    <span class="tile-niet">{DEKKING_KOP[o.dekking]}</span>
                  </div>
                  <p class="small">
                    {assets.length ? (
                      <>
                        {meervoud(assets.length, 'asset', 'assets')}
                        {open ? `, ${meervoud(open, 'open bevinding', 'open bevindingen')}` : ''}:{' '}
                        {assets.slice(0, 6).map((a, i) => (
                          <>
                            {i ? ', ' : ''}
                            <a href={`${base}/assets/${a.id}`}>{a.label}</a>
                            {assets.filter((x) => x.label === a.label).length > 1 ? ` (${a.typeLabel.toLowerCase()})` : ''}
                          </>
                        ))}
                        {assets.length > 6 ? (
                          <>
                            {' '}
                            en <a href={`${base}/assets?soort=${o.key}`}>{assets.length - 6} meer</a>
                          </>
                        ) : null}
                      </>
                    ) : (
                      'Nog geen assets gevonden.'
                    )}
                  </p>
                  <p>
                    <b>Bekeken:</b> {o.gekeken}
                  </p>
                  {o.nietGekeken ? (
                    <p>
                      <b>Wat ontbreekt:</b> {o.nietGekeken}
                    </p>
                  ) : null}
                  {o.actie ? (
                    <a class="btn" href={o.actie.href}>
                      {o.actie.label}
                    </a>
                  ) : null}
                </article>
              );
            })}
          </section>
        );
      })}
      <p class="small muted">
        De tegels Koppelingen en Systemen op het overzicht tellen niet mee in deze {dek.totaal}: dat zijn geen soorten assets, maar de manier waarop we meer
        kunnen zien (koppelingen) en je eigen lijst met bedrijfskritische systemen.
      </p>
    </Layout>
  );
}
