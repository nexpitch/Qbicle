import type pg from 'pg';
import {
  bewaarShodanApiStand,
  bewaarShodanHistorie,
  meldShodanCredits,
  shodanCredits,
  bewaarShodanWaarneming,
  herControleerShodanBewijs,
  meldShodanLimiet,
  one,
  shodanFoutBijAdres,
  shodanTeVerversen,
  type IpBron,
  type Mailer,
} from '@qbicle/platform';
import { creditVrij, internetDbAan, shodanAan, ShodanFout, shodanHistorieAan, verschil, verschilZin, vingerafdruk, type HostHistorie, type ShodanBron, type Waarneming } from '@qbicle/shodan';

/**
 * Eén verversronde voor de Shodan-koppeling:
 *   1. vlag uit? Dan niets.
 *   2. één runner tegelijk (advisory lock), zodat we samen nooit boven 1 verzoek per seconde komen;
 *   3. stand van het abonnement ophalen (hooguit elke 6 uur) en waarschuwen bij het naderen van de limiet;
 *   4. per adres dat aan de beurt is: bewijs opnieuw controleren, bij Shodan ophalen, opslaan;
 *   5. met QBICLE_SHODAN_HISTORIE=aan: eenmalig de historie van een nieuw gevolgd adres, zolang de
 *      querycredits onder de rode drempel zitten.
 * Hetzelfde IP bij twee klanten halen we in één ronde maar één keer op.
 */
export interface ShodanRondeOpties {
  pool: pg.Pool;
  mailer: Mailer;
  shodan: ShodanBron;
  ipbron: IpBron;
  nu?: () => Date;
  /** Hooguit zoveel adressen per ronde (bij 1/s: 500 is ruim 9 minuten). */
  max?: number;
  log?: (m: string) => void;
  env?: NodeJS.ProcessEnv;
  /** Nieuwe open poorten melden (mail en meldkanalen). Zonder: alleen het signaal op de bewakingspagina. */
  meld?: (organizationId: string, melden: { id: string; ernst: 'crit' | 'warn'; titel: string }[]) => Promise<void>;
}

export interface ShodanRondeUitslag {
  status: 'uit' | 'bezet' | 'klaar' | 'gestopt';
  opgehaald: number;
  veranderd: number;
  overgeslagen: number;
  fouten: number;
  historie: number;
  /** Nieuwe open poorten die een signaal werden. */
  gemeld: number;
  melding?: string;
}

const SLOT = 'qbicle.shodan.ronde';
const API_INFO_ELKE_MS = 6 * 3600_000;
const OPNIEUW_NA_FOUT_MS = 6 * 3600_000;

export async function shodanRonde(o: ShodanRondeOpties): Promise<ShodanRondeUitslag> {
  const env = o.env ?? process.env;
  const nu = o.nu ?? (() => new Date());
  const log = o.log ?? (() => undefined);
  const uit: ShodanRondeUitslag = { status: 'klaar', opgehaald: 0, veranderd: 0, overgeslagen: 0, fouten: 0, historie: 0, gemeld: 0 };
  if (!shodanAan(env)) return { ...uit, status: 'uit' };

  const client = await o.pool.connect();
  try {
    const slot = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [SLOT]);
    if (!slot.rows[0]?.ok) return { ...uit, status: 'bezet' };
    try {
      // Stand van het abonnement.
      const stand = await one<{ opgehaald_at: Date }>(o.pool, `SELECT opgehaald_at FROM shodan_api_stand WHERE id = 1`);
      if (!stand || nu().getTime() - stand.opgehaald_at.getTime() > API_INFO_ELKE_MS) {
        try {
          await bewaarShodanApiStand(o.pool, { ...(await o.shodan.apiInfo()) });
        } catch (err) {
          if (err instanceof ShodanFout && err.stopRonde) return { ...uit, status: 'gestopt', melding: err.message };
          log(`api-info mislukt: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      const gemeld = await meldShodanLimiet({ pool: o.pool, mailer: o.mailer }, env);
      if (gemeld) log(`limietwaarschuwing verstuurd (${gemeld})`);
      const creditsGemeld = await meldShodanCredits({ pool: o.pool, mailer: o.mailer }, env);
      if (creditsGemeld) log(`creditwaarschuwing verstuurd (${creditsGemeld})`);
      const historieCache = new Map<string, HostHistorie | null>();
      let historieMag = shodanHistorieAan(env) && Boolean(o.shodan.hostHistorie);

      const lijst = await shodanTeVerversen(o.pool, nu(), o.max ?? 500);
      const cache = new Map<string, Waarneming>();
      for (const a of lijst) {
        if (!(await herControleerShodanBewijs(o.pool, o.ipbron, a))) {
          uit.overgeslagen++;
          log(`${a.adres}: bewijs klopt niet meer, overgeslagen`);
          continue;
        }
        let w = cache.get(a.adres);
        if (!w) {
          try {
            w = await o.shodan.host(a.adres);
            if (w.geenGegevens && internetDbAan(env)) {
              const idb = await o.shodan.internetDb(a.adres);
              if (!idb.geenGegevens) w = idb;
            }
          } catch (err) {
            uit.fouten++;
            const melding = err instanceof Error ? err.message : 'Onbekende fout';
            await shodanFoutBijAdres(o.pool, a.id, melding, new Date(nu().getTime() + OPNIEUW_NA_FOUT_MS));
            if (err instanceof ShodanFout && err.stopRonde) return { ...uit, status: 'gestopt', melding };
            continue;
          }
          cache.set(a.adres, w);
        }
        const r = await bewaarShodanWaarneming(o.pool, a, w, nu(), { vingerafdruk, verschil, verschilZin });
        uit.opgehaald++;
        if (r.veranderd) uit.veranderd++;
        if (r.zin) log(`${a.adres}: ${r.zin}`);
        if (r.melden.length) {
          uit.gemeld += r.melden.length;
          await o.meld?.(a.organizationId, r.melden).catch((err) => log(`melden mislukt: ${err instanceof Error ? err.message : String(err)}`));
        }

        // Historie: één keer per adres. Daarna houden we de historie zelf bij.
        if (historieMag && !a.historieOpgehaaldAt && !w.geenGegevens) {
          if (!creditVrij(await shodanCredits(o.pool, env))) {
            historieMag = false;
            log('historie overgeslagen: querycredits boven de rode drempel');
          } else {
            try {
              const h = historieCache.has(a.adres) ? historieCache.get(a.adres)! : await o.shodan.hostHistorie!(a.adres);
              historieCache.set(a.adres, h);
              await bewaarShodanHistorie(o.pool, a.id, h, nu());
              uit.historie++;
            } catch (err) {
              log(`historie ${a.adres} mislukt: ${err instanceof Error ? err.message : String(err)}`);
              if (err instanceof ShodanFout && err.stopRonde) return { ...uit, status: 'gestopt', melding: err.message };
            }
          }
        }
      }
      return uit;
    } finally {
      await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, [SLOT]);
    }
  } finally {
    client.release();
  }
}
