/** @jsxImportSource hono/jsx */
import { datalekLancering, type DatalekLancering } from '@qbicle/platform';
import { Status } from '../layout.tsx';

/**
 * Vaste melding op het cockpit-overzicht zolang de datalekcheck niet voor klanten aan staat
 * (Erik, 1-12-2026). Drie stappen; een stap is pas klaar als hij aantoonbaar gezet is.
 */
export function DatalekAlert(props: { l?: DatalekLancering }) {
  const l = props.l ?? datalekLancering();
  if (l.stand === 'aan') return null;
  const open = l.stappen.filter((x) => !x.klaar).length;
  return (
    <section class="card" aria-labelledby="datalek-kop" data-datalek-lancering>
      <div class="card-head">
        <h2 id="datalek-kop">Datalekcheck: nog niet voor klanten</h2>
        <Status kind="warn">{l.stand === 'test' ? 'Testmodus' : 'Uit'}</Status>
      </div>
      <p class="small">
        Gebouwd en getest, bron Have I Been Pwned Pro (besluit 1-12-2026). Nog {open} {open === 1 ? 'stap' : 'stappen'}. Niets afnemen of aanzetten zonder akkoord.
      </p>
      <ol class="small">
        {l.stappen.map((x) => (
          <li>
            <Status kind={x.klaar ? 'ok' : 'info'}>{x.klaar ? 'Klaar' : 'Open'}</Status> <b>{x.titel}</b>: {x.uitleg}
          </li>
        ))}
      </ol>
      <p class="small muted">Zelf testen zonder klantdata: zie docs/datalekcheck.md, “Zelf testen”.</p>
    </section>
  );
}
