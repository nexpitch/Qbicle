import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  backupAan,
  backupBerichtVoorPartner,
  backupBewijsVoorStand,
  beoordeelBackups,
  bewaarBackupMelding,
  duur,
  herkenBackupMail,
  many,
  one,
  statusUit,
  termijnen,
  type BackupMelding,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';

const NU = new Date('2026-12-10T08:00:00Z');
const uurGeleden = (u: number) => new Date(NU.getTime() - u * 3_600_000);
const m = (taak: string, status: BackupMelding['status'], uur: number, pakket: BackupMelding['pakket'] = 'veeam'): BackupMelding => ({
  pakket,
  taak,
  status,
  onderwerp: `[${status}] ${taak}`,
  gemeldOp: uurGeleden(uur),
});

describe('back-up-bewijs: vlag', () => {
  it('standaard uit; aan voor iedereen of per organisatie', () => {
    expect(backupAan('o1', {})).toBe(false);
    expect(backupAan('o1', { QBICLE_BACKUP: 'uit' })).toBe(false);
    expect(backupAan('o1', { QBICLE_BACKUP: 'aan' })).toBe(true);
    expect(backupAan('o1', { QBICLE_BACKUP: 'o2, o1' })).toBe(true);
    expect(backupAan('o3', { QBICLE_BACKUP: 'o2,o1' })).toBe(false);
    expect(backupAan(null, { QBICLE_BACKUP: 'o1' })).toBe(false);
  });
});

describe('back-up-bewijs: mails herkennen', () => {
  const geval = (van: string, onderwerp: string, tekst = '') => herkenBackupMail({ van, onderwerp, tekst });

  it('Veeam: status tussen haken, taaknaam zonder tellers', () => {
    expect(geval('veeam@kantoor.nl', '[Success] Dagelijkse back-up server (3 VMs)')).toEqual({ pakket: 'veeam', status: 'geslaagd', taak: 'Dagelijkse server' });
    expect(geval('veeam@kantoor.nl', '[Warning] Dagelijkse back-up server (3 VMs)').status).toBe('waarschuwing');
    expect(geval('veeam@kantoor.nl', '[Failed] Dagelijkse back-up server (3 VMs) 1 of 3 VMs processed').status).toBe('mislukt');
    expect(geval('veeam@kantoor.nl', '[Success] Dagelijkse back-up server (3 VMs)').taak).toBe(geval('x', 'FW: [Failed] Dagelijkse back-up server (2 VMs)', 'Veeam').taak);
  });

  it('Acronis', () => {
    expect(geval('noreply@acronis.com', 'Backup succeeded: Laptop-Fien')).toMatchObject({ pakket: 'acronis', status: 'geslaagd', taak: 'Laptop Fien' });
    expect(geval('noreply@acronis.com', 'Backup failed: Laptop-Fien')).toMatchObject({ pakket: 'acronis', status: 'mislukt', taak: 'Laptop Fien' });
    expect(geval('noreply@acronis.com', 'Backup succeeded with warnings: Laptop-Fien').status).toBe('waarschuwing');
  });

  it('Synology in het Nederlands en Engels', () => {
    expect(geval('nas@kantoor.nl', '[KantoorNAS] Back-uptaak Documenten op KantoorNAS is voltooid', 'Hyper Backup')).toMatchObject({
      pakket: 'synology',
      status: 'geslaagd',
    });
    expect(geval('nas@kantoor.nl', '[KantoorNAS] Back-uptaak Documenten op KantoorNAS is mislukt', 'Hyper Backup').status).toBe('mislukt');
    expect(geval('nas@kantoor.nl', 'Backup task Documents on KantoorNAS has partially completed', 'Synology').status).toBe('waarschuwing');
    expect(geval('nas@kantoor.nl', '[KantoorNAS] Back-uptaak Documenten op KantoorNAS is voltooid', 'Hyper Backup').taak).toBe('Documenten KantoorNAS');
  });

  it('QNAP en MSP360', () => {
    expect(geval('nas@kantoor.nl', '[HBS] Job "Kantoor naar cloud" finished')).toMatchObject({ pakket: 'qnap', status: 'geslaagd', taak: 'Kantoor naar cloud' });
    expect(geval('alerts@msp360.com', "Backup plan 'Server dagelijks' completed successfully")).toMatchObject({ pakket: 'msp360', status: 'geslaagd', taak: 'Server dagelijks' });
    expect(geval('alerts@msp360.com', "Backup plan 'Server dagelijks' failed")).toMatchObject({ status: 'mislukt' });
  });

  it('tellers met nul zijn geen fout', () => {
    expect(statusUit('Backup completed. Errors: 0, Warnings: 0')).toBe('geslaagd');
    expect(statusUit('Backup completed, 0 failed')).toBe('geslaagd');
    expect(statusUit('Backup completed, 2 failed')).toBe('mislukt');
  });

  it('onbekend als het onderwerp niets zegt; bij een bekend pakket kijken we in het begin van de tekst', () => {
    expect(geval('iemand@kantoor.nl', 'Even een vraag').status).toBe('onbekend');
    expect(geval('noreply@acronis.com', 'Rapport', 'Acronis Cyber Protect\nBackup succeeded for Laptop-Fien').status).toBe('geslaagd');
    // Bij een onbekend pakket lezen we de tekst niet: dan is het geen back-upmail.
    expect(geval('nieuwsbrief@winkel.nl', 'Nieuws', 'Bestelling succesvol afgerond').status).toBe('onbekend');
  });
});

