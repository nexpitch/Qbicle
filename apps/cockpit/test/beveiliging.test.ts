import { SecretBox } from '@qbicle/devices';
import { SYSTEM_ACTOR } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createCockpit, ipAllowed } from '../src/app.tsx';
import { addStaff, authenticateStaff, DEFAULT_COCKPIT_CONFIG, requestStaffLink, staffLogin, verifyStaffMfa, type Cockpit } from '../src/core/staff.ts';

describe('IP-toegang tot de cockpit', () => {
  it('kent exacte adressen en IPv4-reeksen', () => {
    expect(ipAllowed('203.0.113.7', ['203.0.113.7'])).toBe(true);
    expect(ipAllowed('::ffff:203.0.113.7', ['203.0.113.0/24'])).toBe(true);
    expect(ipAllowed('10.1.2.3', ['10.0.0.0/8'])).toBe(true);
    expect(ipAllowed('11.1.2.3', ['10.0.0.0/8'])).toBe(false);
    expect(ipAllowed('2001:db8::1', ['2001:db8::1'])).toBe(true);
    expect(ipAllowed(null, ['10.0.0.0/8'])).toBe(false);
    expect(ipAllowed('10.1.2.3', ['10.0.0.0/99'])).toBe(false);
  });
});

describe.skipIf(!hasDb)('cockpit-beveiliging (S1, S2)', () => {
  let p: TestPlatform;
  let cockpit: Cockpit;
  const ORIGIN = 'https://cockpit.qbicle.test';
  beforeAll(async () => {
    p = await createTestPlatform();
    cockpit = { p, config: { ...DEFAULT_COCKPIT_CONFIG, origin: ORIGIN }, box: new SecretBox({ currentId: 't', keys: new Map([['t', Buffer.alloc(32, 7)]]) }) };
    await addStaff(cockpit, 'erik@qbicle.test', 'beheerder', { ...SYSTEM_ACTOR, kind: 'medewerker' });
  });
  afterAll(async () => p?.close());

  it('S1: een ander kan je niet buitensluiten door links voor jouw adres aan te vragen', async () => {
    const attacker = { userId: null, ip: '198.51.100.9' };
    for (let i = 0; i < 5; i++) await requestStaffLink(cockpit, 'erik@qbicle.test', attacker);
    await expect(requestStaffLink(cockpit, 'erik@qbicle.test', attacker)).rejects.toMatchObject({ code: 'te_veel_verzoeken' });
    const before = p.mailer.sent.length;
    await requestStaffLink(cockpit, 'erik@qbicle.test', { userId: null, ip: '203.0.113.7' });
    expect(p.mailer.sent.length).toBe(before + 1);
  });

  it('S2: achter de proxy telt het adres dat de eigen proxy toevoegt, en de toegangslijst gebruikt dat', async () => {
    const app = createCockpit(cockpit, { secureCookies: true, trustProxy: true, allowIps: ['203.0.113.0/24'] });
    // De bezoeker zet zelf een toegestaan adres vooraan; de proxy voegt het echte adres achteraan toe.
    const spoofed = await app.request('/inloggen', { headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.9' } });
    expect(spoofed.status).toBe(404);
    const ok = await app.request('/inloggen', { headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' } });
    expect(ok.status).toBe(200);
  });

  it('een sessie zonder MFA leeft niet langer dan een inloglink', async () => {
    await addStaff(cockpit, 'kort@qbicle.test', 'lezer', { ...SYSTEM_ACTOR, kind: 'medewerker' });
    await requestStaffLink(cockpit, 'kort@qbicle.test', { userId: null, ip: '203.0.113.20' });
    const token = /#token=(qcl_[A-Za-z0-9_-]+)/.exec(p.mailer.sent.at(-1)!.text)![1]!;
    const r = await staffLogin(cockpit, token, { userId: null, ip: '203.0.113.20' });
    const minuten = (r.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minuten).toBeGreaterThan(DEFAULT_COCKPIT_CONFIG.loginTokenMinutes - 1);
    expect(minuten).toBeLessThanOrEqual(DEFAULT_COCKPIT_CONFIG.loginTokenMinutes + 0.1);
  });

  it('MFA-codes raden heeft ook een grens per dag', async () => {
    await addStaff(cockpit, 'raden@qbicle.test', 'lezer', { ...SYSTEM_ACTOR, kind: 'medewerker' });
    await requestStaffLink(cockpit, 'raden@qbicle.test', { userId: null, ip: '203.0.113.21' });
    const token = /#token=(qcl_[A-Za-z0-9_-]+)/.exec(p.mailer.sent.at(-1)!.text)![1]!;
    const r = await staffLogin(cockpit, token, { userId: null, ip: '203.0.113.21' });
    const s = (await authenticateStaff(cockpit, r.sessionToken))!;
    await p.pool.query(`UPDATE staff_member SET totp_secret_sealed = $2 WHERE user_id = $1`, [s.user.id, cockpit.box.seal('JBSWY3DPEHPK3PXP', { organizationId: 'qbicle-cockpit', sourceId: `totp:${s.user.id}` })]);
    // Na elke 6 pogingen het venster van 15 minuten leegmaken (alsof er tijd verstreken is); de daggrens blijft staan.
    let pogingen = 0;
    for (let i = 0; i < 30; i++) {
      const e = await verifyStaffMfa(cockpit, s, '000000', { userId: null, ip: '203.0.113.21' }).catch((x) => x);
      if (e?.code === 'te_veel_verzoeken') {
        const dag = await p.pool.query(`SELECT count(*)::int AS n FROM rate_limit_hit WHERE bucket = 'cockpit-mfa-user-dag'`);
        if (dag.rows[0].n >= 20) {
          expect(pogingen).toBe(20);
          return;
        }
        await p.pool.query(`DELETE FROM rate_limit_hit WHERE bucket = 'cockpit-mfa-user'`);
        continue;
      }
      pogingen++;
    }
    throw new Error('Geen daggrens op MFA-pogingen');
  });
});
