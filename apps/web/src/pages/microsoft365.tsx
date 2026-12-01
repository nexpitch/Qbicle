/** @jsxImportSource hono/jsx */
import type { KoppelingStand, M365Controle } from '@qbicle/koppelingen';
import { FormError, Status } from '../layout.tsx';
import type { CloudKoppelInfo } from './cloud.tsx';

/**
 * Microsoft 365 koppelen: één knop naar het toestemmingsscherm van Microsoft, daarna Controleren.
 * De tenant-ID komt terug van Microsoft; de klant hoeft niets te kopiëren of in te typen.
 */
export function M365Koppelen(props: { orgId: string; info: CloudKoppelInfo; mislukt?: boolean }) {
  const api = `/api/v1/organisaties/${props.orgId}/koppelingen/microsoft365`;
  const klaar = Boolean(props.info.tenant);
  return (
    <div class="stack koppel-blok">
      {props.mislukt ? <p class="melding crit">Microsoft gaf geen toestemming. Log in met een account dat Globale beheerder is en probeer het opnieuw.</p> : null}
      <div class="row">
        {klaar ? <Status kind="ok">Toestemming gegeven</Status> : null}
        <a class={klaar ? 'btn secondary' : 'btn'} href={props.info.toestemmingsLink}>
          {klaar ? 'Opnieuw toestemming geven' : 'Toestemming geven bij Microsoft'}
        </a>
      </div>
      {klaar ? (
        <form class="stack" data-api={`${api}/controleren`}>
          <FormError />
          <p class="small">We controleren eerst of deze Microsoft 365-omgeving bij jullie domein hoort, en lezen daarna de vijf controles.</p>
          <div class="row">
            <button class="btn" type="submit" data-bezig="Bezig met controleren…">
              Controleren
            </button>
          </div>
        </form>
      ) : (
        <p class="small">Je komt op de inlogpagina van Microsoft zelf en daarna weer hier. Je hebt een globale beheerder nodig.</p>
      )}
    </div>
  );
}

const STAND: Record<M365Controle['stand'], { kind: 'ok' | 'warn' | 'unk'; tekst: string }> = {
  in_orde: { kind: 'ok', tekst: 'In orde' },
  aandacht: { kind: 'warn', tekst: 'Aandacht' },
  niet_gecontroleerd: { kind: 'unk', tekst: 'Niet gecontroleerd' },
};

/** De vijf controles: één getal, één zin, daaronder per controle de stand. */
export function M365ControlesKaart(props: { s: KoppelingStand }) {
  const c = props.s.controles ?? [];
  const aandacht = c.filter((x) => x.stand === 'aandacht').length;
  const niet = c.filter((x) => x.stand === 'niet_gecontroleerd').length;
  const zin = aandacht
    ? `${aandacht} van de ${c.length} controles ${aandacht === 1 ? 'vraagt' : 'vragen'} aandacht.`
    : niet
      ? `Niets gevonden, maar ${niet} ${niet === 1 ? 'controle konden' : 'controles konden'} we niet doen.`
      : `Alle ${c.length} controles zijn in orde.`;
  return (
    <section class="card m365-controles">
      <h2>Vijf controles</h2>
      <p class="groot-getal">
        <b>{aandacht}</b> van {c.length}
      </p>
      <p class="small">{zin} “Niet gecontroleerd” betekent niet dat het goed is.</p>
      <ul class="controles-lijst">
        {c.map((x) => (
          <li class={`m365-${x.stand}`}>
            <Status kind={STAND[x.stand].kind}>{STAND[x.stand].tekst}</Status>
            <span>
              <b>{x.titel}</b>
              {x.zin}
              {x.reden ? <span class="small reden">{x.reden}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {props.s.secureScore !== undefined && props.s.secureScore !== null ? (
        <p class="small">Microsoft Secure Score: {props.s.secureScore}%. Ter informatie; telt niet mee in de vijf controles.</p>
      ) : null}
    </section>
  );
}