describe('back-up-bewijs: oordeel', () => {
  it('geen mails: niet gecontroleerd, nooit in orde', () => {
    const o = beoordeelBackups([], NU);
    expect(o).toMatchObject({ niveau: 'unk', label: 'Niet gecontroleerd', gecontroleerd: false, getal: '–' });
    expect(o.zin).toContain('niet hetzelfde als in orde');
  });

  it('alleen onherkende mails: niet gecontroleerd, met het aantal', () => {
    const o = beoordeelBackups([m('Vraag', 'onbekend', 2)], NU);
    expect(o).toMatchObject({ niveau: 'unk', nietHerkend: 1, gecontroleerd: false });
    expect(o.zin).toContain('één mail');
  });

  it('gisteravond gelukt: groen, één getal in uren', () => {
    const o = beoordeelBackups([m('Server', 'geslaagd', 9), m('Server', 'geslaagd', 33)], NU);
    expect(o).toMatchObject({ niveau: 'ok', getal: '9', eenheid: 'uur geleden', label: 'Back-up gelukt' });
    expect(o.zin).toBe('Laatste geslaagde back-up: 9 uur geleden.');
  });

  it('al 4 dagen niets gelukt: rood, met de taak erbij', () => {
    const o = beoordeelBackups([m('server', 'mislukt', 10), m('server', 'mislukt', 34), m('server', 'geslaagd', 100)], NU);
    expect(o).toMatchObject({ niveau: 'crit', getal: '4', eenheid: 'dagen geen back-up', label: 'Back-up mislukt' });
    expect(o.zin).toBe('Al 4 dagen geen melding van een geslaagde back-up van server.');
  });

  it('niets meer gemeld: rood, maar we zeggen niet dat de back-up mislukte', () => {
    const o = beoordeelBackups([m('Server', 'geslaagd', 100), m('Server', 'geslaagd', 124)], NU);
    expect(o).toMatchObject({ niveau: 'crit', label: 'Geen back-up gemeld' });
    expect(o.zin).toBe('Al 4 dagen geen melding van een geslaagde back-up van Server.');
  });

  it('nog nooit gelukt: rood', () => {
    const o = beoordeelBackups([m('Server', 'mislukt', 5)], NU);
    expect(o).toMatchObject({ niveau: 'crit', getal: '0' });
    expect(o.zin).toContain('Nog geen melding van een geslaagde back-up');
  });

  it('laatste poging mislukt maar vorige nacht goed: let op', () => {
    const o = beoordeelBackups([m('Server', 'mislukt', 1), m('Server', 'geslaagd', 20)], NU);
    expect(o.niveau).toBe('warn');
    expect(o.zin).toContain('laatste poging van Server mislukte');
    expect(o.zin).not.toMatch(/nog wel goed/);
  });

  it('met waarschuwing gelukt: telt als back-up, maar let op', () => {
    const o = beoordeelBackups([m('Server', 'waarschuwing', 6)], NU);
    expect(o).toMatchObject({ niveau: 'warn', getal: '6' });
  });

  it('meerdere taken: de ergste bepaalt de kleur, het getal is de oudste laatste geslaagde', () => {
    const o = beoordeelBackups([m('Server', 'geslaagd', 3), m('Laptop', 'geslaagd', 20), m('NAS', 'geslaagd', 30, 'synology')], NU);
    expect(o).toMatchObject({ niveau: 'ok', getal: '30' });
    expect(o.zin).toContain('Alle 3 back-uptaken');
    const slecht = beoordeelBackups([m('Server', 'geslaagd', 3), m('Laptop', 'geslaagd', 80)], NU);
    expect(slecht.niveau).toBe('crit');
    expect(slecht.taken[0]!.taak).toBe('Laptop');
  });

  it('wekelijkse back-up: rekent met het eigen ritme, niet met elke dag', () => {
    const wekelijks = [m('Archief', 'geslaagd', 120), m('Archief', 'geslaagd', 288), m('Archief', 'geslaagd', 456), m('Archief', 'geslaagd', 624)];
    expect(beoordeelBackups(wekelijks, NU).niveau).toBe('ok');
    expect(termijnen(168)).toEqual({ letOp: 252, rood: 504 });
    expect(termijnen(null)).toEqual({ letOp: 36, rood: 72 });
  });

  it('taken die 30 dagen niet meer meldden, vallen weg', () => {
    const o = beoordeelBackups([m('Server', 'geslaagd', 5), m('Oude server', 'mislukt', 24 * 40)], NU);
    expect(o.taken.map((t) => t.taak)).toEqual(['Server']);
    expect(o.niveau).toBe('ok');
  });

  it('duur in gewone taal', () => {
    expect(duur(30 * 60_000).tekst).toBe('30 minuten');
    expect(duur(60_000).tekst).toBe('1 minuut');
    expect(duur(47 * 3_600_000).tekst).toBe('47 uur');
    expect(duur(4 * 86_400_000).tekst).toBe('4 dagen');
  });

  it('bericht voor de IT-partner noemt het adres en dat we geen bijlagen lezen', () => {
    const b = backupBerichtVoorPartner('backup-abc@rapport.qbicle.nl', 'Kapsalon Fien');
    expect(b.onderwerp).toContain('Kapsalon Fien');
    expect(b.tekst).toContain('backup-abc@rapport.qbicle.nl');
    expect(b.tekst).toContain('geen bijlagen');
  });
});

