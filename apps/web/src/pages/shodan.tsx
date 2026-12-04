/** @jsxImportSource hono/jsx */
import type { ShodanAdres, ShodanOverzicht, ShodanVoorstel } from '@qbicle/platform';
import type { Herkenning } from '@qbicle/aansluiting';
import type { Soort, Urgentie } from '@qbicle/poortscan';
import { eersteKeerGezien, NIET_GEZIEN_IS_NIET_IN_ORDE, type GezienDienst, type ShodanMethode } from '@qbicle/shodan';
import { FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';
import { ShodanBron } from './bron.tsx';
import { Copy } from './dashboard.tsx';

type Ctx = { user: PageUser; org: NavOrg };

const NL = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

const SOORT: Record<Soort, string> = {
  eigen: 'Eigen bereik',
  cloud: 'Cloud',
  hosting: 'Hosting',
  cdn: 'Gedeelde dienst (CDN of websitebouwer)',
  provider: 'Internetaansluiting',
  onbekend: 'Onbekend',
};
const METHODE: Record<ShodanMethode, string> = {
  dns: 'een naam onder je domein wijst naar dit adres',
  ptr: 'reverse DNS onder je domein',
  'ripe-domein': 'RIPE-contact op je domein',
  webbestand: 'bestand op de webserver',
  aansluiting: 'bevestigd op kantoor als jullie internetaansluiting',
};
const URG: Record<Urgentie, { kind: 'crit' | 'warn' | 'info'; tekst: string }> = {
  crit: { kind: 'crit', tekst: 'Nu dichtzetten' },
  warn: { kind: 'warn', tekst: 'Nalopen' },
  info: { kind: 'info', tekst: 'Ter info' },
};
const KNOP = {
  toevoegen: { label: 'Adres toevoegen', href: '#toevoegen' },
  bewijs: { label: 'Bewijs afronden', href: '#adressen' },
  bekijk: { label: 'Bekijk de diensten', href: '#adressen' },
} as const;

export { ShodanBron } from './bron.tsx';

export function ShodanUitPage(props: Ctx) {
  return (
    <Layout title="Van buiten gezien" user={props.user} org={props.org} active="shodan">
      <div class="intro">
        <span class="eyebrow">Van buiten gezien · binnenkort</span>
        <h1>Wat ziet internet op jouw adressen?</h1>
        <p class="lead">Binnenkort laten we hier zien welke diensten openbare internetscanners op de vaste IP-adressen van je kantoor en servers zien.</p>
      </div>
    </Layout>
  );
}

function Stand(props: { o: ShodanOverzicht; orgId: string }) {
  const s = props.o.samenvatting;
  const knop = KNOP[s.knop];
  const label = s.soort === 'crit' ? 'Direct nakijken' : s.soort === 'warn' ? 'Nalopen' : s.getal === null ? 'Nog geen gegevens' : 'Niets dringends gezien';
  return (
    <div class={`bw-stand bw-${s.soort}`}>
      <p class="bw-getal" aria-label={s.getal === null ? 'nog geen gegevens' : `${s.getal} om op te pakken`}>
        <b>{s.getal ?? '–'}</b>
        <span>{s.getal === null ? 'nog geen gegevens' : 'om op te pakken'}</span>
      </p>
      <div class="bw-tekst">
        <Status kind={s.soort}>{label}</Status>
        <p>{s.zin}</p>
      </div>
      {props.o.magBeheren || s.knop === 'bekijk' ? (
        <a class={`btn ${s.soort === 'crit' ? '' : 'secondary'}`} href={knop.href}>
          {knop.label}
        </a>
      ) : null}
    </div>
  );
}

function Dienst(props: { d: GezienDienst; adres: string; sinds?: string | null }) {
  const { d } = props;
  return (
    <li>
      <div class="row">
        <Status kind={URG[d.urgentie].kind}>{URG[d.urgentie].tekst}</Status>
        <b>{d.dienst}</b>
        <span class="tag">
          poort {d.poort}
          {d.transport === 'udp' ? '/udp' : ''}
        </span>
      </div>
      <p class="small">{d.betekenis}</p>
      <p class="small">
        <b>Wat te doen:</b> {d.actie}
      </p>
      {props.sinds ? <p class="small muted">Voor het eerst van buiten gezien op {NL.format(new Date(props.sinds))}.</p> : null}
      {d.cves.length ? (
        <p class="small">
          Op basis van de versie {d.cves.length === 1 ? 'is er mogelijk een bekend lek' : `zijn er mogelijk ${d.cves.length} bekende lekken`}. Dat hebben wij niet bevestigd; laat het nakijken.
        </p>
      ) : null}
      <details class="small">
        <summary>Technisch</summary>
        <p class="mono-wrap small">
          {d.transport}/{d.poort}
          {d.product ? ` · ${d.product}` : ''}
          {d.versie ? ` ${d.versie}` : ''}
          {d.gezienOp ? ` · gezien op ${NL.format(new Date(d.gezienOp))}` : ''}
        </p>
        {d.cves.length ? <p class="mono-wrap small">{d.cves.join(', ')}</p> : null}
      </details>
    </li>
  );
}

function BewijsKnop(props: { api: string; methode: ShodanMethode; label: string; next: string }) {
  return (
    <form data-api={props.api} data-next={props.next}>
      <FormError />
      <input type="hidden" name="methode" value={props.methode} />
      <button class="btn secondary small-btn" type="submit">
        {props.label}
      </button>
    </form>
  );
}

function AdresKaart(props: { a: ShodanAdres; orgId: string; magBeheren: boolean; domeinVoorbeeld: string }) {
  const { a } = props;
  const api = `/api/v1/organisaties/${props.orgId}/shodan/adressen/${a.id}`;
  const terug = `/o/${props.orgId}/shodan`;
  const w = a.waarneming;
  const status = a.regel === 'uitsluiten' ? (
    <Status kind="unk">Niet meegenomen</Status>
  ) : !a.actief ? (
    <Status kind="unk">Wacht op bewijs</Status>
  ) : !w ? (
    <Status kind="unk">Nog niet opgehaald</Status>
  ) : w.diensten.some((d) => d.urgentie === 'crit') ? (
    <Status kind="crit">Direct nakijken</Status>
  ) : w.diensten.some((d) => d.urgentie === 'warn') ? (
    <Status kind="warn">Nalopen</Status>
  ) : (
    <Status kind="unk">Niets dringends gezien</Status>
  );
  return (
    <article class="card stack-sm" id={`adres-${a.id}`}>
      <div class="row between">
        <h3>
          <code>{a.adres}</code>
        </h3>
        {status}
      </div>
      <p class="meta">
        {SOORT[a.soort]}
        {a.partij ? ` · ${a.partij}` : ''}
        {a.bewijsMethode && a.actief ? ` · bewijs: ${METHODE[a.bewijsMethode]}` : ''}
        {` · ${a.frequentie === 'dagelijks' ? 'elke dag' : 'elke week'} bijgewerkt`}
      </p>

      {a.wachtOp ? <p class="small">{a.wachtOp}</p> : null}
      {a.laatsteFout && a.actief ? <p class="small">Laatste poging lukte niet: {a.laatsteFout}</p> : null}

      {a.regel === 'bevestiging' && a.eigenAdresBevestigd ? (
        <p class="small muted">Bevestigd: vast adres dat alleen jullie gebruiken.</p>
      ) : props.magBeheren && a.regel === 'bevestiging' ? (
        <form class="stack-sm" data-api={`${api}/eigen-adres`} data-next={terug}>
          <FormError />
          <p class="small">{a.uitleg}</p>
          <label class="vink">
            <input type="checkbox" name="bevestigd" checked={a.eigenAdresBevestigd} />
            Dit is een vast adres dat alleen wij gebruiken (geen gedeelde webhosting).
          </label>
          <button class="btn secondary small-btn" type="submit">
            Opslaan
          </button>
        </form>
      ) : a.regel === 'uitsluiten' ? (
        <p class="small">{a.uitleg}</p>
      ) : null}

      {props.magBeheren && a.bewijsNodig && (a.regel !== 'bevestiging' || a.eigenAdresBevestigd) ? (
        <details class="uitklap" open>
          <summary>Laat zien dat dit adres bij je domein hoort</summary>
          <div class="stack">
            <div class="stack-sm">
              <b>Een naam onder je domein</b>
              <p class="small">
                Maak in je DNS een naam aan die naar dit adres wijst, bijvoorbeeld <code>kantoor.{props.domeinVoorbeeld}</code> met een A-record naar{' '}
                <code>{a.adres}</code>.
              </p>
              <BewijsKnop api={`${api}/bewijs`} methode="dns" label="DNS controleren" next={terug} />
            </div>
            {a.methodes.includes('ptr') ? (
              <div class="stack-sm">
                <b>Reverse DNS</b>
                <p class="small">De PTR-naam van dit adres ligt onder je domein, bijvoorbeeld <code>server.{props.domeinVoorbeeld}</code>, en wijst terug.</p>
                <BewijsKnop api={`${api}/bewijs`} methode="ptr" label="Reverse DNS controleren" next={terug} />
              </div>
            ) : null}
            {a.methodes.includes('ripe-domein') ? (
              <div class="stack-sm">
                <b>RIPE-contact op je domein</b>
                <p class="small">Staat bij RIPE een contactadres op je eigen domein voor dit bereik? Dan telt dat als bewijs.</p>
                <BewijsKnop api={`${api}/bewijs`} methode="ripe-domein" label="RIPE controleren" next={terug} />
              </div>
            ) : null}
            <div class="stack-sm">
              <b>Bestand op de webserver</b>
              <p class="small">Zet dit bestand op de webserver op dit adres (poort 80):</p>
              <Copy value={a.webbestand.url} label="adres van het bestand" />
              <Copy value={a.webbestand.inhoud} label="inhoud" />
              <BewijsKnop api={`${api}/bewijs`} methode="webbestand" label="Bestand controleren" next={terug} />
            </div>
          </div>
        </details>
      ) : null}

      {w ? (
        <>
          {w.geenGegevens || w.diensten.length === 0 ? (
            <p class="small">
              Van buiten zijn op dit adres geen open diensten te zien. {NIET_GEZIEN_IS_NIET_IN_ORDE}
            </p>
          ) : (
            <ul class="poortlijst">
              {w.diensten.map((d) => (
                <Dienst d={d} adres={a.adres} sinds={eersteKeerGezien(a.sindsWanneer, d.poort, d.transport)} />
              ))}
            </ul>
          )}
          {a.historie.some((h) => h.zin) ? (
            <details class="uitklap">
              <summary>Wat er veranderde</summary>
              <ul class="small">
                {a.historie
                  .filter((h) => h.zin)
                  .map((h) => (
                    <li>
                      {NL.format(h.opgehaaldAt)}: {h.zin}
                    </li>
                  ))}
              </ul>
            </details>
          ) : null}
          <p class="small muted">Bijgewerkt {a.laatstOpgehaaldAt ? NL.format(a.laatstOpgehaaldAt) : 'onbekend'}</p>
        </>
      ) : null}

      {props.magBeheren ? (
        <form data-api={`${api}/verwijderen`} data-next={terug} data-bevestig={`${a.adres} en alle bewaarde gegevens erover verwijderen?`}>
          <FormError />
          <button class="btn secondary small-btn" type="submit">
            Verwijderen
          </button>
        </form>
      ) : null}
    </article>
  );
}


/** Wat de eenvoudige flow nodig heeft (QBICLE_VANBUITEN_EENVOUDIG). */
export interface Eenvoudig {
  voorstel: ShodanVoorstel;
  /** Herkenning van de verbinding waarmee de gebruiker nu kijkt; null als die niet te bepalen is of de kantoorklik uit staat. */
  verbinding: Herkenning | null;
  /** QBICLE_AANSLUITING aan: kantooradres met één klik kan. */
  kantoorAan: boolean;
  /** De gebruiker is lid van het bedrijf zelf (geen IT-partner). */
  directLid: boolean;
  /** Volledige link naar deze pagina, om naar een collega op kantoor te sturen. */
  paginaUrl: string;
}

const VIA: Record<string, string> = {
  mobiel: 'mobiel internet',
  hosting: 'een hostingpartij of VPN',
  cloud: 'een clouddienst of VPN',
  cdn: 'een gedeelde dienst',
  onbekend: 'een verbinding die we niet herkennen',
  'niet-openbaar': 'een intern netwerk',
};

function WebsiteKaart(props: { v: ShodanVoorstel; orgId: string }) {
  const w = props.v.websites;
  if (!w.length) return null;
  return (
    <section class="card stack-sm" aria-label="Je website">
      <span class="eyebrow">Je website</span>
      {w.map((x) =>
        x.partij ? (
          <p>
            <strong>Je website {x.domein} draait bij {x.partij}.</strong> Daar staan heel veel websites op hetzelfde adres. Dat adres is niet van jou, dus daar
            kijken we niet. Je website zelf controleren we onder Websites.
          </p>
        ) : !x.zeker ? (
          <p>
            <strong>We konden niet vaststellen waar je website {x.domein} draait.</strong> Daarom stellen we geen adres voor. Je website zelf controleren we
            onder Websites.
          </p>
        ) : (
          <p>
            <strong>Je website {x.domein} lijkt op een eigen adres te staan.</strong> Is dat een server die jullie zelf beheren? Dan kun je hem hieronder bij
            "Vul het adres zelf in" toevoegen.
          </p>
        ),
      )}
      <details class="small">
        <summary>Technisch</summary>
        {w.map((x) => (
          <p class="small muted">
            {x.domein} wijst naar {x.adressen.join(', ')}
            {x.partij ? ` (${x.partij})` : ''}.
          </p>
        ))}
      </details>
    </section>
  );
}

function KantoorKaart(props: { e: Eenvoudig; orgId: string }) {
  const { e, orgId } = props;
  const h = e.verbinding;
  const kantoorLijkt = Boolean(h && (h.soortAdres === 'aansluiting' || h.soortAdres === 'eigen-bereik'));
  const geenVastAdres = Boolean(h && kantoorLijkt && (h.adres.waarde !== 'vast' || h.gedeeld.waarde === 'ja'));
  return (
    <section class="card stack-sm" aria-label="Je kantoor" id="kantoor">
      <span class="eyebrow">Je kantoor</span>
      {!e.kantoorAan ? (
        <p>Heeft jullie kantoor een vast internetadres? Vul het hieronder zelf in. Hoe je het vindt, staat bij "Weet je het niet?".</p>
      ) : !e.directLid ? (
        <p>Alleen iemand van het bedrijf zelf kan het kantooradres toevoegen, vanaf de verbinding op kantoor. Stuur deze pagina naar een collega op kantoor.</p>
      ) : geenVastAdres && h ? (
        <>
          <p>
            <strong>We kunnen niet vaststellen dat jullie internet op kantoor een vast adres heeft.</strong>
          </p>
          <p class="small">
            Je bent verbonden via {h.provider.naam ?? 'een internetprovider'}. Het adres kan wisselen, of de provider deelt het met andere klanten. Dan is er
            van buiten niets vast te controleren. Dit onderdeel blijft "niet gecontroleerd". Heb je wel een vast adres afgesproken met je provider? Vul het dan
            hieronder zelf in.
          </p>
        </>
      ) : kantoorLijkt && h ? (
        <form class="stack-sm" data-api={`/api/v1/organisaties/${orgId}/shodan/kantoor`} data-next={`/o/${orgId}/shodan`}>
          <FormError />
          <p>
            <strong>Werk je nu op kantoor? Dan kunnen we het adres van jullie internet voor je toevoegen.</strong>
          </p>
          <p class="small">
            Je bent nu verbonden via <strong>{h.provider.naam ?? 'een internetprovider'}</strong>
            {h.adres.waarde === 'vast' ? ', met een vast adres' : ''}. We kijken alleen welk adres je verbinding nu heeft. We sturen er niets naartoe.
          </p>
          <label class="vink">
            <input type="checkbox" name="vastAlleenWij" required />
            Dit is de internetaansluiting van ons kantoor, met een vast adres dat alleen wij gebruiken en dat wij beheren.
          </label>
          <button class="btn" type="submit">
            Kantooradres toevoegen
          </button>
          <details class="small">
            <summary>Technisch</summary>
            <p class="small muted">
              Adres van je verbinding: {h.ip}. Herkend via openbare registers (RIPE, reverse DNS). De bevestiging geldt 7 dagen; daarna vragen we het opnieuw.
            </p>
          </details>
        </form>
      ) : (
        <>
          <p>
            <strong>Je zit nu niet op kantoor, dus we zien je kantooradres niet.</strong>
          </p>
          <p class="small">
            Je bent nu verbonden via {h ? VIA[h.soortAdres] ?? VIA.onbekend : VIA.onbekend}. Open deze pagina op kantoor, of stuur hem naar een collega die daar
            werkt.
          </p>
          <p class="small">
            Link voor je collega: <Copy value={e.paginaUrl} label="de link naar deze pagina" />
          </p>
        </>
      )}
    </section>
  );
}

function WeetIkNietKaart() {
  return (
    <section class="card stack-sm" aria-label="Weet je het niet?">
      <span class="eyebrow">Weet je het niet?</span>
      <p>
        <strong>Geen probleem. Tot het bekend is, blijft dit onderdeel "niet gecontroleerd".</strong> Het telt dus niet als in orde.
      </p>
      <ol class="small">
        <li>Kijk in de app of op de website van je internetprovider (bijvoorbeeld MijnKPN of Mijn Ziggo) bij je zakelijke aansluiting. Staat er "vast IP-adres", dan staat het adres erbij.</li>
        <li>Op de factuur of het contract van je provider staat het vaste adres ook.</li>
        <li>Vraag het je IT-partner. Die weet het meestal meteen.</li>
      </ol>
      <p class="small muted">Werken jullie alleen thuis of alles in de cloud (Microsoft 365, Google), zonder kantoor of eigen server? Dan heb je dit onderdeel niet nodig.</p>
    </section>
  );
}

/** De eenvoudige flow in plaats van het formulier met vooraf ingevulde adressen. */
function EenvoudigToevoegen(props: { e: Eenvoudig; orgId: string }) {
  const { e, orgId } = props;
  return (
    <div class="stack" id="toevoegen">
      <WebsiteKaart v={e.voorstel} orgId={orgId} />
      <KantoorKaart e={e} orgId={orgId} />
      <WeetIkNietKaart />
      <details class="card stack-sm">
        <summary>
          <strong>Vul het adres zelf in</strong>
        </summary>
        <form class="stack-sm" data-api={`/api/v1/organisaties/${orgId}/shodan/adressen`} data-next={`/o/${orgId}/shodan`}>
          <FormError />
          <label>
            Vaste IP-adressen of kleine reeksen (tot /28), één per regel
            <textarea name="adressen" rows={3} required placeholder="203.0.113.10"></textarea>
          </label>
          {e.voorstel.suggesties.length ? (
            <p class="small muted">Je domein wijst ook naar {e.voorstel.suggesties.join(', ')}. Neem dat alleen over als het een server is die jullie zelf beheren.</p>
          ) : null}
          <label class="vink">
            <input type="checkbox" name="bevestigd" required />
            Deze adressen zijn van ons of worden door ons beheerd.
          </label>
          <button class="btn secondary" type="submit">
            Toevoegen
          </button>
        </form>
      </details>
    </div>
  );
}

export function ShodanPage(props: Ctx & { o: ShodanOverzicht; suggesties: string[]; eenvoudig?: Eenvoudig | null }) {
  const { o, org } = props;
  const laatste = o.adressen.map((a) => a.laatstOpgehaaldAt).filter((d): d is Date => Boolean(d)).sort((x, y) => y.getTime() - x.getTime())[0];
  const heeftGegevens = o.adressen.some((a) => a.waarneming);
  return (
    <Layout title="Van buiten gezien" user={props.user} org={org} active="shodan" bron={<ShodanBron />}>
      <div class="intro">
        <span class="eyebrow">Van buiten gezien</span>
        <h1>Wat ziet internet op jouw adressen?</h1>
        <p class="lead">Openbare internetscanners kijken voortdurend naar alle adressen op internet. Wij laten zien wat zij op jouw vaste adressen zagen.</p>
      </div>

      <section class="card stack-sm" aria-label="Samenvatting">
        <Stand o={o} orgId={org.id} />
        <p class="small muted">{laatste ? `Laatst bijgewerkt ${NL.format(laatste)}` : 'We sturen zelf niets naar je adressen.'}</p>
        {heeftGegevens ? (
          <p class="small">
            <a href={`/o/${org.id}/shodan/rapport.pdf`}>Download als pdf</a>
          </p>
        ) : null}
      </section>

      {o.adressen.length ? (
        <section id="adressen" class="stack">
          <h2>Je adressen</h2>
          {o.adressen.map((a) => (
            <AdresKaart a={a} orgId={org.id} magBeheren={o.magBeheren} domeinVoorbeeld={o.domeinVoorbeeld} />
          ))}
        </section>
      ) : null}

      {o.magBeheren && props.eenvoudig && o.heeftSterkDomein && !o.tijdelijkVol && o.ruimte !== 0 ? (
        <EenvoudigToevoegen e={props.eenvoudig} orgId={org.id} />
      ) : o.magBeheren ? (
        <section class="card stack-sm" id="toevoegen">
          <h2>Adres toevoegen</h2>
          {!o.heeftSterkDomein ? (
            <p class="small">
              Bevestig eerst je domein via DNS of een beheermailbox (admin@, postmaster@) onder <a href={`/o/${org.id}/assets?onderdeel=domeinen`}>Domeinen</a>. Zo weten we dat de
              adressen bij jullie horen.
            </p>
          ) : o.tijdelijkVol ? (
            <p class="small">We nemen op dit moment geen nieuwe adressen aan. We breiden de capaciteit uit; probeer het over een paar dagen opnieuw.</p>
          ) : o.ruimte === 0 ? (
            <p class="small">Je volgt het maximale aantal adressen. Verwijder eerst een adres dat je niet meer gebruikt.</p>
          ) : (
            <form class="stack-sm" data-api={`/api/v1/organisaties/${org.id}/shodan/adressen`} data-next={`/o/${org.id}/shodan`}>
              <FormError />
              <label>
                Vaste IP-adressen of kleine reeksen (tot /28), één per regel
                <textarea name="adressen" rows={3} required placeholder="203.0.113.10">
                  {props.suggesties.join('\n')}
                </textarea>
              </label>
              {props.suggesties.length ? <p class="small muted">Ingevuld: de adressen waar je domein nu naar wijst. Haal weg wat niet van jullie is.</p> : null}
              <label class="vink">
                <input type="checkbox" name="bevestigd" required />
                Deze adressen zijn van ons of worden door ons beheerd.
              </label>
              <button class="btn" type="submit">
                Toevoegen
              </button>
            </form>
          )}
        </section>
      ) : null}

      <section class="card stack-sm">
        <h2>Hoe dit werkt</h2>
        <p class="small">
          We sturen zelf niets naar je adressen. We gebruiken openbare waarnemingen van internetscanners, alleen voor adressen die bij jouw bevestigde domein horen,
          en bewaren die zodat je ziet wat er verandert. {NIET_GEZIEN_IS_NIET_IN_ORDE}
        </p>
      </section>
    </Layout>
  );
}
