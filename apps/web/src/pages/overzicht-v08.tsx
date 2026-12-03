/** @jsxImportSource hono/jsx */
import type { BewakingOverzicht, BewakingRonde, Dashboard } from '@qbicle/platform';
import { actiesFilterUrl } from '@qbicle/platform';
import { Status } from '../layout.tsx';
import { nieuwsZin, QbicleKijktMee, STAND_KIND, STAND_LABEL, wanneer } from './bewaking.tsx';
import { kerncijferItems } from './dashboard.tsx';

/**
 * Ontwerp v0.8 stap 2: Overzicht in de indeling van klantdemo v2 (besluit Erik 2-12-2026), alleen met
 * de vlag QBICLE_ONTWERP_V08. Zelfde gegevens als de bestaande blokken, andere vorm:
 * - een groet en "Qbicle kijkt mee" in de kop;
 * - "Vandaag voor je gedaan": wat de bewaking echt deed (rondes, nieuws over lekken, stand). Alleen gemeten
 *   cijfers; zonder controle staat er "nog niet", nooit "in orde";
 * - de open acties als één verdeelde balk in plaats van vier losse vakken.
 * Zie docs/ontwerp-v08.md.
 */

function dagNl(d: Date): string {
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
}

/** Goedemorgen / Goedemiddag / Goedenavond, in Nederlandse tijd. */
export function groetVoor(now = new Date()): string {
  const uur = Number(now.toLocaleTimeString('nl-NL', { hour: '2-digit', hour12: false, timeZone: 'Europe/Amsterdam' }).slice(0, 2));
  if (uur >= 5 && uur < 12) return 'Goedemorgen';
  if (uur >= 12 && uur < 18) return 'Goedemiddag';
  return 'Goedenavond';
}

/**
 * Controles van vandaag uit de rondes die we hebben. De lijst is begrensd (de laatste 12 rondes): staan
 * die allemaal op vandaag, dan zijn het er mogelijk meer en zeggen we "minstens".
 */
export function controlesVandaag(rondes: BewakingRonde[], now = new Date()): { aantal: number; minstens: boolean; rondes: number } {
  const vandaag = rondes.filter((r) => r.status === 'klaar' && dagNl(new Date(r.at)) === dagNl(now));
  return {
    aantal: vandaag.reduce((n, r) => n + r.controles, 0),
    rondes: vandaag.length,
    minstens: rondes.length >= 12 && rondes.every((r) => dagNl(new Date(r.at)) === dagNl(now)),
  };
}

/** Eén regel per ronde: wat we deden en of er iets veranderde. Kleur nooit alleen: altijd de zin erbij. */
export function rondeRegel(r: BewakingRonde): { tekst: string; soort: 'ok' | 'warn' | 'unk' } {
  if (r.status === 'mislukt') return { tekst: 'controle niet gelukt, we proberen het opnieuw', soort: 'unk' };
  // Geen controles opgeslagen is niet "niets veranderd": dan zeggen we dat we het niet weten.
  if (!r.controles) return { tekst: 'geen controles vastgelegd in deze ronde', soort: 'unk' };
  const afw = r.signalen.crit + r.signalen.warn;
  const niet = r.nietGelukt ? `, ${r.nietGelukt} niet gelukt` : '';
  if (r.leer) return { tekst: `${r.controles} controles, eerste keer: we leren wat normaal is${niet}`, soort: r.nietGelukt ? 'unk' : 'ok' };
  if (afw) return { tekst: `${r.controles} controles, ${afw === 1 ? '1 afwijking' : `${afw} afwijkingen`}${niet}`, soort: 'warn' };
  return { tekst: `${r.controles} controles, niets veranderd${niet}`, soort: r.nietGelukt ? 'unk' : 'ok' };
}

