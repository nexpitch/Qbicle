/** @jsxImportSource hono/jsx */
import { dagSleutel, LOG_MAANDEN, LOG_PAGINA, LOG_SOORT_LABELS, LOG_SOORTEN, type Logboek, type LogboekRegel, type LogSoort } from '@qbicle/platform';
import { Layout, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Het logboek van de organisatie. Nieuwste eerst, per dag een kopje, tijden met
 * seconden. Standaard 20 regels; "Toon meer" laadt er 20 bij. Filter op soort,
 * zoeken op tekst of naam, en export naar CSV. Werkt zonder JavaScript.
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
export function LogRegel(props: {
  r: Pick<LogboekRegel, 'at' | 'wie' | 'tekst' | 'aantal' | 'eersteAt'> & {
    soort?: LogSoort;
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
        <span class="small muted log-wie">
          {r.wie ?? 'Qbicle'}
          {props.metSoort && r.soort ? ` · ${LOG_SOORT_LABELS[r.soort]}` : ''}
        </span>
      </span>
    </li>
  );
}

export function LogboekPage(props: { user: PageUser; org: NavOrg; l: Logboek; now?: Date }) {
  const { l, org } = props;
  const base = `/o/${org.id}/logboek`;
  const qs = (extra: Record<string, string | number | null>) => {
    const u = new URLSearchParams();
    if (l.soort) u.set('soort', l.soort);
    if (l.zoek) u.set('zoek', l.zoek);
    for (const [k, v] of Object.entries(extra)) {
      if (v === null) u.delete(k);
      else u.set(k, String(v));
    }
    const s = u.toString();
    return s ? `?${s}` : '';
  };
  const filterHref = (soort: LogSoort | null) => {
    const u = new URLSearchParams();
    if (soort) u.set('soort', soort);
    if (l.zoek) u.set('zoek', l.zoek);
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };
  const dagen = perDag(l.regels);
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

      <nav class="filters" aria-label="Soort">
        <a href={filterHref(null)} aria-current={l.soort ? undefined : 'page'}>
          Alles
        </a>
        {LOG_SOORTEN.map((s) => (
          <a href={filterHref(s)} aria-current={l.soort === s ? 'page' : undefined}>
            {LOG_SOORT_LABELS[s]}
          </a>
        ))}
      </nav>

      <section class="card stack" aria-labelledby="logboek-kop">
        <form class="log-zoek" method="get" action={base} role="search">
          {l.soort ? <input type="hidden" name="soort" value={l.soort} /> : null}
          <label class="grow">
            <span class="sr-only">Zoeken in het logboek</span>
            <input type="search" name="zoek" value={l.zoek} placeholder="Zoek op domein, actie of naam" maxlength={100} />
          </label>
          <button class="btn secondary" type="submit">
            Zoeken
          </button>
          <a class="btn secondary" href={`${base}/export.csv${qs({})}`} download>
            Exporteer CSV
          </a>
        </form>

        <div class="row between log-kop">
          <h2 id="logboek-kop" class="log-teller">
            {l.totaal ? `${Math.min(l.regels.length, l.totaal)} van ${l.totaal} ${l.totaal === 1 ? 'regel' : 'regels'}` : 'Geen regels'}
          </h2>
          <span class="small muted">Nieuwste eerst · tijden in Nederlandse tijd</span>
        </div>

        {dagen.length ? (
          dagen.map((d) => (
            <div class="log-dag">
              <h3>{dagKop(d.dag, props.now)}</h3>
              <ol class="log-lijst">
                {d.regels.map((r) => (
                  <LogRegel r={r} metSoort={!l.soort} id={`r${n++}`} />
                ))}
              </ol>
            </div>
          ))
        ) : (
          <p class="muted">
            {l.zoek || l.soort ? 'Niets gevonden met dit filter.' : 'Nog niets gebeurd. Zodra je een domein toevoegt of scant, staat het hier.'}
          </p>
        )}

        {l.meer ? (
          <a class="btn secondary log-meer" href={`${base}${qs({ aantal: l.regels.length + LOG_PAGINA })}#r${l.regels.length}`}>
            Toon meer
          </a>
        ) : null}
        <p class="small muted">
          Hier staan de laatste {LOG_MAANDEN} maanden. Oudere regels bewaren we wel, maar tonen we niet in deze lijst. Gelijke regels direct na elkaar zijn
          samengevoegd tot één regel met "x keer".
        </p>
      </section>
    </Layout>
  );
}
