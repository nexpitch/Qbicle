/** @jsxImportSource hono/jsx */
import {
  FOR_WHO_LABELS,
  actiesFilterUrl,
  filterActies,
  filterZin,
  groepeerActies,
  heeftFilter,
  UITSTEL_DAGEN,
  URGENTIE_WOORDEN,
  UITSTEL_HERINNERING_DAGEN,
  UITSTEL_REDEN_LABELS,
  UITSTEL_REDENEN,
  UITSTEL_STANDAARD_DAGEN,
  datumKort,
  TASK_STATUS_LABELS,
  leesLogFilter,
  logFilterQuery,
  type Checklist,
  type ChecklistItem,
  type ChecklistSummary,
  type ActieIndeling,
  type ActiesFilter,
} from '@qbicle/platform';
import { FormError, Layout, Status, Waarom, type NavOrg, type PageUser } from '../layout.tsx';
import { tijdstip } from './scan.tsx';

/**
 * Checklist: per actie vastleggen of hij is opgepakt en afgevinkt, door wie en
 * wanneer, met een notitie en aan wie hij is toegewezen. De volgende scan
 * controleert of het echt is opgelost. Zonder JavaScript werkt alles ook niet
 * (formulieren gaan via de JSON-API, zoals elders in de app).
 */

type Ctx = { user: PageUser; org: NavOrg };

type Kind = 'ok' | 'warn' | 'crit' | 'unk';

export function statusKind(i: Pick<ChecklistItem, 'status' | 'nogNietOpgelost'>): Kind {
  if (i.nogNietOpgelost) return 'crit';
  return ({ open: 'unk', bezig: 'warn', gedaan: 'ok', bevestigd: 'ok', genegeerd: 'unk' } as const)[i.status];
}

/**
 * Urgentie van een actie als pil naast de status (Erik 3-12-2026). Woorden uit
 * URGENTIE_WOORDEN (Nu doen, Binnenkort, Mag wachten, Nog niet zeker), dezelfde als
 * de kerncijfers op het overzicht en het partnerportaal. Nooit leeg; kleur is niet de
 * enige drager (woord in de pil, "Urgentie:" voor schermlezers).
 */
const URGENTIE_KIND: Record<ChecklistItem['level'], Kind | 'info'> = { crit: 'crit', warn: 'warn', info: 'info', unk: 'unk', ok: 'ok' };
export const URGENTIE_LABEL: Record<ChecklistItem['level'], { kind: Kind | 'info'; tekst: string; uitleg: string }> = Object.fromEntries(
  (Object.keys(URGENTIE_KIND) as ChecklistItem['level'][]).map((l) => [l, { kind: URGENTIE_KIND[l], ...URGENTIE_WOORDEN[l] }]),
) as Record<ChecklistItem['level'], { kind: Kind | 'info'; tekst: string; uitleg: string }>;

/** Urgentie alleen bij wat nog moet: bij afgevinkt, bevestigd of uitgesteld zegt de status genoeg. */
export function toonUrgentie(i: Pick<ChecklistItem, 'status' | 'level' | 'nogNietOpgelost'>): boolean {
  return i.level !== 'ok' && (i.status === 'open' || i.status === 'bezig' || i.nogNietOpgelost);
}

/** "3 van 7 acties gedaan" met balk; op het overzicht en bovenaan de checklist. */
export function ChecklistVoortgang(props: { s: ChecklistSummary; href?: string }) {
  const { s } = props;
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  const delen = [
    s.bevestigd ? `${s.bevestigd} bevestigd door scan` : null,
    s.wachtOpScan ? `${s.wachtOpScan} wacht op de volgende scan` : null,
    s.nogNietOpgelost ? `${s.nogNietOpgelost} nog niet opgelost` : null,
    s.bezig ? `${s.bezig} opgepakt` : null,
    s.genegeerd ? `${s.genegeerd} uitgesteld (telt niet mee in de urgentie, komt vanzelf terug)` : null,
  ].filter(Boolean);
  return (
    <div class="checklist-voortgang stack-xs">
      <div class="row between">
        <strong>
          {s.done} van {s.total} {s.total === 1 ? 'actie' : 'acties'} gedaan
        </strong>
        {props.href ? (
          <a class="small" href={props.href}>
            Naar de checklist
          </a>
        ) : null}
      </div>
      <div class="voortgang" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Acties gedaan">
        <progress max={100} value={pct}></progress>
      </div>
      {delen.length ? <p class="small">{delen.join(' · ')}</p> : null}
    </div>
  );
}

