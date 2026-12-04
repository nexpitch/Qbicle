/** @jsxImportSource hono/jsx */
import { AWS_ROL, vindKoppeling, vindTokenCloud, type CloudAsset, type CloudAssetSoort, type Koppeling, type KoppelingId, type KoppelingStand } from '@qbicle/koppelingen';
import { FormError, Layout, PakketgrensKaart, Status, type NavOrg, type PageUser } from '../layout.tsx';
import type { Pakketgrens } from '@qbicle/platform';
import { KoppelingStatusBadge } from './koppelingen.tsx';

type Ctx = { user: PageUser; org: NavOrg };

/** De vier clouds in de wizard, in deze volgorde. Google Cloud is de bestaande koppeling. */
export const CLOUD_KEUZE: { id: KoppelingId; zin: string; hoe: string }[] = [
  { id: 'aws', zin: "Servers, IP-adressen, API's en opslag in Amazon Web Services.", hoe: 'Eén bestand uploaden in AWS, geen sleutels' },
  { id: 'cloudflare', zin: 'Al je domeinen en DNS-records, en de SSL-instellingen.', hoe: 'Een token dat alleen mag lezen' },
  { id: 'azure', zin: "Servers, websites, API's en opslag in Microsoft Azure.", hoe: 'Toestemming bij Microsoft, geen geheimen' },
  { id: 'google-cloud', zin: 'Projecten in Google Cloud: opslag, servers en databases.', hoe: 'Leesrol voor Qbicle, geen sleutelbestand' },
  { id: 'hetzner', zin: 'Servers, IP-adressen en firewalls in Hetzner Cloud.', hoe: 'Een token dat alleen mag lezen' },
  { id: 'digitalocean', zin: 'Droplets, IP-adressen, firewalls en DNS in DigitalOcean.', hoe: 'Een token dat alleen mag lezen' },
];

/** Partijen zonder koppeling: wat we bij jullie zagen of wat jullie vastlegden. Eén getal voor de rij "Andere aanbieder". */
export interface AndereAanbieders {
  /** Herkend in de scan (DNS, servernaam, netwerk), nog niet bevestigd. */
  herkend: number;
  /** Vastgelegd, maar niet te controleren via een koppeling. */
  nietGecontroleerd: number;
}

const LOGO: Record<string, string> = {
  aws: 'M4 15c4 3 12 3 16 0 M17 14l3 1-1 3 M7 9V6l2 3 2-3v3 M14 9l1-3 1 3 1-3 1 3',
  cloudflare: 'M7 17h11a3 3 0 0 0 0-6 5 5 0 0 0-9.6-1.5A4 4 0 0 0 7 17z',
  azure: 'M10 4h4l-6 16H4z M14 9l6 11h-9',
  'google-cloud': 'M8 17h9a4 4 0 0 0 0-8 6 6 0 0 0-11 2 3 3 0 0 0 2 6z',
  hetzner: 'M6 4v16 M18 4v16 M6 12h12',
  digitalocean: 'M12 20a8 8 0 1 0-8-8h4a4 4 0 1 1 4 4z M8 16v4 M4 16h4',
  anders: 'M12 5v14 M5 12h14',
};

export function CloudLogo(props: { id: string }) {
  return (
    <svg class="cloud-logo" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d={LOGO[props.id] ?? LOGO['google-cloud']} />
    </svg>
  );
}

