import { mailDienstVoor, mailHostsVan, nagemaaktUitleg, type Dashboard, type NagemaaktBeoordeling, type NagemaaktOverzicht } from '@qbicle/platform';
import type { NagemaaktDomein } from '@qbicle/scanner';
import { beoordeelMailbescherming, samenvattingMailbescherming, type MailbeschermingRegel } from '@qbicle/koppelingen';
import { datum, datumTijd, FormError, Waarom } from '../layout.tsx';

/**
 * E-mailbescherming (30-11): drie vragen in gewone taal.
 * 1. Via welke maildienst loopt je mail?
 * 2. Staat de bescherming die je maildienst al heeft ook aan? (via de koppeling)
 * 3. Doet iemand zich voor als jou met een domein dat op het jouwe lijkt?
 * Niet gecontroleerd is niet in orde: dat staat er steeds expliciet bij.
 */

const STAND: Record<MailbeschermingRegel['stand'], { cls: string; tekst: string }> = {
  aan: { cls: 'st-ok', tekst: 'Staat aan' },
  uit: { cls: 'st-warn', tekst: 'Staat uit' },
  deels: { cls: 'st-warn', tekst: 'Deels aan' },
  niet_gecontroleerd: { cls: 'st-unk', tekst: 'Niet gecontroleerd' },
};

function Regel(props: { r: MailbeschermingRegel; verbergReden?: string }) {
  const { r } = props;
  const s = STAND[r.stand];
  const actie = r.stand === 'uit' || r.stand === 'deels';
  return (
    <li class={`mb-regel mb-${r.stand}`}>
      <div class="row between">
        <strong>{r.titel}</strong>
        <span class={`status ${s.cls}`}>
          <i />
          {r.gewicht === 'info' && actie ? 'Ter info' : s.tekst}
        </span>
      </div>
      <p class="small">{r.uitleg}</p>
      {r.bewijs.length ? (
        <ul class="mb-bewijs">
          {r.bewijs.map((b) => (
            <li>{b}</li>
          ))}
        </ul>
      ) : null}
      {actie ? <p class="small mb-actie"><strong>Wat te doen:</strong> {r.actie}</p> : null}
      {r.reden && r.reden !== props.verbergReden ? <p class="small muted">{r.reden}</p> : null}
    </li>
  );
}

function leeftijd(iso: string | null | undefined, nu: Date): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const dagen = Math.floor((nu.getTime() - t) / 86_400_000);
  const wanneer = datum(new Date(t));
  if (dagen < 60) return `geregistreerd op ${wanneer} (${dagen} dagen geleden, nieuw)`;
  const jaren = Math.floor(dagen / 365);
  return `geregistreerd op ${wanneer} (${jaren >= 1 ? `${jaren} jaar` : `${Math.floor(dagen / 30)} maanden`} geleden)`;
}

/** Wat een klant wél kan doen tegen het domein van een ander. Qbicle kan het niet weghalen. */
function WatKunJeDoen(props: { x: NagemaaktDomein }) {
  const r = props.x.rdap;
  return (
    <details class="mb-wat">
      <summary>Wat kun je doen? (we kunnen het domein van een ander niet weghalen)</summary>
      <ol class="small">
        <li>Waarschuw collega’s die facturen betalen en je vaste klanten: jullie mailen nooit vanaf <span class="mono">{props.x.domein}</span> en geven nooit per mail een ander rekeningnummer door.</li>
        <li>Zet in je maildienst de waarschuwing voor nagemaakte afzenders aan (Gmail: Spoofing en verificatie; Microsoft 365: Anti-phishing in Defender). Zie "Bescherming in je mailbox" hierboven.</li>
        <li>Zet DMARC op je eigen domein op p=reject, zodat niemand met jóuw domein kan mailen. Dat staat bij je acties als het nog niet zo is.</li>
        <li>
          Wordt het echt misbruikt (nepfacturen, phishing)? Meld het bij de registrar{r?.registrar ? ` (${r.registrar})` : ''}
          {r?.misbruikAdres ? <>: <a href={`mailto:${r.misbruikAdres}`}>{r.misbruikAdres}</a></> : ' (staat in de WHOIS-gegevens)'}, en bij de <a href="https://www.fraudehelpdesk.nl/melden/" rel="noopener" target="_blank">Fraudehelpdesk</a>. Gebruikt het domein Gmail, meld dan ook bij <a href="https://support.google.com/mail/contact/abuse" rel="noopener" target="_blank">Google</a>.
        </li>
        <li>Is het domein nog vrij in een andere variant die je belangrijk vindt? Registreer die zelf als verdediging; een .nl- of .com-domein kost meestal 10 tot 20 euro per jaar.</li>
        <li>Lijkt het op je merknaam en wordt het misbruikt? Een jurist kan op grond van merkrecht vragen het over te dragen. Neem zelf geen contact op met de eigenaar.</li>
      </ol>
    </details>
  );
}

