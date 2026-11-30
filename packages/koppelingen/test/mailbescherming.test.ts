import { describe, expect, it } from 'vitest';
import { beoordeelMailbescherming, beoordeelWorkspace, samenvattingMailbescherming, testRuwWorkspace, type WsPolicy } from '../src/google/index.ts';

const pol = (type: string, value: Record<string, unknown>, ou = 'orgUnits/root'): WsPolicy => ({ policyQuery: { orgUnit: ou }, setting: { type: `settings/${type}`, value } });
const regel = (r: ReturnType<typeof beoordeelMailbescherming>, code: string) => r.find((x) => x.code === code)!;

describe('e-mailbescherming Google Workspace', () => {
  it('testomgeving: bijlagen aan, links deels, nabootsen uit, doorsturen open', () => {
    const u = beoordeelWorkspace(testRuwWorkspace());
    const m = u.mailbescherming!;
    expect(regel(m, 'gw.mail.bijlagen').stand).toBe('aan');
    expect(regel(m, 'gw.mail.links').stand).toBe('deels');
    expect(regel(m, 'gw.mail.nabootsen').stand).toBe('uit');
    expect(regel(m, 'gw.mail.voorscan').stand).toBe('aan');
    expect(regel(m, 'gw.mail.doorsturen').stand).toBe('uit');
    expect(regel(m, 'gw.mail.tweestaps').stand).toBe('deels');
    // Uit en deels worden bevindingen met de plek in de Admin-console.
    const codes = u.bevindingen.map((b) => b.code);
    expect(codes).toContain('gw.mail.nabootsen');
    expect(codes).toContain('gw.mail.links');
    expect(codes).not.toContain('gw.mail.bijlagen');
    expect(u.bevindingen.find((b) => b.code === 'gw.mail.nabootsen')!.actie).toMatch(/Spoofing en verificatie/);
    expect(u.dekking.find((d) => d.onderdeel === 'mailbescherming')!.status).toBe('gecontroleerd');
  });

  it('een instelling die Google niet teruggeeft is "niet gecontroleerd", nooit "aan"', () => {
    const m = beoordeelMailbescherming([pol('gmail.email_attachment_safety', { enableEncryptedAttachmentProtection: true })], []);
    expect(regel(m, 'gw.mail.links').stand).toBe('niet_gecontroleerd');
    expect(regel(m, 'gw.mail.links').reden).toMatch(/niet terug/);
    // Maar één van de drie onderdelen teruggekregen: niet "aan".
    expect(regel(m, 'gw.mail.bijlagen').stand).toBe('deels');
  });

  it('lezen mislukt: alles niet gecontroleerd met de reden, en dekking zegt dat', () => {
    const r = { ...testRuwWorkspace(), instellingen: null, fouten: { instellingen: 'Geen leesrecht voor dit onderdeel.' } };
    const u = beoordeelWorkspace(r);
    expect(u.mailbescherming!.filter((x) => x.code !== 'gw.mail.tweestaps').every((x) => x.stand === 'niet_gecontroleerd')).toBe(true);
    expect(u.dekking.find((d) => d.onderdeel === 'mailbescherming')).toMatchObject({ status: 'niet_gecontroleerd', reden: 'Geen leesrecht voor dit onderdeel.' });
  });

  it('uit in één organisatie-eenheid telt als deels, met de eenheid als bewijs', () => {
    const v = { detectDomainNameSpoofing: true, detectEmployeeNameSpoofing: true, detectDomainSpoofingFromUnauthenticatedSenders: true, detectUnauthenticatedEmails: true, detectGroupsSpoofing: true };
    const m = beoordeelMailbescherming([pol('gmail.spoofing_and_authentication', v), pol('gmail.spoofing_and_authentication', { ...v, detectEmployeeNameSpoofing: false }, 'orgUnits/03ph8a2z1')], []);
    expect(regel(m, 'gw.mail.nabootsen').stand).toBe('deels');
    expect(regel(m, 'gw.mail.nabootsen').bewijs).toEqual(['namen van collega’s staat uit (eenheid 03ph8a2z1)']);
  });

  it('DKIM en veilige browsefunctie zeggen eerlijk dat we ze via de koppeling niet zien', () => {
    const m = beoordeelMailbescherming([], []);
    expect(regel(m, 'gw.mail.dkim')).toMatchObject({ stand: 'niet_gecontroleerd' });
    expect(regel(m, 'gw.mail.dkim').reden).toMatch(/domeinscan/);
    expect(samenvattingMailbescherming(m).aan).toBe(0);
  });
});
