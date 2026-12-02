import type { Queryable } from "./db.ts";
import { many } from "./db.ts";
import { PlatformError } from "./errors.ts";
import { gegevensInGewoneTaal } from "./datalek.ts";

/**
 * Gratis aanvulling op de datalekcheck, zonder HIBP-sleutel (Erik 2-12-2026, docs/datalekcheck-planning.md §3).
 * Vlag QBICLE_DATALEK_GRATIS=aan (standaard uit, tot de jurist punten 111-112 heeft bekeken).
 *
 * 1. Wachtwoordcheck via Pwned Passwords met k-anonimiteit: de browser maakt de SHA-1-hash en stuurt alleen de
 *    eerste 5 tekens. Onze server haalt dat bereik op (met opvulling) en geeft het ongewijzigd terug; de browser
 *    vergelijkt zelf. Het wachtwoord en de volledige hash komen nooit bij ons. We loggen en bewaren niets.
 * 2. Openbare lekkenlijst: de laatste lekken uit de gratis HIBP-lijst (tabel datalek_lek, dagelijks bijgewerkt).
 *
 * De zoekbalk van haveibeenpwned.com zelf gebruiken we niet (niet inbedden, niet automatisch aanroepen).
 */
export function datalekGratisAan(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (env.QBICLE_DATALEK_GRATIS ?? "").trim().toLowerCase() === "aan";
}

/** Alleen 5 hoofdletter-hextekens: meer zou te veel over het wachtwoord zeggen. */
export function geldigHashBegin(prefix: string): boolean {
  return /^[0-9A-F]{5}$/.test(prefix);
}

/**
 * Haalt het bereik op bij Pwned Passwords. Add-Padding: elk antwoord is ongeveer even groot, zodat ook wie het
 * verkeer ziet niet kan afleiden of er een treffer was.
 */
export async function pwnedPasswordsBereik(
  prefix: string,
  opts: { fetch?: typeof fetch } = {},
): Promise<string> {
  const p = prefix.trim().toUpperCase();
  if (!geldigHashBegin(p))
    throw new PlatformError("ongeldige_invoer", "Ongeldig begin van de hash.");
  let res: Response;
  try {
    res = await (opts.fetch ?? fetch)(
      `https://api.pwnedpasswords.com/range/${p}`,
      {
        headers: {
          "add-padding": "true",
          "user-agent": "Qbicle-wachtwoordcheck",
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new PlatformError(
      "bron_onbereikbaar",
      "De controle lukt nu niet. Probeer het zo opnieuw.",
    );
  }
  if (!res.ok)
    throw new PlatformError(
      "bron_onbereikbaar",
      "De controle lukt nu niet. Probeer het zo opnieuw.",
    );
  const tekst = await res.text();
  // Alleen regels "ACHTERVOEGSEL:AANTAL" doorgeven; al het andere eruit.
  return tekst
    .split(/\r?\n/)
    .filter((r) => /^[0-9A-F]{35}:\d{1,12}$/.test(r.trim()))
    .join("\n");
}

/** Nagemaakte Pwned Passwords voor tests: "wachtwoord" (SHA-1 9C2028963DC9F7FBB4CB30140428A210C61DBB2C) komt 3.861 keer voor, plus opvulling (aantal 0). */
export const nepPwnedFetch: typeof fetch = async (input) => {
  const url = String(input instanceof Request ? input.url : input);
  const m = /\/range\/([0-9A-F]{5})$/.exec(url);
  if (!m) return new Response("", { status: 404 });
  const regels = ["0".repeat(35) + ":0", "F".repeat(35) + ":0"];
  if (m[1] === "9C202") regels.push("8963DC9F7FBB4CB30140428A210C61DBB2C:3861");
  return new Response(regels.join("\r\n"), { status: 200 });
};

export interface OpenbaarLek {
  titel: string;
  website: string | null;
  datum: string | null;
  toegevoegd: Date;
  aantal: number | null;
  gegevens: string[];
  wachtwoorden: boolean;
}

/** De laatste lekken uit de openbare lijst, zonder gevoelige lekken en spamlijsten. */
export async function recenteLekken(
  q: Queryable,
  max = 8,
): Promise<OpenbaarLek[]> {
  const rijen = await many<{
    titel: string;
    website: string | null;
    lek_datum: string | null;
    toegevoegd_at: Date;
    aantal: string | null;
    gegevens: string[];
  }>(
    q,
    `SELECT titel, website, to_char(lek_datum, 'YYYY-MM-DD') AS lek_datum, toegevoegd_at, aantal::text, gegevens
       FROM datalek_lek WHERE NOT overslaan ORDER BY toegevoegd_at DESC, naam LIMIT $1`,
    [Math.max(1, Math.min(max, 50))],
  );
  return rijen.map((r) => {
    const gegevens = gegevensInGewoneTaal(r.gegevens);
    return {
      titel: r.titel,
      website: r.website,
      datum: r.lek_datum,
      toegevoegd: r.toegevoegd_at,
      aantal: r.aantal === null ? null : Number(r.aantal),
      gegevens,
      wachtwoorden: gegevens.includes("wachtwoorden"),
    };
  });
}
