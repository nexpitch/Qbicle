/** @jsxImportSource hono/jsx */
import { shodanGebruik, type ShodanGebruik } from '@qbicle/platform';
import { drempels, shodanAan, shodanDnsAan, shodanHistorieAan, type LimietNiveau } from '@qbicle/shodan';
import { Meter } from '../charts.tsx';
import { getal } from '../core/ops.ts';
import { datumTijd, Kpi, Status } from '../layout.tsx';
import type { CockpitModule } from '../module.ts';

/**
 * Shodan-limiet in de cockpit (Erik, 1-12-2026): gebruikte IP-adressen tegen de limiet van het
 * abonnement en verzoeken per maand. Geel vanaf 70%, rood vanaf 90% (instelbaar met
 * QBICLE_SHODAN_DREMPEL_GEEL / _ROOD), zodat we op tijd naar Small Business gaan. De worker
 * stuurt bij geel/rood/vol ook een mail naar QBICLE_SHODAN_MELDING_AAN.
 */
const TOON: Record<LimietNiveau, 'ok' | 'warn' | 'crit'> = { ok: 'ok', geel: 'warn', rood: 'crit', vol: 'crit' };
const LABEL: Record<LimietNiveau, string> = { ok: 'Ruim binnen de limiet', geel: 'Geel: plan opschalen', rood: 'Rood: nu opschalen', vol: 'Vol' };
const LABEL_CREDITS: Record<LimietNiveau, string> = { ok: 'Ruim voldoende', geel: 'Geel: let op', rood: 'Rood: geen nieuwe aanvragen', vol: 'Op deze maand' };

/** Banner voor bovenaan het overzicht en de gebruikspagina; niets als alles ruim binnen de limiet is. */
export function ShodanAlert(props: { g: ShodanGebruik }) {
  const { limiet, credits } = props.g;
  return (
    <>
      {limiet.niveau !== 'ok' ? (
        <p class={`banner b-${TOON[limiet.niveau]}`} role="status">
          <Status kind={TOON[limiet.niveau]}>Shodan-limiet {limiet.procent}%</Status>
          <span>{limiet.zin}</span>
          <a href="/shodan">Bekijk</a>
        </p>
      ) : null}
      {credits.niveau !== 'ok' ? (
        <p class={`banner b-${TOON[credits.niveau]}`} role="status">
          <Status kind={TOON[credits.niveau]}>Shodan-querycredits {credits.procent}%</Status>
          <span>{credits.zin}</span>
          <a href="/shodan">Bekijk</a>
        </p>
      ) : null}
    </>
  );
}

/** Querycredits deze maand: alleen subdomeinen (1 per domein per week). Historie kost niets (meting 1-12-2026). */
export function ShodanCreditKaart(props: { g: ShodanGebruik }) {
  const { g } = props;
  const d = drempels();
  return (
    <section class="card" aria-labelledby="shodan-credits-kop">
      <div class="card-head">
        <h2 id="shodan-credits-kop">Querycredits deze maand</h2>
        <Status kind={TOON[g.credits.niveau]}>{LABEL_CREDITS[g.credits.niveau]}</Status>
      </div>
      <p class="kpi-value">
        {getal(g.credits.inGebruik)} <span class="small muted">van {getal(g.credits.limiet)}</span>
      </p>
      <Meter pct={g.credits.procent} tone={TOON[g.credits.niveau]} label={`${g.credits.procent}% van de querycredits gebruikt`} />
      <p class="small">{g.credits.zin}</p>
      <p class="small muted">
        Subdomeinen: {getal(g.dnsMaand)} opvragingen deze maand ({getal(g.domeinenMetDns)} domeinen bewaard, hooguit één credit per domein per week){shodanDnsAan() ? '' : ', staat uit'}. Historie
        (kost geen credits): {getal(g.historieMaand)} adressen deze maand{shodanHistorieAan() ? '' : ', staat uit'}. Geel vanaf {Math.round(d.geel * 100)}%; vanaf {Math.round(d.rood * 100)}% vragen we geen nieuwe
        credits meer aan. Nieuwe credits op de eerste van de maand.
      </p>
    </section>
  );
}

