/** @jsxImportSource hono/jsx */
import { artikel as vindArtikel, zichtbareArtikelen, kopjes, naarHtml, ONDERWERPEN, populaireArtikelen, type Artikel, type HelpZoekUitslag, type Onderwerp } from '@qbicle/help';
import { raw } from 'hono/html';
import { FormError, kopQuery, Layout, useKopQuery, type NavOrg, type NavPartner, type PageUser } from '../layout.tsx';

function Zoekveld(props: { q?: string | undefined }) {
  // ?org= of ?partner= gaat mee, zodat het menu na het zoeken blijft staan.
  const [naam, waarde] = useKopQuery().slice(1).split('=');
  return (
    <form class="help-zoek" action="/help" method="get" role="search">
      <label class="sr-only" for="help-q">
        Zoek in het helpcentrum
      </label>
      <input id="help-q" type="search" name="q" value={props.q ?? ''} placeholder="Waar heb je een vraag over?" autocomplete="off" maxlength={120} />
      {naam && waarde ? <input type="hidden" name={naam} value={decodeURIComponent(waarde)} /> : null}
      <button class="btn" type="submit">
        Zoeken
      </button>
    </form>
  );
}

function ArtikelRegel(props: { a: Artikel }) {
  return (
    <li>
      <a href={`/help/${props.a.slug}${useKopQuery()}`}>
        <span class="help-titel">{props.a.titel}</span>
        <span class="help-sam">{props.a.samenvatting}</span>
      </a>
    </li>
  );
}

function ContactBlok(props: { user?: PageUser | undefined }) {
  return (
    <section class="card help-contact">
      <div>
        <h2>Kom je er niet uit?</h2>
        <p class="muted">Stel je vraag aan een mens van Qbicle. We antwoorden per mail.</p>
      </div>
      <a class="btn secondary" href={props.user ? `/help/contact${useKopQuery()}` : '/inloggen'}>
        {props.user ? 'Stel je vraag' : 'Log in om je vraag te stellen'}
      </a>
    </section>
  );
}

/**
 * Helpagent in het helpcentrum: dezelfde agent als "Vraag het Qbicle", met deze vraag al ingevuld.
 * Verborgen tot app.js weet dat de assistent voor deze organisatie aanstaat (alleen ingelogd).
 * Het antwoord komt pas na een klik: zo kost gewoon zoeken nooit AI-vragen.
 */
function HelpagentBlok(props: { q: string; org?: string | undefined }) {
  if (!props.org) return null;
  return (
    <section class="card help-agent" data-as-vraag={props.q} hidden>
      <div>
        <h2>Laat de helpagent antwoorden</h2>
        <p class="muted">Antwoordt alleen uit het helpcentrum en jouw gegevens in Qbicle, met bron. Weet hij het niet, dan zegt hij dat.</p>
      </div>
      <button class="btn" type="button">
        Vraag de helpagent
      </button>
    </section>
  );
}

/**
 * Zoekuitslag. Eerlijk: alleen artikelen die echt passen. Gaat geen artikel over de vraag,
 * dan zeggen we dat, met de knop naar support en de artikelen waar de meeste mensen mee beginnen.
 */
function ZoekUitslag(props: { q: string; uitslag?: HelpZoekUitslag | undefined; user?: PageUser | undefined }) {
  const treffers = props.uitslag?.treffers ?? [];
  const zeker = Boolean(props.uitslag?.zeker && treffers.length);
  const supportHref = props.user ? `/help/contact${useKopQuery()}` : '/inloggen';
  const supportKnop = (
    <a class="btn secondary" href={supportHref}>
      {props.user ? 'Stel je vraag aan support' : 'Log in om je vraag aan support te stellen'}
    </a>
  );
  if (zeker) {
    return (
      <section class="card" aria-live="polite">
        <h2>Gevonden voor "{props.q}"</h2>
        <ul class="help-lijst">
          {treffers.map((t) => (
            <ArtikelRegel a={t.artikel} />
          ))}
        </ul>
      </section>
    );
  }
  const lijst: Artikel[] = treffers.length ? treffers.map((t) => t.artikel) : populaireArtikelen();
  return (
    <section class="card help-geen" aria-live="polite">
      <h2>Hier hebben we geen artikel over</h2>
      <p class="muted">
        We vonden geen artikel dat echt over "{props.q}" gaat. Stel je vraag aan een mens van Qbicle, dan antwoorden we per mail.
      </p>
      <p>{supportKnop}</p>
      <h3 class="klein-kop">{treffers.length ? 'Misschien helpt een van deze' : 'Hier beginnen de meeste mensen'}</h3>
      <ul class="help-lijst">
        {lijst.map((a) => (
          <ArtikelRegel a={a} />
        ))}
      </ul>
    </section>
  );
}

