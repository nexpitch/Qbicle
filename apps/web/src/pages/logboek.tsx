/** @jsxImportSource hono/jsx */
import {
  dagSleutel,
  LOG_MAANDEN,
  LOG_PAGINA,
  LOG_PERIODE_LABELS,
  LOG_PERIODES,
  LOG_SOORT_LABELS,
  LOG_SOORTEN,
  LOG_WIE,
  LOG_WIE_LABELS,
  logFilterActief,
  logFilterQuery,
  type Logboek,
  type LogboekRegel,
  type LogSoort,
} from '@qbicle/platform';
import { Layout, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Het logboek van de organisatie. Per dag een kopje, tijden met seconden, kolommen
 * Wanneer | Wat | Wie (zelfde opzet als het partnerlogboek). Standaard 20 regels;
 * "Toon meer" laadt er 20 bij. Zoeken op tekst of naam, filteren op wie, soort en
 * periode, sorteren nieuwste of oudste eerst. De CSV-export volgt de filters.
 * Werkt zonder JavaScript; met JavaScript past de lijst zich direct aan bij een keuze.
 */

const TZ = 'Europe/Amsterdam';

/** "13:37:12" in Nederlandse tijd. */
export function klokMetSeconden(d: Date | string): string {
  return new Date(d).toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: TZ,
  });
}

/** "30 nov 13:37:12", of "vandaag 13:37:12" / "gisteren ...". */
export function logTijd(d: Date | string, now = new Date()): string {
  const x = new Date(d);
  const dag = dagKop(dagSleutel(x), now).toLowerCase();
  return `${dag} ${klokMetSeconden(x)}`;
}

/** "Vandaag", "Gisteren" of "maandag 24 november" (met jaar als het niet dit jaar is). */
export function dagKop(sleutel: string, now = new Date()): string {
  const vandaag = dagSleutel(now);
  const gisteren = dagSleutel(new Date(now.getTime() - 86_400_000));
  if (sleutel === vandaag) return 'Vandaag';
  if (sleutel === gisteren) return 'Gisteren';
  const [j, m, d] = sleutel.split('-').map(Number) as [number, number, number];
  const datum = new Date(Date.UTC(j, m - 1, d, 12));
  const ditJaar = vandaag.slice(0, 4) === String(j);
  const tekst = datum.toLocaleDateString('nl-NL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(ditJaar ? {} : { year: 'numeric' }),
    timeZone: TZ,
  });
  return tekst.charAt(0).toUpperCase() + tekst.slice(1);
}

/** Groepeer op dag, met behoud van volgorde (nieuwste eerst). */
export function perDag<T extends { at: Date }>(regels: T[]): { dag: string; regels: T[] }[] {
  const uit: { dag: string; regels: T[] }[] = [];
  for (const r of regels) {
    const dag = dagSleutel(new Date(r.at));
    const laatste = uit[uit.length - 1];
    if (laatste?.dag === dag) laatste.regels.push(r);
    else uit.push({ dag, regels: [r] });
  }
  return uit;
}

/** Eén regel: tijd met seconden, wat, wie. Samengevoegde regels tonen "x keer" en de eerste tijd. */
const ROL: Record<LogboekRegel['wieSoort'], string> = { medewerker: 'Medewerker', partner: 'IT-partner', qbicle: 'Automatisch' };

export function LogRegel(props: {
  r: Pick<LogboekRegel, 'at' | 'wie' | 'tekst' | 'aantal' | 'eersteAt'> & {
    soort?: LogSoort;
    wieSoort?: LogboekRegel['wieSoort'];
  };
  metSoort?: boolean;
  id?: string;
}) {
  const { r } = props;
  return (
    <li id={props.id}>
      <time class="log-tijd" datetime={new Date(r.at).toISOString()}>
        {klokMetSeconden(r.at)}
      </time>
      <span class="log-wat">
        <span>
          {r.tekst}
          {r.aantal > 1 ? (
            <span class="log-keer">
              {' '}
              · {r.aantal} keer
              {r.eersteAt ? `, sinds ${klokMetSeconden(r.eersteAt)}` : ''}
            </span>
          ) : null}
        </span>
        {props.metSoort && r.soort ? <span class="small muted log-soort">{LOG_SOORT_LABELS[r.soort]}</span> : null}
      </span>
      <span class={`log-wie${r.wieSoort ? ` ${r.wieSoort}` : ''}`}>
        {r.wie ?? 'Qbicle'}
        {r.wieSoort ? <span class="small muted">{ROL[r.wieSoort]}</span> : null}
      </span>
    </li>
  );
}

