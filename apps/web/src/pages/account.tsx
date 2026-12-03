/** @jsxImportSource hono/jsx */
import {
  CONTACT_KINDS,
  CONTACT_LABELS,
  type Access,
  type BillingDetails,
  type BillingDetailsView,
  type VatStatus,
  type Contact,
  type GeblokkeerdLid,
  type Invitation,
  type Member,
  type Role,
} from '@qbicle/platform';
import { datum, FormError, Layout, Status, Waarom, type NavOrg, type PageUser } from '../layout.tsx';
import { AccountNav } from './abonnement-beheer.tsx';
import { LANDEN } from '../landen.ts';
import { BRANCHES, MEDEWERKERS, NIS2_BRON, type Bedrijfsprofiel, type Nis2Stand } from '@qbicle/platform';

type Ctx = { user: PageUser & { id: string }; org: NavOrg };

export const ROLE_UITLEG: Record<Role, { naam: string; uitleg: string }> = {
  eigenaar: { naam: 'Eigenaar', uitleg: 'Mag alles, ook betalen, het pakket wijzigen en IT-partners toegang geven.' },
  beheerder: { naam: 'Beheerder', uitleg: 'Voegt domeinen toe, start scans en nodigt collega’s uit. Ziet facturen, maar betaalt niet.' },
  lezer: { naam: 'Lezer', uitleg: 'Kan alles bekijken, maar niets wijzigen. Handig voor directie of een adviseur.' },
};

export interface AccountData {
  access: Access;
  details: BillingDetailsView | null;
  contacts: Contact[];
  members: Member[];
  invitations: Invitation[] | null;
  /** Geblokkeerde gebruikers (terug te zetten); alleen voor wie gebruikers beheert. */
  geblokkeerd?: GeblokkeerdLid[] | null;
  /** Gebruikers volgens het pakket, of null zonder abonnement. */
  maxGebruikers: number | null;
  pakketNaam: string | null;
  /** Lege organisatie waarvan deze gebruiker de eigenaar is: alleen dan de verwijderknop. */
  magVerwijderen?: boolean;
  /** Branche en aantal medewerkers (optioneel). */
  profiel?: Bedrijfsprofiel;
  /** Geldt NIS2 / de Cyberbeveiligingswet? Indicatie plus de keuze van de klant (optioneel). */
  nis2?: Nis2Stand;
}

/** Wat ontbreekt er nog voor een correcte factuur? */
export function ontbrekend(d: BillingDetails | null): string[] {
  if (!d) return [];
  const m: string[] = [];
  if (!d.naam) m.push('naam op de factuur');
  if (!d.adres || !d.postcode || !d.plaats) m.push('factuuradres');
  if (!d.email) m.push('e-mailadres voor facturen');
  if (!d.kvk && d.land === 'NL') m.push('KvK-nummer');
  return m;
}

function Rij(props: { label: string; value: string | null | undefined }) {
  return (
    <>
      <dt>{props.label}</dt>
      <dd>{props.value ? props.value : <span class="leeg">Nog niet ingevuld</span>}</dd>
    </>
  );
}

/** Btw verlegd: uitslag van de VIES-controle, met opnieuw proberen. */
function BtwStatus(props: { orgId: string; btw: VatStatus; heeftNummer: boolean; magControleren: boolean }) {
  const { btw } = props;
  if (!btw.vanToepassing) return null;
  const c = btw.laatsteControle;
  return (
    <div class="stack" id="btw">
      <h3>Btw verlegd</h3>
      <p class={`melding${btw.verlegd ? ' ok' : ' warn'}`}>{btw.uitleg}</p>
      {c ? (
        <p class="small">
          Laatste controle bij VIES: {c.status === 'geldig' ? 'geldig' : c.status === 'ongeldig' ? 'ongeldig' : 'niet gelukt (storing)'} op {datum(c.checkedAt)}
          {c.requestIdentifier ? `, consultatienummer ${c.requestIdentifier}` : ''}.
        </p>
      ) : null}
      {props.heeftNummer && props.magControleren && !btw.verlegd ? (
        <form data-api={`/api/v1/organisaties/${props.orgId}/btw-controle`}>
          <FormError />
          <button class="btn secondary" type="submit">
            Opnieuw controleren bij VIES
          </button>
        </form>
      ) : null}
    </div>
  );
}

