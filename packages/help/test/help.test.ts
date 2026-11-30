import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../../score/src/index.ts';
import { artikel, artikelen, fragmenten, kennisbankArtikelen, leesArtikel, naarHtml, voorActie, zichtbareArtikelen, zoek } from '../src/index.ts';

describe('helpcentrum', () => {
  it('alle artikelen zijn geldig en verwijzen alleen naar bestaande artikelen', () => {
    const lijst = artikelen();
    expect(lijst.length).toBeGreaterThanOrEqual(10);
    for (const a of lijst) {
      expect(a.samenvatting.length, a.slug).toBeLessThanOrEqual(220);
      for (const z of a.zieOok) expect(artikel(z), `${a.slug} -> ${z}`).toBeDefined();
      // Interne links in de tekst moeten bestaan.
      for (const m of a.tekst.matchAll(/\]\(\/help\/([a-z0-9-]+)/g)) expect(artikel(m[1]!), `${a.slug} -> ${m[1]}`).toBeDefined();
    }
  });

  it('de belangrijkste stappen hebben een artikel', () => {
    for (const s of ['domein-bevestigen', 'bevinding-oplossen', 'e-mailbescherming', 'google-workspace-koppelen', 'microsoft-365-koppelen', 'score-uitleg', 'herinneringen', 'meldingen', 'systeemstatus', 'contact']) {
      expect(artikel(s), s).toBeDefined();
    }
  });

  it('zoeken vindt het juiste artikel in gewone woorden', () => {
    expect(zoek('dmarc')[0]!.artikel.slug).toBe('dmarc');
    expect(zoek('domein verifiëren')[0]!.artikel.slug).toBe('domein-bevestigen');
    expect(zoek('wat betekent het getal')[0]!.artikel.slug).toBe('score-uitleg');
    expect(zoek('certificaat verloopt')[0]!.artikel.slug).toBe('herinneringen');
    expect(zoek('mail uitzetten meldingen')[0]!.artikel.slug).toBe('meldingen');
    expect(zoek('de het een')).toEqual([]);
  });

  it('opmaak is veilig: geen ruwe HTML en geen javascript-links', () => {
    const html = naarHtml('Hallo <script>alert(1)</script> **vet** [x](javascript:alert(1)) [y](/help/meldingen) [z](https://voorbeeld.nl/a)\n\n- een\n- twee\n\n> Tip: let op');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<a href="/help/meldingen">y</a>');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('<ul><li>een</li><li>twee</li></ul>');
    expect(html).toContain('<aside class="help-tip">');
  });

  it('een kapot artikel valt op', () => {
    expect(() => leesArtikel('x', 'geen kopje')).toThrow();
    expect(() => leesArtikel('x', '---\ntitel: A\nsamenvatting: B\nonderwerp: bestaat-niet\n---\ntekst')).toThrow();
  });

  it('kennisbank voor de AI-assistent: fragmenten per kopje met een link naar de bron', () => {
    const fr = fragmenten();
    expect(new Set(fr.map((x) => x.id)).size).toBe(fr.length);
    const dmarc = fr.find((x) => x.slug === 'e-mailbescherming' && x.sectie === 'De drie instellingen')!;
    expect(dmarc.url).toBe('/help/e-mailbescherming#de-drie-instellingen');
    expect(dmarc.tekst).toContain('DMARC');
    expect(dmarc.tekst).not.toContain('**');
  });

  it('één kennisbank voor helpcentrum en assistent', () => {
    const kb = kennisbankArtikelen();
    const ids = kb.map((a) => a.id);
    // Ids waar de assistent op rekent (PR 70).
    for (const id of ['dmarc', 'spf', 'certificaat', 'koppelen', 'abonnement', 'assistent', 'score-uitleg', 'dekking']) expect(ids, id).toContain(id);
    // Acties alleen uit het scoremodel.
    for (const a of kb) for (const k of a.acties) expect(Object.keys(ACTIONS), `${a.id}: ${k}`).toContain(k);
    // Platte tekst: geen HTML of opmaaktekens naar het model.
    for (const a of kb) expect(a.tekst, a.id).not.toMatch(/<[a-z/]|\*\*|^#{2,3} /m);
    expect(voorActie('dmarc-instellen').map((a) => a.id)).toContain('dmarc');
    // Verborgen (assistent, tot die live is): wel in de kennisbank, niet in het helpcentrum.
    expect(artikel('assistent')).toBeUndefined();
    expect(zichtbareArtikelen().some((a) => a.slug === 'assistent')).toBe(false);
    expect(zoek('assistent chatbot').some((t) => t.artikel.slug === 'assistent')).toBe(false);
    expect(artikelen().length).toBe(zichtbareArtikelen().length + 1);
  });
});
