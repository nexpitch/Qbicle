import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { InkomendBericht } from '@qbicle/ontvangst';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDomain,
  beoordeelAfzender,
  createOrganization,
  getAssetOplossingen,
  getDashboard,
  getMailNamensJou,
  leesAdres,
  ontvangstAdres,
  registreerDmarc,
  registreerVerwerker,
  vergeetDmarcKaart,
  dmarcKaartVanDomein,
  dmarcVolgendeStapAan,
  verwerkInkomend,
  verwijderVerwerker,
  vernieuwOntvangstAdres,
} from '../src/index.ts';
// De vergrendeling is in de code bevroren; alleen deze test vervangt de module door een losse kopie.
const rapportControle = vi.hoisted(() => ({ liveGetest: false }));
vi.mock('../src/rapportcontrole-slot.ts', () => ({ rapportControle }));
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const GOOGLE = readFileSync(join(import.meta.dirname, '../../dmarc/test/fixtures/google.xml'), 'utf8');
const DAG = 86_400_000;

/** Rapport met een eigen id en periode (seconden), zodat we meerdere dagen kunnen nabootsen. */
function rapport(id: string, eindMs: number, aanpassing: (x: string) => string = (x) => x): string {
  const eind = Math.floor(eindMs / 1000);
  return aanpassing(GOOGLE.replace('17733462401234567890', id).replace('<begin>1764460800</begin>', `<begin>${eind - 86_399}</begin>`).replace('<end>1764547199</end>', `<end>${eind}</end>`));
}

/** Wat onze eigen mailserver (authserv-id mx.qbicle.test) over de handtekening van de rapportmail zei. */
const ondertekend = (domein: string, van = 'noreply-dmarc-support@google.com') =>
  new Map([
    ['authentication-results', [`mx.qbicle.test; dkim=pass header.d=${domein} header.s=20230601; spf=pass smtp.mailfrom=${domein}; dmarc=pass header.from=${domein}`]],
    ['dkim-signature', [`v=1; a=rsa-sha256; d=${domein}; s=20230601; b=Handtekening123`]],
    ['from', [van]],
  ]);

function bericht(aan: string, xml: string, extra: Partial<InkomendBericht> = {}): InkomendBericht {
  return {
    route: 'brevo',
    koppen: ondertekend('google.com'),
    berichtId: `id-${Math.random().toString(36).slice(2)}`,
    van: 'noreply-dmarc-support@google.com',
    aan: [aan],
    onderwerp: 'Report domain: bakkerij-jan.nl Submitter: google.com',
    tekst: '',
    datum: new Date(),
    bijlagen: [{ naam: 'google.com!bakkerij-jan.nl.xml.gz', type: 'application/gzip', grootte: 0, inhoud: gzipSync(Buffer.from(xml)) }],
    ...extra,
  };
}