/** Helpcentrum: zoeken bovenaan, daaronder de artikelen per onderwerp. */
export function HelpPage(props: { user?: PageUser | undefined; org?: NavOrg | undefined; partner?: NavPartner | undefined; q?: string | undefined; uitslag?: HelpZoekUitslag | undefined }) {
  const orgId = props.org?.id;
  const perOnderwerp = (Object.keys(ONDERWERPEN) as Onderwerp[]).map((o) => ({ o, lijst: zichtbareArtikelen().filter((a) => a.onderwerp === o) })).filter((x) => x.lijst.length);
  return (
    <Layout title="Helpcentrum" user={props.user} org={props.org} partner={props.partner} active="help">
      <section class="help-held">
        <h1>Hoe kunnen we helpen?</h1>
        <Zoekveld q={props.q} />
      </section>

      {props.q !== undefined ? (
        <>
          {props.user ? <HelpagentBlok q={props.q} org={orgId} /> : null}
          <ZoekUitslag q={props.q} uitslag={props.uitslag} user={props.user} />
        </>
      ) : (
        <div class="help-onderwerpen">
          {perOnderwerp.map(({ o, lijst }) => (
            <section class="card">
              <h2>{ONDERWERPEN[o]}</h2>
              <ul class="help-lijst">
                {lijst.map((a) => (
                  <ArtikelRegel a={a} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {/* Bij geen artikel staat de supportknop al in de uitslag; niet twee keer. */}
      {props.q !== undefined && !props.uitslag?.zeker ? null : <ContactBlok user={props.user} />}
    </Layout>
  );
}

/** Interne links in een artikel (/help..., /status) houden ?org= of ?partner= vast. */
function metKopQuery(html: string, kq: string): string {
  if (!kq) return html;
  return html.replace(/href="(\/help(?:\/[a-z0-9-]+)?|\/status)(#[^"]*)?"/g, (_m, pad: string, anker?: string) => `href="${pad}${kq}${anker ?? ''}"`);
}

export function HelpArtikelPage(props: { a: Artikel; user?: PageUser | undefined; org?: NavOrg | undefined; partner?: NavPartner | undefined }) {
  const { a } = props;
  const kq = kopQuery(props.org, props.partner);
  const k = kopjes(a.tekst);
  const zieOok = a.zieOok.map((s) => vindArtikel(s)).filter((x): x is Artikel => Boolean(x));
  return (
    <Layout title={a.titel} user={props.user} org={props.org} partner={props.partner} active="help">
      <nav class="help-kruimel" aria-label="Kruimelpad">
        <a href={`/help${kq}`}>Helpcentrum</a> <span aria-hidden="true">›</span> {ONDERWERPEN[a.onderwerp]}
      </nav>
      <div class="help-artikel-raster">
        <article class="card help-artikel">
          <h1>{a.titel}</h1>
          <p class="help-kort">{a.samenvatting}</p>
          {/* Eigen kennisbank; naarHtml escapet alles eerst en staat alleen eigen paden en https-links toe. */}
          <div class="help-tekst">{raw(metKopQuery(naarHtml(a.tekst), kq)) /* nosemgrep: qbicle-geen-raw-html */}</div>
        </article>
        <aside class="help-zij">
          {k.length > 1 ? (
            <nav class="card" aria-label="Op deze pagina">
              <h2 class="klein-kop">Op deze pagina</h2>
              <ul>
                {k.map((x) => (
                  <li>
                    <a href={`#${x.anker}`}>{x.tekst}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          {zieOok.length ? (
            <nav class="card" aria-label="Zie ook">
              <h2 class="klein-kop">Zie ook</h2>
              <ul>
                {zieOok.map((z) => (
                  <li>
                    <a href={`/help/${z.slug}${kq}`}>{z.titel}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>
      </div>
      <ContactBlok user={props.user} />
    </Layout>
  );
}

const CATEGORIE: { key: string; label: string }[] = [
  { key: 'overig', label: 'Iets anders' },
  { key: 'scan', label: 'Een scan' },
  { key: 'bevinding', label: 'Een bevinding of actie' },
  { key: 'inloggen', label: 'Inloggen' },
  { key: 'abonnement', label: 'Mijn abonnement' },
  { key: 'factuur', label: 'Een factuur' },
];

export function HelpContactPage(props: { user: PageUser; org?: NavOrg | undefined; partner?: NavPartner | undefined; orgs: NavOrg[]; van?: string | undefined; verstuurd?: string | undefined }) {
  const orgId = props.org?.id ?? props.orgs[0]?.id;
  return (
    <Layout title="Stel je vraag" user={props.user} org={props.org} partner={props.partner} active="help">
      <section class="card narrow">
        {props.verstuurd ? (
          <>
            <h1>Je vraag is binnen</h1>
            <p>We hebben je vraag ontvangen onder nummer {props.verstuurd}. We antwoorden per mail aan {props.user.email}.</p>
            <a class="btn" href={props.org ? `/o/${props.org.id}/overzicht` : props.partner ? `/p/${props.partner.id}` : '/overzicht'}>
              Terug naar je overzicht
            </a>
          </>
        ) : (
          <>
            <h1>Stel je vraag</h1>
            <p class="muted">Een mens van Qbicle leest mee. We antwoorden per mail aan {props.user.email}.</p>
            <form class="stack" data-api="/api/v1/support" data-next={`/help/contact?verstuurd={nummer}${kopQuery(props.org, props.partner).replace('?', '&')}`}>
              {props.orgs.length > 1 ? (
                <label>
                  Over welke organisatie?
                  <select name="organisatie">
                    {props.orgs.map((o) => (
                      <option value={o.id} selected={o.id === orgId}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : orgId ? (
                <input type="hidden" name="organisatie" value={orgId} />
              ) : null}
              <label>
                Waar gaat het over?
                <select name="categorie">
                  {CATEGORIE.map((c) => (
                    <option value={c.key}>{c.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Onderwerp
                <input name="onderwerp" required maxlength={200} />
              </label>
              <label>
                Je vraag
                <textarea name="bericht" rows={6} required maxlength={5000} placeholder="Wat wilde je doen, en wat gebeurde er?"></textarea>
              </label>
              {props.van ? <input type="hidden" name="pagina" value={props.van} /> : null}
              <p class="muted small">Stuur nooit wachtwoorden of codes mee. Die vragen we nooit.</p>
              <FormError />
              <button class="btn" type="submit" data-bezig="Versturen…">
                Versturen
              </button>
            </form>
          </>
        )}
      </section>
    </Layout>
  );
}
