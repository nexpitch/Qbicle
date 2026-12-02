/** @jsxImportSource hono/jsx */
import type { AssetDetail, WebPartner } from '@qbicle/platform';
import { Controle, controleTijd, Status } from '../layout.tsx';
import type { AssetOnderdeel } from './assettabs.tsx';

/**
 * Tabblad "Vindbaarheid" op de websitepagina: houdt de website zelf zoekmachines of AI-diensten
 * tegen? Eén zin bovenaan, één knop (bericht naar webbouwer of marketingpartij), daaronder de
 * punten. We zeggen alleen wat we letterlijk lazen; plek in Google, wat AI over je zegt en
 * firewalls staan er eerlijk bij als "niet gecontroleerd". Telt niet mee in de urgentiescore.
 */

type Rapport = NonNullable<AssetDetail['vindbaarheid']>;
type Punt = Rapport['punten'][number];

const KIND: Record<Punt['stand'], 'warn' | 'ok' | 'unk' | 'info'> = { aandacht: 'warn', ok: 'ok', niet: 'unk', info: 'info' };
const DOT: Record<Punt['stand'], string> = { aandacht: 'warn', ok: 'ok', niet: 'unk', info: 'info' };
const LABEL: Record<Punt['stand'], string> = { aandacht: 'Nakijken', ok: 'In orde', niet: 'Niet gecontroleerd', info: 'Ter info' };

export function telVb(r: Rapport) {
  const tel = (s: Punt['stand']) => r.punten.filter((p) => p.stand === s).length;
  return { aandacht: tel('aandacht'), ok: tel('ok'), niet: tel('niet'), info: tel('info') };
}

/** Eén regel status voor het tabblad. */
export function vindbaarheidTab(r: Rapport | null): Pick<AssetOnderdeel, 'stand' | 'status'> {
  if (!r) return { stand: 'niet', status: 'Niet gecontroleerd' };
  const t = telVb(r);
  if (t.aandacht) return { stand: 'warn', status: `${t.aandacht} ${t.aandacht === 1 ? 'punt' : 'punten'} om na te kijken` };
  if (!t.ok) return { stand: 'niet', status: 'Niet gecontroleerd' };
  return { stand: 'ok', status: 'Niets dat zoekmachines tegenhoudt' };
}

/** Kant-en-klaar bericht voor webbouwer of marketingpartij, met wat we letterlijk zagen. */
export function vindbaarheidBericht(site: string, r: Rapport): { onderwerp: string; tekst: string } {
  const punten = r.punten.filter((p) => p.stand === 'aandacht' || (p.stand === 'info' && p.key === 'ai-zoeken'));
  const regels = punten.flatMap((p) => [`- ${p.zin}`, ...(p.bewijs ?? []).map((b) => `    ${b}`)]);
  return {
    onderwerp: `Vindbaarheid van ${site} in zoekmachines en AI`,
    tekst: [
      'Hoi,',
      '',
      `Qbicle heeft automatisch gekeken of ${site} zoekmachines of AI-diensten zelf tegenhoudt. Dit kwam naar voren:`,
      '',
      ...regels,
      '',
      'Kun je kijken of dit bewust is, en zo niet, het aanpassen? Laat ook even weten wat dat ongeveer kost.',
      '',
      'Bedankt!',
    ].join('\n'),
  };
}

function PuntRij(props: { p: Punt }) {
  const { p } = props;
  return (
    <li class="list-item">
      <span class={`dot lvl-${DOT[p.stand]}`} aria-hidden="true"></span>
      <div class="stack-xs">
        <div class="row">
          <p>
            <b>{p.titel}</b>
          </p>
          <Status kind={KIND[p.stand]}>{LABEL[p.stand]}</Status>
        </div>
        <p class="small">{p.zin}</p>
        <details class="a11y-meer">
          <summary class="small">Wat betekent dit</summary>
          <div class="stack-xs">
            <p class="small">{p.uitleg}</p>
            {p.bewijs?.length ? (
              <p class="small">
                Wat we lazen:{' '}
                {p.bewijs.map((v, i) => (
                  <>
                    {i ? ', ' : ''}
                    <code class="break">{v}</code>
                  </>
                ))}
              </p>
            ) : null}
          </div>
        </details>
      </div>
    </li>
  );
}

const NIET_GECONTROLEERD = 'Wat we niet controleren: je plek in Google, wat AI-diensten over je zeggen, hoeveel bezoekers je hebt, en of een firewall bots tegenhoudt.';

