import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { certEinde, createOrganization, getAssetDetail, getDashboard, inviteMember, acceptInvitation, extractToken, platformLabel, seedDemoData, sourcesFor } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>>;

describe('bronnen per bevinding', () => {
  it('voegt NVD, EUVD en KEV toe en laat alleen https-links door', () => {
    const s = sourcesFor(
      [{ name: 'php.net', url: 'https://www.php.net/supported-versions.php' }, { name: 'fout', url: 'javascript:alert(1)' }],
      [{ finding_id: 'x', cve_id: 'CVE-2024-21762', euvd_id: 'EUVD-2024-1', cvss: '9.8', in_kev: true, epss: null }],
    );
    expect(s.map((x) => x.name)).toEqual(['php.net', 'NVD CVE-2024-21762', 'EUVD EUVD-2024-1', 'CISA KEV (wordt actief misbruikt)']);
  });
});

describe('einddatum van een certificaat', () => {
  const gezien = new Date('2026-11-30T10:00:00Z');
  it('leest de zinnen van de scanner', () => {
    expect(certEinde("Geldig tot 9 februari 2027, uitgegeven door Let's Encrypt.", gezien)).toEqual(new Date('2027-02-09T00:00:00Z'));
    expect(certEinde('Het certificaat van www.x.nl verloopt op 12 december 2026, over 12 dagen.', gezien)).toEqual(new Date('2026-12-12T00:00:00Z'));
    expect(certEinde('Het certificaat van www.x.nl is verlopen op 1 november 2026.', gezien)).toEqual(new Date('2026-11-01T00:00:00Z'));
    expect(certEinde('Het certificaat verloopt over 10 dagen.', gezien)).toEqual(new Date('2026-12-10T10:00:00Z'));
  });
  it('verzint niets als de tekst geen datum noemt', () => {
    expect(certEinde('We konden geen beveiligde verbinding maken.', gezien)).toBeNull();
    expect(certEinde('Geldig tot 9 brumaire 2027', gezien)).toBeNull();
    expect(certEinde(null, gezien)).toBeNull();
  });
});