/** Wizard stap 1: welke cloud? Eén zin, één keuze. */
export function CloudKiezenPage(props: Ctx & { standen: KoppelingStand[]; plan: string | null; grens?: Pakketgrens | null; anders?: AndereAanbieders }) {
  const { org } = props;
  const byId = new Map(props.standen.map((s) => [s.id, s]));
  return (
    <Layout title="Cloud koppelen" user={props.user} org={org} active="koppelingen">
      <a href={`/o/${org.id}/koppelingen`}>← Alle koppelingen</a>
      <div class="intro">
        <span class="eyebrow">Stap 1 van 3 · Kies je cloud</span>
        <h1>Cloud koppelen</h1>
        <p class="lead">Wij vinden wat van jullie aan internet hangt, ook wat je vergeten bent. Alleen-lezen, en met één klik weer uit.</p>
      </div>
      {props.grens ? <PakketgrensKaart grens={props.grens} /> : null}
      <ol class="wizard-stappen" aria-label="Stappen">
        <li aria-current="step">Kies je cloud</li>
        <li>Geef leestoegang</li>
        <li>Controleren</li>
      </ol>
      <ul class="cloud-keuze">
        {CLOUD_KEUZE.map((c) => {
          const k = vindKoppeling(c.id)!;
          return (
            <li>
              <a class="cloud-rij" href={`/o/${org.id}/koppelingen/${c.id}`}>
                <CloudLogo id={c.id} />
                <span class="stack-xs grow">
                  <b>{k.naam}</b>
                  <span class="small">{c.zin}</span>
                  <span class="meta">
                    {c.hoe} · {k.duur}
                  </span>
                </span>
                <KoppelingStatusBadge k={k} s={byId.get(c.id)} plan={props.plan} grens={props.grens ?? null} />
                <span class="pijl" aria-hidden="true">
                  →
                </span>
              </a>
            </li>
          );
        })}
        <li>
          <AndereAanbiederRij orgId={org.id} a={props.anders} />
        </li>
      </ul>
      <details class="uitklap">
        <summary>Waarom koppelen, en wat lezen we?</summary>
        <ul class="plain">
          <li>Van buiten zien we alleen wat aan jullie domeinen hangt. Een server met alleen een IP-adres, of een vergeten testomgeving, vinden we pas via de cloud zelf.</li>
          <li>We lezen lijsten en instellingen: welke adressen, welke poorten open, of opslag openbaar is. Nooit bestanden, databases, logboeken of geheimen.</li>
          <li>Wat we vinden komt in jullie overzicht en gaat mee in de dagelijkse scan van buiten.</li>
          <li>Kunnen we iets niet lezen, dan staat er eerlijk “niet gecontroleerd”. Dat is iets anders dan “in orde”.</li>
        </ul>
      </details>
    </Layout>
  );
}

/**
 * Rij "Andere aanbieder": TransIP, Vercel, een lokale hoster. Geen koppeling, wel zichtbaar.
 * Eén getal (wat we zagen of wat is vastgelegd zonder controle), één zin, één knop.
 */
function AndereAanbiederRij(props: { orgId: string; a: AndereAanbieders | undefined }) {
  const herkend = props.a?.herkend ?? 0;
  const niet = props.a?.nietGecontroleerd ?? 0;
  const zin = herkend
    ? `We zagen ${herkend} ${herkend === 1 ? 'aanbieder' : 'aanbieders'} bij jullie die nog niet in de lijst ${herkend === 1 ? 'staat' : 'staan'}.`
    : niet
      ? `${niet} ${niet === 1 ? 'aanbieder staat' : 'aanbieders staan'} in de lijst zonder koppeling: niet gecontroleerd.`
      : 'TransIP, Vercel, een lokale hoster? Leg hem vast, dan ontbreekt hij niet in je overzicht.';
  return (
    <a class="cloud-rij" href={`/o/${props.orgId}/koppelingen#andere-partijen`}>
      <CloudLogo id="anders" />
      <span class="stack-xs grow">
        <b>Andere aanbieder</b>
        <span class="small">{zin}</span>
        <span class="meta">Zelf invullen of bevestigen wat we herkenden · 1 minuut</span>
      </span>
      {herkend ? <Status kind="warn">{herkend} herkend</Status> : niet ? <Status kind="unk">{niet} niet gecontroleerd</Status> : null}
      <span class="pijl" aria-hidden="true">
        →
      </span>
    </a>
  );
}

// ---------------------------------------------------------------------------------------
// Stap 2: per cloud het blok "Koppelen" op de koppelpagina
// ---------------------------------------------------------------------------------------

