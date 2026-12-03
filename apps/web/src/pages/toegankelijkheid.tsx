/** @jsxImportSource hono/jsx */
import type { AssetDetail } from '@qbicle/platform';
import { A11Y_OPLOSSING, A11Y_SITEBREED, a11yPaginas, a11yPlekken } from '@qbicle/scanner';
import { Controle, controleTijd, Status } from '../layout.tsx';
import type { AssetOnderdeel } from './assettabs.tsx';

/**
 * Tabblad "Toegankelijkheid" op de websitepagina. Eén zin bovenaan, één knop (bericht naar de
 * webbouwer), daaronder de punten. Wat we niet kunnen meten staat er eerlijk als
 * "niet gecontroleerd", en is nooit "in orde". Telt niet mee in de urgentiescore.
 */

type Rapport = NonNullable<AssetDetail['toegankelijkheid']>;
type Punt = Rapport['punten'][number];

const KIND: Record<Punt['stand'], 'warn' | 'ok' | 'unk'> = { aandacht: 'warn', ok: 'ok', niet: 'unk' };
const DOT: Record<Punt['stand'], string> = { aandacht: 'warn', ok: 'ok', niet: 'unk' };

export function telA11y(r: Rapport) {
  const tel = (s: Punt['stand']) => r.punten.filter((p) => p.stand === s).length;
  return { aandacht: tel('aandacht'), ok: tel('ok'), niet: tel('niet') };
}

/** Eén regel status voor het tabblad. */
export function toegankelijkheidTab(r: Rapport | null): Pick<AssetOnderdeel, 'stand' | 'status'> {
  if (!r || !r.beoordeeld) return { stand: 'niet', status: 'Niet gecontroleerd' };
  const t = telA11y(r);
  return t.aandacht ? { stand: 'warn', status: `${t.aandacht} ${t.aandacht === 1 ? 'punt' : 'punten'} om te verbeteren` } : { stand: 'ok', status: 'Geen punten gevonden' };
}

const meervoud = (n: number, een: string, veel: string) => `${n} ${n === 1 ? een : veel}`;

/** "1 pagina" / "6 pagina's". */
export const paginasTekst = (n: number) => meervoud(n, 'pagina', "pagina's");

/** Kant-en-klaar bericht voor de webbouwer: per punt waar het staat, een voorbeeld en hoe je het oplost. */
export function webbouwerA11yBericht(site: string, r: Rapport): { onderwerp: string; tekst: string } {
  const punten = r.punten.filter((p) => p.stand === 'aandacht');
  const paginas = a11yPaginas(r);
  const gelezen = paginas.filter((x) => x.beoordeeld);
  const regels = punten.flatMap((p) => {
    const wcag = p.wcag.length ? ` (WCAG ${p.wcag.join(', ')})` : '';
    const waar = a11yPlekken(r, p)
      .filter((x) => x.stand === 'aandacht' && !A11Y_SITEBREED.has(p.key))
      .map((x) => `  Op ${x.url}${x.aantal ? ` (${x.aantal}×)` : ''}${x.voorbeelden?.length ? `, bijvoorbeeld: ${x.voorbeelden.slice(0, 3).join('; ')}` : ''}`);
    return [`- ${p.titel}${wcag}: ${p.zin}`, ...waar, ...(A11Y_OPLOSSING[p.key] ? [`  Zo los je het op: ${A11Y_OPLOSSING[p.key]}`] : []), ''];
  });
  return {
    onderwerp: `Toegankelijkheid van ${site}`,
    tekst: [
      'Hoi,',
      '',
      `Qbicle heeft ${paginasTekst(gelezen.length)} van ${site} automatisch gecontroleerd op toegankelijkheid (WCAG 2.1 niveau AA), op ${new Date(r.gezienOp).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Amsterdam' })}:`,
      ...gelezen.map((x) => `- ${x.url}`),
      '',
      'Deze punten kwamen naar voren:',
      '',
      ...regels,
      'Kun je laten weten of je deze punten kunt oplossen, en wat dat ongeveer kost? Het gaat om een automatische controle van een paar pagina\'s; toetsenbordgebruik, video\'s en de rest van de site zijn niet gecontroleerd. Een volledige toets doet een specialist.',
      '',
      'Bedankt!',
    ].join('\n'),
  };
}