/**
 * Keuze bij een nagemaakt domein (Erik, 30-11): van ons of niet van ons.
 * Gebruikt in het overzicht E-mailbescherming en bij de bevinding zelf.
 */
export function NagemaaktKeuze(props: { x: NagemaaktDomein; orgId: string; oordeel?: NagemaaktBeoordeling; nu?: Date; next: string }) {
  const { x, oordeel } = props;
  const nu = props.nu ?? new Date();
  const api = `/api/v1/organisaties/${props.orgId}/nagemaakt`;
  const r = x.rdap;
  const oud = leeftijd(r?.geregistreerdOp, nu);
  return (
    <div class="mb-keuze stack-sm">
      <p class="small muted">
        {r
          ? <>{r.houder ? <>Houder: <strong>{r.houder}</strong>. </> : 'Houder afgeschermd of een privépersoon (namen van personen tonen we niet). '}{oud ? `${oud[0]!.toUpperCase()}${oud.slice(1)}. ` : ''}{r.registrar ? `Registrar: ${r.registrar.replace(/\.$/, "")}.` : ''}</>
          : 'Registratiegegevens (houder, leeftijd) konden we niet opvragen.'}
      </p>
      {oordeel && !oordeel.verlopen ? (
        <div class="stack-sm">
          {oordeel.oordeel === 'van_ons' ? (
            <p class="small"><span class="status st-ok"><i />Van ons</span> Gemarkeerd op {datum(oordeel.beoordeeldOp)}. Het staat bij je <a href={`/o/${props.orgId}/assets?onderdeel=domeinen#domein-${x.domein}`}>domeinen</a>; bevestig het daar, dan controleren we het ook.</p>
          ) : (
            <p class="small"><span class="status st-unk"><i />Bekend, we blijven kijken</span> Niet van ons, gemarkeerd op {datum(oordeel.beoordeeldOp)}. Verandert er iets (nieuwe mailservers, een website), dan melden we het. We vragen het opnieuw op {datum(oordeel.herbeoordelenOp)}.</p>
          )}
          {oordeel.verandering ? <p class="small melding warn">Veranderd op {datum(oordeel.veranderdOp)}: {oordeel.verandering}</p> : null}
          <form data-api={`${api}/herzien`} data-next={props.next}>
            <input type="hidden" name="domein" value={x.domein} />
            <button class="linkbtn" type="submit">Keuze wijzigen</button>
          </form>
        </div>
      ) : (
        <div class="stack-sm">
          {oordeel?.verlopen ? <p class="small melding warn">Je koos op {datum(oordeel.beoordeeldOp)} "{oordeel.oordeel === 'van_ons' ? 'van ons' : 'niet van ons'}". Klopt dat nog?</p> : null}
          <div class="row">
            <form data-api={`${api}/beoordelen`} data-next={props.next}>
              <FormError />
              <input type="hidden" name="domein" value={x.domein} />
              <input type="hidden" name="oordeel" value="van_ons" />
              <button class="btn secondary" type="submit" data-bezig="Toevoegen…">Dit domein is van ons</button>
            </form>
            <form data-api={`${api}/beoordelen`} data-next={props.next}>
              <input type="hidden" name="domein" value={x.domein} />
              <input type="hidden" name="oordeel" value="niet_van_ons" />
              <button class="btn secondary" type="submit">Niet van ons, blijf kijken</button>
            </form>
          </div>
          <p class="small muted">"Van ons" zet het bij je domeinen; het telt pas mee na bevestiging via DNS of mail.</p>
        </div>
      )}
      {oordeel?.oordeel === 'van_ons' && !oordeel.verlopen ? (
        <details class="mb-wat">
          <summary>Mail je niet vanaf {x.domein}? Zet het dan dicht</summary>
          <p class="small">Een eigen domein dat niet mailt, maar wel mailservers heeft, kan misbruikt worden. Laat in de DNS van {x.domein} zetten:</p>
          <ul class="small mono-lijst">
            <li>TXT op {x.domein}: <code>v=spf1 -all</code></li>
            <li>TXT op _dmarc.{x.domein}: <code>v=DMARC1; p=reject</code></li>
            <li>MX: verwijder {x.mx.length ? x.mx.join(', ') : 'de mailservers'}, of zet één MX met prioriteit 0 en waarde <code>.</code> (null MX)</li>
          </ul>
        </details>
      ) : oordeel?.oordeel === 'niet_van_ons' || !oordeel ? (
        <WatKunJeDoen x={x} />
      ) : null}
    </div>
  );
}

