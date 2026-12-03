/** @jsxImportSource hono/jsx */
import type { AssetDetail } from '@qbicle/platform';
import { A11Y_NIET_GECONTROLEERD, A11Y_OPLOSSING, A11Y_SITEBREED, a11yPaginas, a11yPlekken, WCAG_NAAM } from '@qbicle/scanner';
import { Controle, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';
import { paginasTekst, telA11y, webbouwerA11yBericht } from './toegankelijkheid.tsx';

/**
 * Toegankelijkheidsrapport van één website: leesbaar, te printen en als pdf te downloaden.
 * Wat we controleerden (welke pagina's, wanneer), bevindingen per pagina en per WCAG-criterium,
 * wat we niet controleerden ("niet gecontroleerd" is nooit "in orde") en een tekst voor de webbouwer.
 */

type Rapport = NonNullable<AssetDetail['toegankelijkheid']>;
type Punt = Rapport['punten'][number];

const STAND = { aandacht: { kind: 'warn', label: 'Verbeteren' }, ok: { kind: 'ok', label: 'In orde' }, niet: { kind: 'unk', label: 'Niet gecontroleerd' } } as const;

export const meetMoment = (d: Date | string) =>
  new Date(d).toLocaleString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

/** Rijen voor de tabel per WCAG-criterium: criterium, punt, uitkomst en pagina's met een probleem. */
export function perCriterium(r: Rapport): { sc: string; naam: string; punt: Punt; fout: string[] }[] {
  const rijen: { sc: string; naam: string; punt: Punt; fout: string[] }[] = [];
  for (const p of r.punten) {
    for (const sc of p.wcag) {
      rijen.push({ sc, naam: WCAG_NAAM[sc] ?? '', punt: p, fout: a11yPlekken(r, p).filter((x) => x.stand === 'aandacht').map((x) => x.url) });
    }
  }
  return rijen.sort((a, b) => a.sc.localeCompare(b.sc, 'nl', { numeric: true }));
}

export function ToegankelijkheidRapportPage(props: { user: PageUser; org: NavOrg; site: string; terug: string; pdf: string; r: Rapport }) {
  const { r } = props;
  const paginas = a11yPaginas(r);
  const gelezen = paginas.filter((x) => x.beoordeeld);
  const t = telA11y(r);
  const bericht = webbouwerA11yBericht(props.site, r);
  const niet = r.punten.filter((p) => p.stand === 'niet');

  return (
    <Layout title={`Toegankelijkheid van ${props.site}`} user={props.user} org={props.org} active="assets">
      <div class="stack a11y-rapport" data-a11y-rapport-pagina>
        <p class="small no-print">
          <a href={props.terug}>Terug naar {props.site}</a>
        </p>
        <section class="card stack">
          <div class="stack-xs">
            <p class="small muted">Toegankelijkheidsrapport · WCAG 2.1 niveau AA (een deel van de punten)</p>
            <h1 class="break">{props.site}</h1>
            <p class="small">
              Gemeten op {meetMoment(r.gezienOp)} · {paginasTekst(gelezen.length)} gecontroleerd
              {paginas.length > gelezen.length ? ` · ${paginasTekst(paginas.length - gelezen.length)} niet gecontroleerd` : ''}
            </p>
          </div>
          {!r.beoordeeld ? (
            <Controle stand="niet" titel="Niet gecontroleerd." tekst={r.reden} />
          ) : t.aandacht ? (
            <Controle stand="nog_niet" titel={`${t.aandacht} van de ${t.aandacht + t.ok} punten ${t.aandacht === 1 ? 'kan' : 'kunnen'} beter.`} tekst="Hieronder per pagina wat er speelt en hoe je het oplost." />
          ) : (
            <Controle stand="ok" titel={`Alle ${t.ok} punten die we konden controleren zijn in orde.`} tekst={t.niet ? `${t.niet} ${t.niet === 1 ? 'punt' : 'punten'} konden we niet controleren.` : undefined} />
          )}
          <div class="row no-print">
            <a class="btn" href={props.pdf} download>
              Download pdf
            </a>
            <a class="btn secondary klein" href="#webbouwer">
              Tekst voor je webbouwer
            </a>
          </div>
        </section>

        <section class="card stack" aria-labelledby="a11y-wat">
          <h2 id="a11y-wat">Wat we controleerden</h2>
          <p class="small">
            We lazen elke pagina één keer, zoals een bezoeker hem krijgt: de voorpagina en een paar belangrijke pagina's die daarop gelinkt zijn. We vulden niets
            in, klikten niets aan en logden niet in.
          </p>
          <div class="tabel-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Pagina</th>
                  <th scope="col">Uitkomst</th>
                </tr>
              </thead>
              <tbody>
                {paginas.map((x) => {
                  const fout = r.punten.filter((p) => !A11Y_SITEBREED.has(p.key) && a11yPlekken(r, p).some((y) => y.url === x.url && y.stand === 'aandacht')).length;
                  return (
                    <tr>
                      <td>
                        <a href={x.url} target="_blank" rel="noopener noreferrer" class="break">
                          {x.url}
                        </a>
                      </td>
                      <td class="small">
                        {!x.beoordeeld ? (
                          <Status kind="unk">Niet gecontroleerd: {x.reden ?? 'onbekende reden'}</Status>
                        ) : fout ? (
                          <Status kind="warn">{fout} {fout === 1 ? 'punt' : 'punten'} verbeteren</Status>
                        ) : (
                          <Status kind="ok">Geen punten gevonden</Status>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {r.beoordeeld ? (
          <section class="card stack" aria-labelledby="a11y-per-pagina">
            <h2 id="a11y-per-pagina">Bevindingen per pagina</h2>
            {r.punten
              .filter((p) => A11Y_SITEBREED.has(p.key) && p.stand === 'aandacht')
              .map((p) => (
                <div class="stack-xs">
                  <h3>Voor de hele website</h3>
                  <ul class="list">
                    <li class="list-item">
                      <span class="dot lvl-warn" aria-hidden="true"></span>
                      <div class="stack-xs">
                        <p>
                          <b>{p.titel}</b>
                        </p>
                        <p class="small">{p.zin}</p>
                        {A11Y_OPLOSSING[p.key] ? (
                          <p class="small">
                            <b>Zo los je het op:</b> {A11Y_OPLOSSING[p.key]}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  </ul>
                </div>
              ))}
            {gelezen.map((x) => {
              const hier = r.punten.filter((p) => !A11Y_SITEBREED.has(p.key)).flatMap((p) => {
                const plek = a11yPlekken(r, p).find((y) => y.url === x.url && y.stand === 'aandacht');
                return plek ? [{ p, plek }] : [];
              });
              return (
                <div class="stack-xs">
                  <h3 class="break">
                    <a href={x.url} target="_blank" rel="noopener noreferrer">
                      {x.url}
                    </a>
                  </h3>
                  {hier.length ? (
                    <ul class="list">
                      {hier.map(({ p, plek }) => (
                        <li class="list-item">
                          <span class="dot lvl-warn" aria-hidden="true"></span>
                          <div class="stack-xs">
                            <p>
                              <b>{p.titel}</b>
                              {plek.aantal && p.key !== 'koppen' ? ` · ${plek.aantal}×` : ''}
                              {p.wcag.length ? <span class="small muted"> · WCAG {p.wcag.join(', ')}</span> : null}
                            </p>
                            {plek.voorbeelden?.length ? (
                              <p class="small">
                                Bijvoorbeeld:{' '}
                                {plek.voorbeelden.map((v, i) => (
                                  <>
                                    {i ? ', ' : ''}
                                    <code class="break">{v}</code>
                                  </>
                                ))}
                              </p>
                            ) : null}
                            {A11Y_OPLOSSING[p.key] ? (
                              <p class="small">
                                <b>Zo los je het op:</b> {A11Y_OPLOSSING[p.key]}
                              </p>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p class="small">Geen punten gevonden van wat we automatisch controleren.</p>
                  )}
                </div>
              );
            })}
          </section>
        ) : null}

        {r.beoordeeld ? (
          <section class="card stack" aria-labelledby="a11y-wcag">
            <h2 id="a11y-wcag">Per WCAG-criterium</h2>
            <div class="tabel-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Criterium</th>
                    <th scope="col">Wat we keken</th>
                    <th scope="col">Uitkomst</th>
                  </tr>
                </thead>
                <tbody>
                  {perCriterium(r).map((rij) => (
                    <tr>
                      <td class="small">
                        <b>{rij.sc}</b> {rij.naam}
                      </td>
                      <td class="small">{rij.punt.titel}</td>
                      <td class="small">
                        <Status kind={STAND[rij.punt.stand].kind}>{STAND[rij.punt.stand].label}</Status>
                        {rij.fout.length ? <span class="muted"> op {paginasTekst(rij.fout.length)}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section class="card stack" aria-labelledby="a11y-niet">
          <h2 id="a11y-niet">Wat we niet controleerden</h2>
          <p class="small">Niet gecontroleerd betekent niet dat het in orde is. Automatisch vind je ongeveer een derde van de problemen; een volledige toets doet een specialist.</p>
          <ul class="small">
            {niet.map((p) => (
              <li>
                {p.titel}: {p.zin}
              </li>
            ))}
            {paginas
              .filter((x) => !x.beoordeeld)
              .map((x) => (
                <li class="break">
                  {x.url}: {x.reden ?? 'niet gecontroleerd'}
                </li>
              ))}
            {A11Y_NIET_GECONTROLEERD.map((z) => (
              <li>{z}</li>
            ))}
          </ul>
        </section>

        {t.aandacht ? (
          <section class="card stack" id="webbouwer" aria-labelledby="a11y-webbouwer">
            <h2 id="a11y-webbouwer">Tekst voor je webbouwer</h2>
            <p class="small">Kopieer deze tekst in een mail of ticket. Hij noemt per punt de pagina, een voorbeeld en hoe je het oplost.</p>
            <label class="small" for="a11y-tekst">
              Bericht
            </label>
            <textarea id="a11y-tekst" class="a11y-tekst" readonly>
              {bericht.tekst}
            </textarea>
            <div class="row no-print">
              <button type="button" class="btn" data-kopieer={bericht.tekst}>
                Kopieer de tekst
              </button>
              <a class="btn secondary klein" href={`mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`}>
                Open in je mailprogramma
              </a>
            </div>
          </section>
        ) : null}

        <p class="small muted">Telt niet mee in je urgentiescore. Dit is een technische waarneming, geen juridisch advies. Qbicle is een handelsnaam van Nexpitch BV.</p>
      </div>
    </Layout>
  );
}
