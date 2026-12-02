import type pg from 'pg';
import type { Kennisbank } from './kennisbank.ts';
import { schoonVraag, vraagSleutel } from './schonen.ts';

/**
 * Leercyclus van de helpagent: wat hij niet wist, wordt een les voor de kennisbank.
 *
 * Elke vraag zonder goed antwoord (weet ik niet, duim omlaag, zoeken zonder artikel,
 * doorgestuurd naar support) komt geschoond in help_leervraag, zonder organisatie of
 * gebruiker. Wekelijks maakt leerOverzicht daar een lijst van, gegroepeerd per vraag en
 * met het dichtstbijzijnde artikel. De conceptagent (scripts/helpagent-concepten.ts)
 * schrijft daar conceptartikelen bij; een mens keurt ze in de PR (zie docs/helpagent.md).
 */

export type LeerBron = 'weet_niet' | 'duim_omlaag' | 'zoeken' | 'support';

/** Maandag van de week (Europe/Amsterdam), als yyyy-mm-dd. */
export function weekVan(d: Date): string {
  const dag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const x = new Date(`${dag}T12:00:00Z`);
  const wd = (x.getUTCDay() + 6) % 7; // maandag = 0
  x.setUTCDate(x.getUTCDate() - wd);
  return x.toISOString().slice(0, 10);
}

/** Legt een leervraag vast. Doet niets als de vraag niet bewaard mag worden (geheim, leeg). */
export async function registreerLeervraag(
  db: Pick<pg.Pool, 'query'>,
  input: { bron: LeerBron; vraag: string; reden?: string | null; nu?: Date },
): Promise<boolean> {
  const tekst = schoonVraag(input.vraag);
  if (!tekst) return false;
  const sleutel = vraagSleutel(tekst);
  if (sleutel.length < 3) return false;
  await db.query(
    `INSERT INTO help_leervraag (week, bron, sleutel, tekst, reden)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (week, bron, sleutel) DO UPDATE SET aantal = help_leervraag.aantal + 1, laatste_keer = now(),
       reden = coalesce(EXCLUDED.reden, help_leervraag.reden)`,
    [weekVan(input.nu ?? new Date()), input.bron, sleutel, tekst, input.reden ? input.reden.slice(0, 40) : null],
  );
  return true;
}

export interface LeerOnderwerp {
  /** Een voorbeeld van de vraag (geschoond). */
  vraag: string;
  sleutel: string;
  aantal: number;
  bronnen: Partial<Record<LeerBron, number>>;
  redenen: string[];
  /** Dichtstbijzijnde artikel in de kennisbank, of null als er geen past. */
  artikel: { id: string; titel: string } | null;
  /** true als het artikel echt over de vraag gaat: dan schiet het artikel tekort, niet de kennisbank. */
  artikelZeker: boolean;
}

export interface LeerOverzicht {
  vanaf: string;
  totaal: number;
  onderwerpen: LeerOnderwerp[];
}