/** Wie deed wat wanneer, in één zin onder de titel. */
/** "door jan@vandijk-it.nl (Van Dijk IT)": wie het deed, en via welke IT-partner. */
function door(email: string | null, via: string | null): string {
  if (!email && !via) return '';
  if (!email) return ` door ${via}`;
  return via ? ` door ${email} (${via})` : ` door ${email}`;
}

function Stand(props: { i: ChecklistItem }) {
  const { i } = props;
  if (i.nogNietOpgelost && i.stillSeenAt) {
    return (
      <p class="melding crit small">
        Afgevinkt{door(i.doneBy, i.doneVia)}, maar de scan van {tijdstip(i.stillSeenAt)} ziet het nog. Vraag wie het deed om het na te kijken, of
        start een nieuwe scan als het net is aangepast.
      </p>
    );
  }
  if (i.status === 'bevestigd') {
    return <p class="small">{i.confirmedAt ? `Bevestigd door de scan van ${tijdstip(i.confirmedAt)}.` : 'Bevestigd door scan.'}</p>;
  }
  if (i.status === 'gedaan') {
    return (
      <p class="small">
        {i.doneVia ? `Volgens ${i.doneVia} gedaan` : 'Afgevinkt'}
        {i.doneVia ? (i.doneBy ? ` (${i.doneBy})` : '') : door(i.doneBy, null)}
        {i.doneAt ? ` op ${tijdstip(i.doneAt)}` : ''}. De volgende scan controleert of het echt is opgelost.
      </p>
    );
  }
  if (i.status === 'genegeerd') {
    return (
      <div class="stack-xs">
        <p class="small">
          {i.reasonKind ? UITSTEL_REDEN_LABELS[i.reasonKind] : 'Uitgesteld'}
          {i.updatedBy ? `, door ${i.updatedBy}` : ''}
          {i.updatedAt ? ` op ${tijdstip(i.updatedAt)}` : ''}. {i.reason}
        </p>
        <p class="small">
          Telt niet mee in de urgentie, maar we blijven het zien bij elke scan.
          {i.reviewAt && !i.reviewDue && !i.reviewSoon ? ` Komt vanzelf terug op ${datumKort(i.reviewAt)}.` : ''}
        </p>
        {i.reviewSoon && i.reviewAt ? (
          <p class="melding warn small">Loopt af op {datumKort(i.reviewAt)}. Verleng het met een reden, of pak het alsnog op.</p>
        ) : null}
        {i.reviewDue ? <p class="melding warn small">Het uitstel is voorbij. Bij de volgende scan telt dit weer mee in de urgentie.</p> : null}
      </div>
    );
  }
  if (i.status === 'bezig') {
    return (
      <p class="small">
        {i.updatedVia ? `${i.updatedVia} pakt dit op` : 'Opgepakt'}
        {i.updatedVia ? (i.updatedBy ? ` (${i.updatedBy})` : '') : door(i.updatedBy, null)}
        {i.updatedAt ? `, sinds ${tijdstip(i.updatedAt)}` : ''}.
      </p>
    );
  }
  return null;
}

/**
 * Eén plek voor het logboek (Erik 2-12-2026): geen logboek per actie meer, maar
 * een link naar het centrale logboek, vooraf gefilterd op acties en de titel van
 * deze actie. De regels zelf staan onveranderd in action_task_log.
 */
export function actieLogboekUrl(orgId: string, titel: string): string {
  return `/o/${orgId}/logboek${logFilterQuery(leesLogFilter({ soort: 'acties', zoek: titel }))}`;
}

