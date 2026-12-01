/** @jsxImportSource hono/jsx */
import type { ShodanAdres, ShodanOverzicht } from '@qbicle/platform';
import type { Soort, Urgentie } from '@qbicle/poortscan';
import { NIET_GEZIEN_IS_NIET_IN_ORDE, SHODAN_BRON, shodanHostUrl, type GezienDienst, type ShodanMethode } from '@qbicle/shodan';
import { FormError, Layout, Status, type NavOrg, type PageUser } from '../layout.tsx';
import { Copy } from './dashboard.tsx';

type Ctx = { user: PageUser; org: NavOrg };

const NL = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

const SOORT: Record<Soort, string> = {
  eigen: 'Eigen bereik',
  cloud: 'Cloud',
  hosting: 'Hosting',
  cdn: 'CDN of beveiligingsdienst',
  provider: 'Internetaansluiting',
  onbekend: 'Onbekend',
};
const METHODE: Record<ShodanMethode, string> = {
  dns: 'een naam onder je domein wijst naar dit adres',
  ptr: 'reverse DNS onder je domein',
  'ripe-domein': 'RIPE-contact op je domein',
  webbestand: 'bestand op de webserver',
};
const URG: Record<Urgentie, { kind: 'crit' | 'warn' | 'info'; tekst: string }> = {
  crit: { kind: 'crit', tekst: 'Nu dichtzetten' },
  warn: { kind: 'warn', tekst: 'Nalopen' },
  info: { kind: 'info', tekst: 'Ter info' },
};
const KNOP = {
  toevoegen: { label: 'Adres toevoegen', href: '#toevoegen' },
  bewijs: { label: 'Bewijs afronden', href: '#adressen' },
  bekijk: { label: 'Bekijk wat Shodan zag', href: '#adressen' },
} as const;

/** De vaste bronvermelding. Staat onder elk blok met Shodan-gegevens (voorwaarde van Shodan). */
export function ShodanBron(props: { ip?: string; extra?: string }) {
  return (
    <p class="bron-shodan small muted">
      Bron:{' '}
      <a href={props.ip ? shodanHostUrl(props.ip) : SHODAN_BRON.url} rel="noopener noreferrer" target="_blank">
        Shodan
      </a>
      {props.extra ? ` · ${props.extra}` : ''}
    </p>
  );
}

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

function Dienst(props: { d: GezienDienst; adres: string }) {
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
      {d.cves.length ? (
        <p class="small">
          Shodan vermoedt op basis van de versie {d.cves.length === 1 ? 'een bekend lek' : `${d.cves.length} bekende lekken`}. Dat hebben wij niet bevestigd; laat het nakijken.
        </p>
      ) : null}
      <details class="small">
        <summary>Technisch</summary>
        <p class="mono-wrap small">
          {d.transport}/{d.poort}
          {d.product ? ` · ${d.product}` : ''}
          {d.versie ? ` ${d.versie}` : ''}
          {d.gezienOp ? ` · door Shodan gezien op ${NL.format(new Date(d.gezienOp))}` : ''}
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
              Shodan zag op dit adres geen open diensten. {NIET_GEZIEN_IS_NIET_IN_ORDE}
            </p>
          ) : (
            <ul class="poortlijst">
              {w.diensten.map((d) => (
                <Dienst d={d} adres={a.adres} />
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
          <ShodanBron
            ip={a.adres}
            extra={`opgehaald ${a.laatstOpgehaaldAt ? NL.format(a.laatstOpgehaaldAt) : 'onbekend'}${w.bron === 'internetdb' ? ' (InternetDB)' : ''}`}
          />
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

export function ShodanPage(props: Ctx & { o: ShodanOverzicht; suggesties: string[] }) {
  const { o, org } = props;
  const laatste = o.adressen.map((a) => a.laatstOpgehaaldAt).filter((d): d is Date => Boolean(d)).sort((x, y) => y.getTime() - x.getTime())[0];
  const heeftGegevens = o.adressen.some((a) => a.waarneming);
  return (
    <Layout title="Van buiten gezien" user={props.user} org={org} active="shodan">
      <div class="intro">
        <span class="eyebrow">Van buiten gezien</span>
        <h1>Wat ziet internet op jouw adressen?</h1>
        <p class="lead">Openbare internetscanners kijken voortdurend naar alle adressen op internet. Wij laten zien wat zij op jouw vaste adressen zagen.</p>
      </div>

      <section class="card stack-sm" aria-label="Samenvatting">
        <Stand o={o} orgId={org.id} />
        <ShodanBron extra={laatste ? `laatst bijgewerkt ${NL.format(laatste)}` : 'passieve waarneming, we sturen zelf niets naar je adressen'} />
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

      {o.magBeheren ? (
        <section class="card stack-sm" id="toevoegen">
          <h2>Adres toevoegen</h2>
          {!o.heeftSterkDomein ? (
            <p class="small">
              Bevestig eerst je domein via DNS of een beheermailbox (admin@, postmaster@) onder <a href={`/o/${org.id}/domeinen`}>Domeinen</a>. Zo weten we dat de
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
          We sturen zelf niets naar je adressen. We vragen bij Shodan op wat hun scanners de afgelopen tijd zagen, alleen voor adressen die bij jouw bevestigde domein horen,
          en bewaren dat zodat je ziet wat er verandert. {NIET_GEZIEN_IS_NIET_IN_ORDE}
        </p>
        <ShodanBron />
      </section>
    </Layout>
  );
}