function Bedrijfsgegevens(props: Ctx & { a: AccountData; magNaam: boolean; magFactuur: boolean }) {
  const { org, a } = props;
  const d = a.details;
  const mist = ontbrekend(d);
  return (
    <section class="card" id="bedrijf">
      <div class="row between">
        <h2>Bedrijfsgegevens</h2>
        {d ? mist.length ? <Status kind="warn">Nog niet compleet</Status> : <Status kind="ok">Compleet</Status> : null}
      </div>
      {mist.length ? (
        <p class="melding warn">
          Vul nog in: {mist.join(', ')}. Dan klopt je factuur meteen en kan je boekhouding hem verwerken.
        </p>
      ) : null}

      {props.magNaam ? (
        <form class="stack" data-api={`/api/v1/organisaties/${org.id}`} data-method="PATCH">
          <FormError />
          <label>
            Naam van je organisatie in Qbicle
            <span class="hint">Zo heet je account in het menu en in mails.</span>
            <span class="row nowrap">
              <input type="text" name="name" required maxlength={120} value={org.name} />
              <button class="btn secondary" type="submit">
                Opslaan
              </button>
            </span>
          </label>
        </form>
      ) : (
        <dl class="dl">
          <Rij label="Naam in Qbicle" value={org.name} />
        </dl>
      )}

      {a.profiel ? <ProfielForm orgId={org.id} profiel={a.profiel} mag={props.magNaam} /> : null}
      {a.nis2 ? <Nis2Vraag orgId={org.id} n={a.nis2} mag={props.magNaam} /> : null}

      {d && props.magFactuur ? (
        <form class="stack" data-api={`/api/v1/organisaties/${org.id}/factuurgegevens`} data-method="PUT">
          <FormError />
          <h3>Gegevens op je factuur</h3>
          <div class="grid">
            <label>
              Naam op de factuur
              <span class="hint">De officiële naam, zoals bij de KvK.</span>
              <input type="text" name="naam" maxlength={200} value={d.naam ?? ''} placeholder={d.organisatie} />
            </label>
            <label>
              E-mailadres voor facturen
              <span class="hint">Bijvoorbeeld je administratie of boekhoudpakket.</span>
              <input type="email" name="email" maxlength={254} value={d.email ?? ''} placeholder="facturen@jouwbedrijf.nl" />
            </label>
            <label>
              KvK-nummer
              <span class="hint">8 cijfers.</span>
              <input type="text" name="kvk" inputmode="numeric" maxlength={20} value={d.kvk ?? ''} />
            </label>
            <label>
              Btw-nummer
              <span class="hint">Voorbeeld: NL123456789B01. In een ander EU-land? Met een geldig nummer verleggen we de btw (0%).</span>
              <input type="text" name="btwNummer" maxlength={30} value={d.btwNummer ?? ''} />
            </label>
            <label class="span-2">
              Adres
              <input type="text" name="adres" maxlength={400} value={d.adres ?? ''} placeholder="Straat en huisnummer" />
            </label>
            <label>
              Postcode
              <input type="text" name="postcode" maxlength={16} value={d.postcode ?? ''} />
            </label>
            <label>
              Plaats
              <input type="text" name="plaats" maxlength={100} value={d.plaats ?? ''} />
            </label>
            <label>
              Land
              <select name="land">
                {LANDEN.map(([code, naam]) => (
                  <option value={code} selected={d.land === code}>
                    {naam}
                  </option>
                ))}
                {LANDEN.some(([c]) => c === d.land) ? null : (
                  <option value={d.land} selected>
                    {d.land}
                  </option>
                )}
              </select>
            </label>
            <label>
              Jouw referentie op de factuur
              <span class="hint">Optioneel: kenmerk, kostenplaats of inkoopordernummer.</span>
              <input type="text" name="referentie" maxlength={100} value={d.referentie ?? ''} />
            </label>
          </div>
          <div class="row">
            <button class="btn" type="submit">
              Gegevens opslaan
            </button>
            <span class="small">Wijzigingen gelden voor nieuwe facturen. Eerdere facturen blijven zoals ze zijn.</span>
          </div>
        </form>
      ) : null}
      {d ? <BtwStatus orgId={org.id} btw={d.btw} heeftNummer={Boolean(d.btwNummer)} magControleren={props.magFactuur} /> : null}
      {d && !props.magFactuur ? (
        <>
          <h3>Gegevens op je factuur</h3>
          <dl class="dl">
            <Rij label="Naam op de factuur" value={d.naam ?? d.organisatie} />
            <Rij label="E-mail voor facturen" value={d.email} />
            <Rij label="KvK-nummer" value={d.kvk} />
            <Rij label="Btw-nummer" value={d.btwNummer} />
            <Rij label="Adres" value={[d.adres, [d.postcode, d.plaats].filter(Boolean).join(' '), d.land !== 'NL' ? d.land : ''].filter(Boolean).join(', ') || null} />
            <Rij label="Referentie" value={d.referentie} />
          </dl>
          <p class="small">Alleen een eigenaar kan de factuurgegevens wijzigen.</p>
        </>
      ) : null}
    </section>
  );
}