function Item(props: { i: ChecklistItem; orgId: string; mag: boolean }) {
  const { i, orgId } = props;
  const api = `/api/v1/organisaties/${orgId}/acties/${i.key}`;
  const klaar = i.status === 'bevestigd';
  return (
    <li class={`checklist-item${klaar ? ' is-klaar' : ''}`} id={`actie-${i.key}`}>
      <div class="row actie-pillen">
        <Status kind={statusKind(i)}>{i.statusLabel}</Status>
        {toonUrgentie(i) ? (
          <span class="actie-urgentie" title={URGENTIE_LABEL[i.level].uitleg}>
            <span class="sr-only">Urgentie: </span>
            <Status kind={URGENTIE_LABEL[i.level].kind}>{URGENTIE_LABEL[i.level].tekst}</Status>
          </span>
        ) : null}
      </div>
      <h3>{i.title}</h3>
      {i.why ? <p class="small">{i.why}</p> : null}
      <div class="row tags">
        <span class="badge">{FOR_WHO_LABELS[i.forWho]}</span>
        {i.assignedTo || i.assigneeName ? (
          <span class="badge">
            Toegewezen: {i.assignedTo ? FOR_WHO_LABELS[i.assignedTo].replace(/^Voor je |^Kun je /, '') : ''}
            {i.assigneeName ? `${i.assignedTo ? ', ' : ''}${i.assigneeName}` : ''}
          </span>
        ) : null}
        {i.assets.slice(0, 3).map((x) => (
          <a class="tag" href={`/o/${orgId}/assets/${x.id}`}>
            {x.label}
          </a>
        ))}
        {i.assets.length > 3 ? <span class="small">en {i.assets.length - 3} meer</span> : null}
      </div>
      <Stand i={i} />
      {i.note ? <p class="small notitie">Notitie: {i.note}</p> : null}

      {(props.mag || i.assets[0]) && !klaar ? (
        <div class="row actie-knoppen">
          {props.mag && i.status === 'genegeerd' && (i.reviewSoon || i.reviewDue) ? (
            <form data-api={api}>
              <FormError />
              <input type="hidden" name="status" value="genegeerd" />
              <div class="row">
                <select name="days" aria-label="Verlengen met" style="width:auto">
                  {UITSTEL_DAGEN.map((d) => (
                    <option value={String(d)} selected={d === 30}>
                      {d} dagen
                    </option>
                  ))}
                </select>
                <button class="btn" type="submit">
                  Verlengen
                </button>
              </div>
            </form>
          ) : null}
          {!props.mag ? null : i.status === 'genegeerd' ? (
            <form data-api={api}>
              <FormError />
              <input type="hidden" name="status" value="bezig" />
              <button class="btn secondary" type="submit">
                Alsnog oppakken
              </button>
            </form>
          ) : i.status !== 'gedaan' ? (
            <form data-api={api}>
              <FormError />
              <input type="hidden" name="status" value="gedaan" />
              <button class="btn" type="submit" data-bevestig={`"${i.title}" afvinken? De volgende scan controleert of het echt is opgelost.`}>
                Afvinken: dit is gedaan
              </button>
            </form>
          ) : null}
          {props.mag && i.status === 'bezig' ? (
            <form data-api={api}>
              <input type="hidden" name="status" value="open" />
              <button class="btn secondary" type="submit" data-bevestig="Terugzetten naar open? Dan staat niemand er meer als oppakker bij.">
                Terugzetten
              </button>
            </form>
          ) : null}
          {props.mag && i.status === 'open' ? (
            <form data-api={api}>
              <input type="hidden" name="status" value="bezig" />
              <button class="btn secondary" type="submit">
                Ik pak het op
              </button>
            </form>
          ) : null}
          {i.assets[0] ? (
            <a class="actie-oplossen" href={`/o/${orgId}/assets/${i.assets[0].id}?uitleg=${encodeURIComponent(i.key)}#uitleg`}>
              Zo los je het op →
            </a>
          ) : null}
        </div>
      ) : null}

      <div class="actie-meer">

      {props.mag && i.status === 'gedaan' ? (
        <details class="more">
          <summary>Toch niet gedaan?</summary>
          <form data-api={api} class="stack-sm">
            <FormError />
            <input type="hidden" name="status" value="bezig" />
            <label>
              Waarom? (komt in het logboek)
              <textarea name="terugReden" rows={2} maxlength={500} required minlength={3} placeholder="Bijvoorbeeld: per ongeluk afgevinkt."></textarea>
            </label>
            <button class="btn secondary" type="submit">
              Terugzetten
            </button>
          </form>
        </details>
      ) : null}

      {props.mag && !klaar && i.status !== 'genegeerd' ? (
        <details class="more">
          <summary>Uitstellen</summary>
          <form data-api={api} class="stack-sm">
            <FormError />
            <input type="hidden" name="status" value="genegeerd" />
            <p class="small">
              Telt dan niet mee in de urgentie, maar blijft zichtbaar onder "Uitgesteld". Na de looptijd komt het vanzelf terug. {UITSTEL_HERINNERING_DAGEN} dagen
              van tevoren krijg je een herinnering.
            </p>
            <fieldset class="stack-xs">
              <legend>Waarom?</legend>
              {UITSTEL_REDENEN.map((r) => (
                <label class="radio">
                  <input type="radio" name="reasonKind" value={r} required checked={r === 'later'} /> {UITSTEL_REDEN_LABELS[r]}
                </label>
              ))}
            </fieldset>
            <label>
              Hoe lang?
              <select name="days">
                {UITSTEL_DAGEN.map((d) => (
                  <option value={String(d)} selected={d === UITSTEL_STANDAARD_DAGEN}>
                    {d} dagen
                  </option>
                ))}
              </select>
            </label>
            <label>
              Toelichting (verplicht, komt in het logboek)
              <textarea name="reason" rows={2} maxlength={2000} required minlength={3} placeholder="Bijvoorbeeld: IT-partner past dit aan bij de migratie in maart."></textarea>
            </label>
            <button class="btn secondary" type="submit">
              Uitstellen
            </button>
          </form>
        </details>
      ) : null}

      {props.mag && !klaar ? (
        <details class="more">
          <summary>Notitie of toewijzen</summary>
          <form data-api={api} class="stack-sm">
            <FormError />
            <fieldset class="stack-xs">
              <legend>Status</legend>
              {(i.status === 'genegeerd' ? (['genegeerd', 'open', 'bezig', 'gedaan'] as const) : (['open', 'bezig', 'gedaan'] as const)).map((st) => (
                <label class="radio">
                  <input type="radio" name="status" value={st} checked={i.status === st} /> {st === 'genegeerd' ? i.statusLabel : TASK_STATUS_LABELS[st]}
                </label>
              ))}
            </fieldset>
            {i.status === 'gedaan' ? (
              <label>
                Reden als je afgevinkt terugzet (komt in het logboek)
                <input type="text" name="terugReden" maxlength={500} />
              </label>
            ) : null}
            <label>
              Toewijzen aan
              <select name="assignedTo">
                <option value="" selected={!i.assignedTo}>
                  Niemand
                </option>
                <option value="zelf" selected={i.assignedTo === 'zelf'}>
                  Zelf
                </option>
                <option value="it-partner" selected={i.assignedTo === 'it-partner'}>
                  IT-partner
                </option>
                <option value="webbouwer" selected={i.assignedTo === 'webbouwer'}>
                  Webbouwer
                </option>
                <option value="hosting" selected={i.assignedTo === 'hosting'}>
                  Hostingpartij
                </option>
              </select>
            </label>
            <label>
              Naam van wie het oppakt (optioneel)
              <input type="text" name="assigneeName" maxlength={200} value={i.assigneeName ?? ''} placeholder="Bijvoorbeeld: Jan, IT-Bedrijf BV" />
            </label>
            <label>
              Notitie (optioneel)
              <textarea name="note" rows={2} maxlength={2000} placeholder="Wat is er gedaan, of wat is afgesproken?">
                {i.note ?? ''}
              </textarea>
            </label>
            <button class="btn secondary" type="submit">
              Opslaan
            </button>
          </form>
        </details>
      ) : null}

      {i.log.length ? <a href={actieLogboekUrl(orgId, i.title)}>Bekijk in logboek</a> : null}
      </div>
    </li>
  );
}

