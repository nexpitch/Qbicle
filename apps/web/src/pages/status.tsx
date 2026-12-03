/** @jsxImportSource hono/jsx */
import { INCIDENT_STATUS_LABEL, ONDERDEEL_NAAM, ONDERDELEN, STAND_LABEL, type Incident, type Stand, type SysteemStatus } from '@qbicle/ops';
import { controleTijd, datum, datumTijd, Layout, Waarom, type NavOrg, type NavPartner, type PageUser } from '../layout.tsx';

const KLASSE: Record<Stand | 'niet_gemeten', string> = {
  werkt: 'ok',
  verstoord: 'warn',
  storing: 'crit',
  onbekend: 'unk',
  niet_gemeten: 'niet',
};

function StandLabel(props: { stand: Stand }) {
  if (props.stand === 'onbekend') return <span class="tile-niet">{STAND_LABEL.onbekend}</span>;
  return (
    <span class={`status st-${KLASSE[props.stand]}`}>
      <i aria-hidden="true"></i>
      {STAND_LABEL[props.stand]}
    </span>
  );
}

function IncidentBlok(props: { i: Incident }) {
  const { i } = props;
  return (
    <article class="incident">
      <header>
        <h3>{i.titel}</h3>
        <p class="muted small">
          {i.onderdelen.map((o) => ONDERDEEL_NAAM[o]).join(', ')} · {i.status === 'gepland' ? `gepland vanaf ${datumTijd(i.begonOp)}` : `sinds ${datumTijd(i.begonOp)}`}
          {i.opgelostOp ? `, opgelost ${controleTijd(i.opgelostOp)}` : ''}
        </p>
      </header>
      <ol class="incident-updates">
        {i.updates.map((u) => (
          <li>
            <b>{INCIDENT_STATUS_LABEL[u.status]}</b> <span class="muted small">{controleTijd(u.op)}</span>
            <p>{u.tekst}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}

/**
 * Openbare statuspagina van Qbicle zelf. Geen klantgegevens. Eén oordeel, één zin;
 * daaronder per onderdeel de stand, waarop die is gebaseerd, en de laatste 30 dagen.
 */
export function StatusPage(props: { s: SysteemStatus; user?: PageUser | undefined; org?: NavOrg | undefined; partner?: NavPartner | undefined }) {
  const { s } = props;
  return (
    <Layout title="Systeemstatus" user={props.user} org={props.org} partner={props.partner} active="status" refreshSeconds={60}>
      <section class={`status-held sh-${KLASSE[s.stand]}`}>
        <span class="status-held-teken" aria-hidden="true"></span>
        <div>
          <h1>{s.zin}</h1>
          <p class="muted">
            Gemeten {controleTijd(s.gemetenOp)}. We tonen alleen wat we echt meten. <Waarom artikel="systeemstatus">Hoe lees ik dit?</Waarom>
          </p>
        </div>
      </section>

      {s.actief.length ? (
        <section class="card">
          <h2>Nu bezig</h2>
          {s.actief.map((i) => (
            <IncidentBlok i={i} />
          ))}
        </section>
      ) : null}

      <section class="card">
        <h2>Onderdelen</h2>
        <ul class="status-onderdelen">
          {ONDERDELEN.map((key) => {
            const o = s.onderdelen.find((x) => x.onderdeel === key)!;
            const dagen = s.historie[key];
            const gemeten = dagen.filter((d) => d.stand !== 'niet_gemeten').length;
            return (
              <li>
                <div class="so-kop">
                  <h3>{o.naam}</h3>
                  <StandLabel stand={o.stand} />
                </div>
                <p>{o.zin}</p>
                <div class="so-dagen" role="img" aria-label={`Afgelopen 30 dagen: ${gemeten} van de 30 dagen gemeten.`}>
                  {dagen.map((d) => (
                    <span class={`so-dag sd-${KLASSE[d.stand]}`} title={`${datum(d.dag)}: ${d.stand === 'niet_gemeten' ? 'niet gemeten' : STAND_LABEL[d.stand].toLowerCase()}`}></span>
                  ))}
                </div>
                <p class="muted small so-basis">
                  <span>30 dagen geleden</span>
                  <span>Gemeten: {o.gemeten}</span>
                  <span>Vandaag</span>
                </p>
              </li>
            );
          })}
        </ul>
        <p class="muted small so-legenda">
          <span class="so-dag sd-ok" aria-hidden="true"></span> werkte · <span class="so-dag sd-warn" aria-hidden="true"></span> verstoord ·{' '}
          <span class="so-dag sd-crit" aria-hidden="true"></span> storing · <span class="so-dag sd-niet" aria-hidden="true"></span> niet gemeten
        </p>
      </section>

      <section class="card">
        <h2>Afgelopen 30 dagen</h2>
        {s.recent.length ? (
          s.recent.map((i) => <IncidentBlok i={i} />)
        ) : (
          <p class="muted">Geen storingen of onderhoud gemeld. Dat zegt alleen iets over wat we meten; zie de onderdelen hierboven.</p>
        )}
      </section>
    </Layout>
  );
}
