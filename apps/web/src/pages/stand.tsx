/** @jsxImportSource hono/jsx */
import { backupAan, ZELFOPGAVE_ANTWOORDEN, ZELFOPGAVE_LABEL, type Stand } from '@qbicle/platform';
import { controleTijd, FormError, Layout, type NavOrg, type PageUser } from '../layout.tsx';

/**
 * Mijn stand: één knop "Download mijn stand" (pdf). Daaronder de drie dingen die Qbicle niet kan zien
 * (back-up, virusscanner, training), zodat ze in de pdf onder "Opgegeven door jou" staan.
 */
export function StandPage(props: { user: PageUser; org: NavOrg; s: Stand; magOpgeven: boolean }) {
  const { s, org } = props;
  const opgegeven = s.zelfopgave.filter((z) => z.antwoord).length;
  return (
    <Layout title="Mijn stand" user={props.user} org={org} active="stand">
      <section class="card stack">
        <h1>Mijn stand</h1>
        <p>
          Eén pdf met wat Qbicle controleerde en wat jullie zelf opgaven, met de datum erbij. Handig voor je verzekeraar, een klant die ernaar vraagt of je
          eigen administratie.
        </p>
        <p>
          <a class="btn" href={`/o/${org.id}/stand.pdf`} download>
            Download mijn stand
          </a>
        </p>
        <p class="small muted">
          {opgegeven === s.zelfopgave.length
            ? 'Alles opgegeven.'
            : `${opgegeven} van de ${s.zelfopgave.length} vragen hieronder opgegeven. Wat niet is opgegeven, staat in de pdf als "Niet opgegeven".`}
        </p>
      </section>

      <section class="card stack" aria-labelledby="opgegeven-kop">
        <div class="stack-xs">
          <h2 id="opgegeven-kop">Opgegeven door jou</h2>
          <p class="small">Dit kunnen we van buitenaf niet zien. In de pdf staat het apart, met datum en wie het opgaf.</p>
        </div>
        {s.zelfopgave.map((z) => (
          <form class="stack-xs zelfopgave" data-api={`/api/v1/organisaties/${org.id}/zelfopgave`} data-method="PUT" id={`opgave-${z.vraag}`}>
            <input type="hidden" name="vraag" value={z.vraag} />
            <fieldset class="stack-xs" disabled={!props.magOpgeven}>
              <legend>
                <b>{z.titel}</b>
              </legend>
              <p class="small">{z.tekst}</p>
              {z.vraag === 'backup' && backupAan(org.id) ? (
                <p class="small row">
                  {s.backup
                    ? `Qbicle ziet de meldingen van je back-uppakket: ${s.backup.zin} Waar de back-up staat en of terugzetten werkt, zien we niet: dat blijft jouw antwoord.`
                    : 'Qbicle kan ook zelf zien of je back-up lukt, met de meldingen van je back-uppakket.'}
                  <a class="btn secondary klein" href={`/o/${org.id}/backup`}>
                    {s.backup ? 'Bekijk back-up' : 'Laat Qbicle het controleren'}
                  </a>
                </p>
              ) : null}
              <div class="row">
                {ZELFOPGAVE_ANTWOORDEN.map((a) => (
                  <label class="radio">
                    <input type="radio" name="antwoord" value={a} checked={z.antwoord === a} required /> {ZELFOPGAVE_LABEL[a]}
                  </label>
                ))}
              </div>
              <label class="small">
                Toelichting (mag leeg)
                <input type="text" name="toelichting" maxlength={300} value={z.toelichting ?? ''} placeholder="Bijvoorbeeld: wie het regelt, hoe vaak, wanneer voor het laatst" />
              </label>
              <div class="row">
                <button class="btn secondary" type="submit">
                  Opslaan
                </button>
                {z.op ? <span class="small muted">{`Opgegeven ${controleTijd(z.op)}${z.door ? ` door ${z.door}` : ''}.`}</span> : null}
              </div>
              <FormError />
            </fieldset>
          </form>
        ))}
      </section>
    </Layout>
  );
}
