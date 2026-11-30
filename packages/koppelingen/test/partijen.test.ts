import { describe, expect, it } from 'vitest';
import { cloudPartijen, herkenPartijen, leesCloudPartijen, partijControle, vindCloudPartij, KOPPELINGEN } from '../src/index.ts';

describe('catalogus cloud-, hosting- en opslagpartijen', () => {
  const lijst = cloudPartijen();

  it('bevat naast de grote clouds ook lokale en Europese partijen', () => {
    const ids = new Set(lijst.map((p) => p.id));
    for (const id of ['aws', 'azure', 'google-cloud', 'transip', 'leaseweb', 'hostnet', 'antagonist', 'combell', 'vimexx', 'strato', 'ovhcloud', 'hetzner', 'scaleway', 'digitalocean', 'cloudflare', 'previder', 'cyso', 'greenhost', 'fuga', 'kpn-zakelijk', 'odido-business', 'ziggo-zakelijk', 'synology', 'qnap', 'nextcloud', 'dropbox', 'onedrive-sharepoint', 'google-drive']) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(lijst.filter((p) => p.land === 'NL').length).toBeGreaterThanOrEqual(15);
  });

  it('koppeling verwijst altijd naar een bestaande koppeling; de rest is handmatig', () => {
    const koppelingen = new Set(KOPPELINGEN.map((k) => k.id));
    for (const p of lijst) if (p.koppeling) expect(koppelingen.has(p.koppeling), p.id).toBe(true);
    expect(vindCloudPartij('aws')!.koppeling).toBe('aws');
    expect(vindCloudPartij('transip')!.koppeling).toBeNull();
  });

  it('een ASN hoort bij precies één partij', () => {
    const gezien = new Map<number, string>();
    for (const p of lijst) for (const a of p.herkenning.asn) {
      expect(gezien.get(a), `AS${a} bij ${p.id} en ${gezien.get(a)}`).toBeUndefined();
      gezien.set(a, p.id);
    }
  });

  it('weigert foute data bij het laden', () => {
    const goed = { id: 'x-host', naam: 'X', soort: 'hosting', website: 'https://x.nl', koppeling: null };
    expect(() => leesCloudPartijen({ partijen: [goed, goed] })).toThrow(/twee keer/);
    expect(() => leesCloudPartijen({ partijen: [{ ...goed, soort: 'magie' }] })).toThrow(/soort/);
    expect(() => leesCloudPartijen({ partijen: [{ ...goed, koppeling: 'bestaat-niet' }] })).toThrow(/koppeling/);
    expect(() => leesCloudPartijen({ partijen: [{ ...goed, website: 'http://x.nl' }] })).toThrow(/https/);
    expect(leesCloudPartijen({ partijen: [goed] })[0]!.herkenning).toEqual({ namen: [], asn: [] });
  });
});

describe('herkenning uit de scan', () => {
  it('servernaam (PTR) en CNAME: waarschijnlijk, met bewijs in gewone taal', () => {
    const h = herkenPartijen([{ bron: 'www.bakkerij.nl', ptrs: ['web0042.transip.net.'], cnames: [] }]);
    expect(h).toHaveLength(1);
    expect(h[0]!.partij.id).toBe('transip');
    expect(h[0]!.zekerheid).toBe('waarschijnlijk');
    expect(h[0]!.bewijs[0]).toBe('de server van www.bakkerij.nl heet web0042.transip.net');
  });

  it('alleen het netwerk (ASN): mogelijk', () => {
    const h = herkenPartijen([{ bron: 'shop.nl', asn: 24940 }]);
    expect(h[0]!.partij.id).toBe('hetzner');
    expect(h[0]!.zekerheid).toBe('mogelijk');
    expect(h[0]!.bewijs[0]).toContain('AS24940');
  });

  it('NAS die van buiten bereikbaar is via een DDNS-naam', () => {
    const h = herkenPartijen([{ bron: 'nas.bedrijf.nl', cnames: ['kantoor.synology.me'] }]);
    expect(h[0]!.partij.id).toBe('synology');
  });

  it('naam uit de bestaande hostingherkenning telt mee en sterkste zekerheid wint', () => {
    const h = herkenPartijen([
      { bron: 'a.nl', asn: 20857 },
      { bron: 'b.nl', hosting: { naam: 'TransIP', zekerheid: 'waarschijnlijk', bron: 'de server heet x.transip.net' } },
    ]);
    expect(h).toHaveLength(1);
    expect(h[0]!.zekerheid).toBe('waarschijnlijk');
    expect(h[0]!.bewijs).toHaveLength(2);
  });

  it('geen naam die er alleen op lijkt (eindigt op, niet bevat)', () => {
    expect(herkenPartijen([{ bron: 'x.nl', ptrs: ['transip.net.evil.example'], cnames: ['nottransip.nl'] }])).toEqual([]);
  });

  it('website op Wix (of ander websiteplatform): Cloudflare uit het netwerk stellen we niet voor', () => {
    const wix = { naam: 'Wix', soort: 'platform', zekerheid: 'zeker' as const, bron: 'kenmerken van het platform in de website zelf' };
    expect(herkenPartijen([{ bron: 'www.nexpitch.com', asn: 13335, cnames: ['cdn3.wixdns.net'], hosting: wix }])).toEqual([]);
    for (const naam of ['Squarespace', 'Shopify', 'Webflow', 'Jimdo']) {
      expect(herkenPartijen([{ bron: 'shop.nl', asn: 13335, ptrs: ['x.cloudflare.net'], hosting: { ...wix, naam } }]), naam).toEqual([]);
    }
  });

  it('WordPress bij een hoster die Cloudflare aanzette: wel voorstellen', () => {
    const h = herkenPartijen([
      { bron: 'www.bakkerij.nl', asn: 13335, hosting: { naam: 'Cloudflare', soort: 'cdn', zekerheid: 'zeker', bron: 'kenmerken van de beschermlaag' } },
    ]);
    expect(h.map((x) => x.partij.id)).toEqual(['cloudflare']);
  });

  it('platform onderdrukt alleen de eigen website; een andere website achter Cloudflare blijft', () => {
    const h = herkenPartijen([
      { bron: 'www.nexpitch.com', asn: 13335, hosting: { naam: 'Wix', soort: 'platform', zekerheid: 'zeker', bron: 'x' } },
      { bron: 'portaal.nexpitch.com', asn: 13335 },
    ]);
    expect(h).toHaveLength(1);
    expect(h[0]!.bewijs).toEqual(['het IP-adres van portaal.nexpitch.com valt in het netwerk van Cloudflare (AS13335)']);
  });

  it('netwerken van internetproviders (KPN, Odido) herkennen we bewust niet', () => {
    for (const id of ['kpn-zakelijk', 'odido-business']) expect(vindCloudPartij(id)!.herkenning.asn).toEqual([]);
  });
});

describe('status', () => {
  it('zonder koppeling altijd niet gecontroleerd, nooit "in orde"', () => {
    expect(partijControle(vindCloudPartij('transip')!, new Set(['aws']))).toBe('niet_gecontroleerd');
    expect(partijControle(null, new Set())).toBe('niet_gecontroleerd');
    expect(partijControle(vindCloudPartij('aws')!, new Set())).toBe('koppeling_mogelijk');
    expect(partijControle(vindCloudPartij('aws')!, new Set(['aws']))).toBe('via_koppeling');
  });
});