function Contactpersonen(props: Ctx & { a: AccountData; magWijzigen: boolean }) {
  const { org, a } = props;
  const byKind = new Map(a.contacts.map((c) => [c.kind, c]));
  return (
    <section class="card" id="contactpersonen">
      <h2>Contactpersonen</h2>
      <p class="small">
        Wie we bereiken als er iets is. Contactpersonen hoeven geen gebruiker te zijn en krijgen geen toegang tot Qbicle.
      </p>
      <div class="grid twee">
        {CONTACT_KINDS.map((kind) => {
          const c = byKind.get(kind);
          const l = CONTACT_LABELS[kind];
          return (
            <div class={`contact${kind === 'security' ? ' urgent' : ''}`}>
              <h3>{l.titel}</h3>
              <p class="small">{l.uitleg}</p>
              {props.magWijzigen ? (
                <>
                  <form class="stack" data-api={`/api/v1/organisaties/${org.id}/contactpersonen/${kind}`} data-method="PUT">
                    <FormError />
                    <label>
                      Naam
                      <input type="text" name="naam" maxlength={120} value={c?.name ?? ''} required />
                    </label>
                    <label>
                      E-mail
                      <input type="email" name="email" maxlength={254} value={c?.email ?? ''} />
                    </label>
                    <label>
                      Telefoon
                      <input type="tel" name="telefoon" maxlength={32} value={c?.phone ?? ''} />
                    </label>
                    <button class="btn secondary" type="submit">
                      {c ? 'Opslaan' : 'Toevoegen'}
                    </button>
                  </form>
                  {c ? (
                    <form
                      data-api={`/api/v1/organisaties/${org.id}/contactpersonen/${kind}`}
                      data-method="DELETE"
                      data-bevestig={`${c.name} weghalen als ${l.titel.toLowerCase()}?`}
                    >
                      <FormError />
                      <button class="linkbtn" type="submit">
                        Weghalen
                      </button>
                    </form>
                  ) : null}
                </>
              ) : c ? (
                <dl class="dl">
                  <Rij label="Naam" value={c.name} />
                  <Rij label="E-mail" value={c.email} />
                  <Rij label="Telefoon" value={c.phone} />
                </dl>
              ) : (
                <p class="leeg">Nog niet ingevuld</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Gebruikers(props: Ctx & { a: AccountData }) {
  const { org, a, user } = props;
  const myRole = a.access.role;
  const viaPartner = a.access.via === 'partner';
  const magBeheren = myRole !== 'lezer';
  const owners = a.members.filter((m) => m.role === 'eigenaar').length;
  const used = a.members.length + (a.invitations?.length ?? 0);
  const vol = a.maxGebruikers !== null && used >= a.maxGebruikers;
  const toewijsbaar = (['lezer', 'beheerder', 'eigenaar'] as Role[]).filter((r) => myRole === 'eigenaar' || r !== 'eigenaar');
  return (
    <section class="card" id="gebruikers">
      <div class="row between">
        <h2>Gebruikers en rollen</h2>
        {a.maxGebruikers !== null ? (
          <span class="small">
            {used} van {a.maxGebruikers} gebruikers in {a.pakketNaam}
          </span>
        ) : null}
      </div>
      <ul class="rollen">
        {(['eigenaar', 'beheerder', 'lezer'] as Role[]).map((r) => (
          <li>
            <b>{ROLE_UITLEG[r].naam}</b> {ROLE_UITLEG[r].uitleg}
          </li>
        ))}
      </ul>
      {viaPartner ? <p class="melding">Je kijkt mee als IT-partner. Gebruikers van de klant beheert de klant zelf.</p> : null}

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Gebruiker</th>
              <th>Rol</th>
              <th>Sinds</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {a.members.map((m) => {
              const self = m.userId === user.id;
              const lastOwner = m.role === 'eigenaar' && owners <= 1;
              const magDeze = magBeheren && !viaPartner && !self && (m.role !== 'eigenaar' || myRole === 'eigenaar');
              return (
                <tr>
                  <td>
                    {m.displayName ? (
                      <>
                        {m.displayName}
                        <br />
                        <span class="small">{m.email}</span>
                      </>
                    ) : (
                      m.email
                    )}
                    {self ? <span class="small"> (jij)</span> : null}
                  </td>
                  <td>
                    {magDeze ? (
                      <form class="row nowrap" data-api={`/api/v1/organisaties/${org.id}/leden/${m.userId}`} data-method="PATCH">
                        <FormError />
                        <select name="role" aria-label={`Rol van ${m.email}`}>
                          {toewijsbaar.map((r) => (
                            <option value={r} selected={m.role === r}>
                              {ROLE_UITLEG[r].naam}
                            </option>
                          ))}
                        </select>
                        <button class="btn secondary small-btn" type="submit">
                          Wijzig
                        </button>
                      </form>
                    ) : (
                      ROLE_UITLEG[m.role].naam
                    )}
                  </td>
                  <td>{datum(m.since)}</td>
                  <td class="num">
                    {magDeze && !lastOwner ? (
                      <form
                        data-api={`/api/v1/organisaties/${org.id}/leden/${m.userId}/blokkeren`}
                        data-bevestig={`${m.email} blokkeren? Deze persoon kan direct niet meer bij ${org.name}. Je kunt dit later terugzetten.`}
                      >
                        <FormError />
                        <button class="linkbtn" type="submit">
                          Blokkeren
                        </button>
                      </form>
                    ) : self && !lastOwner && !viaPartner ? (
                      <form
                        data-api={`/api/v1/organisaties/${org.id}/leden/${m.userId}`}
                        data-method="DELETE"
                        data-next="/overzicht"
                        data-bevestig={`Weet je zeker dat je ${org.name} wilt verlaten?`}
                      >
                        <FormError />
                        <button class="linkbtn" type="submit">
                          Verlaten
                        </button>
                      </form>
                    ) : self && lastOwner ? (
                      <span class="small">Enige eigenaar</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {a.geblokkeerd && a.geblokkeerd.length && !viaPartner ? <GeblokkeerdLijst orgId={org.id} orgNaam={org.name} lijst={a.geblokkeerd} rolNaam={(r) => ROLE_UITLEG[r].naam} /> : null}

      {a.invitations && a.invitations.length ? (
        <>
          <h3>Uitnodigingen die nog openstaan</h3>
          <div class="table-wrap">
            <table class="table">
              <tbody>
                {a.invitations.map((i) => (
                  <tr>
                    <td>{i.email}</td>
                    <td>{ROLE_UITLEG[i.role].naam}</td>
                    <td class="small">Geldig tot {datum(i.expiresAt)}</td>
                    <td class="num">
                      <form data-api={`/api/v1/organisaties/${org.id}/uitnodigingen/${i.id}`} data-method="DELETE">
                        <FormError />
                        <button class="linkbtn" type="submit">
                          Intrekken
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {a.invitations ? (
        vol ? (
          <p class="melding">
            Je pakket zit vol. <a href={`/o/${org.id}/abonnement`}>Kies een groter pakket</a> of verwijder eerst iemand.
          </p>
        ) : (
          <form class="stack invite" data-api={`/api/v1/organisaties/${org.id}/uitnodigingen`}>
            <FormError />
            <h3>Collega uitnodigen</h3>
            <div class="row">
              <label class="grow">
                E-mailadres
                <input type="email" name="email" required maxlength={254} placeholder="naam@jouwbedrijf.nl" />
              </label>
              <label>
                Rol
                <select name="role">
                  {toewijsbaar.map((r) => (
                    <option value={r} selected={r === 'lezer'}>
                      {ROLE_UITLEG[r].naam}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div class="row">
              <button class="btn" type="submit">
                Uitnodiging sturen
              </button>
              <span class="small">De uitnodiging is een week geldig en werkt alleen voor dit e-mailadres.</span>
            </div>
          </form>
        )
      ) : null}
    </section>
  );
}

function ProfielForm(props: { orgId: string; profiel: Bedrijfsprofiel; mag: boolean }) {
  const { profiel } = props;
  if (!props.mag) {
    return (
      <dl class="dl" id="bedrijfsprofiel">
        <Rij label="Branche" value={BRANCHES.find((b) => b.key === profiel.branche)?.label ?? 'Niet ingevuld'} />
        <Rij label="Medewerkers" value={MEDEWERKERS.find((m) => m.key === profiel.medewerkers)?.label ?? 'Niet ingevuld'} />
      </dl>
    );
  }
  return (
    <form class="stack" id="bedrijfsprofiel" data-api={`/api/v1/organisaties/${props.orgId}/bedrijfsprofiel`} data-method="PUT">
      <FormError />
      <h3>Over jullie bedrijf</h3>
      <p class="small">Twee keuzes, zodat onze adviezen beter bij jullie passen. Niet verplicht.</p>
      <div class="grid">
        <label>
          Branche
          <select id="profiel-branche" name="branche">
            <option value="">Kies…</option>
            {BRANCHES.map((b) => (
              <option value={b.key} selected={profiel.branche === b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Aantal medewerkers
          <select id="profiel-medewerkers" name="medewerkers">
            <option value="">Kies…</option>
            {MEDEWERKERS.map((m) => (
              <option value={m.key} selected={profiel.medewerkers === m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        <button class="btn secondary" type="submit">
          Opslaan
        </button>
      </div>
    </form>
  );
}

const NIS2_GEKOZEN: Record<string, string> = {
  geldt: 'Je hebt aangegeven dat NIS2 voor jullie geldt. Daarom staat Systemen in het menu: het overzicht van kritieke systemen dat de wet vraagt.',
  'geldt-niet': 'Je hebt aangegeven dat NIS2 niet voor jullie geldt.',
  elders: 'Je hebt aangegeven dat jullie NIS2 al elders regelen. We herinneren je er niet meer aan.',
};

/**
 * Geldt NIS2 (de Cyberbeveiligingswet) voor jullie? Eén zin met onze indicatie, één vraag, drie
 * knoppen. Optioneel, en nooit een juridisch oordeel: de klant beslist (nis2.ts).
 */
function Nis2Vraag(props: { orgId: string; n: Nis2Stand; mag: boolean }) {
  const { n } = props;
  const api = `/api/v1/organisaties/${props.orgId}/nis2`;
  return (
    <form class="stack-sm" id="nis2" data-api={api} data-method="PUT">
      <FormError />
      <h3>NIS2 en de Cyberbeveiligingswet</h3>
      {n.keuze ? <p>{NIS2_GEKOZEN[n.keuze]}</p> : <p>{n.indicatie.zin}</p>}
      {props.mag ? (
        n.keuze ? (
          <div>
            <button class="linkbtn small" type="submit" name="keuze" value="">
              Wijzigen
            </button>
          </div>
        ) : (
          <>
            <p class="small">Geldt NIS2 voor jullie?</p>
            <div class="row">
              <button class="btn secondary klein" type="submit" name="keuze" value="geldt">
                Ja, dit geldt voor ons
              </button>
              <button class="btn secondary klein" type="submit" name="keuze" value="geldt-niet">
                Nee
              </button>
              <button class="linkbtn small" type="submit" name="keuze" value="elders">
                We regelen dit al elders
              </button>
            </div>
          </>
        )
      ) : null}
      <p class="small muted">
        Een indicatie op branche en grootte, geen juridisch oordeel. Twijfel je?{' '}
        <a href={NIS2_BRON.url} rel="noopener noreferrer" target="_blank">
          Lees de uitleg van het NCSC
        </a>
        .
      </p>
    </form>
  );
}

export function AccountPage(props: Ctx & { a: AccountData }) {
  const { a } = props;
  const magNaam = a.access.role !== 'lezer';
  const magFactuur = a.access.role === 'eigenaar' && a.access.via === 'lid';
  return (
    <Layout title="Account" user={props.user} org={props.org} active="account">
      <div class="intro">
        <h1>Account</h1>
        <p class="lead">Je bedrijfsgegevens, wie we bereiken en wie er toegang heeft. Alles op één plek.</p>
      </div>
      <AccountNav orgId={props.org.id} active="account" />
      <nav class="subnav anker" aria-label="Op deze pagina">
        <a href="#bedrijf">Bedrijfsgegevens</a>
        <a href="#contactpersonen">Contactpersonen</a>
        <a href="#gebruikers">Gebruikers en rollen</a>
      </nav>
      <Bedrijfsgegevens {...props} magNaam={magNaam} magFactuur={magFactuur} />
      <Contactpersonen {...props} magWijzigen={magNaam} />
      <Gebruikers {...props} />
      {a.magVerwijderen ? (
        <section class="card stack-sm" aria-labelledby="opruimen-kop">
          <h2 id="opruimen-kop">Lege organisatie</h2>
          <p class="small">Deze organisatie heeft geen domeinen en geen scans. Per ongeluk aangemaakt? Dan kun je haar verwijderen.</p>
          <div>
            <a class="btn secondary small-btn" href={`/o/${props.org.id}/verwijderen`}>
              Lege organisatie verwijderen
            </a>
          </div>
        </section>
      ) : null}
    </Layout>
  );
}

/** Link uit de uitnodigingsmail. */
export function UitnodigingPage(props: { user?: PageUser | undefined }) {
  return (
    <Layout title="Uitnodiging" user={props.user} minimal>
      <div class="card narrow" data-token-post="/api/v1/uitnodigingen/accepteren" data-next="/overzicht" data-bewaar-token="uitnodiging">
        <h1>Uitnodiging accepteren</h1>
        <p data-status role="status">
          Even geduld…
        </p>
        {props.user ? null : (
          <p class="small">
            Je moet eerst inloggen met het e-mailadres waarop je de uitnodiging kreeg. We sturen je zo door.
          </p>
        )}
        <noscript>
          <p class="form-fout">Zet JavaScript aan om deze link te gebruiken.</p>
        </noscript>
      </div>
    </Layout>
  );
}

/**
 * Geblokkeerde gebruikers (Erik 1-12-2026): geen toegang meer, wel terug te zetten. Definitief
 * verwijderen is een aparte stap. Het logboek blijft in beide gevallen staan.
 */
export function GeblokkeerdLijst(props: { orgId: string; orgNaam: string; lijst: GeblokkeerdLid[]; rolNaam: (r: Role) => string }) {
  return (
    <>
      <h3>Geblokkeerd</h3>
      <div class="table-wrap">
        <table class="table">
          <tbody>
            {props.lijst.map((g) => (
              <tr data-geblokkeerd={g.email}>
                <td>
                  {g.displayName ? (
                    <>
                      {g.displayName}
                      <br />
                      <span class="small">{g.email}</span>
                    </>
                  ) : (
                    g.email
                  )}
                </td>
                <td>{props.rolNaam(g.role)}</td>
                <td class="small">
                  Geblokkeerd op {datum(g.geblokkeerdOp)}
                  {g.geblokkeerdDoor ? ` door ${g.geblokkeerdDoor}` : ''}
                </td>
                <td class="num">
                  <div class="row nowrap">
                    <form data-api={`/api/v1/organisaties/${props.orgId}/geblokkeerd/${g.userId}/terugzetten`}>
                      <FormError />
                      <button class="linkbtn" type="submit">
                        Terugzetten
                      </button>
                    </form>
                    <form
                      data-api={`/api/v1/organisaties/${props.orgId}/geblokkeerd/${g.userId}`}
                      data-method="DELETE"
                      data-bevestig={`${g.email} definitief verwijderen bij ${props.orgNaam}? Dit kun je niet terugzetten. Het logboek blijft bewaard.`}
                    >
                      <FormError />
                      <button class="linkbtn" type="submit">
                        Definitief verwijderen
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