export interface CloudKoppelInfo {
  /** AWS: één account of de hele organisatie (keuze via ?soort=). */
  awsSoort?: 'account' | 'organisatie';
  /** AWS: de code van deze organisatie. */
  externeId?: string;
  /** AWS: accountnummer van Qbicle, of null als Qbicle het nog niet heeft ingesteld (testmodus). */
  qbicleAccount?: string | null;
  /** AWS: snelle link naar CloudFormation met alles ingevuld (als het openbare sjabloon op S3 staat). */
  snelleLink?: string | null;
  /** Azure: link naar het toestemmingsscherm (of de testversie daarvan). */
  toestemmingsLink?: string;
  /** Azure: is er al toestemming gegeven (tenant bekend)? */
  tenant?: string | null;
  /** Microsoft 365, Apps met toegang (vlag aan): link naar de toestemming voor de aparte app. */
  appsToestemmingsLink?: string;
  /** Microsoft 365, Apps met toegang: terug van Microsoft zonder (geldige) toestemming. */
  appsMislukt?: boolean;
  /** Azure/Microsoft 365: Microsoft stuurde terug zonder toestemming. */
  toestemmingMislukt?: boolean;
  /** Google Search Console: e-mailadres van het Qbicle-serviceaccount (niet geheim), of null als nog niet ingesteld. */
  serviceAccount?: string | null;
}

export function AwsKoppelen(props: { orgId: string; info: CloudKoppelInfo; s: KoppelingStand }) {
  const { orgId, info } = props;
  const soort = info.awsSoort ?? 'account';
  const api = `/api/v1/organisaties/${orgId}/koppelingen/aws`;
  return (
    <div class="stack koppel-blok">
      <div class="segment" role="tablist" aria-label="Wat koppel je?">
        <a role="tab" aria-selected={soort === 'account' ? 'true' : 'false'} href={`/o/${orgId}/koppelingen/aws`}>
          Eén account
        </a>
        <a role="tab" aria-selected={soort === 'organisatie' ? 'true' : 'false'} href={`/o/${orgId}/koppelingen/aws?soort=organisatie`}>
          Hele organisatie
        </a>
      </div>
      <p class="small">
        {soort === 'account'
          ? 'Het bestand maakt in jullie account één rol aan die alleen mag lezen. Geen wachtwoord, geen sleutels.'
          : 'Eén bestand voor het beheeraccount. Het zet de rol in elk account, ook in accounts die later bijkomen.'}
      </p>
      <div class="row">
        {info.snelleLink ? (
          <a class="btn" href={info.snelleLink} target="_blank" rel="noopener noreferrer">
            Openen in AWS
          </a>
        ) : null}
        <a class={info.snelleLink ? 'btn secondary' : 'btn'} href={`${api}/sjabloon?soort=${soort}`} download={`qbicle-aws-${soort}.json`}>
          Bestand downloaden
        </a>
      </div>
      {info.qbicleAccount === null ? (
        <p class="small muted">Testmodus: Qbicle heeft nog geen eigen AWS-account ingesteld. Het bestand vraagt dan ook om de rol van Qbicle; gebruik het alleen om te proberen.</p>
      ) : null}
      <form class="stack" data-api={`${api}/controleren`}>
        <FormError />
        <input type="hidden" name="soort" value={soort} />
        <label>
          RolArn uit het tabblad Uitvoer
          <input type="text" name="rolArn" class="mono" required placeholder={`arn:aws:iam::123456789012:role/${AWS_ROL}`} value={props.s.cloud?.rolArn ?? ''} autocomplete="off" spellcheck={false} />
        </label>
        <div class="row">
          <button class="btn" type="submit" data-bezig="Bezig met controleren…">
            Controleren
          </button>
        </div>
      </form>
      <details class="uitklap">
        <summary>Liever zelf een rol maken?</summary>
        <p class="small">Dat kan, bijvoorbeeld met je eigen tooling. Gebruik dan precies deze twee waarden en de rechten uit het bestand.</p>
        <div class="kopieer-blok">
          <div class="kopieer-regel">
            <div class="row">
              <b>Accountnummer van Qbicle</b>
              {info.qbicleAccount ? (
                <button type="button" class="btn secondary klein" data-kopieer={info.qbicleAccount}>
                  Kopieer
                </button>
              ) : null}
            </div>
            {info.qbicleAccount ? <code class="kopieer-waarde">{info.qbicleAccount}</code> : <span class="small">Nog niet ingesteld (testmodus).</span>}
          </div>
          <div class="kopieer-regel">
            <div class="row">
              <b>Jullie code (externe ID)</b>
              <button type="button" class="btn secondary klein" data-kopieer={info.externeId ?? ''}>
                Kopieer
              </button>
            </div>
            <code class="kopieer-waarde">{info.externeId}</code>
            <span class="small">Hoort alleen bij jullie organisatie. Zet bij de rol het vinkje “Externe ID vereisen” aan en laat “MFA vereisen” uit.</span>
          </div>
        </div>
      </details>
    </div>
  );
}