export function VandaagGedaan(props: { b: BewakingOverzicht; base: string; now?: Date }) {
  const { b, base } = props;
  const now = props.now ?? new Date();
  const c = controlesVandaag(b.rondes, now);
  const laatste = b.rondes.slice(0, 4);
  const kind = STAND_KIND[b.stand.soort];
  const nieuws = b.nieuws;
  return (
    <section class="vg card" id="bewaking" aria-labelledby="vg-kop">
      <div class="vg-kop">
        <div>
          <h2 id="vg-kop">Vandaag voor je gedaan</h2>
          <p class="small muted">Qbicle werkt door, ook als jij er niet bent. {b.ritmeZin}</p>
        </div>
        <a href={`${base}/bewaking`}>Bekijk de bewaking</a>
      </div>
      <ul class="vg-cellen">
        <li class="vg-cel">
          {c.rondes ? (
            <>
              <b>{c.aantal}</b>
              <span>{`${c.minstens ? 'minstens ' : ''}controles vandaag, in ${c.rondes === 1 ? '1 ronde' : `${c.rondes} rondes`}`}</span>
            </>
          ) : (
            <>
              <b aria-hidden="true">–</b>
              <span>{b.laatstGekeken ? `Vandaag nog geen ronde klaar. Laatst gekeken ${wanneer(b.laatstGekeken, now)}.` : 'Nog geen controle klaar.'}</span>
            </>
          )}
        </li>
        <li class="vg-cel">
          <a href={`${base}/bewaking#nieuws`}>
            {nieuws.stand ? (
              <>
                <b>{nieuws.items.length}</b>
                <span>{nieuwsZin(nieuws.items)}</span>
              </>
            ) : (
              <>
                <b aria-hidden="true">–</b>
                <span>De controle op nieuwe lekken is nog niet gelukt.</span>
              </>
            )}
          </a>
        </li>
        <li class="vg-cel">
          <a href={b.stand.knop.href}>
            <b>{b.stand.getal}</b>
            <span>
              {b.stand.eenheid} <Status kind={kind}>{STAND_LABEL[b.stand.soort]}</Status>
            </span>
          </a>
        </li>
      </ul>
      {laatste.length ? (
        <ol class="vg-log" aria-label="Laatste controles">
          {laatste.map((r) => {
            const regel = rondeRegel(r);
            return (
              <li class={`vg-${regel.soort}`}>
                <time datetime={new Date(r.at).toISOString()}>{wanneer(r.at, now)}</time>
                <b class="break">{r.domein}</b>
                <span>{regel.tekst}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      <p class="small muted">
        <QbicleKijktMee b={b} /> · van buitenaf, we proberen niets uit
      </p>
    </section>
  );
}

/**
 * Breedte van een deel van de balk in twintigsten (1 tot 20). Via een klasse, want de CSP staat geen
 * style-attributen toe.
 */
export function balkDeel(n: number, totaal: number): number {
  if (!totaal || n <= 0) return 0;
  return Math.max(1, Math.min(20, Math.round((n / totaal) * 20)));
}

/**
 * De open acties als één balk: elk deel is zo breed als zijn aantal en is een knop naar Acties met dat
 * filter. Naast de balk staan getal en woord als tekst, dus kleur is nooit de enige drager.
 */
export function VerdeeldeBalk(props: { d: Dashboard; base: string }) {
  const { d, base } = props;
  const items = kerncijferItems(d, base);
  const open = items.filter((k) => k.lvl !== 'opgelost');
  const opgelost = items.find((k) => k.lvl === 'opgelost')!;
  const org = base.replace(/^\/o\//, '');
  const totaal = open.reduce((n, k) => n + k.getal, 0);
  return (
    <section class="vb card" aria-labelledby="vb-kop">
      <div class="vb-links">
        <h2 id="vb-kop">
          {d.actions.length ? (
            <>
              <a href={actiesFilterUrl(org)}>{d.actions.length === 1 ? '1 open actie' : `${d.actions.length} open acties`}</a>, samen goed voor de {d.urgency}
            </>
          ) : (
            'Geen open acties'
          )}
        </h2>
        {d.actions.length ? (
          <div class="vb-balk">
            {open
              .filter((k) => k.getal > 0)
              .map((k) => (
                <a class={`vb-deel vb-${k.lvl} vb-g${balkDeel(k.getal, totaal)}`} href={k.href} aria-label={`${k.getal} ${k.label}: ${k.sub}`}>
                  <span class="vb-ruit" aria-hidden="true"></span>
                  <b>{k.getal}</b>
                  <span class="vb-woord">{k.label}</span>
                </a>
              ))}
          </div>
        ) : null}
        <p class="vb-legenda small muted">
          {open.map((k) => (
            <span>{`${k.getal} ${k.label}, ${k.sub}`}</span>
          ))}
        </p>
      </div>
      <a class="vb-opgelost" href={opgelost.href}>
        <b>{opgelost.getal}</b>
        <span>{`${opgelost.label} ${opgelost.sub}`}</span>
      </a>
    </section>
  );
}