describe.skipIf(!hasDb)('klantdashboard', () => {
  let p: TestPlatform;
  let eigenaar: U;
  let lezer: U;
  let vreemde: U;
  let org: string;

  beforeAll(async () => {
    process.env.QBICLE_DEMODATA = 'aan';
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eva@drukkerij.nl');
    lezer = await loginAs(p, 'lex@drukkerij.nl');
    vreemde = await loginAs(p, 'iemand@elders.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Drukkerij Eva', kind: 'klant' })).id;
    await inviteMember(p, eigenaar, org, { email: 'lex@drukkerij.nl', role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last('lex@drukkerij.nl')!.text, 'qbu_')!);
  });
  afterAll(async () => {
    delete process.env.QBICLE_DEMODATA;
    await p?.close();
  });

  it('een lege organisatie krijgt als volgende stap: domein toevoegen', async () => {
    const d = await getDashboard(p, eigenaar.userId, org);
    expect(d.hasData).toBe(false);
    expect(d.urgency).toBe(0);
    expect(d.nextStep.title).toMatch(/domein toe/);
    expect(d.meldingen[0]!.text).toMatch(/nog geen domein/);
    expect(d.trend).toEqual([]);
    expect(d.vervaldatums).toEqual([]);
    expect(d.scanPlan).toEqual({ status: 'geen_domein', volgende: null });
  });

  it('met voorbeelddata: urgentie, acties, assets per soort, trend en wat is opgelost', async () => {
    const now = new Date();
    await seedDemoData(p, eigenaar, org, now);
    const d = await getDashboard(p, eigenaar.userId, org, now);
    expect(d.hasData).toBe(true);
    expect(d.urgency).toBeGreaterThan(0);
    expect(d.actions.length).toBeGreaterThan(3);
    // Eerst op urgentie, binnen dezelfde urgentie op gewicht (Erik 3-12-2026).
    const rang = { crit: 0, warn: 1, info: 2, unk: 3, ok: 4 } as const;
    for (let i = 1; i < d.actions.length; i++) {
      const [x, y] = [d.actions[i - 1]!, d.actions[i]!];
      expect(rang[x.level]).toBeLessThanOrEqual(rang[y.level]);
      if (x.level === y.level) expect(x.weight).toBeGreaterThanOrEqual(y.weight);
    }
    // Alle soorten assets, niet alleen websites.
    const groups = Object.fromEntries(d.groups.map((g) => [g.key, g.count]));
    expect(groups).toMatchObject({ websites: 4, mail: 1, servers: 1, cloud: 2, netwerk: 2, apparaten: 3 });
    // Platform per website: WordPress, Wix (werkt zelf bij), en eerlijk onbekend als we niets zien.
    const platform = Object.fromEntries(d.assets.filter((a) => a.type === 'website').map((a) => [a.label, a.platform && platformLabel(a.platform)]));
    expect(platform).toMatchObject({ 'www.voorbeeldbedrijf.example': 'WordPress', 'nieuws.voorbeeldbedrijf.example': 'Wix', 'webshop.voorbeeldbedrijf.example': 'Platform onbekend' });
    expect(d.assets.find((a) => a.label === 'nieuws.voorbeeldbedrijf.example')!.platform!.beheer).toBe('platform');
    // Opgelost in de afgelopen 30 dagen: DMARC, NAS-poort, https-doorsturen, MFA, SPF.
    expect(d.resolved.map((r) => r.title).join('|')).toMatch(/tweestapsverificatie/);
    expect(d.counts.resolved).toBe(5);
    // Trend: eerst omhoog (meer gevonden), daarna omlaag (opgelost).
    expect(d.trend.length).toBe(13);
    expect(Math.max(...d.trend.map((t) => t.urgency))).toBeGreaterThan(d.trend.at(-1)!.urgency);
    expect(d.trend.at(-1)!.urgency).toBe(d.urgency);
    expect(d.trend.at(-1)!.acties).toBe(d.counts.actions);
    // Verloop per week: acties per urgentie zoals de kerncijfers, samen precies het aantal acties.
    for (const t of d.trend) expect(t.perNiveau.crit + t.perNiveau.warn + t.perNiveau.info).toBe(t.acties);
    const perLevel = (lvl: string) => d.actions.filter((a) => a.level === lvl).length;
    expect(d.trend.at(-1)!.perNiveau).toEqual({ crit: perLevel('crit'), warn: perLevel('warn'), info: perLevel('info') });
    // Het eerste punt is het beginpunt: daar tellen we niets als nieuw of opgelost.
    expect(d.trend[0]).toMatchObject({ nieuw: 0, opgelost: 0, opgelostUrgent: 0, gebeurtenissen: [] });
    const opgelost = d.trend.slice(1).reduce((s, t) => s + t.opgelost, 0);
    expect(opgelost).toBeGreaterThan(0);
    expect(d.trend.slice(1).reduce((s, t) => s + t.opgelostUrgent, 0)).toBeLessThanOrEqual(opgelost);
    // Controles: de voorbeelddata slaat rond 60 dagen geleden een week over (punt 4); hercontroles tellen niet.
    expect(d.trend.map((t) => t.controle)).toEqual(d.trend.map((_, i) => (i === 4 ? 'geen' : 'volledig')));
    // Een hercontrole van losse punten in die lege week maakt hem niet gecontroleerd.
    const dom = (await p.pool.query<{ id: string }>('SELECT id FROM domain WHERE organization_id = $1 LIMIT 1', [org])).rows[0]!.id;
    const her = new Date(d.trend[4]!.at.getTime() - 2 * 24 * 3600 * 1000);
    await p.pool.query(
      `INSERT INTO scan (domain_id, trigger, status, max_level, scanner_version, created_at, started_at, finished_at, check_keys)
       VALUES ($1, 'bewaking', 'klaar', 1, 'test', $2, $2, $2, ARRAY['dmarc'])`,
      [dom, her],
    );
    expect((await getDashboard(p, eigenaar.userId, org, now)).trend[4]!.controle).toBe('geen');
    // Alleen een zelf afgevinkte actie die de controle bevestigde telt als "opgelost met Qbicle".
    expect(d.trend.every((t) => t.bevestigd === 0)).toBe(true);
    const bevestigdOp = new Date(now.getTime() - 3 * 24 * 3600 * 1000);
    await p.pool.query(
      `INSERT INTO action_task (organization_id, action_key, status, done_at, confirmed_at) VALUES ($1, 'dmarc-instellen', 'bevestigd', $2, $2),
              ($1, 'spf-aanpassen', 'gedaan', $2, NULL)`,
      [org, bevestigdOp],
    );
    expect((await getDashboard(p, eigenaar.userId, org, now)).trend.at(-1)!.bevestigd).toBe(1);
    await p.pool.query(`DELETE FROM action_task WHERE organization_id = $1`, [org]);
    // Gebeurtenissen noemen het asset en staan alleen bij echte veranderingen.
    const gebeurd = d.trend.flatMap((t) => t.gebeurtenissen);
    expect(gebeurd.some((g) => g.soort === 'urgent-gevonden')).toBe(true);
    expect(gebeurd.every((g) => /^(Urgent gevonden op|Urgent opgelost op|Nieuw domein in beeld:) \S/.test(g.tekst))).toBe(true);
    for (const t of d.trend) expect(t.gebeurtenissen.length).toBeLessThanOrEqual(3);
    // Vervaldatums: het certificaat dat binnenkort verloopt staat bovenaan.
    expect(d.vervaldatums.length).toBeGreaterThanOrEqual(2);
    expect(d.vervaldatums[0]!.op.getTime()).toBeLessThan(d.vervaldatums[1]!.op.getTime());
    expect(d.urgencyBefore).toBeGreaterThan(d.urgency);
    expect(d.coverage!.pct).toBeGreaterThan(80);
    expect(d.meldingen.some((m) => /^Herinnering: .*certificaat/i.test(m.text) && /uitleg=/.test(m.href ?? ""))).toBe(true);
    // Meer onderdelen: naar de actie in de checklist; de stap zegt waarom hij bovenaan staat en waar hij over gaat.
    expect(d.nextStep.href).toMatch(new RegExp(`^/o/${org}/(assets/|acties#actie-)`));
    expect(d.nextStep.actie?.totaal).toBe(d.actions.length);
    expect(d.nextStep.actie?.waarom).toMatch(/bovenaan|enige/);
    expect(d.nextStep.actie?.assets.every((x) => x.soort && x.exposure)).toBe(true);
    expect(d.activity.length).toBeGreaterThan(2);
    // Volgende wekelijkse controle: laatste geslaagde scan + 7 dagen.
    expect(d.scanPlan.status).toBe('gepland');
    expect(d.scanPlan.volgende!.getTime()).toBe(d.lastScanAt!.getTime() + 7 * 86400000);
    // Stand per domein: volledige naam, zwaarste actie, en alleen 'in orde' na een scan zonder acties.
    const vb = d.perDomein.find((x) => x.naam === 'voorbeeldbedrijf.example')!;
    expect(['urgent', 'aandacht']).toContain(vb.stand);
    expect(vb.acties).toBeGreaterThan(0);
    expect(vb.belangrijkste!.title).toBeTruthy();
    for (const x of d.perDomein) if (x.stand === 'in_orde') expect(x.lastScanAt && x.acties === 0).toBeTruthy();
  });

  it('opnieuw vullen vervangt de voorbeelddata in plaats van te verdubbelen', async () => {
    await seedDemoData(p, eigenaar, org);
    const d = await getDashboard(p, eigenaar.userId, org);
    expect(d.counts.assets).toBe(16);
  });

  it('voorbeelddata: WordPress-website met plug-ins (achter, actueel, betaald) en één plug-in-bevinding', async () => {
    const d = await getDashboard(p, eigenaar.userId, org);
    const www = d.assets.find((a) => a.label === 'www.voorbeeldbedrijf.example' || a.label.startsWith('https://www.'))!;
    const detail = await getAssetDetail(p, eigenaar.userId, org, www.id);
    const o = Object.fromEntries(detail.webProfiel!.onderdelen.map((x) => [x.key, x.status]));
    expect(o['wordpress']).toBeDefined();
    expect(o['plugin:elementor-pro']).toBe('onbekend');
    // Wat de WordPress-plug-in zou doorgeven (voorbeeld): PHP 8.1 zonder updates en een lek staan bovenaan.
    expect(detail.wordpress).toMatchObject({ voorbeeld: true, aantal: { plugins: 9, uit: 2, themas: 2 } });
    expect(detail.wordpress!.nodig[0]).toMatchObject({ ernst: 'hoog' });
    expect(detail.wordpress!.regels.find((r) => r.soort === 'php')).toMatchObject({ versie: '8.1.31', update: 'einde' });
    // Met de WordPress.org-gegevens in de repo: WooCommerce loopt achter, Yoast is actueel.
    if (detail.webProfiel!.wpStand) {
      expect(o['plugin:woocommerce']).toBe('achter');
      expect(o['plugin:wordpress-seo']).toBe('actueel');
      expect(detail.open.some((f) => /hebben een nieuwere versie|heeft een nieuwere versie/.test(f.title) && f.action?.key === 'software-bijwerken')).toBe(true);
    }
  });

  it('voorbeelddata verwijderen haalt alleen het voorbeeldbedrijf weg, en daarna opnieuw vullen kan', async () => {
    const { removeDemoData } = await import('../src/index.ts');
    const r = await removeDemoData(p, eigenaar, org);
    expect(r.verwijderd).toBe(16);
    expect((await getDashboard(p, eigenaar.userId, org)).counts.assets).toBe(0);
    await expect(removeDemoData(p, lezer, org)).rejects.toMatchObject({ code: 'geen_toegang' });
    await seedDemoData(p, eigenaar, org);
    expect((await getDashboard(p, eigenaar.userId, org)).counts.assets).toBe(16);
  });

  it('detail per asset: bevindingen met bron en kwetsbaarheden', async () => {
    const d = await getDashboard(p, eigenaar.userId, org);
    const vpn = d.assets.find((a) => a.label.startsWith('vpn.'))!;
    const detail = await getAssetDetail(p, lezer.userId, org, vpn.id);
    expect(detail.open[0]!.vulns[0]).toMatchObject({ cveId: 'CVE-2024-21762', inKev: true });
    expect(detail.open[0]!.sources.map((s) => s.name)).toContain('NVD CVE-2024-21762');
    expect(detail.open[0]!.certainty).toBe('mogelijk');
    const nas = d.assets.find((a) => a.label.startsWith('Synology'))!;
    expect((await getAssetDetail(p, eigenaar.userId, org, nas.id)).components[0]).toMatchObject({ product: 'DSM' });
  });

  it('website-detail: software en server met zekerheid, wie het bijwerkt en maatregelen', async () => {
    const d = await getDashboard(p, eigenaar.userId, org);
    const shop = d.assets.find((a) => a.label.includes('webshop.') && a.type === 'website')!;
    const detail = await getAssetDetail(p, lezer.userId, org, shop.id);
    const prof = detail.webProfiel!;
    expect(prof.kennisStand).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const php = prof.onderdelen.find((o) => o.key === 'php')!;
    expect(php).toMatchObject({ versie: '7.4.33', versieZekerheid: 'zeker', status: 'einde', wie: 'hosting' });
    expect(php.uitleg).toMatch(/geen beveiligingsupdates meer/);
    expect(prof.onderdelen.find((o) => o.key === 'jquery')).toMatchObject({ status: 'einde', wie: 'webbouwer', versieZekerheid: 'waarschijnlijk' });
    expect(prof.maatregelen.find((m) => m.key === 'hsts')).toMatchObject({ ok: false });
    expect(prof.hosting).toMatchObject({ naam: 'Hetzner', soort: 'cloud', zekerheid: 'waarschijnlijk' });
    // Het profiel is geen los kenmerk in de lijst.
    expect(detail.attributes.some((a) => a.key === 'web.profiel')).toBe(false);
    const www = d.assets.find((a) => a.label === 'www.voorbeeldbedrijf.example' || a.label.startsWith('https://www.'))!;
    const wp = (await getAssetDetail(p, eigenaar.userId, org, www.id)).webProfiel!.onderdelen;
    expect(wp.find((o) => o.key === 'wordpress')).toMatchObject({ versie: '6.8.2', versieZekerheid: 'waarschijnlijk', status: 'achter' });
    expect(wp.filter((o) => o.categorie === 'plugin').map((o) => o.key).sort()).toEqual([
      'plugin:contact-form-7',
      'plugin:elementor',
      'plugin:elementor-pro',
      'plugin:woocommerce',
      'plugin:wordpress-seo',
    ]);
  });

  it('een lezer mag kijken maar geen voorbeelddata vullen; een buitenstaander ziet niets', async () => {
    await expect(getDashboard(p, lezer.userId, org)).resolves.toBeTruthy();
    await expect(seedDemoData(p, lezer, org)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(getDashboard(p, vreemde.userId, org)).rejects.toMatchObject({ code: 'niet_gevonden' });
    const d = await getDashboard(p, eigenaar.userId, org);
    await expect(getAssetDetail(p, vreemde.userId, org, d.assets[0]!.id)).rejects.toMatchObject({ code: 'niet_gevonden' });
  });

  it('bevinding die alleen het platform kan veranderen: geen actie, ter info, één regel per platform', async () => {
    const d0 = await getDashboard(p, eigenaar.userId, org);
    const site = d0.assets.find((a) => a.type === 'website')!;
    await p.pool.query(
      `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen, owner, platform)
       VALUES ($1, 'web.headers', 'web.csp_missing', 'fp-wix-csp', 'vastgesteld', 'Geen Content-Security-Policy', '', now(), now(), 'platform', 'Wix')`,
      [site.id],
    );
    const d = await getDashboard(p, eigenaar.userId, org);
    expect(d.platforms).toEqual([{ naam: 'Wix', findingCount: 1, assets: [{ id: site.id, label: site.label }] }]);
    expect(d.urgency).toBe(d0.urgency);
    const f = (await getAssetDetail(p, eigenaar.userId, org, site.id)).open.find((x) => x.title === 'Geen Content-Security-Policy' && x.platform === 'Wix')!;
    expect(f).toMatchObject({ level: 'info', action: { forWho: 'platform' } });
    await p.pool.query(`DELETE FROM finding WHERE fingerprint = 'fp-wix-csp'`);
  });

  it('voorbeelddata staat uit zonder QBICLE_DEMODATA', async () => {
    delete process.env.QBICLE_DEMODATA;
    await expect(seedDemoData(p, eigenaar, org)).rejects.toMatchObject({ code: 'geen_toegang' });
    process.env.QBICLE_DEMODATA = 'aan';
  });
});