describe.skipIf(!hasDb)('Mail namens jou: rapporten ontvangen en verwerken', () => {
  let p: TestPlatform;
  let u: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let adres: string;
  const env = { ...process.env };

  beforeAll(async () => {
    process.env.QBICLE_ONTVANGST = 'aan';
    process.env.QBICLE_DMARC = 'aan';
    process.env.QBICLE_ONTVANGST_AUTHSERV = 'mx.qbicle.test';
    rapportControle.liveGetest = true;
    p = await createTestPlatform();
    p.ptr = async (ip) => (ip === '209.85.220.41' ? ['mail-sor-f41.google.com.'] : []);
    registreerDmarc();
    u = await loginAs(p, 'jan@bakkerij-jan.nl');
    org = (await createOrganization(p, u, { name: 'Bakkerij Jan', kind: 'klant' })).id;
    const d = await addDomain(p, u, org, { name: 'bakkerij-jan.nl' });
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE id = $1", [d.id]);
    adres = (await ontvangstAdres(p.pool, org, 'dmarc')).adres;
  });
  afterAll(async () => {
    process.env = env;
    rapportControle.liveGetest = false;
    await p?.close();
  });
  beforeEach(() => p.mailer.sent.splice(0));

  it('één adres per organisatie en dienst, herkenbaar en vernieuwbaar', async () => {
    expect(adres).toMatch(/^dmarc-[a-z0-9]{20}@rapport\.qbicle\.nl$/);
    expect((await ontvangstAdres(p.pool, org, 'dmarc')).adres).toBe(adres);
    expect(leesAdres(adres)).toMatchObject({ dienst: 'dmarc' });
    expect(leesAdres('dmarc-kort@rapport.qbicle.nl')).toBeNull();
    expect(leesAdres(adres.replace('rapport.qbicle.nl', 'elders.nl'))).toBeNull();
    const backup = await ontvangstAdres(p.pool, org, 'backup');
    expect(backup.adres).toMatch(/^backup-/);
    const org2 = (await createOrganization(p, u, { name: 'Ander', kind: 'klant' })).id;
    const oud = (await ontvangstAdres(p.pool, org2, 'dmarc')).adres;
    const nieuw = (await vernieuwOntvangstAdres(p.pool, org2, 'dmarc')).adres;
    expect(nieuw).not.toBe(oud);
    expect(await verwerkInkomend(p, bericht(oud, rapport('x', Date.now())))).toEqual([{ adres: oud, status: 'onbekend_adres' }]);
  });

  it('rapport wordt opgeslagen, afzenders herkend; hetzelfde bericht twee keer = één keer', async () => {
    const b = bericht(adres, rapport('r1', Date.now() - 20 * DAG));
    const [eerste] = await verwerkInkomend(p, b);
    expect(eerste).toMatchObject({ status: 'verwerkt' });
    expect(await verwerkInkomend(p, b)).toEqual([{ adres, status: 'dubbel' }]);
    const rijen = await p.pool.query('SELECT afzender, aantal, geslaagd, ptr FROM dmarc_rij ORDER BY aantal DESC');
    expect(rijen.rows).toEqual([
      { afzender: 'mailchimp', aantal: 310, geslaagd: false, ptr: null },
      { afzender: 'google', aantal: 42, geslaagd: true, ptr: 'mail-sor-f41.google.com' },
      { afzender: 'ip:45.137.21.9', aantal: 3, geslaagd: false, ptr: null },
    ]);
    // Zelfde rapport in een ander bericht (andere Message-ID): ook niet dubbel.
    await verwerkInkomend(p, bericht(adres, rapport('r1', Date.now() - 20 * DAG)));
    expect((await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rapport')).rows[0].n).toBe(1);
    const a = await p.pool.query('SELECT aantal_ontvangen FROM ontvangst_adres WHERE token = $1', [leesAdres(adres)!.token]);
    expect(a.rows[0].aantal_ontvangen).toBe(2);
    // Bij het begin is alles nieuw: geen melding.
    expect(p.mailer.sent).toHaveLength(0);
    // DKIM-naam uit het rapport (geslaagd, op ons eigen domein) bewaard voor de scanner; k2 is van mcsv.net, niet van ons.
    const namen = await p.pool.query('SELECT selector, bron FROM dkim_selector ORDER BY selector');
    expect(namen.rows).toEqual([{ selector: 'google', bron: 'rapport' }]);
  });

  it('forensisch rapport en rapport over een vreemd domein: genegeerd, niets bewaard', async () => {
    const voor = (await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rapport')).rows[0].n;
    const [f] = await verwerkInkomend(p, bericht(adres, rapport('f1', Date.now()), { onderwerp: 'DMARC Failure Report for bakkerij-jan.nl' }));
    expect(f).toMatchObject({ status: 'genegeerd' });
    const [v] = await verwerkInkomend(p, bericht(adres, rapport('v1', Date.now(), (x) => x.replace('<domain>bakkerij-jan.nl</domain>', '<domain>iemand-anders.nl</domain>'))));
    expect(v).toMatchObject({ status: 'genegeerd' });
    const [leeg] = await verwerkInkomend(p, bericht(adres, '', { bijlagen: [] }));
    expect(leeg).toMatchObject({ status: 'genegeerd' });
    expect((await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rapport')).rows[0].n).toBe(voor);
  });

  it('kapotte bijlage: fout, en dan mag het opnieuw', async () => {
    const b = bericht(adres, '', { bijlagen: [{ naam: 'r.xml', type: 'text/xml', grootte: 3, inhoud: Buffer.from('<feedback><a></feedback>') }] });
    expect((await verwerkInkomend(p, b))[0]).toMatchObject({ status: 'fout' });
    b.bijlagen = [{ naam: 'r.xml', type: 'text/xml', grootte: 0, inhoud: Buffer.from(rapport('r-herkans', Date.now() - 19 * DAG)) }];
    expect((await verwerkInkomend(p, b))[0]).toMatchObject({ status: 'verwerkt' });
  });

  it('overzicht: één getal, stappenplan en afzenders met status', async () => {
    p.dns.set('_dmarc.bakkerij-jan.nl', [`v=DMARC1; p=none; rua=mailto:${adres}`]);
    // Recente rapporten, zodat het getal "deze week" iets is.
    await verwerkInkomend(p, bericht(adres, rapport('r2', Date.now() - 2 * DAG)));
    const o = await getMailNamensJou(p, u.userId, org);
    expect(o.adres).toBe(adres);
    const d = o.domeinen[0]!;
    expect(d).toMatchObject({ domein: 'bakkerij-jan.nl', bevestigd: true });
    expect(d.plan).toMatchObject({ stap: 1, klaar: false });
    expect(d.afzenders.map((a) => [a.sleutel, a.status])).toEqual([
      ['mailchimp', 'vraag'],
      ['google', 'in_orde'],
      ['ip:45.137.21.9', 'vraag'],
    ]);
    expect(o.onbekendDezeWeek).toBe(2);
    expect(d.afzenders[0]!.instellen).toContain('Mailchimp');
  });

  it('antwoorden: Mailchimp is van ons (moet ingesteld), het IP-adres niet; daarna telt het niet meer', async () => {
    const d = (await getMailNamensJou(p, u.userId, org)).domeinen[0]!;
    await beoordeelAfzender(p, u, org, d.domainId, 'mailchimp', 'van_ons');
    await beoordeelAfzender(p, u, org, d.domainId, 'ip:45.137.21.9', 'niet_van_ons');
    const na = await getMailNamensJou(p, u.userId, org);
    expect(na.domeinen[0]!.afzenders.map((a) => a.status)).toEqual(['instellen', 'in_orde', 'nep']);
    expect(na.onbekendDezeWeek).toBe(0);
    expect(na.domeinen[0]!.plan.wachtOp).toContain('Mailchimp is van jullie, maar nog niet goed ingesteld.');
    const log = await p.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'dmarc.afzender_beoordeeld'`);
    expect(log.rows[0].n).toBe(2);
    await expect(beoordeelAfzender(p, u, org, d.domainId, 'bestaat-niet', 'van_ons')).rejects.toThrow();
  });

  it('de DMARC-actie volgt onze eigen controle: de klant leest nooit zelf rapporten', async () => {
    const d = (await getMailNamensJou(p, u.userId, org)).domeinen[0]!;
    const asset = (
      await p.pool.query(
        `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'domein', 'bakkerij-jan.nl', 'dns', 'primair') RETURNING id`,
        [org, d.domainId],
      )
    ).rows[0].id as string;
    const finding = (
      await p.pool.query(
        `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen)
         VALUES ($1, 'mail.dmarc', 'dmarc.p_none', 'fp-dmarc-p-none', 'vastgesteld', 'DMARC staat alleen op meekijken', '', now(), now()) RETURNING id`,
        [asset],
      )
    ).rows[0].id as string;
    const actie = async () => (await getDashboard(p, u.userId, org, undefined, { metDmarcKaart: true })).actions.find((a) => a.key === 'dmarc-aanscherpen')!;
    const gids = async () => (await getAssetOplossingen(p, u.userId, org, asset, { metDmarcKaart: true })).perBevinding.get(finding)!.gids!;

    // Rapporten met een begindatum van vóór ons adres tellen niet mee (nagemaakt?): het adres bestaat
    // in deze test pas net, dus eerst terugzetten alsof de klant het drie weken geleden instelde.
    await p.pool.query(`UPDATE ontvangst_adres SET aangemaakt_at = now() - interval '21 days' WHERE organization_id = $1`, [org]);
    // Idem het ontvangstmoment (de wachttijd telt vanaf wanneer wij rapporten echt ontvingen).
    await p.pool.query(`UPDATE dmarc_rapport SET ontvangen_at = eind_at WHERE organization_id = $1`, [org]);
    process.env.QBICLE_DMARC_VOLGENDE_STAP = 'aan';
    vergeetDmarcKaart();

    // Mailchimp is van jullie maar nog niet goed: eerst laten instellen, geen volgende stap.
    expect(await actie()).toMatchObject({ title: 'Laat Mailchimp goed instellen voor bakkerij-jan.nl', forWho: 'it-partner' });
    const g1 = await gids();
    expect(g1.wacht).toMatchObject({ naarPagina: 'mail-namens-jou' });
    expect(g1.stappen).toEqual([]);

    // Mailchimp blijkt niet van jullie: alles klopt, maar de rapporten komen van één partij. Nog wachten.
    await beoordeelAfzender(p, u, org, d.domainId, 'mailchimp', 'niet_van_ons');
    expect(await actie()).toMatchObject({ title: 'Wij kijken mee met de mail van bakkerij-jan.nl', level: 'info' });

    // Nagemaakte rapporten tellen niet als tweede partij: "Yahoo" in de XML zonder handtekening; twee
    // Authentication-Results met onze id (een meegestuurde erbij: dan vertrouwen we niets); een andere
    // authserv-id; en een gratis outlook.com-account (geldige DKIM, maar niet het vaste rapportadres).
    const nep = (x: string) => x.replace('<org_name>google.com</org_name>', '<org_name>Yahoo</org_name>');
    await verwerkInkomend(p, bericht(adres, rapport('nep-1', Date.now() - 3 * DAG, nep), { koppen: new Map() }));
    await verwerkInkomend(
      p,
      bericht(adres, rapport('nep-2', Date.now() - 3 * DAG, nep), {
        van: 'noreply-dmarc-support@google.com',
        koppen: new Map([['authentication-results', ['mx.qbicle.test; dkim=pass header.d=google.com', 'mx.qbicle.test; dkim=fail header.d=aanvaller.nl']]]),
      }),
    );
    await verwerkInkomend(p, bericht(adres, rapport('nep-3', Date.now() - 3 * DAG, nep), { koppen: new Map([['authentication-results', ['mx.aanvaller.nl; dkim=pass header.d=google.com']]]) }));
    await verwerkInkomend(p, bericht(adres, rapport('nep-4', Date.now() - 3 * DAG, nep), { van: 'iemand@outlook.com', koppen: ondertekend('outlook.com', 'iemand@outlook.com') }));
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Wij kijken mee met de mail van bakkerij-jan.nl');
    // Een echt ondertekende mail met een extra From erboven, of zonder From-kopregel: niet bewezen.
    const tweeFrom = ondertekend('google.com');
    tweeFrom.set('from', ['aanvaller@x.nl', 'noreply-dmarc-support@google.com']);
    await verwerkInkomend(p, bericht(adres, rapport('nep-6', Date.now() - 3 * DAG, nep), { koppen: tweeFrom }));
    const geenFrom = ondertekend('google.com');
    geenFrom.delete('from');
    await verwerkInkomend(p, bericht(adres, rapport('nep-7', Date.now() - 3 * DAG, nep), { koppen: geenFrom }));
    const andereFrom = ondertekend('google.com', 'iemand@google.com');
    await verwerkInkomend(p, bericht(adres, rapport('nep-8', Date.now() - 3 * DAG, nep), { koppen: andereFrom }));
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Wij kijken mee met de mail van bakkerij-jan.nl');
    // De pagina Mail namens jou volgt dezelfde regel: met maar één gecontroleerde partij geen
    // kopieerbaar strenger record, ook al zeggen alle (deels nagemaakte) rapporten dat alles klopt.
    expect((await getMailNamensJou(p, u.userId, org)).domeinen[0]!.plan.klaar).toBe(false);
    // Via de MIME-route (eigen mailserver, nog niet live getest): niet bewezen, ook al klopt alles.
    await verwerkInkomend(p, bericht(adres, rapport('nep-9', Date.now() - 3 * DAG, nep), { route: 'mime' }));
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Wij kijken mee met de mail van bakkerij-jan.nl');
    expect((await p.pool.query("SELECT count(*)::int AS n FROM dmarc_rapport WHERE rapport_id LIKE 'nep-%' AND gecontroleerd_door IS NULL")).rows[0].n).toBe(8);

    // Een tweede partij (aantoonbaar Microsoft) bevestigt het: de volgende stap kan veilig.
    await verwerkInkomend(
      p,
      bericht(adres, rapport('ms-1', Date.now() - 3 * DAG, (x) => x.replace('<org_name>google.com</org_name>', '<org_name>Outlook.com</org_name>')), {
        van: 'dmarcreport@microsoft.com',
        koppen: ondertekend('microsoft.com', 'dmarcreport@microsoft.com'),
      }),
    );
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Zet nepmail uit naam van bakkerij-jan.nl in de spam');
    expect((await getMailNamensJou(p, u.userId, org)).domeinen[0]!.plan.klaar).toBe(true);
    process.env.QBICLE_DMARC_VOLGENDE_STAP = '';
    expect((await getMailNamensJou(p, u.userId, org)).domeinen[0]!.plan.klaar).toBe(false);
    process.env.QBICLE_DMARC_VOLGENDE_STAP = 'aan';

    // Een niet-gecontroleerd rapport ziet een server die niet door de controle komt: dat houdt "kan
    // veilig" tegen (de gewone kaart), maar wordt geen vraag bovenaan Overzicht.
    await verwerkInkomend(p, bericht(adres, rapport('nep-5', Date.now() - 2 * DAG, (x) => nep(x).replaceAll('45.137.21.9', '203.0.113.7')), { koppen: new Map() }));
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Laat nepmail uit jouw naam tegenhouden');
    expect((await getMailNamensJou(p, u.userId, org)).domeinen[0]!.afzenders.some((a) => a.sleutel === 'ip:203.0.113.7' && a.status === 'vraag')).toBe(true);
    // Een nagemaakt rapport mailt de eigenaren niet over een "nieuwe afzender".
    expect(p.mailer.sent.some((m) => m.text.includes('203.0.113.7'))).toBe(false);
    await p.pool.query("DELETE FROM dmarc_rapport WHERE rapport_id = 'nep-5'");
    await p.pool.query("DELETE FROM dmarc_afzender WHERE sleutel = 'ip:203.0.113.7'");

    // Een nagemaakt rapport met dezelfde rapporteur en hetzelfde id blokkeert het echte niet.
    await verwerkInkomend(p, bericht(adres, rapport('zelfde-id', Date.now() - 2 * DAG), { koppen: new Map() }));
    await verwerkInkomend(p, bericht(adres, rapport('zelfde-id', Date.now() - 2 * DAG)));
    expect((await p.pool.query("SELECT gecontroleerd_door FROM dmarc_rapport WHERE rapport_id = 'zelfde-id'")).rows).toEqual([{ gecontroleerd_door: 'google' }]);
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Zet nepmail uit naam van bakkerij-jan.nl in de spam');
    // Zonder optie (API, export, cron): geen live DNS en de gewone kaart.
    vergeetDmarcKaart();
    const dnsSpion = vi.spyOn(p.dns, 'resolveTxt');
    const zonderOptie = (await getDashboard(p, u.userId, org)).actions.find((a) => a.key === 'dmarc-aanscherpen')!;
    expect(zonderOptie.title).toBe('Laat nepmail uit jouw naam tegenhouden');
    // Idem een asset zonder optie (de assistent): geen live DNS, geen kaart.
    const assetZonder = (await getAssetOplossingen(p, u.userId, org, asset)).perBevinding.get(finding)!.gids!;
    expect(assetZonder.regels.some((r) => r.naam === '_dmarc.bakkerij-jan.nl' && /p=quarantine/.test(r.waarde))).toBe(false);
    expect(dnsSpion).not.toHaveBeenCalled();
    dnsSpion.mockRestore();
    // "Kan veilig" uit (standaard): de gewone kaart, waarin de IT-partner zelf meekijkt.
    process.env.QBICLE_DMARC_VOLGENDE_STAP = '';
    vergeetDmarcKaart();
    expect((await actie()).title).toBe('Laat nepmail uit jouw naam tegenhouden');
    process.env.QBICLE_DMARC_VOLGENDE_STAP = 'aan';
    vergeetDmarcKaart();
    const g2 = await gids();
    expect(g2.wacht).toBeNull();
    expect(g2.voorwaarde).toBeNull();
    expect(g2.regels[0]).toMatchObject({ naam: '_dmarc.bakkerij-jan.nl', waarde: `v=DMARC1; p=quarantine; rua=mailto:${adres}` });

    // Net op quarantine gezet: wij kijken mee, ter info, zonder knop.
    p.dns.set('_dmarc.bakkerij-jan.nl', [`v=DMARC1; p=quarantine; rua=mailto:${adres}`]);
    await verwerkInkomend(p, bericht(adres, rapport('r-q', Date.now(), (x) => x.replace(/<p>none<\/p>/, '<p>quarantine</p>'))));
    vergeetDmarcKaart();
    expect(await actie()).toMatchObject({ title: 'Wij kijken mee met de mail van bakkerij-jan.nl', level: 'info' });
    expect((await gids()).wacht).toMatchObject({ naarPagina: null });
    // Zolang we rapporten niet vertrouwen (vlag uit): geen "wij kijken mee" (we beloven geen bericht
    // dat nooit komt) maar de gewone kaart met stappen voor de IT-partner, op het eigen niveau.
    process.env.QBICLE_DMARC_VOLGENDE_STAP = '';
    vergeetDmarcKaart();
    const zonder = await actie();
    expect(zonder.title).toBe('Laat nepmail uit jouw naam tegenhouden');
    expect(zonder.level).not.toBe('info');
    // Zonder afzendercontrole (QBICLE_ONTVANGST_AUTHSERV) blijft "kan veilig" uit, wat de vlag ook zegt.
    expect(dmarcVolgendeStapAan({ QBICLE_DMARC_VOLGENDE_STAP: 'aan' })).toBe(false);
    expect(dmarcVolgendeStapAan({ QBICLE_DMARC_VOLGENDE_STAP: 'aan', QBICLE_ONTVANGST_AUTHSERV: 'mx.qbicle.test' })).toBe(true);
    // Een authserv-id zonder punt (kort, algemeen woord) telt niet.
    expect(dmarcVolgendeStapAan({ QBICLE_DMARC_VOLGENDE_STAP: 'aan', QBICLE_ONTVANGST_AUTHSERV: 'brevo' })).toBe(false);
    // Zonder de vergrendeling in de code los (na de live-test met Brevo) helpen de variabelen niet.
    rapportControle.liveGetest = false;
    expect(dmarcVolgendeStapAan({ QBICLE_DMARC_VOLGENDE_STAP: 'aan', QBICLE_ONTVANGST_AUTHSERV: 'mx.qbicle.test' })).toBe(false);
    rapportControle.liveGetest = true;
    // Rapport over een periode in de toekomst (of veel te lang): niet opgeslagen, telt nergens mee.
    const rijenVoor = (await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rij')).rows[0].n as number;
    await verwerkInkomend(p, bericht(adres, rapport('r-2099', Date.UTC(2099, 0, 1))));
    expect((await p.pool.query("SELECT count(*)::int AS n FROM dmarc_rapport WHERE rapport_id = 'r-2099'")).rows[0].n).toBe(0);
    expect((await p.pool.query('SELECT count(*)::int AS n FROM dmarc_rij')).rows[0].n).toBe(rijenVoor);
    process.env.QBICLE_DMARC_VOLGENDE_STAP = 'aan';
    vergeetDmarcKaart();

    // Vlag uit: de gewone tekst, zonder vaktermen en zonder controle-opdracht voor de klant.
    process.env.QBICLE_DMARC = '';
    expect((await actie()).title).toBe('Laat nepmail uit jouw naam tegenhouden');
    const g3 = await gids();
    expect(g3).toMatchObject({ technisch: true, voorwaarde: null, wacht: null });
    process.env.QBICLE_DMARC = 'aan';

    // Een assetpagina bekijken maakt geen ontvangstadres aan.
    const org2 = (await createOrganization(p, u, { name: 'Bakkerij Twee', kind: 'klant' })).id;
    const d2 = await addDomain(p, u, org2, { name: 'bakkerij-twee.nl' });
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE id = $1", [d2.id]);
    const a2 = (await p.pool.query(`INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'domein', 'bakkerij-twee.nl', 'dns', 'primair') RETURNING id`, [org2, d2.id])).rows[0].id as string;
    const f2 = (await p.pool.query(`INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'mail.dmarc', 'dmarc.missing', 'fp-dmarc-2', 'vastgesteld', 'DMARC staat niet aan', '', now(), now()) RETURNING id`, [a2])).rows[0].id as string;
    const g4 = (await getAssetOplossingen(p, u.userId, org2, a2, { metDmarcKaart: true })).perBevinding.get(f2)!.gids!;
    expect(g4.regels[0]!.waarde).not.toContain('rapport.qbicle.nl');
    expect((await p.pool.query('SELECT count(*)::int AS n FROM ontvangst_adres WHERE organization_id = $1', [org2])).rows[0].n).toBe(0);

    // Adres al weken oud maar nog geen enkel rapport: niet "alle mail komt goed aan" (niets gemeten).
    const adres2 = (await ontvangstAdres(p.pool, org2, 'dmarc')).adres;
    await p.pool.query(`UPDATE ontvangst_adres SET aangemaakt_at = now() - interval '30 days' WHERE organization_id = $1`, [org2]);
    p.dns.set('_dmarc.bakkerij-twee.nl', [`v=DMARC1; p=none; rua=mailto:${adres2}`]);
    const twee = (await getMailNamensJou(p, u.userId, org2)).domeinen[0]!;
    expect(twee.plan).toMatchObject({ stap: 1, klaar: false, label: 'Wacht op rapporten' });

    p.dns.set('_dmarc.bakkerij-jan.nl', [`v=DMARC1; p=none; rua=mailto:${adres}`]);
    await beoordeelAfzender(p, u, org, d.domainId, 'mailchimp', 'van_ons');
    await p.pool.query(`DELETE FROM dmarc_rapport WHERE rapporteur = 'outlook.com'`);
    delete process.env.QBICLE_DMARC_VOLGENDE_STAP;
    vergeetDmarcKaart();
    await p.pool.query('DELETE FROM finding WHERE id = $1', [finding]);
    await p.pool.query('DELETE FROM asset WHERE id = $1', [asset]);
  });

  it('een antwoord tijdens een trage opvraging start geen tweede opvraging', async () => {
    const d = (await getMailNamensJou(p, u.userId, org)).domeinen[0]!;
    vergeetDmarcKaart();
    let los: () => void = () => {};
    const traag = vi.spyOn(p.dns, 'resolveTxt').mockImplementation(() => new Promise<string[]>((klaar) => (los = () => klaar([`v=DMARC1; p=none; rua=mailto:${adres}`]))));
    expect(await dmarcKaartVanDomein(p, org, d.domainId, adres, 20)).toBeNull(); // te traag: gewone tekst
    vergeetDmarcKaart(d.domainId); // zoals na "is dit van jullie?"
    expect(await dmarcKaartVanDomein(p, org, d.domainId, adres, 20)).toBeNull();
    expect(await dmarcKaartVanDomein(p, org, d.domainId, adres, 20)).toBeNull();
    expect(traag).toHaveBeenCalledTimes(1);
    los();
    traag.mockRestore();
    await new Promise((r) => setTimeout(r, 50));
    vergeetDmarcKaart();
  });

  it('nieuwe onbekende afzender na de inleerperiode: één melding per mail, één keer', async () => {
    const nieuw = (x: string) =>
      x.replace('<source_ip>45.137.21.9</source_ip>', '<source_ip>91.200.12.34</source_ip>').replace('<count>3</count>', '<count>17</count>');
    // Inleerperiode voorbij: de eerste rapporten kwamen tien dagen geleden binnen.
    await p.pool.query(`UPDATE dmarc_rapport SET ontvangen_at = now() - interval '10 days'`);
    await verwerkInkomend(p, bericht(adres, rapport('r3', Date.now() - DAG, nieuw)));
    expect(p.mailer.sent).toHaveLength(1);
    expect(p.mailer.sent[0]).toMatchObject({ to: 'jan@bakkerij-jan.nl', subject: 'Nieuwe afzender verstuurt mail namens bakkerij-jan.nl' });
    expect(p.mailer.sent[0]!.text).toContain('91.200.12.34');
    expect(p.mailer.sent[0]!.text).toContain('/mail-namens-jou');
    await verwerkInkomend(p, bericht(adres, rapport('r4', Date.now(), nieuw)));
    expect(p.mailer.sent).toHaveLength(1);
  });

  it('een nagemaakt rapport vooraf onderdrukt de melding bij het echte rapport niet, en hernoemt niets', async () => {
    const ip = (x: string) =>
      x.replace('<source_ip>45.137.21.9</source_ip>', '<source_ip>91.200.12.77</source_ip>').replace('<count>3</count>', '<count>9</count>');
    await p.pool.query(`UPDATE dmarc_rapport SET ontvangen_at = now() - interval '10 days'`);
    // Eerst nagemaakt (geen controle): de rij bestaat dan al, maar er gaat geen mail uit.
    await verwerkInkomend(p, bericht(adres, rapport('vooraf-nep', Date.now() - DAG, ip), { koppen: new Map() }));
    expect(p.mailer.sent).toHaveLength(0);
    expect((await p.pool.query("SELECT eerst_gecontroleerd_at FROM dmarc_afzender WHERE sleutel = 'ip:91.200.12.77'")).rows).toEqual([{ eerst_gecontroleerd_at: null }]);
    // Dan het echte, gecontroleerde rapport: toch een melding.
    await verwerkInkomend(p, bericht(adres, rapport('vooraf-echt', Date.now() - DAG, ip)));
    expect(p.mailer.sent).toHaveLength(1);
    expect(p.mailer.sent[0]!.text).toContain('91.200.12.77');
    // Een later nagemaakt rapport overschrijft de naam uit het gecontroleerde rapport niet.
    const naam = (await p.pool.query("SELECT naam FROM dmarc_afzender WHERE sleutel = 'ip:91.200.12.77'")).rows[0].naam;
    await p.pool.query("UPDATE dmarc_afzender SET naam = 'uit gecontroleerd' WHERE sleutel = 'ip:91.200.12.77'");
    await verwerkInkomend(p, bericht(adres, rapport('later-nep', Date.now(), ip), { koppen: new Map() }));
    expect((await p.pool.query("SELECT naam FROM dmarc_afzender WHERE sleutel = 'ip:91.200.12.77'")).rows[0].naam).toBe('uit gecontroleerd');
    expect(naam).toBeTruthy();
  });

  it('dienst zonder verwerker of met een crashende verwerker: geen crash van de ontvangst', async () => {
    const backup = (await ontvangstAdres(p.pool, org, 'backup')).adres;
    verwijderVerwerker('backup');
    expect((await verwerkInkomend(p, bericht(backup, '')))[0]).toMatchObject({ status: 'genegeerd' });
    registreerVerwerker('backup', async () => {
      throw new Error('kapot');
    });
    expect((await verwerkInkomend(p, bericht(backup, '')))[0]).toMatchObject({ status: 'fout', reden: 'kapot' });
    verwijderVerwerker('backup');
  });

  it('vlag uit: verwerker doet niets', async () => {
    process.env.QBICLE_DMARC = '';
    expect((await verwerkInkomend(p, bericht(adres, rapport('r9', Date.now()))))[0]).toMatchObject({ status: 'genegeerd' });
    process.env.QBICLE_DMARC = 'aan';
  });
});