/** Leervragen van de afgelopen weken, meest gevraagd eerst. */
export async function leerOverzicht(db: Pick<pg.Pool, 'query'>, kennisbank: Kennisbank, opts: { weken?: number; max?: number; nu?: Date } = {}): Promise<LeerOverzicht> {
  const weken = Math.max(1, Math.min(26, opts.weken ?? 1));
  const nu = opts.nu ?? new Date();
  const vanaf = weekVan(new Date(nu.getTime() - (weken - 1) * 7 * 86_400_000));
  const { rows } = await db.query<{ sleutel: string; tekst: string; bron: LeerBron; reden: string | null; aantal: number }>(
    `SELECT sleutel, tekst, bron, reden, aantal FROM help_leervraag WHERE week >= $1 ORDER BY laatste_keer DESC`,
    [vanaf],
  );
  const per = new Map<string, LeerOnderwerp>();
  for (const r of rows) {
    const o = per.get(r.sleutel) ?? { vraag: r.tekst, sleutel: r.sleutel, aantal: 0, bronnen: {}, redenen: [], artikel: null, artikelZeker: false };
    o.aantal += r.aantal;
    o.bronnen[r.bron] = (o.bronnen[r.bron] ?? 0) + r.aantal;
    if (r.reden && !o.redenen.includes(r.reden)) o.redenen.push(r.reden);
    per.set(r.sleutel, o);
  }
  const onderwerpen = [...per.values()]
    .sort((a, b) => b.aantal - a.aantal || a.sleutel.localeCompare(b.sleutel))
    .slice(0, opts.max ?? 50)
    .map((o) => {
      const z = kennisbank.zoekMetZekerheid(o.vraag, 1);
      const a = z.artikelen[0];
      return { ...o, artikel: a ? { id: a.id, titel: a.titel } : null, artikelZeker: Boolean(a && z.zeker) };
    });
  return { vanaf, totaal: rows.reduce((t, r) => t + r.aantal, 0), onderwerpen };
}

/** Bewaartermijn leervragen (standaard 26 weken). */
export async function ruimLeervragenOp(db: Pick<pg.Pool, 'query'>, weken = 26): Promise<number> {
  const r = await db.query('DELETE FROM help_leervraag WHERE week < (current_date - make_interval(weeks => $1))::date', [weken]);
  return r.rowCount ?? 0;
}

export interface HelpagentCijfers {
  dagen: number;
  vragen: number;
  beantwoord: number;
  weetNiet: number;
  perReden: Record<string, number>;
  duimOp: number;
  duimOmlaag: number;
  naarSupport: number;
  kostenMicroEuro: number;
  perModel: Record<string, number>;
}

/** Cijfers voor de cockpit (alle organisaties samen, geen inhoud). */
export async function helpagentCijfers(db: Pick<pg.Pool, 'query'>, dagen = 28): Promise<HelpagentCijfers> {
  const { rows } = await db.query<{
    vragen: string; weet_niet: string; duim_op: string; duim_omlaag: string; support: string; kosten: string;
  }>(
    `SELECT count(*) AS vragen,
            count(*) FILTER (WHERE weet_niet) AS weet_niet,
            count(*) FILTER (WHERE feedback = 1) AS duim_op,
            count(*) FILTER (WHERE feedback = -1) AS duim_omlaag,
            count(*) FILTER (WHERE support_ticket_id IS NOT NULL) AS support,
            coalesce(sum(kosten_micros), 0) AS kosten
       FROM assistent_gesprek WHERE soort = 'vraag' AND created_at > now() - make_interval(days => $1)`,
    [dagen],
  );
  const redenen = await db.query<{ reden: string | null; n: string }>(
    `SELECT reden, count(*) AS n FROM assistent_gesprek
      WHERE soort = 'vraag' AND weet_niet AND created_at > now() - make_interval(days => $1) GROUP BY reden`,
    [dagen],
  );
  const modellen = await db.query<{ model: string | null; n: string }>(
    `SELECT model, count(*) AS n FROM assistent_gesprek
      WHERE soort = 'vraag' AND created_at > now() - make_interval(days => $1) GROUP BY model`,
    [dagen],
  );
  const r = rows[0]!;
  const vragen = Number(r.vragen);
  const weetNiet = Number(r.weet_niet);
  return {
    dagen,
    vragen,
    beantwoord: vragen - weetNiet,
    weetNiet,
    perReden: Object.fromEntries(redenen.rows.map((x) => [x.reden ?? 'onbekend', Number(x.n)])),
    duimOp: Number(r.duim_op),
    duimOmlaag: Number(r.duim_omlaag),
    naarSupport: Number(r.support),
    kostenMicroEuro: Number(r.kosten),
    perModel: Object.fromEntries(modellen.rows.map((x) => [x.model ?? 'geen model', Number(x.n)])),
  };
}
