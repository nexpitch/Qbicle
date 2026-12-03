import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  controleerDatalekken,
  datalekGebruiktDezeMaand,
  datalekBewijs,
  datalekPlanning,
  HibpBron,
  getDatalekInstelling,
  nepHibpFetch,
  one,
  redenVoor,
  regelBronVerificatie,
  setDatalekInstelling,
  TestDatalekBron,
  vraagDatalekControleAan,
  werkLekkenlijstBij,
} from "@qbicle/platform";
import {
  createTestPlatform,
  hasDb,
  type TestPlatform,
} from "../../platform/test/support/db.ts";

const AAN = { QBICLE_DATALEK: "aan", QBICLE_DATALEK_MAANDBUDGET: "2" };
const DAG = 24 * 3600_000;

describe("redenVoor (puur)", () => {
  const now = new Date("2027-03-01T10:00:00Z");
  const k = {
    laatst: null as Date | null,
    aangevraagd: null as Date | null,
    ritme: "kwartaal" as const,
    bij_nieuw_lek: true,
    nieuw_lek: false,
  };
  it("eerste keer altijd, ook zonder automatisch", () =>
    expect(redenVoor(k, false, now)).toBe("eerste"));
  it("kwartaal: na 91 dagen, niet na 40", () => {
    expect(
      redenVoor(
        { ...k, laatst: new Date(now.getTime() - 40 * DAG) },
        true,
        now,
      ),
    ).toBeNull();
    expect(
      redenVoor(
        { ...k, laatst: new Date(now.getTime() - 92 * DAG) },
        true,
        now,
      ),
    ).toBe("ritme");
    expect(
      redenVoor(
        { ...k, ritme: "maand", laatst: new Date(now.getTime() - 40 * DAG) },
        true,
        now,
      ),
    ).toBe("ritme");
  });
  it("nieuw lek: eerder, maar nooit binnen 7 dagen", () => {
    expect(
      redenVoor(
        { ...k, nieuw_lek: true, laatst: new Date(now.getTime() - 10 * DAG) },
        true,
        now,
      ),
    ).toBe("nieuw_lek");
    expect(
      redenVoor(
        { ...k, nieuw_lek: true, laatst: new Date(now.getTime() - 3 * DAG) },
        true,
        now,
      ),
    ).toBeNull();
    expect(
      redenVoor(
        {
          ...k,
          nieuw_lek: true,
          bij_nieuw_lek: false,
          laatst: new Date(now.getTime() - 10 * DAG),
        },
        true,
        now,
      ),
    ).toBeNull();
  });
  it("zonder automatisch (pakket): alleen eerste en op verzoek", () => {
    const laatst = new Date(now.getTime() - 200 * DAG);
    expect(redenVoor({ ...k, laatst, nieuw_lek: true }, false, now)).toBeNull();
    expect(
      redenVoor(
        { ...k, laatst, aangevraagd: new Date(now.getTime() - DAG) },
        false,
        now,
      ),
    ).toBe("op_verzoek");
  });
});

