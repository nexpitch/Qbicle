import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  bevestigDatalekAdres,
  controleerLosAdres,
  extractToken,
  getLosseAdressen,
  HibpBron,
  losseAdressenVoorControle,
  nepHibpFetch,
  one,
  verwijderDatalekAdres,
  voegDatalekAdresToe,
} from "@qbicle/platform";
import {
  createTestPlatform,
  hasDb,
  type TestPlatform,
} from "../../platform/test/support/db.ts";

describe.skipIf(!hasDb)(
  "datalekcheck: losse adressen met bevestigingslink",
  () => {
    let p: TestPlatform;
    let org: string;
    let user: string;
    const bron = new HibpBron({ apiKey: "nep", fetch: nepHibpFetch });
    const SYS = { userId: null } as never;

    beforeAll(async () => {
      p = await createTestPlatform();
    });
    afterAll(async () => p?.close());
    beforeEach(async () => {
      await p.pool
        .query("TRUNCATE organization, app_user, rate_limit CASCADE")
        .catch(() => p.pool.query("TRUNCATE organization, app_user CASCADE"));
      p.mailer.sent.length = 0;
      org = (await one<{ id: string }>(
        p.pool,
        `INSERT INTO organization (name, kind) VALUES ('Bakkerij', 'klant') RETURNING id`,
      ))!.id;
      user = (await one<{ id: string }>(
        p.pool,
        `INSERT INTO app_user (email) VALUES ('anna@bakkerij.nl') RETURNING id`,
      ))!.id;
      await p.pool.query(
        `INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`,
        [org, user],
      );
      await p.pool.query(
        `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_checked_at, verification_token) VALUES ($1, 'bakkerij.nl', now(), 'dns-txt', now(), 't')`,
        [org],
      );
    });

    it("pas na de link in de mailbox van het adres zelf: dan controleren, zonder spamlijsten en zonder wachtwoorden", async () => {
      await voegDatalekAdresToe(
        p,
        { userId: user, email: "anna@bakkerij.nl" },
        org,
        " Eigenaar.Bakkerij@Gmail.com ",
      );
      const mail = p.mailer.last("eigenaar.bakkerij@gmail.com")!;
      expect(mail.subject).toBe(
        "Mag Qbicle dit adres controleren op datalekken?",
      );
      let l = await getLosseAdressen(p, user, org);
      expect(l.adressen.map((a) => [a.adres, a.stand])).toEqual([
        ["eigenaar.bakkerij@gmail.com", "wacht_op_bevestiging"],
      ]);
      const id = l.adressen[0]!.id;
      // Onbevestigd: de bron krijgt de vraag niet en de worker pakt het niet op.
      expect(await controleerLosAdres(p.pool, bron, id)).toEqual({
        status: "onbevestigd",
        nieuw: 0,
      });
      expect(
        await losseAdressenVoorControle(p, { QBICLE_DATALEK: "aan" }),
      ).toEqual([]);

      const token = extractToken(mail.text, "qba_")!;
      expect(await bevestigDatalekAdres(p, token, SYS)).toEqual({
        adres: "eigenaar.bakkerij@gmail.com",
      });
      await expect(bevestigDatalekAdres(p, token, SYS)).rejects.toMatchObject({
        code: "verlopen",
      });
      expect(
        await losseAdressenVoorControle(p, { QBICLE_DATALEK: "aan" }),
      ).toEqual([id]);
      expect(
        await losseAdressenVoorControle(p, { QBICLE_DATALEK: "uit" }),
      ).toEqual([]);
      expect(await controleerLosAdres(p.pool, bron, id)).toEqual({
        status: "ok",
        nieuw: 1,
      });
      l = await getLosseAdressen(p, user, org);
      expect(l.adressen[0]!.lekken.map((x) => x.titel)).toEqual([
        "Nep Webwinkel (test)",
      ]);
      expect(l.adressen[0]!.inlog).toBe(true);
      expect(JSON.stringify(l)).not.toMatch(/hash|token/i);

      // Na een jaar vervalt de bevestiging: niets meer tonen of opvragen.
      await p.pool.query(
        "UPDATE datalek_adres SET bevestigd_at = now() - interval '366 days'",
      );
      l = await getLosseAdressen(p, user, org);
      expect([l.adressen[0]!.stand, l.adressen[0]!.lekken]).toEqual([
        "verlopen",
        [],
      ]);
      expect(await controleerLosAdres(p.pool, bron, id)).toEqual({
        status: "onbevestigd",
        nieuw: 0,
      });

      await verwijderDatalekAdres(p, { userId: user }, org, id);
      expect((await getLosseAdressen(p, user, org)).adressen).toEqual([]);
    });

    it("adres op een eigen domein met TXT-record hoort bij de domeincheck; ongeldig adres geweigerd; lezer mag niet", async () => {
      await expect(
        voegDatalekAdresToe(p, { userId: user }, org, "jan@bakkerij.nl"),
      ).rejects.toMatchObject({ code: "conflict" });
      await expect(
        voegDatalekAdresToe(p, { userId: user }, org, "geen-adres"),
      ).rejects.toMatchObject({ code: "ongeldige_invoer" });
      const lezer = (await one<{ id: string }>(
        p.pool,
        `INSERT INTO app_user (email) VALUES ('lezer@bakkerij.nl') RETURNING id`,
      ))!.id;
      await p.pool.query(
        `INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'lezer')`,
        [org, lezer],
      );
      await expect(
        voegDatalekAdresToe(p, { userId: lezer }, org, "x@gmail.com"),
      ).rejects.toThrow();
      expect(p.mailer.sent).toHaveLength(0);
    });
  },
);
