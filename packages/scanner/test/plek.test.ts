import { describe, expect, it } from 'vitest';
import { asnUitCymru } from '../src/checks/software.ts';

describe('netwerkeigenaar (ASN) uit de openbare DNS-dienst van Team Cymru', () => {
  it('leest het eerste ASN', () => {
    expect(asnUitCymru(['20857 | 37.97.128.0/17 | NL | ripencc | 2013-01-01'])).toBe(20857);
    expect(asnUitCymru(['16509 14618 | 3.5.0.0/16 | US | arin | 2017-12-01'])).toBe(16509);
  });
  it('onbekend bij leeg of rommel', () => {
    expect(asnUitCymru([])).toBeNull();
    expect(asnUitCymru(['geen asn'])).toBeNull();
  });
});
