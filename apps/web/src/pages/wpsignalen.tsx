import type { AssetDetail } from '@qbicle/platform';
import { Controle, Status } from '../layout.tsx';

/**
 * Sectie "Controles via de plug-in" op de detailpagina van een WordPress-website: back-ups,
 * instellingen, tweestapsverificatie, AVG-verzoeken, privacyverklaring/cookies en risicovolle
 * plug-ins. Eén getal (x van 6 in orde), één zin per controle, één lijstje acties.
 */

type Overzicht = NonNullable<AssetDetail['wordpress']>;
type Controles = Overzicht['controles'];
type C = Controles['controles'][number];

const KIND: Record<C['status'], 'ok' | 'warn' | 'crit' | 'unk'> = { goed: 'ok', aandacht: 'warn', risico: 'crit', 'niet-gecontroleerd': 'unk' };
const LABEL: Record<C['status'], string> = { goed: 'In orde', aandacht: 'Aandacht', risico: 'Risico', 'niet-gecontroleerd': 'Niet gecontroleerd' };
const WIE: Record<C['acties'][number]['wie'], string> = { webbouwer: 'Voor je webbouwer', hosting: 'Voor je hostingpartij', jij: 'Voor jou' };
const CATEGORIE: Record<Controles['herkend'][number]['categorie'], string> = {
  beveiliging: 'beveiliging',
  'back-up': 'back-up',
  tweestap: 'tweestapsverificatie',
  cookies: 'cookies',
  formulieren: 'formulieren',
  mail: 'mail',
  beheer: 'beheer op afstand',
  risico: 'risicovol',
};

export function WpSignalenSectie(props: { c: Controles; op: Date }) {
  const { c } = props;
  const volgorde: Record<C['status'], number> = { risico: 0, aandacht: 1, 'niet-gecontroleerd': 2, goed: 3 };
  const lijst = [...c.controles].sort((a, b) => volgorde[a.status] - volgorde[b.status]);
  const risico = lijst.filter((x) => x.status === 'risico').length;
  const stand = risico ? 'fout' : c.inOrde === c.totaal ? 'ok' : 'nog_niet';
  return (
    <section class="card stack" aria-labelledby="wp-controles-kop" data-wp-controles>
      <div class="stack-xs">
        <h2 id="wp-controles-kop">Controles via de plug-in</h2>
        <p class="small">
          Back-ups, instellingen, inloggen en privacy. De plug-in leest alleen instellingen, aantallen en datums: geen namen, berichten of
          bestanden. Dit zijn waarnemingen, geen juridisch oordeel.
        </p>
      </div>
      <Controle
        stand={stand}
        op={props.op}
        titel={`${c.inOrde} van de ${c.totaal} in orde${risico ? `, ${risico} met voorrang` : ''}.`}
        tekst={c.inOrde === c.totaal ? undefined : 'Niet gecontroleerd telt niet als in orde.'}
      />
      <ul class="list">
        {lijst.map((x) => (
          <li class="list-item" data-wp-controle={x.id}>
            <span class={`dot lvl-${KIND[x.status]}`} aria-hidden="true"></span>
            <div class="stack-xs">
              <div class="row">
                <p>
                  <b>{x.titel}</b>
                </p>
                <Status kind={KIND[x.status]}>{LABEL[x.status]}</Status>
              </div>
              <p class="small">{x.zin}</p>
              {x.acties.length ? (
                <ul class="small stack-xs">
                  {x.acties.map((a) => (
                    <li>
                      {a.tekst} ({WIE[a.wie].toLowerCase()})
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {c.herkend.length ? (
        <details>
          <summary class="small">Herkende plug-ins ({c.herkend.length})</summary>
          <p class="small">
            {c.herkend.map((h, i) => (
              <span>
                {i ? ', ' : ''}
                {h.naam} ({CATEGORIE[h.categorie]}{h.actief ? '' : ', uit'})
              </span>
            ))}
          </p>
        </details>
      ) : null}
    </section>
  );
}
