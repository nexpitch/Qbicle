import { mailDienstVoor, type Dashboard, type NagemaaktOverzicht } from '@qbicle/platform';
import { beoordeelMailbescherming, samenvattingMailbescherming, type MailbeschermingRegel } from '@qbicle/koppelingen';
import { datumTijd } from '../layout.tsx';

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

export function MailbeschermingSectie(props: { d: Pick<Dashboard, 'assets' | 'mailMx'>; base: string; google?: { gekoppeld: boolean; regels?: MailbeschermingRegel[] }; nagemaakt: NagemaaktOverzicht[] }) {
  // Hoofdserver eerst: aspmx.l.google.com vóór alt1.aspmx.l.google.com.
  const hosts = props.d.assets.filter((a) => a.type === 'mailserver').map((a) => a.label).sort((x, y) => x.split('.').length - y.split('.').length || x.localeCompare(y));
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
      <p class="small">Qbicle leest geen mail. We kijken of de bescherming van je maildienst aan staat, en of iemand zich voordoet als jou.</p>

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
                {metMail.map((x) => (
                  <li class="mb-regel mb-uit">
                    <div class="row between">
                      <strong class="mono">{x.domein}</strong>
                      <span class="status st-warn"><i />Kan mailen</span>
                    </div>
                    <p class="small">
                      {x.mx.length ? `Heeft mailservers (${x.mx.slice(0, 2).join(', ')}).` : 'Heeft een SPF-regel om mee te versturen.'} {x.adres ? 'Er draait ook een website of server.' : ''} Dit kan ook een eerlijk ander bedrijf zijn, of van jullie zelf.
                    </p>
                    <p class="small mb-actie">
                      <a href={`${props.base}/assets/${x.bron.assetId}`}>Bekijk en markeer als "van ons" of geaccepteerd</a>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                <span class="status st-ok"><i />Geen gevonden</span> Geen van deze varianten kan mailen.
              </p>
            )}
            {zonderMail.length ? <p class="small muted">Nog {zonderMail.length} met alleen een website of zonder mail: {zonderMail.slice(0, 5).map((x) => x.domein).join(', ')}{zonderMail.length > 5 ? ', …' : ''}. Daarmee kan niet gemaild worden.</p> : null}
          </>
        )}
      </div>
    </section>
  );
}
