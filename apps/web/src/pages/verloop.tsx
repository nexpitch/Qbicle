import { actiesFilterUrl, type TrendPoint } from '@qbicle/platform';
import { datum } from '../layout.tsx';

/**
 * Kaart "Verloop" op het overzicht (Erik 3-12-2026, variant A uit het ontwerp): de urgentie als lijn
 * en de open acties als staafjes, nu met wat er speelt en wat de klant oploste.
 *
 * - Kopzin in gewone taal met één knop: wat is opgelost en wat nog urgent open staat.
 * - Urgentie: lijn in de kleur van de urgentieband, met markeringen voor wat er gebeurde
 *   (urgent gevonden, opgelost, nieuw domein).
 * - Open acties: staafjes gestapeld naar urgent, aandacht en ter info (zelfde indeling als de kerncijfers).
 *   Een week zonder controle is gearceerd: de stand is doorgetrokken, niet gemeten, en dus nooit "in orde".
 * - Weekregel: zweven of tikken op een week toont die week in tekst (app.js), zonder script de laatste week.
 * - Teller: "opgelost met Qbicle" alleen voor acties die de klant afvinkte en die de controle bevestigde;
 *   anders neutraal "punten opgelost, Qbicle ziet ze niet meer". Geen vergelijking met anderen:
 *   daar is nog geen eerlijke vergelijkingsgroep voor.
 * - Kleur is nooit de enige drager: legenda, weekregel en tabel zeggen hetzelfde in woorden.
 */

const W = 640;
const PAD = { l: 44, r: 40 };
const IW = W - PAD.l - PAD.r;

/** Dag en korte maand, voor de as en de weekregel: "22 okt". */
function kort(d: Date | string): string {
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' }).replace('.', '');
}

/** Dag en volledige maand zonder jaar: "10 september". */
function dagMaand(d: Date | string): string {
  return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
}

function meervoud(n: number, een: string, meer: string): string {
  return `${n} ${n === 1 ? een : meer}`;
}

/** Kleurklasse van een urgentie, volgens de banden van het scoremodel (25, 50, 75). */
export function urgentieKlasse(v: number): 'vl-crit' | 'vl-warn' | 'vl-geel' | 'vl-ok' {
  return v >= 75 ? 'vl-crit' : v >= 50 ? 'vl-warn' : v >= 25 ? 'vl-geel' : 'vl-ok';
}

export interface VerloopSamenvatting {
  /** Datum van het eerste punt, "10 september". */
  sinds: string;
  opgelost: number;
  opgelostUrgent: number;
  /** Zelf afgevinkte acties die de controle bevestigde. */
  bevestigd: number;
  nieuw: number;
  urgentOpen: number;
  openNu: number;
  /** Of de laatste week volledig gecontroleerd is. */
  laatsteControle: TrendPoint['controle'];
}

/** Wat er sinds het eerste punt gebeurde. Het eerste punt telt niet mee: dat is het beginpunt. */
export function verloopSamenvatting(t: TrendPoint[]): VerloopSamenvatting {
  const na = t.slice(1);
  const laatste = t.at(-1);
  return {
    sinds: t[0] ? dagMaand(t[0].at) : '',
    opgelost: na.reduce((s, p) => s + p.opgelost, 0),
    opgelostUrgent: na.reduce((s, p) => s + p.opgelostUrgent, 0),
    bevestigd: na.reduce((s, p) => s + p.bevestigd, 0),
    nieuw: na.reduce((s, p) => s + p.nieuw, 0),
    urgentOpen: laatste?.perNiveau.crit ?? 0,
    openNu: laatste?.acties ?? 0,
    laatsteControle: laatste?.controle ?? 'geen',
  };
}