describe.skipIf(!hasDb)('back-up-bewijs: opslaan', () => {
  let p: TestPlatform;
  let org: string;
  const vorige = process.env.QBICLE_BACKUP;

  beforeAll(async () => {
    p = await createTestPlatform();
    org = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Kapsalon Fien', 'klant') RETURNING id`))!.id;
  });
  beforeEach(() => {
    process.env.QBICLE_BACKUP = org;
  });
  afterAll(async () => {
    if (vorige === undefined) delete process.env.QBICLE_BACKUP;
    else process.env.QBICLE_BACKUP = vorige;
    await p?.close();
  });

  const bericht = (id: string, onderwerp: string, uur: number) => ({
    berichtId: id,
    organisatieId: org,
    van: 'veeam@kapsalon-fien.nl',
    onderwerp,
    tekst: 'Geheime servernaam SRV-FIEN-01 en de naam van een medewerker',
    datum: uurGeleden(uur),
  });

  it('vlag uit: niets bewaard', async () => {
    process.env.QBICLE_BACKUP = 'uit';
    const r = await bewaarBackupMelding(p.pool, bericht('<a@x>', '[Success] Server', 2), NU);
    expect(r.status).toBe('genegeerd');
    expect((await one<{ n: number }>(p.pool, 'SELECT count(*)::int AS n FROM backup_melding'))!.n).toBe(0);
    expect(await backupBewijsVoorStand(p.pool, org, NU)).toBeNull();
  });

  it('bewaart alleen pakket, taak, status en onderwerp; dezelfde mail twee keer telt één keer', async () => {
    expect((await bewaarBackupMelding(p.pool, bericht('<a@x>', '[Success] Server', 9), NU)).status).toBe('verwerkt');
    expect((await bewaarBackupMelding(p.pool, bericht('<a@x>', '[Success] Server', 9), NU)).status).toBe('genegeerd');
    const rijen = await many<Record<string, unknown>>(p.pool, 'SELECT * FROM backup_melding WHERE organization_id = $1', [org]);
    expect(rijen).toHaveLength(1);
    expect(rijen[0]).toMatchObject({ pakket: 'veeam', taak: 'Server', status: 'geslaagd', onderwerp: '[Success] Server' });
    expect(JSON.stringify(rijen)).not.toContain('SRV-FIEN-01');
  });

  it('een te lang onderwerp wordt ingekort; een datum in de toekomst wordt het ontvangstmoment', async () => {
    await bewaarBackupMelding(p.pool, { ...bericht('<lang@x>', `[Success] ${'x'.repeat(400)}`, 0), datum: new Date(NU.getTime() + 5 * 86_400_000) }, NU);
    const r = (await one<{ onderwerp: string; taak: string; gemeld_op: Date }>(p.pool, `SELECT onderwerp, taak, gemeld_op FROM backup_melding WHERE bericht_id = '<lang@x>'`))!;
    expect(r.onderwerp.length).toBeLessThanOrEqual(200);
    expect(r.taak.length).toBeLessThanOrEqual(80);
    expect(r.gemeld_op.getTime()).toBe(NU.getTime());
    await p.pool.query(`DELETE FROM backup_melding WHERE bericht_id = '<lang@x>'`);
  });

  it('voor de pdf: het oordeel zodra er een herkende melding is', async () => {
    const o = await backupBewijsVoorStand(p.pool, org, NU);
    expect(o).toMatchObject({ niveau: 'ok', getal: '9', gecontroleerd: true });
  });

  it('na 90 dagen opgeruimd', async () => {
    await p.pool.query(`INSERT INTO backup_melding (organization_id, bericht_id, pakket, taak, status, onderwerp, gemeld_op) VALUES ($1, 'oud', 'veeam', 'Server', 'geslaagd', 'x', $2)`, [
      org,
      new Date(NU.getTime() - 100 * 86_400_000),
    ]);
    await bewaarBackupMelding(p.pool, bericht('<b@x>', '[Failed] Server', 1), NU);
    expect(await one(p.pool, `SELECT 1 FROM backup_melding WHERE bericht_id = 'oud'`)).toBeUndefined();
  });

  it('andere organisaties zien elkaars meldingen niet', async () => {
    const ander = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Bakkerij Jan', 'klant') RETURNING id`))!.id;
    process.env.QBICLE_BACKUP = 'aan';
    expect(await backupBewijsVoorStand(p.pool, ander, NU)).toBeNull();
  });
});