export function VindbaarheidSectie(props: { r: Rapport | null; site: string; partners?: WebPartner[] | undefined }) {
  const { r } = props;
  const voet = (
    <p class="small muted">
      Telt niet mee in je urgentiescore: die gaat over de kans op een hack of incident. We lazen robots.txt, de voorpagina en de sitemap, zoals elke bezoeker
      die krijgt. {NIET_GECONTROLEERD}
    </p>
  );

  if (!r) {
    return (
      <section class="card stack" aria-labelledby="vb-kop" data-vindbaarheid>
        <h2 id="vb-kop">Vindbaar voor zoekmachines en AI</h2>
        <Controle stand="niet" titel="Nog niet gecontroleerd." tekst="Bij de volgende scan kijken we of je website zoekmachines of AI-diensten zelf tegenhoudt." />
        <p class="small">Niet gecontroleerd betekent niet dat het in orde is.</p>
        {voet}
      </section>
    );
  }

  const t = telVb(r);
  const bericht = vindbaarheidBericht(props.site, r);
  const mail = `mailto:?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}`;
  const aandacht = r.punten.filter((p) => p.stand === 'aandacht');
  const rest = r.punten.filter((p) => p.stand !== 'aandacht');
  // Een eigen partner die helpt met websites of vindbaarheid: dan gaat de knop direct naar hen.
  const partner = props.partners?.find((p) => p.email) ?? null;
  const partnerMail = partner ? `mailto:${encodeURIComponent(partner.email!)}?subject=${encodeURIComponent(bericht.onderwerp)}&body=${encodeURIComponent(bericht.tekst)}` : null;
  const partnerZin = partner ? `${partner.naam} helpt je ook met ${partner.soorten.includes('marketing') ? 'vindbaarheid' : 'je website'}.` : null;

  return (
    <section class="card stack" aria-labelledby="vb-kop" data-vindbaarheid>
      <div class="stack-xs">
        <div class="row">
          <h2 id="vb-kop">Vindbaar voor zoekmachines en AI</h2>
          <span class="badge">Bèta</span>
        </div>
        <p class="small">Houdt je website zelf Google, Bing of AI-diensten zoals ChatGPT tegen? We lazen wat je website hen vraagt.</p>
      </div>

      {t.aandacht ? (
        <Controle
          stand="nog_niet"
          op={r.gezienOp}
          titel={`${t.aandacht} ${t.aandacht === 1 ? 'punt houdt' : 'punten houden'} zoekmachines mogelijk tegen.`}
          tekst={partnerZin ? `${partnerZin} Zij kunnen nakijken of dit bewust is.` : 'Je webbouwer of marketingpartij kan nakijken of dit bewust is.'}
        />
      ) : t.ok ? (
        <Controle stand="ok" op={r.gezienOp} titel={`We vonden niets op ${props.site.replace(/^https?:\/\//, '')} dat zoekmachines tegenhoudt.`} tekst={t.niet ? `${t.niet} ${t.niet === 1 ? 'punt' : 'punten'} konden we niet controleren.` : undefined} />
      ) : (
        <Controle stand="niet" titel="Niet gecontroleerd." tekst={`Robots.txt en de voorpagina waren niet te lezen. Bekeken ${controleTijd(r.gezienOp)}.`} />
      )}

      {t.aandacht && partner ? (
        <div class="row">
          <a class="btn" href={partnerMail!}>
            Stuur naar {partner.naam}
          </a>
          <button type="button" class="btn secondary klein" data-kopieer={bericht.tekst}>
            Kopieer het bericht
          </button>
        </div>
      ) : t.aandacht ? (
        <div class="row">
          <a class="btn" href={mail}>
            Stuur naar je webbouwer of marketingpartij
          </a>
          <button type="button" class="btn secondary klein" data-kopieer={bericht.tekst}>
            Kopieer het bericht
          </button>
        </div>
      ) : null}

      {aandacht.length ? (
        <ul class="list">
          {aandacht.map((p) => (
            <PuntRij p={p} />
          ))}
        </ul>
      ) : null}

      {rest.length ? (
        <details class="groep" open={!aandacht.length}>
          <summary>
            <span class="groep-titel">Overige punten</span>
            <span class="groep-tel">
              {[t.ok ? `${t.ok} in orde` : '', t.info ? `${t.info} ter info` : '', t.niet ? `${t.niet} niet gecontroleerd` : ''].filter(Boolean).join(' · ')}
            </span>
          </summary>
          <ul class="list">
            {rest.map((p) => (
              <PuntRij p={p} />
            ))}
          </ul>
        </details>
      ) : null}
      {voet}
    </section>
  );
}