/** De kopzin: één zin, alleen gemeten feiten, urgent open altijd genoemd. */
export function verloopZin(s: VerloopSamenvatting): string {
  const eerst =
    s.opgelost > 0
      ? `Sinds ${s.sinds} ${s.opgelost === 1 ? 'is 1 punt' : `zijn ${s.opgelost} punten`} opgelost.`
      : s.nieuw > 0
        ? `Sinds ${s.sinds} kwamen er ${meervoud(s.nieuw, 'nieuw punt', 'nieuwe punten')} bij.`
        : `Sinds ${s.sinds} is er weinig veranderd.`;
  const dan =
    s.urgentOpen > 0
      ? ` Er ${s.urgentOpen === 1 ? 'staat nog 1 urgente actie' : `staan nog ${s.urgentOpen} urgente acties`} open.`
      : s.openNu > 0
        ? ` Er staat niets urgents open, wel ${meervoud(s.openNu, 'andere actie', 'andere acties')}.`
        : ' Er staan geen acties open.';
  // Niet gecontroleerd is nooit "in orde": zeg het als de stand van nu niet (volledig) gemeten is.
  const controle =
    s.laatsteControle === 'geen'
      ? ' Deze week is nog niet gecontroleerd.'
      : s.laatsteControle === 'deels'
        ? ' Deze week zijn nog niet al je domeinen gecontroleerd.'
        : '';
  return eerst + dan + controle;
}

/** Eén week in woorden: voor de weekregel, de schermlezer en de tabel. */
export function weekTekst(p: TrendPoint, eerste: boolean): string {
  const delen = [
    `Week van ${kort(p.at)}: urgentie ${p.urgency}.`,
    p.acties
      ? `${meervoud(p.acties, 'open actie', 'open acties')}: ${p.perNiveau.crit} urgent, ${p.perNiveau.warn} aandacht, ${p.perNiveau.info} ter info.`
      : 'Geen open acties.',
  ];
  if (p.controle === 'geen') {
    delen.push('Geen controle in deze week: dit is de stand van de vorige controle.');
  } else {
    if (!eerste) delen.push(`${p.nieuw} nieuw, ${p.opgelost} opgelost.`);
    if (p.bevestigd) delen.push(`${meervoud(p.bevestigd, 'afgevinkte actie', 'afgevinkte acties')} bevestigd: de controle ziet ${p.bevestigd === 1 ? 'hem' : 'ze'} niet meer.`);
    if (p.controle === 'deels') delen.push('Niet al je domeinen zijn in deze week gecontroleerd.');
  }
  for (const g of p.gebeurtenissen) delen.push(g.tekst + '.');
  return delen.join(' ');
}

type Markering = 'gevonden' | 'opgelost' | 'domein';

/** Belangrijkste markering van een week: urgent gevonden gaat voor opgelost, dat gaat voor een nieuw domein. */
export function markeringVan(p: TrendPoint, eerste: boolean): Markering | null {
  if (eerste) return null;
  if (p.gebeurtenissen.some((g) => g.soort === 'urgent-gevonden')) return 'gevonden';
  if (p.opgelost > 0) return 'opgelost';
  if (p.gebeurtenissen.some((g) => g.soort === 'domein')) return 'domein';
  return null;
}

function markeringTitel(p: TrendPoint, m: Markering): string {
  const extra = p.gebeurtenissen.map((g) => g.tekst);
  if (m === 'opgelost' && !p.gebeurtenissen.some((g) => g.soort === 'urgent-opgelost')) {
    extra.unshift(`${meervoud(p.opgelost, 'punt', 'punten')} opgelost`);
  }
  return `Week van ${kort(p.at)}: ${extra.join('; ')}`;
}

