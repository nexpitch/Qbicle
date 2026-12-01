import { generateKeyPairSync } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { controleerScanopdracht } from '@qbicle/devices';
import {
  acceptInvitation,
  createOrganization,
  extractToken,
  geefScanopdracht,
  getNetwerk,
  inviteMember,
  koppelConnector,
  listAudit,
  listNetwerken,
  maakNetwerk,
  nieuweNetwerkCode,
  ontvangConnectorOverzicht,
  trekNetwerkScanopdrachtIn,
  verwijderNetwerk,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const GATEWAY = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const OVERZICHT = {
  versie: 1,
  connectorVersie: '0.1.0',
  gemetenOp: '2026-12-01T10:00:00Z',
  netwerk: { subnet: '192.168.2.0/24', gateway: '192.168.2.254', wanIps: ['84.1.2.3'], modem: { fabrikant: 'ZTE', provider: 'KPN' }, upnpAan: true, poortenUitgelezen: true, poorten: [] },
  zoeken: 'meekijken',
  apparaten: [
    { id: '0123456789abcdef', type: 'Printer', zekerheid: 'Vastgesteld', fabrikant: 'Brother', ip: '192.168.2.30', macPrefix: '00:1b:a9', bronnen: ['ARP-tabel'], redenen: [], risico: 'geen', bevindingen: [], mac: '00:1b:a9:aa:bb:cc' },
    { id: 'fedcba9876543210', type: 'Camera', zekerheid: 'Vermoedelijk', ip: '192.168.2.40', bronnen: ['ARP-tabel'], redenen: [], risico: 'hoog', bevindingen: ['Beheerpoort open naar internet'] },
  ],
  meldingen: [],
};

describe.skipIf(!hasDb)('Qbicle Connector koppelen en ontvangen', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let lezer: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let netId: string;
  let sleutel: string;
  const t0 = new Date('2026-12-01T10:00:00Z');
  const keys = generateKeyPairSync('ed25519');
  const priv = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pub = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  beforeAll(async () => {
    process.env.QBICLE_CONNECTOR = 'aan';
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eigenaar@bakker.nl');
    lezer = await loginAs(p, 'lezer@bakker.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Bakker BV', kind: 'klant' })).id;
    await inviteMember(p, eigenaar, org, { email: lezer.email, role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last(lezer.email)!.text, 'qbu_')!);
  });
  beforeEach(() => {
    process.env.QBICLE_CONNECTOR = 'aan';
  });
  afterEach(() => {
    delete process.env.QBICLE_CONNECTOR_TEKENSLEUTEL;
  });
  afterAll(async () => {
    delete process.env.QBICLE_CONNECTOR;
    await p?.close();
  });

  it('achter de vlag: zonder QBICLE_CONNECTOR=aan bestaat het niet', async () => {
    delete process.env.QBICLE_CONNECTOR;
    await expect(listNetwerken(p, eigenaar.userId, org)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(koppelConnector(p, { code: 'QB-AAAAA-AAAAA', subnet: '192.168.2.0/24', gateway: GATEWAY }, '198.51.100.1')).rejects.toMatchObject({ code: 'niet_gevonden' });
  });

  it('netwerk toevoegen: alleen beheerders; code 24 uur geldig', async () => {
    await expect(maakNetwerk(p, lezer, org, { naam: 'Kantoor' }, t0)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(maakNetwerk(p, eigenaar, org, { naam: '  ' }, t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    const n = await maakNetwerk(p, eigenaar, org, { naam: 'Kantoor Utrecht' }, t0);
    netId = n.id;
    expect(n.verlooptOp.getTime() - t0.getTime()).toBe(24 * 3600_000);
    const lijst = await listNetwerken(p, lezer.userId, org, t0);
    expect(lijst).toMatchObject({ magBeheren: false, magScanopdracht: false, netwerken: [{ naam: 'Kantoor Utrecht', status: 'wacht' }] });
    // Verlopen code werkt niet.
    await expect(koppelConnector(p, { code: n.code, subnet: '192.168.2.0/24', gateway: GATEWAY }, '198.51.100.1', new Date(t0.getTime() + 25 * 3600_000))).rejects.toMatchObject({
      code: 'niet_gevonden',
    });
  });

  it('koppelen: alleen een eigen netwerk; code is eenmalig', async () => {
    const { code } = await nieuweNetwerkCode(p, eigenaar, org, netId, t0);
    await expect(koppelConnector(p, { code, subnet: '8.8.8.0/24', gateway: GATEWAY }, '198.51.100.1', t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(koppelConnector(p, { code, subnet: '10.0.0.0/8', gateway: GATEWAY }, '198.51.100.1', t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    const r = await koppelConnector(p, { code: code.toLowerCase(), subnet: '192.168.2.0/24', gateway: GATEWAY, connectorVersie: '0.1.0' }, '198.51.100.1', t0);
    expect(r).toMatchObject({ connectorId: netId, organisatie: 'Bakker BV', netwerk: 'Kantoor Utrecht' });
    expect(r.sleutel).toMatch(/^qbc_/);
    sleutel = r.sleutel;
    await expect(koppelConnector(p, { code, subnet: '192.168.2.0/24', gateway: GATEWAY }, '198.51.100.1', t0)).rejects.toMatchObject({ code: 'niet_gevonden' });
    expect(await getNetwerk(p, lezer.userId, org, netId, t0)).toMatchObject({ status: 'gekoppeld', subnet: '192.168.2.0/24', overzicht: null });
  });

  it('overzicht ontvangen: alleen verwachte velden (geen MAC); niet vaker dan eens per 10 minuten', async () => {
    const a = await ontvangConnectorOverzicht(p, sleutel, OVERZICHT, t0);
    expect(a.scanopdracht).toBeUndefined();
    const n = await getNetwerk(p, lezer.userId, org, netId, t0);
    expect(n.overzicht!.apparaten).toHaveLength(2);
    expect(JSON.stringify(n.overzicht)).not.toContain('00:1b:a9:aa:bb:cc');
    expect(n.overzicht!.netwerk.modem).toEqual({ fabrikant: 'ZTE', provider: 'KPN' });
    await expect(ontvangConnectorOverzicht(p, sleutel, OVERZICHT, new Date(t0.getTime() + 60_000))).rejects.toMatchObject({ code: 'te_veel_verzoeken' });
    await expect(ontvangConnectorOverzicht(p, 'qbc_' + 'a'.repeat(43), OVERZICHT, t0)).rejects.toMatchObject({ code: 'niet_ingelogd' });
    await expect(ontvangConnectorOverzicht(p, sleutel, { versie: 1 }, new Date(t0.getTime() + 3600_000))).rejects.toMatchObject({ code: 'ongeldige_invoer' });
  });

  it('scanopdracht: alleen beheerder, met akkoord en tekensleutel; de Connector kan hem controleren; intrekken werkt', async () => {
    await expect(geefScanopdracht(p, lezer, org, netId, { akkoord: true }, t0)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(geefScanopdracht(p, eigenaar, org, netId, { akkoord: true }, t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' }); // geen tekensleutel
    process.env.QBICLE_CONNECTOR_TEKENSLEUTEL = Buffer.from(priv).toString('base64');
    await expect(geefScanopdracht(p, eigenaar, org, netId, { akkoord: false }, t0)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    const g = await geefScanopdracht(p, eigenaar, org, netId, { akkoord: true }, t0);
    expect(g.tot.getTime() - t0.getTime()).toBe(90 * 86400_000);
    const t1 = new Date(t0.getTime() + 3600_000);
    const a = await ontvangConnectorOverzicht(p, sleutel, OVERZICHT, t1);
    expect(a.scanopdracht).toBeTruthy();
    const c = controleerScanopdracht(a.scanopdracht!, pub, { connectorId: netId, subnet: '192.168.2.0/24', gateway: GATEWAY }, t1);
    expect(c).toMatchObject({ ok: true, opdracht: { soort: 'apparaten-zoeken' } });
    // Per ronde hooguit een dag geldig.
    expect(controleerScanopdracht(a.scanopdracht!, pub, { connectorId: netId, subnet: '192.168.2.0/24', gateway: GATEWAY }, new Date(t1.getTime() + 25 * 3600_000)).ok).toBe(false);
    const audit = await listAudit(p.pool, org);
    expect(audit.map((x: { action: string }) => x.action)).toContain('connector.scanopdracht_gegeven');

    await trekNetwerkScanopdrachtIn(p, eigenaar, org, netId);
    const b = await ontvangConnectorOverzicht(p, sleutel, OVERZICHT, new Date(t1.getTime() + 3600_000));
    expect(b.scanopdracht).toBeUndefined();
  });

  it('verwijderen: sleutel werkt direct niet meer', async () => {
    await expect(verwijderNetwerk(p, lezer, org, netId)).rejects.toMatchObject({ code: 'geen_toegang' });
    await verwijderNetwerk(p, eigenaar, org, netId);
    await expect(ontvangConnectorOverzicht(p, sleutel, OVERZICHT, new Date(t0.getTime() + 5 * 3600_000))).rejects.toMatchObject({ code: 'niet_ingelogd' });
    expect((await listNetwerken(p, eigenaar.userId, org)).netwerken).toEqual([]);
  });
});