export function MailbeschermingSectie(props: { d: Pick<Dashboard, 'assets' | 'mailMx'>; base: string; google?: { gekoppeld: boolean; regels?: MailbeschermingRegel[] }; nagemaakt: NagemaaktOverzicht[]; oordelen?: Map<string, NagemaaktBeoordeling>; orgId?: string }) {
  // Hoofdserver eerst: aspmx.l.google.com vóór alt1.aspmx.l.google.com.
  const hosts = [...new Set(mailHostsVan(props.d.assets))].sort((x, y) => x.split('.').length - y.split('.').length || x.localeCompare(y));
  const dienst = mailDienstVoor(hosts);
  const google = dienst?.id === 'google-workspace';
  // Zonder koppeling: dezelfde regels, allemaal "niet gecontroleerd", zodat de klant ziet wat we zouden bekijken.
  const NIET_GEKOPPELD = 'Nog niet gekoppeld.';
  const regels = google
    ? props.google?.gekoppeld && props.google.regels
      ? props.google.regels
      : beoordeelMailbescherming(null, null, NIET_GEKOPPELD)
    : null;
  const sam = regels ? samenvattingMailbescherming(regels) : null;
  const metMail = props.nagemaakt.flatMap((n) => n.nagemaakt.filter((x) => x.kanMailen).map((x) => ({ ...x, bron: n })));
  const zonderMail = props.nagemaakt.flatMap((n) => n.nagemaakt.filter((x) => !x.kanMailen));

  return (
    <section class="card mailbescherming" aria-labelledby="mb-kop">
      <h2 id="mb-kop">E-mailbescherming</h2>
      <p class="small">
        Qbicle leest geen mail. We kijken of de bescherming van je maildienst aan staat, en of iemand zich voordoet als jou.{' '}
        <Waarom artikel="e-mailbescherming">Waarom is dit belangrijk?</Waarom>
      </p>

      <div class="mb-blok">
        <h3>1. Je maildienst</h3>
        {dienst ? (
          <p>
            Je mail loopt via <strong>{dienst.naam}</strong>. Mailservers: <span class="mono">{hosts.slice(0, 3).join(', ')}{hosts.length > 3 ? ` en nog ${hosts.length - 3}` : ''}</span>.
          </p>
        ) : props.d.mailMx === 'geen' ? (
          <p>Je domein heeft geen mailservers (MX). Het ontvangt dus geen mail.</p>
        ) : (
          <p>
            <span class="status st-unk"><i />Niet gecontroleerd</span> We weten nog niet via welke dienst je mail loopt. Dat zien we na de volgende scan.
          </p>
        )}
      </div>

      <div class="mb-blok">
        <h3>2. Bescherming in je mailbox</h3>
        {google && regels && sam ? (
          <>
            <p>
              {props.google?.gekoppeld
                ? `${sam.aan} van de ${sam.totaal} beschermingen staan aan, ${sam.uit} niet${sam.nietGecontroleerd ? `, en ${sam.nietGecontroleerd} konden we niet controleren` : ''}.`
                : 'Nog niet gecontroleerd. Koppel Google Workspace (alleen-lezen, nooit je mail), dan zie je per bescherming of hij aan staat.'}
            </p>
            {!props.google?.gekoppeld ? (
              <a class="btn mb-knop" href={`${props.base}/koppelingen/google-workspace`}>
                Koppel Google Workspace
              </a>
            ) : null}
            <ul class="mb-regels">
              {regels.map((r) => (
                <Regel r={r} verbergReden={NIET_GEKOPPELD} />
              ))}
            </ul>
          </>
        ) : dienst?.id === 'microsoft365' ? (
          <p>
            <span class="status st-unk"><i />Niet gecontroleerd</span> De controle van Microsoft 365 (Defender-beleid) volgt na die van Google. Koppel alvast Microsoft 365 voor tweestapsverificatie en beheerders.
          </p>
        ) : dienst ? (
          <p>
            <span class="status st-unk"><i />Niet gecontroleerd</span> De instellingen van deze maildienst kunnen we niet uitlezen. Vraag je mailprovider of spam-, virus- en phishingfilters aan staan.
          </p>
        ) : (
          <p class="muted">Eerst moeten we weten via welke dienst je mail loopt.</p>
        )}
      </div>

      <div class="mb-blok">
        <h3>3. Domeinen die op het jouwe lijken</h3>
        {!props.nagemaakt.length ? (
          <p>
            <span class="status st-unk"><i />Niet gecontroleerd</span> Nog niet bekeken. Dat gebeurt bij de volgende scan.
          </p>
        ) : (
          <>
            <p>
              We keken naar {props.nagemaakt.reduce((n, x) => n + x.gecontroleerd, 0)} varianten van {props.nagemaakt.map((n) => n.domein).join(', ')}, zoals een ander einde (.nl of .com), een letter erbij of een letter die erop lijkt. Laatst bekeken {datumTijd(props.nagemaakt[0]!.gecontroleerdOp)}.
            </p>
            {metMail.length ? (
              <ul class="mb-regels">
                {metMail.map((x) => {
                  const o = props.oordelen?.get(x.domein);
                  const bekend = o && !o.verlopen && !o.verandering;
                  return (
                    <li class={`mb-regel ${bekend ? 'mb-aan' : 'mb-uit'}`}>
                      <div class="row between">
                        <strong class="mono">{x.domein}</strong>
                        {x.eigen ? (
                          <span class="status st-ok"><i />Eigen domein</span>
                        ) : bekend ? (
                          <span class="status st-unk"><i />{o!.oordeel === 'van_ons' ? 'Van ons' : 'Bekend'}</span>
                        ) : (
                          <span class={`status st-${nagemaaktUitleg(x).soort}`}><i />{nagemaaktUitleg(x).label}</span>
                        )}
                      </div>
                      <p class="small">{nagemaaktUitleg(x).zinnen.join(' ')}</p>
                      {x.eigen ? (
                        <p class="small">
                          Dit domein staat bij je <a href={`${props.base}/assets?onderdeel=domeinen#domein-${x.domein}`}>domeinen</a>
                          {x.eigen === 'bevestigd' ? ' en is bevestigd. We controleren het als eigen domein.' : ', maar is nog niet bevestigd. Bevestig het daar via DNS of mail, dan controleren we het als eigen domein.'}
                        </p>
                      ) : null}
                      {props.orgId && (!x.eigen || o) ? <NagemaaktKeuze x={x} orgId={props.orgId} oordeel={o} next={`${props.base}/assets?soort=mail`} /> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>
                <span class="status st-ok"><i />Geen gevonden</span> Geen van deze varianten is makkelijk te misbruiken voor mail.
              </p>
            )}
            {zonderMail.length ? <p class="small muted">Nog {zonderMail.length} in gebruik, maar niet makkelijk te misbruiken voor mail (alleen een website, of strenge SPF of DMARC): {zonderMail.slice(0, 5).map((x) => x.domein).join(', ')}{zonderMail.length > 5 ? ', …' : ''}.</p> : null}
          </>
        )}
      </div>
    </section>
  );
}