export function VerloopCard(props: { trend: TrendPoint[]; base: string }) {
  const t = props.trend;
  const org = props.base.replace(/^\/o\//, '');
  const n = t.length;
  const x = (i: number) => PAD.l + (n <= 1 ? IW : (i / (n - 1)) * IW);
  const ticks = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : t.map((_, i) => i);
  const asLabels = (H: number) =>
    ticks.map((i) => (
      <text class="trend-axis" x={x(i)} y={H - 6} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
        {kort(t[i]!.at)}
      </text>
    ));
  const weken = n > 1 ? n - 1 : 0;

  // Pas een verloop als er twee punten zijn en minstens één week echt gecontroleerd is: geen lijn uit niets.
  if (n < 2 || t.every((p) => p.controle === 'geen')) {
    return (
      <section class="card verloop" id="verloop" aria-labelledby="verloop-kop">
        <div class="row between">
          <h2 id="verloop-kop">Verloop</h2>
        </div>
        <p class="leeg-grafiek">
          Na je tweede wekelijkse controle zie je hier wat er veranderde en wat je oploste. We tonen alleen wat we echt gemeten hebben.
        </p>
        <a class="btn secondary" href={actiesFilterUrl(org)}>
          Bekijk je acties
        </a>
      </section>
    );
  }

  const s = verloopSamenvatting(t);
  const last = t[n - 1]!;
  const teksten = t.map((p, i) => weekTekst(p, i === 0));

  // Urgentie: lijn met de urgentiebanden als zachte achtergrond en markeringen erboven.
  const H1 = 176;
  const T1 = 26;
  const ih1 = H1 - T1 - 24;
  const y1 = (v: number) => T1 + ih1 - (v / 100) * ih1;
  const path = t.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y1(p.urgency).toFixed(1)}`).join(' ');
  const banden: [number, number, string][] = [
    [75, 100, 'vl-band-crit'],
    [50, 75, 'vl-band-warn'],
    [25, 50, 'vl-band-geel'],
    [0, 25, 'vl-band-ok'],
  ];
  const gradId = 'verloop-lijn';

  // Open acties: gestapeld van onder naar boven ter info, aandacht, urgent.
  const H2 = 132;
  const T2 = 10;
  const ih2 = H2 - T2 - 24;
  const maxA = Math.max(4, ...t.map((p) => p.acties));
  const stap = Math.max(1, Math.ceil(maxA / 2));
  const top = stap * 2;
  const y2 = (v: number) => T2 + ih2 - (v / top) * ih2;
  const slot = n > 1 ? IW / (n - 1) : IW;
  const bw = Math.max(6, Math.min(22, slot - 6));
  const bx = (i: number) => Math.min(Math.max(x(i) - bw / 2, PAD.l), W - PAD.r - bw);
  const hitW = Math.max(slot, bw + 6);
  const hitX = (i: number) => Math.min(Math.max(x(i) - hitW / 2, 0), W - hitW);
  const zonderControle = t.some((p) => p.controle !== 'volledig');

  const knop =
    s.urgentOpen > 0 ? (
      <a class="btn" href={actiesFilterUrl(org, { urgentie: 'crit' })}>
        {s.urgentOpen === 1 ? 'Bekijk de urgente actie' : `Bekijk de ${s.urgentOpen} urgente acties`}
      </a>
    ) : s.openNu > 0 ? (
      <a class="btn secondary" href={actiesFilterUrl(org)}>
        Bekijk je open acties
      </a>
    ) : null;

  return (
    <section class="card verloop" id="verloop" aria-labelledby="verloop-kop" data-verloop>
      <div class="row between">
        <h2 id="verloop-kop">Verloop</h2>
        <span class="small">laatste {meervoud(weken, 'week', 'weken')}</span>
      </div>
      <p class="verloop-zin">{verloopZin(s)}</p>
      {knop}
      <figure class="grafiek">
        <figcaption>
          <b>Urgentie</b> <span class="small">0 tot 100, lager is beter</span>
        </figcaption>
        <svg class="trend" viewBox={`0 0 ${W} ${H1}`} role="img" aria-label={`Urgentie van ${t[0]!.urgency} naar ${last.urgency} in ${meervoud(weken, 'week', 'weken')}`}>
          <defs>
            <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={PAD.l} y1="0" x2={W - PAD.r} y2="0">
              {t.map((p, i) => (
                <stop offset={`${((i / (n - 1)) * 100).toFixed(1)}%`} class={urgentieKlasse(p.urgency)} />
              ))}
            </linearGradient>
            <pattern id="verloop-arcering" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect class="vl-arcering" width="2" height="5" />
            </pattern>
            <pattern id="verloop-arcering-licht" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect class="vl-arcering-licht" width="1.5" height="6" />
            </pattern>
          </defs>
          {banden.map(([a, b, k]) => (
            <rect class={k} x={PAD.l} y={y1(b)} width={IW} height={y1(a) - y1(b)} />
          ))}
          {t.map((p, i) =>
            p.controle === 'volledig' ? null : <rect class="vl-geen-kolom" x={bx(i)} y={T1} width={bw} height={y1(0) - T1} />,
          )}
          {[25, 50, 75, 100].map((v) => (
            <text class="trend-axis" x={PAD.l - 6} y={y1(v) + 4} text-anchor="end">
              {v}
            </text>
          ))}
          <line class="trend-base" x1={PAD.l} x2={W - PAD.r} y1={y1(0)} y2={y1(0)} />
          <path class="vl-lijn" d={path} stroke={`url(#${gradId})`} pathLength={1} />
          <circle class={`vl-eind ${urgentieKlasse(last.urgency)}`} cx={x(n - 1)} cy={y1(last.urgency)} r="5.5" />
          <text class="trend-endlabel" x={x(n - 1) + 10} y={y1(last.urgency) + 4}>
            {last.urgency}
          </text>
          {asLabels(H1)}
          {t.map((_, i) => (
            <rect class="vl-hit" data-verloop-week={i} data-tekst={teksten[i]} x={hitX(i)} y={0} width={hitW} height={H1 - 20} />
          ))}
          {t.map((p, i) => {
            const m = markeringVan(p, i === 0);
            if (!m) return null;
            const cx = x(i);
            return (
              <g class={`vl-mark vl-mark-${m}`}>
                <title>{markeringTitel(p, m)}</title>
                <line class="vl-mark-lijn" x1={cx} x2={cx} y1={18} y2={y1(p.urgency)} />
                {m === 'opgelost' ? (
                  <>
                    <circle cx={cx} cy={10} r={7} />
                    <path class="vl-mark-teken" d={`M${cx - 3.2},10 l2.2,2.4 l4.2,-4.6`} />
                  </>
                ) : m === 'gevonden' ? (
                  <>
                    <path d={`M${cx},2 l7.5,13 h-15 z`} />
                    <text class="vl-mark-tekst" x={cx} y={13.4} text-anchor="middle">
                      !
                    </text>
                  </>
                ) : (
                  <>
                    <rect x={cx - 6} y={4} width={12} height={12} rx={3} />
                    <text class="vl-mark-tekst" x={cx} y={13.6} text-anchor="middle">
                      +
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </figure>
      <figure class="grafiek">
        <figcaption>
          <b>Open acties</b> <span class="small">per week, naar urgentie</span>
        </figcaption>
        <svg class="trend" viewBox={`0 0 ${W} ${H2}`} role="group" aria-label={`Open acties van ${t[0]!.acties} naar ${last.acties}, waarvan nu ${last.perNiveau.crit} urgent`}>
          {[stap, top].map((v) => (
            <g>
              <line class="trend-grid" x1={PAD.l} x2={W - PAD.r} y1={y2(v)} y2={y2(v)} />
              <text class="trend-axis" x={PAD.l - 6} y={y2(v) + 4} text-anchor="end">
                {v}
              </text>
            </g>
          ))}
          {t.map((p, i) => {
            const delen: [number, string][] = [
              [p.perNiveau.info, 'vl-info'],
              [p.perNiveau.warn, 'vl-warn'],
              [p.perNiveau.crit, 'vl-crit'],
            ];
            let acc = 0;
            return (
              <g class={`vl-staaf vl-d${Math.min(i, 12)}`} data-verloop-staaf={i}>
                {delen.map(([v, k]) => {
                  if (!v) return null;
                  const r = <rect class={k} x={bx(i)} y={y2(acc + v)} width={bw} height={Math.max(0, y2(acc) - y2(acc + v) - 1)} rx={2} />;
                  acc += v;
                  return r;
                })}
                {p.controle === 'volledig' ? null : acc > 0 ? (
                  <rect class="vl-geen-controle" x={bx(i)} y={y2(acc)} width={bw} height={y2(0) - y2(acc)} />
                ) : (
                  // Geen acties en geen controle: toch een gearceerd blokje, zodat het nooit als "in orde" leest.
                  <rect class="vl-geen-controle vl-geen-leeg" x={bx(i)} y={y2(0) - 10} width={bw} height={10} />
                )}
              </g>
            );
          })}
          <line class="trend-base" x1={PAD.l} x2={W - PAD.r} y1={y2(0)} y2={y2(0)} />
          <text class="trend-endlabel" x={bx(n - 1) + bw + 6} y={y2(last.acties) + 4}>
            {last.acties}
          </text>
          {asLabels(H2)}
          {t.map((p, i) => (
            <rect
              class="vl-hit"
              data-verloop-week={i}
              data-tekst={teksten[i]}
              tabindex={i === n - 1 ? '0' : '-1'}
              role="button"
              aria-label={`Week van ${kort(p.at)}`}
              x={hitX(i)}
              y={0}
              width={hitW}
              height={H2 - 20}
            >
              <title>{`Week van ${kort(p.at)}: ${meervoud(p.acties, 'open actie', 'open acties')}`}</title>
            </rect>
          ))}
        </svg>
        <ul class="vl-legenda">
          <li>
            <i class="vl-crit" aria-hidden="true"></i>urgent
          </li>
          <li>
            <i class="vl-warn" aria-hidden="true"></i>aandacht
          </li>
          <li>
            <i class="vl-info" aria-hidden="true"></i>ter info
          </li>
          {zonderControle ? (
            <li>
              <i class="vl-geen" aria-hidden="true"></i>geen of niet volledige controle die week
            </li>
          ) : null}
        </ul>
      </figure>
      <p class="vl-weekregel" data-weekregel aria-live="polite">
        {teksten[n - 1]}
      </p>
      {/* Teller: "met Qbicle" alleen voor acties die je zelf afvinkte en die de controle daarna niet meer zag.
          Anders neutraal: opgelost betekent dat de controle het niet meer ziet (kan ook door de hoster komen). */}
      {s.bevestigd > 0 ? (
        <div class="vl-teller">
          <b>{s.bevestigd}</b>
          <span>{s.bevestigd === 1 ? 'actie opgelost met Qbicle' : 'acties opgelost met Qbicle'}</span>
          <small>je vinkte ze af en de controle ziet ze sinds {s.sinds} niet meer</small>
        </div>
      ) : s.opgelost > 0 ? (
        <div class="vl-teller">
          <b>{s.opgelost}</b>
          <span>{s.opgelost === 1 ? 'punt opgelost' : 'punten opgelost'}</span>
          <small>
            Qbicle ziet {s.opgelost === 1 ? 'het' : 'ze'} sinds {s.sinds} niet meer{s.opgelostUrgent ? `, waarvan ${s.opgelostUrgent} urgent` : ''}
          </small>
        </div>
      ) : null}
      <details class="more">
        <summary>Toon als tabel</summary>
        <div class="tabel-scroll">
          <table class="table">
            <thead>
              <tr>
                <th>Week</th>
                <th class="num">Urgentie</th>
                <th class="num">Urgent</th>
                <th class="num">Aandacht</th>
                <th class="num">Ter info</th>
                <th class="num">Nieuw</th>
                <th class="num">Opgelost</th>
                <th>Controle</th>
              </tr>
            </thead>
            <tbody>
              {t.map((p, i) => (
                <tr>
                  <td>{datum(p.at)}</td>
                  <td class="num">{p.urgency}</td>
                  <td class="num">{p.perNiveau.crit}</td>
                  <td class="num">{p.perNiveau.warn}</td>
                  <td class="num">{p.perNiveau.info}</td>
                  <td class="num">{i === 0 || p.controle === 'geen' ? '–' : p.nieuw}</td>
                  <td class="num">{i === 0 || p.controle === 'geen' ? '–' : p.opgelost}</td>
                  <td>{p.controle === 'volledig' ? 'ja' : p.controle === 'deels' ? 'deels, niet alle domeinen' : 'nee, stand doorgetrokken'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
