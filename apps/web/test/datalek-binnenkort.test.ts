import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addDomain,
  extractToken,
  nepHibpFetch,
  verifyDomainByDns,
  werkLekkenlijstBij,
} from "@qbicle/platform";
import {
  createTestPlatform,
  hasDb,
  type TestPlatform,
} from "../../../packages/platform/test/support/db.ts";
import { createWeb } from "../src/app.tsx";

const ORIGIN = "https://app.qbicle.test";

/** Datalekcheck "binnenkort beschikbaar" (Erik 2-12-2026): aankondiging zonder getal, wel wat je nu kunt klaarzetten. */
describe.skipIf(!hasDb)("Datalekken: binnenkort beschikbaar", () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  const oud = {
    d: process.env.QBICLE_DATALEK,
    a: process.env.QBICLE_DATALEK_AANKONDIGING,
    g: process.env.QBICLE_DATALEK_GRATIS,
    b: process.env.QBICLE_DATALEK_BRON,
  };

  const send = (method: string, path: string, body: unknown, c = cookie) =>
    web.request(path, {
      method,
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...(c ? { cookie: c } : {}),
      },
      body: JSON.stringify(body),
    });
  const page = async (path: string) =>
    (await web.request(path, { headers: { cookie } })).text();

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await send(
      "POST",
      "/api/v1/registratie",
      {
        email: "anna@bakkerij.nl",
        organisatie: "Bakkerij Jansen",
        pakket: "business",
        interval: "jaar",
        akkoord: "aan",
      },
      "",
    );
    const token = extractToken(
      p.mailer.last("anna@bakkerij.nl")!.text,
      "qbl_",
    )!;
    const login = await send("POST", "/api/v1/auth/inloggen", { token }, "");
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const anna = {
      userId: (
        await p.pool.query(
          `SELECT id FROM app_user WHERE email = 'anna@bakkerij.nl'`,
        )
      ).rows[0].id as string,
    };
    const d = await addDomain(p, anna, org, { name: "bakkerij.nl" });
    p.dns.set("_qbicle-verificatie.bakkerij.nl", [d.instructions.dns.value]);
    await verifyDomainByDns(p, anna, org, d.id);
    const m = await addDomain(p, anna, org, { name: "bakkerij-mail.nl" });
    await p.pool.query(
      "UPDATE domain SET verified_at = now(), verification_method = 'email', verification_checked_at = now() WHERE id = $1",
      [m.id],
    );
    await addDomain(p, anna, org, { name: "nieuw-bakkerij.nl" });
  });
  afterAll(async () => {
    process.env.QBICLE_DATALEK = oud.d ?? "";
    process.env.QBICLE_DATALEK_AANKONDIGING = oud.a ?? "";
    process.env.QBICLE_DATALEK_GRATIS = oud.g ?? "";
    process.env.QBICLE_DATALEK_BRON = oud.b ?? "";
    await p?.close();
  });

  it("vlag uit: menu-item en aankondiging met maand, per domein of het TXT-record staat, geen getal en API dicht", async () => {
    process.env.QBICLE_DATALEK = "";
    process.env.QBICLE_DATALEK_AANKONDIGING = "";
    expect(await page(`/o/${org}/overzicht`)).toContain(`/o/${org}/datalekken`);
    const html = await page(`/o/${org}/datalekken`);
    expect(html).toContain(
      "binnenkort beschikbaar in Qbicle Business, medio februari 2027",
    );
    expect(html).toContain("1 van 3 klaar");
    expect(html).toContain('data-datalek-bewijs="klaar"');
    expect(html).toContain('data-datalek-bewijs="txt_nodig"');
    expect(html).toContain('data-datalek-bewijs="onbevestigd"');
    expect(html).toContain("er is nog niets gecontroleerd");
    expect(html).not.toContain("bw-getal");
    expect(
      (await send("GET", `/api/v1/organisaties/${org}/datalekken`, undefined))
        .status,
    ).toBeGreaterThanOrEqual(400);
    // Domeinen: via mail bevestigd domein krijgt de TXT-regel erbij.
    expect(await page(`/o/${org}/assets?onderdeel=domeinen`)).toContain(
      "TXT-record zetten (nodig voor de datalekcheck)",
    );
  });

  it("tweede TXT-regel voor HIBP: zichtbaar met kopieerknop zolang de bron hem nog niet zag", async () => {
    process.env.QBICLE_DATALEK = "";
    process.env.QBICLE_DATALEK_AANKONDIGING = "";
    const id = (
      await p.pool.query("SELECT id FROM domain WHERE name = 'bakkerij.nl'")
    ).rows[0].id;
    await p.pool.query(
      "INSERT INTO datalek_bron_verificatie (domain_id, bron, txt_waarde) VALUES ($1, 'hibp', 'hibp-verify=dweb_test123')",
      [id],
    );
    let html = await page(`/o/${org}/datalekken`);
    expect(html).toContain('data-bron-regel="bakkerij.nl"');
    expect(html).toContain('data-kopieer="hibp-verify=dweb_test123"');
    expect(html).toContain("0 van 3 klaar");
    await p.pool.query(
      "UPDATE datalek_bron_verificatie SET geverifieerd_at = now()",
    );
    html = await page(`/o/${org}/datalekken`);
    expect(html).not.toContain("data-bron-regel");
    expect(html).toContain("1 van 3 klaar");
    await p.pool.query("DELETE FROM datalek_bron_verificatie");
  });

  it("kies alvast hoe vaak: kaart op de binnenkort-pagina, opslaan via de API, nu controleren nog dicht", async () => {
    process.env.QBICLE_DATALEK = "";
    expect(await page(`/o/${org}/datalekken`)).toContain(
      "Je keuze geldt zodra de controle aan staat",
    );
    const r = await send(
      "POST",
      `/api/v1/organisaties/${org}/datalekken/instelling`,
      { ritme: "maand", bijNieuwLek: "on" },
    );
    expect(r.status).toBe(200);
    const i = (await (
      await send(
        "GET",
        `/api/v1/organisaties/${org}/datalekken/instelling`,
        undefined,
      )
    ).json()) as any;
    expect([i.ritme, i.bijNieuwLek]).toEqual(["maand", true]);
    expect(
      (
        await send("POST", `/api/v1/organisaties/${org}/datalekken/aanvragen`, {
          domein: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);
  });

  it("gratis wachtwoordcheck en lekkenlijst: alleen met de vlag, alleen 5 tekens, bron erbij", async () => {
    process.env.QBICLE_DATALEK_GRATIS = "";
    expect(await page(`/o/${org}/datalekken`)).not.toContain(
      "data-wachtwoordcheck-kaart",
    );
    expect(
      (await send("GET", "/api/v1/wachtwoordcheck/9C202", undefined)).status,
    ).toBe(404);

    process.env.QBICLE_DATALEK_GRATIS = "aan";
    process.env.QBICLE_DATALEK_BRON = "nep-hibp";
    await werkLekkenlijstBij(p.pool, { fetch: nepHibpFetch, force: true });
    const html = await page(`/o/${org}/datalekken`);
    expect(html).toContain("data-wachtwoordcheck-kaart");
    expect(html).toContain("Nep Webwinkel (test)");
    expect(html).not.toContain("Nep Datingsite");
    expect(html).not.toContain("Nep Spamlijst");
    expect(html).toContain("CC BY 4.0");
    const r = await send("GET", "/api/v1/wachtwoordcheck/9C202", undefined);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.text()).toContain(
      "8963DC9F7FBB4CB30140428A210C61DBB2C:3861",
    );
    // Meer dan 5 tekens of geen hex: geweigerd.
    expect(
      (await send("GET", "/api/v1/wachtwoordcheck/9C2028", undefined)).status,
    ).toBe(400);
    expect(
      (await send("GET", "/api/v1/wachtwoordcheck/wacht", undefined)).status,
    ).toBe(400);
    // Niet ingelogd: geweigerd.
    expect(
      (await send("GET", "/api/v1/wachtwoordcheck/9C202", undefined, ""))
        .status,
    ).toBe(401);
    process.env.QBICLE_DATALEK_GRATIS = "";
  });

  it("MKB: geen datalekcheck, wel één zin met de knop naar Business; API weigert", async () => {
    process.env.QBICLE_DATALEK = "";
    await p.pool.query(
      "UPDATE subscription SET plan = 'mkb' WHERE organization_id = $1",
      [org],
    );
    const html = await page(`/o/${org}/datalekken`);
    expect(html).toContain(
      "De datalekcheck op je domeinen zit niet in Qbicle MKB, wel in Qbicle Business.",
    );
    expect(html).not.toContain("Alvast klaarzetten");
    expect(html).not.toContain("data-datalek-planning");
    expect(
      (
        await send(
          "POST",
          `/api/v1/organisaties/${org}/datalekken/instelling`,
          { ritme: "maand" },
        )
      ).status,
    ).toBe(403);
    await p.pool.query(
      "UPDATE subscription SET plan = 'business' WHERE organization_id = $1",
      [org],
    );
  });

  it("aankondiging uit: geen menu-item", async () => {
    process.env.QBICLE_DATALEK_AANKONDIGING = "uit";
    expect(await page(`/o/${org}/overzicht`)).not.toContain(
      `/o/${org}/datalekken`,
    );
    process.env.QBICLE_DATALEK_AANKONDIGING = "";
  });
});