export function CloudflareKoppelen(props: { orgId: string; s: KoppelingStand }) {
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/cloudflare`;
  return (
    <div class="stack koppel-blok">
      <div class="row">
        <a class="btn secondary" href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener noreferrer">
          Cloudflare openen
        </a>
      </div>
      <form class="stack" data-api={`${api}/controleren`}>
        <FormError />
        <label>
          Token
          <input type="password" name="token" class="mono" required minlength={40} maxlength={40} autocomplete="off" spellcheck={false} placeholder="40 tekens" />
        </label>
        {props.s.cloud?.tokenEinde ? <p class="small">Vorige poging: token eindigend op …{props.s.cloud.tokenEinde}.</p> : null}
        <div class="row">
          <button class="btn" type="submit" data-bezig="Bezig met controleren…">
            Controleren
          </button>
        </div>
        <p class="small">We bewaren het token versleuteld en tonen alleen de laatste vier tekens. Het komt nooit in een logboek.</p>
      </form>
    </div>
  );
}

/** Hetzner, DigitalOcean: token plakken en controleren. Zelfde vorm als Cloudflare. */
export function TokenKoppelen(props: { orgId: string; id: string; s: KoppelingStand }) {
  const tc = vindTokenCloud(props.id);
  if (!tc) return null;
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/${tc.id}/token-controleren`;
  return (
    <div class="stack koppel-blok">
      <div class="row">
        <a class="btn secondary" href={tc.openLink} target="_blank" rel="noopener noreferrer">
          {tc.openTekst}
        </a>
      </div>
      <form class="stack" data-api={api}>
        <FormError />
        <label>
          Token
          <input type="password" name="token" class="mono" required maxlength={200} autocomplete="off" spellcheck={false} placeholder={tc.placeholder} />
        </label>
        {props.s.cloud?.tokenEinde ? <p class="small">Vorige poging: token eindigend op …{props.s.cloud.tokenEinde}.</p> : null}
        <div class="row">
          <button class="btn" type="submit" data-bezig="Bezig met controleren…">
            Controleren
          </button>
        </div>
        <p class="small">We gebruiken het token één keer en bewaren het niet. Het komt nooit in een logboek.</p>
      </form>
    </div>
  );
}