export function LogboekPage(props: { user: PageUser; org: NavOrg; l: Logboek; now?: Date }) {
  const { l, org } = props;
  const base = `/o/${org.id}/logboek`;
  const actief = logFilterActief(l);
  const dagen = perDag(l.regels);
  const woord = (n: number) => (n === 1 ? 'gebeurtenis' : 'gebeurtenissen');
  let n = 0;
  return (
    <Layout title="Logboek" user={props.user} org={org} active="acties">
      <div class="intro">
        <p class="small">
          <a href={`/o/${org.id}/overzicht`}>Overzicht</a> / <a href={`/o/${org.id}/acties`}>Acties</a> / Logboek
        </p>
        <h1>Logboek</h1>
        <p class="lead">Wat er gebeurde, door wie en wanneer. Handig voor je IT-partner, je verzekeraar of een audit.</p>
      </div>

      <section class="card stack" aria-labelledby="logboek-kop">
        <form class="filters log-filters" method="get" action={base} role="search" data-direct="">
          <label class="grow">
            Zoeken
            <input type="search" name="zoek" value={l.zoek} placeholder="Zoek op domein, actie of naam" maxlength={100} />
          </label>
          <label>
            Wie
            <select name="wie">
              <option value="">Iedereen</option>
              {LOG_WIE.map((w) => (
                <option value={w} selected={l.wie === w}>
                  {LOG_WIE_LABELS[w]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Soort
            <select name="soort">
              <option value="">Alles</option>
              {LOG_SOORTEN.map((s) => (
                <option value={s} selected={l.soort === s}>
                  {LOG_SOORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Periode
            <select name="periode">
              {[...LOG_PERIODES].reverse().map((d) => (
                <option value={d === 365 ? '' : String(d)} selected={l.periode === d}>
                  {LOG_PERIODE_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sorteren
            <select name="volgorde">
              <option value="" selected={l.volgorde === 'nieuw'}>
                Nieuwste eerst
              </option>
              <option value="oud" selected={l.volgorde === 'oud'}>
                Oudste eerst
              </option>
            </select>
          </label>
          <button class="btn secondary" type="submit">
            Toon
          </button>
        </form>

        <div class="row between log-kop">
          <p id="logboek-kop" class="log-teller" role="status">
            {actief ? (
              <>
                <b>{l.totaal}</b> van {l.alles} {woord(l.alles)} · <a href={base}>Filter wissen</a>
              </>
            ) : l.alles ? (
              <>
                <b>{l.alles}</b> {woord(l.alles)}
              </>
            ) : (
              'Nog geen gebeurtenissen'
            )}
          </p>
          <a class="btn secondary small-btn" href={`${base}/export.csv${logFilterQuery(l)}`} download>
            {actief ? 'Exporteer deze selectie als csv' : 'Exporteer als csv'}
          </a>
        </div>

        {dagen.length ? (
          <div class="log-tabel">
            <div class="log-kolommen small muted" aria-hidden="true">
              <span>Wanneer</span>
              <span>Wat</span>
              <span>Wie</span>
            </div>
            {dagen.map((d) => (
              <div class="log-dag">
                <h3>{dagKop(d.dag, props.now)}</h3>
                <ol class="log-lijst">
                  {d.regels.map((r) => (
                    <LogRegel r={r} metSoort={!l.soort} id={`r${n++}`} />
                  ))}
                </ol>
              </div>
            ))}
          </div>
        ) : (
          <p class="muted">
            {actief ? (
              <>
                Niets gevonden met deze filters. <a href={base}>Filter wissen</a>
              </>
            ) : (
              'Nog niets gebeurd. Zodra je een domein toevoegt of scant, staat het hier.'
            )}
          </p>
        )}

        {l.meer ? (
          <p class="row log-meer">
            <a class="btn secondary" href={`${base}${logFilterQuery(l, { aantal: l.regels.length + LOG_PAGINA })}#r${l.regels.length}`}>
              Toon meer
            </a>
            <span class="small muted">
              {l.regels.length} van {l.totaal} getoond
            </span>
          </p>
        ) : null}
        <p class="small muted">
          Tijden in Nederlandse tijd. Hier staan de laatste {LOG_MAANDEN} maanden; oudere regels bewaren we wel, maar tonen we niet. Regels in het logboek
          kun je niet wijzigen of wissen. Gelijke regels direct na elkaar zijn samengevoegd tot één regel met "x keer".
        </p>
      </section>
    </Layout>
  );
}