/**
 * Open acties ingedeeld in groepen (Mail, Website en hosting, …) of per wie het oplost.
 * Bovenaan een rij met elke groep en het aantal; klik springt naar de groep. Binnen een
 * groep blijft de volgorde belangrijkste eerst, en de groep met de belangrijkste actie staat bovenaan.
 */
export function ActieGroepen(props: { items: ChecklistItem[]; orgId: string; mag: boolean; indeling: ActieIndeling; filter?: ActiesFilter }) {
  const { orgId, indeling } = props;
  const filter = props.filter ?? {};
  const gefilterd = heeftFilter(filter);
  const items = gefilterd ? filterActies(props.items, filter) : props.items;
  const groepen = groepeerActies(items, indeling);
  return (
    <div class="stack actiegroepen">
      <nav class="segment" aria-label="Indelen op">
        <a href={actiesFilterUrl(orgId, filter, 'onderdeel')} aria-selected={indeling === 'onderdeel' ? 'true' : 'false'}>
          Per onderdeel
        </a>
        <a href={actiesFilterUrl(orgId, filter, 'wie')} aria-selected={indeling === 'wie' ? 'true' : 'false'}>
          Per wie het oplost
        </a>
      </nav>
      {gefilterd ? (
        <div class="filter-kop row between">
          <p>
            <strong>{filterZin(items.length, filter)}</strong> {items.length < props.items.length ? <span class="small muted">Van de {props.items.length} open acties.</span> : null}
          </p>
          <a class="btn secondary klein" href={actiesFilterUrl(orgId, {}, indeling)}>
            Filter wissen
          </a>
        </div>
      ) : null}
      {gefilterd && !items.length ? <p class="melding ok">Hier staan geen open acties.</p> : null}
      {groepen.length > 1 ? (
        <nav class="groep-chips" aria-label="Spring naar">
          {groepen.map((g) => {
            const urgent = g.items.filter((i) => i.level === 'crit' || i.nogNietOpgelost).length;
            return (
              <a class={`groep-chip${urgent ? ' heeft-urgent' : ''}`} href={`#groep-${g.key}`}>
                {g.naam} <b>{g.items.length}</b>
              </a>
            );
          })}
        </nav>
      ) : null}
      {groepen.map((g) => {
        const urgent = g.items.filter((i) => i.level === 'crit' || i.nogNietOpgelost).length;
        return (
          <section class="actiegroep stack-sm" id={`groep-${g.key}`} aria-labelledby={`groep-${g.key}-kop`}>
            <div class="row between">
              <h2 id={`groep-${g.key}-kop`}>
                {g.naam} <span class="groep-teller">{g.items.length}</span>
              </h2>
              {urgent ? <span class="small groep-urgent">{urgent} om nu te doen</span> : null}
            </div>
            <p class="small muted">{g.zin}</p>
            <ol class="checklist">
              {g.items.map((i) => (
                <Item i={i} orgId={orgId} mag={props.mag} />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

export function ActiesPage(props: Ctx & { c: Checklist; indeling?: ActieIndeling; filter?: ActiesFilter }) {
  const { c, org } = props;
  const indeling = props.indeling ?? 'onderdeel';
  const todo = c.items.filter((i) => i.status !== 'bevestigd' && i.status !== 'genegeerd');
  const geaccepteerd = c.items.filter((i) => i.status === 'genegeerd');
  const done = c.items.filter((i) => i.status === 'bevestigd');
  return (
    <Layout title="Acties" user={props.user} org={org} active="acties">
      <div class="intro">
        <p class="small">
          <a href={`/o/${org.id}/overzicht`}>Overzicht</a> / Acties
        </p>
        <h1>Checklist</h1>
        <p class="lead">
          Vink af wat is opgepakt. De volgende scan controleert of het echt is opgelost. Alles wat je hier doet, komt met naam en tijd in het{' '}
          <a href={`/o/${org.id}/logboek`}>logboek</a>. <Waarom artikel="bevinding-oplossen">Zo werkt het</Waarom>
        </p>
      </div>
      <section class="card stack">
        {c.summary.total || c.summary.genegeerd ? <ChecklistVoortgang s={c.summary} /> : <p class="melding ok">Er staan geen acties open.</p>}
        {!c.magBijwerken ? <p class="small muted">Je kunt meekijken. Afvinken kan een beheerder of de eigenaar.</p> : null}
        {todo.length ? <ActieGroepen items={todo} orgId={org.id} mag={c.magBijwerken} indeling={indeling} filter={props.filter} /> : null}
      </section>
      {geaccepteerd.length ? (
        <section class="card stack">
          <h2>Uitgesteld ({geaccepteerd.length})</h2>
          <p class="small">
            Bewust nu niet opgepakt, altijd met reden en einddatum. Telt niet mee in je urgentie, maar verdwijnt niet. Na de einddatum komt het vanzelf terug.
          </p>
          <ol class="checklist">
            {geaccepteerd.map((i) => (
              <Item i={i} orgId={org.id} mag={c.magBijwerken} />
            ))}
          </ol>
        </section>
      ) : null}
      {done.length ? (
        <section class="card stack">
          <h2>Opgelost en bevestigd</h2>
          <p class="small">Wat de scan niet meer ziet, blijft hier 90 dagen staan.</p>
          <ol class="checklist">
            {done.map((i) => (
              <Item i={i} orgId={org.id} mag={c.magBijwerken} />
            ))}
          </ol>
        </section>
      ) : null}
    </Layout>
  );
}