export function AzureKoppelen(props: { orgId: string; info: CloudKoppelInfo }) {
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/azure`;
  const klaar = Boolean(props.info.tenant);
  return (
    <div class="stack koppel-blok">
      <div class="row">
        {klaar ? <Status kind="ok">Toestemming gegeven</Status> : null}
        <a class={klaar ? 'btn secondary' : 'btn'} href={props.info.toestemmingsLink}>
          {klaar ? 'Opnieuw toestemming geven' : 'Toestemming geven bij Microsoft'}
        </a>
      </div>
      {klaar ? (
        <form class="stack" data-api={`${api}/controleren`}>
          <FormError />
          <p class="small">Geef daarna in Azure de rol Lezer aan “Qbicle” (stap 2 tot 4) en klik op Controleren.</p>
          <div class="row">
            <button class="btn" type="submit" data-bezig="Bezig met controleren…">
              Controleren
            </button>
          </div>
        </form>
      ) : (
        <p class="small">Je komt op de inlogpagina van Microsoft zelf en daarna weer hier.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Stap 3: wat we vonden. Eén getal, één zin; de lijst op aanvraag.
// ---------------------------------------------------------------------------------------

const SOORT_NAAM: Record<CloudAssetSoort, string> = {
  ip: 'IP-adres',
  server: 'Server',
  loadbalancer: 'Load balancer',
  api: 'API',
  cdn: 'CDN',
  'dns-zone': 'Domein',
  hostnaam: 'Hostnaam',
  bucket: 'Opslag',
  database: 'Database',
  beveiligingsgroep: 'Firewallregels',
};

export function CloudAssetsKaart(props: { k: Koppeling; s: KoppelingStand }) {
  const assets = props.s.assets ?? [];
  const dekking = props.s.dekking ?? [];
  const niet = dekking.filter((d) => d.status === 'niet_gecontroleerd');
  const scan = assets.filter((a) => a.scannen).length;
  return (
    <section class="card">
      <h2>Gevonden op internet</h2>
      <p class="groot-getal">
        <b>{assets.length}</b> {assets.length === 1 ? 'onderdeel' : 'onderdelen'}
      </p>
      <p class="small">
        {scan ? `${scan} ${scan === 1 ? 'adres gaat' : 'adressen gaan'} mee in de dagelijkse scan van buiten. ` : ''}
        Ze staan ook bij Assets, met {props.k.naam} als bron.
      </p>
      {niet.length ? (
        <div class="melding warn">
          <b>
            {niet.length} {niet.length === 1 ? 'onderdeel' : 'onderdelen'} niet gecontroleerd.
          </b>{' '}
          Dat is niet hetzelfde als in orde.
          <ul class="plain small">
            {niet.slice(0, 6).map((d) => (
              <li>
                {d.onderdeel}: {d.reden}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {assets.length ? (
        <details class="uitklap">
          <summary>Alle {assets.length} bekijken</summary>
          <CloudAssetLijst assets={assets} />
        </details>
      ) : null}
    </section>
  );
}

export function CloudAssetLijst(props: { assets: CloudAsset[] }) {
  return (
    <ul class="cloud-assets">
      {props.assets.map((a) => (
        <li>
          <span class="tag">{SOORT_NAAM[a.soort]}</span>
          <span class="stack-xs grow">
            <span class="mono">{a.waarde}</span>
            <span class="meta">{a.bron}</span>
          </span>
          {a.scannen ? <Status kind="ok">In de scan</Status> : a.openbaar ? <Status kind="warn">Openbaar</Status> : <Status kind="unk">Niet openbaar</Status>}
        </li>
      ))}
    </ul>
  );
}

/** Sectie op de pagina Assets: wat de cloudkoppelingen vonden, per koppeling. */
export function CloudAssetsSectie(props: { orgId: string; standen: KoppelingStand[] }) {
  const met = props.standen.filter((s) => (s.status === 'actief' || s.status === 'let_op') && s.assets?.length);
  if (!met.length) return null;
  const totaal = met.reduce((n, s) => n + (s.assets?.length ?? 0), 0);
  return (
    <section class="card" aria-labelledby="cloud-assets-kop">
      <div class="row between">
        <h2 id="cloud-assets-kop">Uit je cloud</h2>
        <span class="meta">{totaal} via koppelingen</span>
      </div>
      {met.map((s) => (
        <details class="uitklap">
          <summary>
            {vindKoppeling(s.id)?.naam} · {s.assets!.length}
          </summary>
          <CloudAssetLijst assets={s.assets!} />
          <p class="small">
            <a href={`/o/${props.orgId}/koppelingen/${s.id}`}>Naar de koppeling</a>
          </p>
        </details>
      ))}
    </section>
  );
}