describe.skipIf(!hasDb)("datalekcheck slim inplannen", () => {
  let p: TestPlatform;
  let org: string;
  let user: string;
  const domeinen: string[] = [];
  const bron = new TestDatalekBron();

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());
  beforeEach(async () => {
    await p.pool.query(
      "TRUNCATE organization, app_user, datalek_lek, datalek_zoekopdracht CASCADE",
    );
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
    domeinen.length = 0;
    for (const n of ["a-bakkerij.nl", "b-bakkerij.nl", "c-bakkerij.nl"]) {
      domeinen.push(
        (await one<{ id: string }>(
          p.pool,
          `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_checked_at, verification_token) VALUES ($1, $2, now(), 'dns-txt', now(), 't') RETURNING id`,
          [org, n],
        ))!.id,
      );
    }
  });

  it("binnen het maandbudget: eerst nieuwe domeinen, de rest schuift door naar volgende maand", async () => {
    const plan = await datalekPlanning(p, AAN);
    expect(plan).toHaveLength(2);
    expect(plan.every((x) => x.reden === "eerste")).toBe(true);
    for (const x of plan)
      await controleerDatalekken(
        p.pool,
        bron,
        x.domainId,
        new Date(),
        undefined,
        x.reden,
      );
    expect(await datalekGebruiktDezeMaand(p.pool)).toBe(2);
    expect(await datalekPlanning(p, AAN)).toEqual([]);
    const i = await getDatalekInstelling(p, user, org, AAN);
    expect(i.domeinen.filter((d) => d.wachtrij).map((d) => d.naam)).toEqual([
      "c-bakkerij.nl",
    ]);
    // Volgende maand: weer ruimte.
    const volgendeMaand = new Date(Date.now() + 32 * DAG);
    expect(await datalekPlanning(p, AAN, volgendeMaand)).toEqual([
      { domainId: domeinen[2], reden: "eerste" },
    ]);
    // Uit of zonder TXT-record: niets.
    expect(await datalekPlanning(p, {})).toEqual([]);
  });

  it("kwartaal standaard, maand instelbaar, en eerder bij een nieuw lek in de openbare lijst", async () => {
    const lang = new Date(Date.now() - 40 * DAG);
    for (const d of domeinen) await controleerDatalekken(p.pool, bron, d, lang);
    await p.pool.query("DELETE FROM datalek_zoekopdracht");
    const ruim = { ...AAN, QBICLE_DATALEK_MAANDBUDGET: "50" };
    expect(await datalekPlanning(p, ruim)).toEqual([]);
    const i = await getDatalekInstelling(p, user, org, ruim);
    expect(i.ritme).toBe("kwartaal");
    expect(i.domeinen[0]!.volgende!.getTime()).toBe(lang.getTime() + 91 * DAG);

    await setDatalekInstelling(
      p,
      { userId: user },
      org,
      { ritme: "maand", bijNieuwLek: true },
      ruim,
    );
    expect((await datalekPlanning(p, ruim)).map((x) => x.reden)).toEqual([
      "ritme",
      "ritme",
      "ritme",
    ]);

    await setDatalekInstelling(
      p,
      { userId: user },
      org,
      { ritme: "kwartaal", bijNieuwLek: true },
      ruim,
    );
    expect(
      await werkLekkenlijstBij(p.pool, { fetch: nepHibpFetch, force: true }),
    ).toMatchObject({ bijgewerkt: true, lekken: 4, nieuw: 4 });
    // Gevoelige lekken en spamlijsten tellen nooit als nieuw lek.
    expect(
      (
        await p.pool.query(
          "SELECT naam FROM datalek_lek WHERE NOT overslaan ORDER BY naam",
        )
      ).rows.map((r) => r.naam),
    ).toEqual(["NepForum", "NepWebwinkel"]);
    expect((await datalekPlanning(p, ruim)).map((x) => x.reden)).toEqual([
      "nieuw_lek",
      "nieuw_lek",
      "nieuw_lek",
    ]);
    await setDatalekInstelling(
      p,
      { userId: user },
      org,
      { ritme: "kwartaal", bijNieuwLek: false },
      ruim,
    );
    expect(await datalekPlanning(p, ruim)).toEqual([]);
    // Nog een keer bijwerken binnen een dag: niets.
    expect(
      (await werkLekkenlijstBij(p.pool, { fetch: nepHibpFetch })).bijgewerkt,
    ).toBe(false);
  });

  it("op verzoek: knop werkt pas na 7 dagen en wordt opgepakt", async () => {
    const ruim = { ...AAN, QBICLE_DATALEK_MAANDBUDGET: "50" };
    await controleerDatalekken(p.pool, bron, domeinen[0]!);
    await expect(
      vraagDatalekControleAan(p, { userId: user }, org, domeinen[0]!),
    ).rejects.toMatchObject({ code: "te_veel_verzoeken" });
    await p.pool.query(
      "UPDATE datalek_controle SET gecontroleerd_at = now() - interval '8 days'",
    );
    await setDatalekInstelling(
      p,
      { userId: user },
      org,
      { ritme: "op_verzoek", bijNieuwLek: false },
      ruim,
    );
    await vraagDatalekControleAan(p, { userId: user }, org, domeinen[0]!);
    expect(
      (await datalekPlanning(p, ruim)).find((x) => x.domainId === domeinen[0])
        ?.reden,
    ).toBe("op_verzoek");
    await controleerDatalekken(
      p.pool,
      bron,
      domeinen[0]!,
      new Date(),
      undefined,
      "op_verzoek",
    );
    expect(
      (await datalekPlanning(p, ruim)).find((x) => x.domainId === domeinen[0]),
    ).toBeUndefined();
  });

  it("pakketschakelaar: alleen Business (en zonder abonnement); MKB en Start krijgen niets opgevraagd, wel één zin en een knop", async () => {
    const ruim = { ...AAN, QBICLE_DATALEK_MAANDBUDGET: "50" };
    for (const [plan, naam] of [
      ["start", "Qbicle Start"],
      ["mkb", "Qbicle MKB"],
    ] as const) {
      await p.pool.query(
        "DELETE FROM subscription WHERE organization_id = $1",
        [org],
      );
      await p.pool.query(
        `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, $2, 'jaar', 4900, 'actief')`,
        [org, plan],
      );
      const i = await getDatalekInstelling(p, user, org, ruim);
      expect(i.automatisch.ok).toBe(false);
      expect(i.automatisch.zin).toBe(
        `De datalekcheck op je domeinen zit niet in ${naam}, wel in Qbicle Business.`,
      );
      expect(i.automatisch.upgrade?.pakket).toBe("business");
      expect(i.domeinen).toEqual([]);
      expect(i.magWijzigen).toBe(false);
      await expect(
        setDatalekInstelling(
          p,
          { userId: user },
          org,
          { ritme: "maand", bijNieuwLek: true },
          ruim,
        ),
      ).rejects.toMatchObject({ code: "niet_in_pakket" });
      await expect(
        vraagDatalekControleAan(p, { userId: user }, org, domeinen[0]!),
      ).rejects.toMatchObject({ code: "niet_in_pakket" });
      // Ook geen eerste controle.
      expect(await datalekPlanning(p, ruim)).toEqual([]);
    }
    await p.pool.query(
      "UPDATE subscription SET plan = 'business' WHERE organization_id = $1",
      [org],
    );
    expect(
      (await getDatalekInstelling(p, user, org, ruim)).automatisch.ok,
    ).toBe(true);
    expect(await datalekPlanning(p, ruim)).toHaveLength(3);
  });

  it("HIBP-verificatie per klantdomein: tweede TXT-regel aanvragen, in de DNS zien, bron laat controleren, dan pas plannen", async () => {
    const ruim = { ...AAN, QBICLE_DATALEK_MAANDBUDGET: "50" };
    const hibp = new HibpBron({ apiKey: "test-sleutel", fetch: nepHibpFetch });
    await p.pool.query(
      "UPDATE domain SET name = 'al-bij-bron.nl' WHERE id = $1",
      [domeinen[2]],
    );
    const now = new Date();
    expect(await regelBronVerificatie(p, hibp, ruim, now)).toEqual({
      aangevraagd: 2,
      geverifieerd: 1,
    });
    // Nog niets in de DNS: alleen het domein dat de bron al kende komt in de planning.
    expect(await datalekPlanning(p, ruim, now, 20, true)).toEqual([
      { domainId: domeinen[2], reden: "eerste" },
    ]);
    const bewijs = await datalekBewijs(p.pool, org);
    const a = bewijs.find((d) => d.naam === "a-bakkerij.nl")!;
    expect(a.bronRegel).toEqual({
      waarde: "hibp-verify=dweb_nepabakkerijnl",
      geverifieerd: false,
    });
    expect(
      bewijs.find((d) => d.naam === "al-bij-bron.nl")!.bronRegel,
    ).toBeUndefined();
    // Regel nog niet gezet: we vragen de bron niets en noteren waarom.
    expect(await regelBronVerificatie(p, hibp, ruim, now)).toEqual({
      aangevraagd: 0,
      geverifieerd: 0,
    });
    expect(
      (await one<{ fout: string }>(
        p.pool,
        "SELECT fout FROM datalek_bron_verificatie WHERE domain_id = $1",
        [domeinen[0]],
      ))!.fout,
    ).toBe("regel nog niet gevonden in de DNS");
    // Binnen het uur niet opnieuw; daarna wel, en nu staat de regel er.
    p.dns.set("a-bakkerij.nl", [
      "v=spf1 -all",
      "hibp-verify=dweb_nepabakkerijnl",
    ]);
    expect(
      (
        await regelBronVerificatie(
          p,
          hibp,
          ruim,
          new Date(now.getTime() + 10 * 60_000),
        )
      ).geverifieerd,
    ).toBe(0);
    expect(
      (
        await regelBronVerificatie(
          p,
          hibp,
          ruim,
          new Date(now.getTime() + 61 * 60_000),
        )
      ).geverifieerd,
    ).toBe(1);
    expect(
      (await datalekPlanning(p, ruim, now, 20, true))
        .map((x) => x.domainId)
        .sort(),
    ).toEqual([domeinen[0], domeinen[2]].sort());
    expect(
      (await datalekBewijs(p.pool, org)).find(
        (d) => d.naam === "a-bakkerij.nl",
      )!.bronRegel,
    ).toBeUndefined();
    // Bron zonder eigen verificatie (testbron): niets aanvragen, planning zoals voorheen.
    expect(await regelBronVerificatie(p, bron, ruim, now)).toEqual({
      aangevraagd: 0,
      geverifieerd: 0,
    });
    expect(await datalekPlanning(p, ruim, now)).toHaveLength(3);
    // Niet in het pakket: geen aanvraag bij de bron.
    await p.pool.query("DELETE FROM datalek_bron_verificatie");
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    expect(await regelBronVerificatie(p, hibp, ruim, now)).toEqual({
      aangevraagd: 0,
      geverifieerd: 0,
    });
  });
});
