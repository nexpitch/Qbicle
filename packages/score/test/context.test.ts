import { describe, expect, it } from 'vitest';
import { KRITIEK_FACTOR, MODEL_VERSION, MODEL_VERSION_CONTEXT, RANSOMWARE_FACTOR, exploitFactor, score, type Finding } from '../src/index.ts';

let n = 0;
function f(key: string, over: Partial<Finding> = {}): Finding {
  n += 1;
  return {
    key,
    checkKey: 'test',
    asset: { type: 'host', value: 'vpn.voorbeeld.nl', source: 'dns', visibility: 'subdomein' },
    certainty: 'vastgesteld',
    title: key,
    detail: key,
    fingerprint: `ctx-${n}`,
    ...over,
  };
}

const gijzel = [{ cveId: 'CVE-2024-21762', inKev: true, ransomware: true }];
const kevAlleen = [{ cveId: 'CVE-2024-0001', inKev: true }];

describe('bedrijfscontext (v0.9)', () => {
  it('zonder context rekent het model precies als v0.8', () => {
    const fs = [f('web.software_kwetsbaar', { vulns: gijzel, kritiek: true }), f('spf.missing', { kritiek: true })];
    const zonder = score({ findings: fs, outcomes: ['finding', 'finding'] });
    const zonderVelden = score({
      findings: fs.map(({ kritiek: _k, ...x }) => ({ ...x, vulns: x.vulns?.map(({ ransomware: _r, ...v }) => v) })),
      outcomes: ['finding', 'finding'],
    });
    expect(zonder.urgency).toBe(zonderVelden.urgency);
    expect(zonder.modelVersion).toBe(MODEL_VERSION);
    expect(zonder.bandRaisedByRansomware).toBe(false);
    expect(zonder.contributions.every((c) => c.c === 1)).toBe(true);
  });

  it('gijzelsoftwarelek weegt zwaarder dan gewoon KEV', () => {
    expect(exploitFactor(gijzel, true)).toBe(RANSOMWARE_FACTOR);
    expect(exploitFactor(gijzel, false)).toBe(2);
    expect(exploitFactor(kevAlleen, true)).toBe(2);
  });

  it('bedrijfskritisch asset krijgt factor c', () => {
    const r = score({ findings: [f('spf.missing', { kritiek: true }), f('dmarc.missing')], outcomes: ['finding', 'finding'], context: true });
    expect(r.contributions.find((c) => c.key === 'spf.missing')!.c).toBe(KRITIEK_FACTOR);
    expect(r.contributions.find((c) => c.key === 'dmarc.missing')!.c).toBe(1);
    expect(r.modelVersion).toBe(MODEL_VERSION_CONTEXT);
  });

  it('vastgesteld gijzelsoftwarelek op een kritisch asset: altijd Direct oppakken', () => {
    const r = score({ findings: [f('web.version_disclosed', { vulns: gijzel, kritiek: true })], outcomes: ['finding'], context: true });
    expect(r.urgency).toBeLessThan(75);
    expect(r.band.key).toBe('direct');
    expect(r.bandRaisedByRansomware).toBe(true);
  });

  it('niet kritisch of alleen mogelijk: geen Direct-ondergrens', () => {
    const niet = score({ findings: [f('web.version_disclosed', { vulns: gijzel })], outcomes: ['finding'], context: true });
    expect(niet.band.key).toBe('hoog');
    expect(niet.bandRaisedByRansomware).toBe(false);
    const mog = score({ findings: [f('web.version_disclosed', { vulns: gijzel, kritiek: true, certainty: 'mogelijk' })], outcomes: ['finding'], context: true });
    expect(mog.bandRaisedByRansomware).toBe(false);
  });
});