/** Kort adres om te tonen: zonder https:// en zonder slash aan het eind, wel de volledige domeinnaam. */
export const kortAdres = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Per punt: op welke pagina's het speelt, met link, aantal en een voorbeeld. */
function Waar(props: { r: Rapport; p: Punt }) {
  const { r, p } = props;
  if (A11Y_SITEBREED.has(p.key)) return null;
  const plekken = a11yPlekken(r, p);
  const totaal = a11yPaginas(r).filter((x) => x.beoordeeld).length;
  if (p.stand !== 'aandacht') {
    if (p.key === 'contrast' || plekken.length < totaal) {
      return (
        <p class="small muted">
          Gecontroleerd op {plekken.length === 1 ? 'de voorpagina' : paginasTekst(plekken.length)}: {plekken.map((x, i) => (
            <>
              {i ? ', ' : ''}
              <a href={x.url} target="_blank" rel="noopener noreferrer" class="break">
                {kortAdres(x.url)}
              </a>
            </>
          ))}
        </p>
      );
    }
    return null;
  }
  const fout = plekken.filter((x) => x.stand === 'aandacht');
  return (
    <div class="stack-xs a11y-waar">
      <p class="small">
        <b>Waar:</b> op {fout.length === totaal && totaal > 1 ? `alle ${totaal} pagina's` : `${fout.length} van de ${paginasTekst(totaal)}`}
        {p.key === 'contrast' ? ' (contrast meten we alleen op de voorpagina)' : ''}
      </p>
      <ul class="a11y-plekken small">
        {fout.map((x) => (
          <li>
            <a href={x.url} target="_blank" rel="noopener noreferrer" class="break">
              {kortAdres(x.url)}
            </a>
            {x.aantal && p.key !== 'koppen' ? ` · ${x.aantal}×` : ''}
            {x.voorbeelden?.length && p.key !== 'contrast' ? (
              <>
                {' · bijvoorbeeld '}
                {x.voorbeelden.slice(0, 3).map((v, i) => (
                  <>
                    {i ? ', ' : ''}
                    <code class="break">{v}</code>
                  </>
                ))}
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PuntRij(props: { p: Punt; r: Rapport }) {
  const { p, r } = props;
  const kleuren = p.key === 'contrast' && p.stand === 'aandacht' ? r.contrast?.fouten ?? [] : [];
  const oplossing = p.stand === 'aandacht' ? A11Y_OPLOSSING[p.key] : undefined;
  return (
    <li class="list-item">
      <span class={`dot lvl-${DOT[p.stand]}`} aria-hidden="true"></span>
      <div class="stack-xs">
        <div class="row">
          <p>
            <b>{p.titel}</b>
          </p>
          <Status kind={KIND[p.stand]}>{p.stand === 'aandacht' ? 'Verbeteren' : p.stand === 'ok' ? 'In orde' : 'Niet gecontroleerd'}</Status>
        </div>
        <p class="small">{p.zin}</p>
        {kleuren.length ? <ContrastLijst fouten={kleuren} /> : null}
        <Waar r={r} p={p} />
        {oplossing ? (
          <details class="a11y-meer">
            <summary class="small">Zo los je het op</summary>
            <p class="small">{oplossing}</p>
          </details>
        ) : null}
        <details class="a11y-meer">
          <summary class="small">Waarom dit belangrijk is</summary>
          <div class="stack-xs">
            <p class="small">{p.uitleg}</p>
            {p.wcag.length ? <p class="small muted">WCAG 2.1: {p.wcag.join(', ')}</p> : null}
          </div>
        </details>
      </div>
    </li>
  );
}

const verh = (v: number) => `${v.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}:1`;

/** Kleurvlakje zonder inline style (CSP): een SVG met fill-attributen. */
function Staal(props: { tekst: string; achtergrond: string }) {
  return (
    <svg class="a11y-staal" viewBox="0 0 40 24" width="40" height="24" aria-hidden="true" focusable="false">
      <rect width="40" height="24" rx="4" fill={props.achtergrond} stroke="#c9d6da" />
      <text x="20" y="17" text-anchor="middle" font-size="14" font-weight="600" fill={props.tekst}>
        Aa
      </text>
    </svg>
  );
}

/** Per kleurpaar: wat het nu is, en welke tekstkleur de norm wel haalt. Hooguit vijf. */
function ContrastLijst(props: { fouten: NonNullable<Rapport['contrast']>['fouten'] }) {
  return (
    <ul class="a11y-kleuren stack-xs">
      {props.fouten.slice(0, 5).map((f) => (
        <li class="row">
          <Staal tekst={f.voorgrond} achtergrond={f.achtergrond} />
          <span class="small">→</span>
          <Staal tekst={f.voorstel} achtergrond={f.achtergrond} />
          <span class="small">
            Tekst <code>{f.voorgrond}</code> op <code>{f.achtergrond}</code> is {verh(f.verhouding)} (nodig {verh(f.nodig)}
            {f.groot ? ', grote tekst' : ''}). Gebruik <code>{f.voorstel}</code>. {f.aantal}× op de pagina
            {f.voorbeelden[0] ? (
              <>
                , bijvoorbeeld "{f.voorbeelden[0].tekst}" (<code>{f.voorbeelden[0].element}</code>)
              </>
            ) : null}
            .
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ToegankelijkheidSectie(props: { r: Rapport | null; site: string; rapportHref?: string }) {
  const { r } = props;
  const voet = (
    <p class="small muted">
      Telt niet mee in je urgentiescore: die gaat over de kans op een hack of incident. Automatisch vinden we ongeveer een derde van de problemen, en
      alleen op de pagina's hierboven. Toetsenbordgebruik, video's en de rest van de site controleren we niet. Dit is geen juridisch advies.
    </p>
  );

  if (!r) {
    return (
      <section class="card stack" aria-labelledby="a11y-kop" data-toegankelijkheid>
        <h2 id="a11y-kop">Toegankelijkheid</h2>
        <Controle stand="niet" titel="Nog niet gecontroleerd." tekst="Bij de volgende scan kijken we of de voorpagina goed bruikbaar is voor mensen met een beperking." />
        <p class="small">Niet gecontroleerd betekent niet dat het in orde is.</p>
        {voet}
      </section>
    );
  }

  if (!r.beoordeeld) {
    return (
      <section class="card stack" aria-labelledby="a11y-kop" data-toegankelijkheid>
        <h2 id="a11y-kop">Toegankelijkheid</h2>
        <Controle stand="niet" titel="Niet gecontroleerd." tekst={`${r.reden} Bekeken ${controleTijd(r.gezienOp)}.`} />
        <p class="small">Niet gecontroleerd betekent niet dat het in orde is. Laat je webbouwer de site toetsen, bijvoorbeeld met de gratis WAVE- of axe-browserextensie.</p>
        {voet}
      </section>
    );
  }

  const t = telA11y(r);
  const bericht = webbouwerA11yBericht(props.site, r);
  const mail = `mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`;
  const aandacht = r.punten.filter((p) => p.stand === 'aandacht');
  const rest = r.punten.filter((p) => p.stand !== 'aandacht');
  const gecontroleerd = t.aandacht + t.ok;
  const paginas = a11yPaginas(r);
  const gelezen = paginas.filter((x) => x.beoordeeld);

  return (
    <section class="card stack" aria-labelledby="a11y-kop" data-toegankelijkheid>
      <div class="stack-xs">
        <div class="row">
          <h2 id="a11y-kop">Toegankelijkheid</h2>
          <span class="badge">Bèta</span>
        </div>
        <p class="small">Kunnen mensen met een beperking je website gebruiken, bijvoorbeeld met voorleessoftware of vergroting? We lazen de pagina's zoals een bezoeker ze krijgt.</p>
      </div>

      <details class="a11y-paginas" data-a11y-paginas>
        <summary>
          <b>Gecontroleerd: {paginasTekst(gelezen.length)}</b>
          {paginas.length > gelezen.length ? <span class="small muted"> · {paginasTekst(paginas.length - gelezen.length)} niet gecontroleerd</span> : null}
        </summary>
        <ul class="a11y-plekken small">
          {paginas.map((x) => (
            <li>
              <a href={x.url} target="_blank" rel="noopener noreferrer" class="break">
                {x.url}
              </a>
              {x.beoordeeld ? '' : ` · niet gecontroleerd: ${x.reden ?? 'onbekende reden'}`}
            </li>
          ))}
        </ul>
        {gelezen.length === 1 ? (
          <p class="small muted">Alleen de voorpagina. Bij de volgende scan lezen we ook een paar belangrijke pagina's, zoals contact en offerte.</p>
        ) : null}
      </details>

      {t.aandacht ? (
        <Controle
          stand="nog_niet"
          op={r.gezienOp}
          titel={`${t.aandacht} van de ${gecontroleerd} punten ${t.aandacht === 1 ? 'kan' : 'kunnen'} beter.`}
          tekst="Meestal is dit klein werk voor je webbouwer."
        />
      ) : (
        <Controle stand="ok" op={r.gezienOp} titel={`Alle ${gecontroleerd} punten die we konden controleren zijn in orde.`} tekst={t.niet ? `${t.niet} ${t.niet === 1 ? 'punt' : 'punten'} konden we niet controleren.` : undefined} />
      )}

      <div class="row">
        {t.aandacht ? (
          <a class="btn" href={mail}>
            Stuur de punten naar je webbouwer
          </a>
        ) : null}
        {props.rapportHref ? (
          <a class="btn secondary klein" href={props.rapportHref} data-a11y-rapport>
            Bekijk het rapport
          </a>
        ) : null}
        {props.rapportHref ? (
          <a class="btn secondary klein" href={`${props.rapportHref}.pdf`} download>
            Download pdf
          </a>
        ) : null}
        {t.aandacht ? (
          <button type="button" class="btn secondary klein" data-kopieer={bericht.tekst}>
            Kopieer het bericht
          </button>
        ) : null}
      </div>

      {aandacht.length ? (
        <ul class="list">
          {aandacht.map((p) => (
            <PuntRij p={p} r={r} />
          ))}
        </ul>
      ) : null}

      {rest.length ? (
        <details class="groep" open={!aandacht.length}>
          <summary>
            <span class="groep-titel">Overige punten</span>
            <span class="groep-tel">{[t.ok ? `${t.ok} in orde` : '', t.niet ? `${t.niet} niet gecontroleerd` : ''].filter(Boolean).join(' · ')}</span>
          </summary>
          <ul class="list">
            {rest.map((p) => (
              <PuntRij p={p} r={r} />
            ))}
          </ul>
        </details>
      ) : null}

      {r.afgekapt ? <p class="small">De pagina is groter dan we in één keer lezen. De tellingen kunnen daardoor iets te laag zijn.</p> : null}
      {voet}
    </section>
  );
}