export function ShodanLimietKaart(props: { g: ShodanGebruik }) {
  const { g } = props;
  const d = drempels();
  const api = g.api?.gegevens as { plan?: string | null; queryCredits?: number | null; limietQueryCredits?: number | null } | undefined;
  return (
    <section class="card" aria-labelledby="shodan-kop">
      <div class="card-head">
        <h2 id="shodan-kop">Shodan-limiet</h2>
        <Status kind={TOON[g.limiet.niveau]}>{LABEL[g.limiet.niveau]}</Status>
      </div>
      <p class="kpi-value">
        {getal(g.limiet.inGebruik)} <span class="small muted">van {getal(g.limiet.limiet)} IP-adressen</span>
      </p>
      <Meter pct={g.limiet.procent} tone={TOON[g.limiet.niveau]} label={`${g.limiet.procent}% van de IP-limiet in gebruik`} />
      <p class="small">{g.limiet.zin}</p>
      <p class="small muted">
        Geel vanaf {Math.round(d.geel * 100)}%, rood vanaf {Math.round(d.rood * 100)}%. Totaal over alle klanten samen. {getal(g.verzoekenMaand)} verzoeken deze maand
        {g.foutenMaand ? `, ${getal(g.foutenMaand)} mislukt` : ''}
        {api?.plan ? ` · abonnement ${api.plan}` : ''}
        {api?.queryCredits != null && api.limietQueryCredits ? ` · ${getal(api.queryCredits)} van ${getal(api.limietQueryCredits)} querycredits over` : ''}.
      </p>
    </section>
  );
}

export const shodan: CockpitModule = {
  key: 'shodan',
  nav: [{ key: 'shodan', label: 'Shodan', href: '/shodan', icon: 'gebruik', group: 'techniek', order: 15 }],
  register({ pages }, ctx) {
    pages.get('/shodan', async (c) => {
      const g = await shodanGebruik(ctx.cockpit.p.pool);
      return ctx.page(c, {
        title: 'Shodan',
        active: 'shodan',
        eyebrow: 'Techniek en support',
        children: (
          <>
            <ShodanAlert g={g} />
            <section class="kpis" aria-label="Shodan">
              <Kpi label="IP-adressen gevolgd" value={getal(g.limiet.inGebruik)} sub={`van ${getal(g.limiet.limiet)} (${g.limiet.procent}%)`} tone={TOON[g.limiet.niveau]} />
              <Kpi label="Opgehaald" value={getal(g.actief)} sub={`bij ${getal(g.organisaties)} klanten`} />
              <Kpi label="Verzoeken vandaag" value={getal(g.verzoekenVandaag)} sub="hooguit 1 per seconde" />
              <Kpi label="Verzoeken deze maand" value={getal(g.verzoekenMaand)} sub={g.foutenMaand ? `${getal(g.foutenMaand)} mislukt` : 'geen fouten'} tone={g.foutenMaand ? 'warn' : 'ok'} />
              <Kpi label="Querycredits" value={getal(g.credits.inGebruik)} sub={`van ${getal(g.credits.limiet)} (${g.credits.procent}%)`} tone={TOON[g.credits.niveau]} />
            </section>
            <div class="cols">
              <ShodanLimietKaart g={g} />
              <ShodanCreditKaart g={g} />
              <section class="card">
                <div class="card-head">
                  <h2>Stand</h2>
                  <Status kind={shodanAan() ? 'ok' : 'unk'}>{shodanAan() ? 'Koppeling aan' : 'Koppeling uit'}</Status>
                </div>
                <p class="small">Laatste ronde: {g.laatsteRonde ? datumTijd(g.laatsteRonde) : 'nog niet gedraaid'}.</p>
                <p class="small">Abonnement opgevraagd: {g.api ? datumTijd(g.api.opgehaaldAt) : 'nog niet'}.</p>
                <h3>Waarschuwingen</h3>
                {g.meldingen.length ? (
                  <ul class="feed">
                    {g.meldingen.map((m) => (
                      <li>
                        <b>{m.dag}</b>{' '}
                        <span>
                          {m.soort === 'credits' ? 'querycredits' : 'IP-adressen'} {m.niveau}: {getal(m.inGebruik)} van {getal(m.limiet)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p class="small muted">Nog geen waarschuwingen verstuurd.</p>
                )}
              </section>
            </div>
          </>
        ),
      });
    });
  },
};
