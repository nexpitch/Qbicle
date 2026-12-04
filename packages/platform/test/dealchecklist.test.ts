import { describe, expect, it } from 'vitest';
import { scanDomain } from '../../scanner/src/scan.ts';
import { fakeNet, healthyConfig } from '../../scanner/test/fake-net.ts';
import { bouwDdChecklist, DD_PUNTEN, ddPakketVoor, leveranciersVanBuitenaf } from '../src/dealchecklist.ts';
import { bouwDealRapport } from '../src/dealrapport.ts';

const NOW = new Date('2026-12-03T10:00:00Z');

async function scan() {
  const cfg = healthyConfig('voorbeeld.nl');
  cfg.txt!['voorbeeld.nl'] = ['v=spf1 include:spf.protection.outlook.com include:servers.mcsv.net include:sendgrid.net -all'];
  return scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW });
}

describe('due-diligencechecklist IT en security', () => {
  it('elk punt heeft een vraag of scan-uitleg; geen dubbele ids; nooit om broncode vragen', () => {
    const ids = new Set(DD_PUNTEN.map((p) => p.id));
    expect(ids.size).toBe(DD_PUNTEN.length);
    for (const p of DD_PUNTEN) {
      expect(p.vraag || p.scanZegt).toBeTruthy();
      if (p.dekking === 'verkoper') expect(p.checks).toEqual([]);
      expect(`${p.vraag ?? ''} ${(p.documenten ?? []).join(' ')}`).not.toMatch(/stuur.*(broncode|wachtwoord)/i);
    }
  });

  it('pakket-id naar checklistniveau', () => {
    expect(ddPakketVoor('audit-quick')).toBe('quick');
    expect(ddPakketVoor('audit-deal')).toBe('deal');
    expect(ddPakketVoor('audit-plus')).toBe('plus');
  });

  it('zonder scan: niets is "gecontroleerd" of "deels"; verkoperspunten in Quick Scan zijn niet gecontroleerd', () => {
    const regels = bouwDdChecklist([], { pakket: 'quick' });
    expect(regels.some((r) => r.stand === 'gecontroleerd' || r.stand === 'deels')).toBe(false);
    expect(regels.find((r) => r.id === 'continuiteit')!.stand).toBe('niet gecontroleerd');
    expect(regels.find((r) => r.id === 'dataroom')!.stand).toBe('geregeld in de kluis');
  });

  it('met scan: buitenkantpunten deels gemeten, verkoperspunten in Audit Rapport opvragen', async () => {
    const r = await scan();
    const quick = bouwDdChecklist(r.checks, { pakket: 'quick' });
    expect(quick.find((x) => x.id === 'beleid-security')!.stand).toBe('deels');
    expect(quick.find((x) => x.id === 'it-leveranciers')!.stand).toBe('deels');
    expect(quick.find((x) => x.id === 'verzekering')!.stand).toBe('niet gecontroleerd');
    const deal = bouwDdChecklist(r.checks, { pakket: 'deal' });
    const verz = deal.find((x) => x.id === 'verzekering')!;
    expect(verz.stand).toBe('opvragen bij verkoper');
    expect(verz.vraag).toContain('cyberverzekering');
    // Datalekken vragen toestemming van de verkoper: zonder die check nooit "deels".
    expect(deal.find((x) => x.id === 'register-datalekken')!.stand).toBe('niet gecontroleerd');
  });

  it('leveranciers uit openbare instellingen, leesbaar benoemd', async () => {
    const r = await scan();
    const l = leveranciersVanBuitenaf([r], [{ registrar: 'TransIP B.V.', houder: null, geregistreerdOp: null, misbruikAdres: null }], []);
    const namen = l.map((x) => `${x.rol}:${x.naam}`);
    expect(namen).toContain('Registrar:TransIP B.V.');
    expect(namen).toContain('E-mail:Microsoft 365');
    expect(namen).toContain('Verstuurt mail namens het bedrijf:Mailchimp');
    expect(namen).toContain('Verstuurt mail namens het bedrijf:SendGrid');
    expect(l[0]!.rol).toBe('Registrar');
  });

  it('zit in het dealrapport, afhankelijk van het pakket', async () => {
    const r = await scan();
    const rapport = bouwDealRapport([{ domain: 'voorbeeld.nl', status: 'klaar', report: r, rdap: null, error: null }], { now: NOW, pakket: 'deal' });
    expect(rapport.ddChecklist.length).toBe(DD_PUNTEN.length);
    expect(rapport.ddChecklist.find((x) => x.id === 'continuiteit')!.stand).toBe('opvragen bij verkoper');
    expect(rapport.leveranciers.some((x) => x.naam === 'Microsoft 365')).toBe(true);
  });
});
