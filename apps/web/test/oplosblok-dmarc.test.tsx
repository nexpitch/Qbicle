/** @jsxImportSource hono/jsx */
import { describe, expect, it } from 'vitest';
import { oplosGids, type DmarcKaart, type OplosContext } from '@qbicle/platform';
import { OplosBlok } from '../src/pages/oplossen.tsx';

const ctx: OplosContext = { naam: 'bakkerij.nl', zone: 'bakkerij.nl', dns: null, mail: null, titel: 'Laat nepmail uit jouw naam tegenhouden' };
const f = { id: 'f1', action: { title: 'Laat nepmail uit jouw naam tegenhouden', why: 'Je mail is al deels beschermd.' } };
const render = (c: OplosContext) =>
  (<OplosBlok f={f} o={{ gids: oplosGids('dmarc.p_none', 'dmarc-aanscherpen', c), kanHercontrole: true, hercontrole: null }} orgId="o1" assetId="a1" />).toString();
/** Wat de klant leest zonder iets open te klikken. */
const zichtbaar = (html: string) => html.replace(/<details[\s\S]*?<\/details>/g, '').replace(/data-kopieer="[^"]*"/g, '');

describe('DMARC-kaart voor de klant (Erik 4-12-2026: wij regelen de techniek)', () => {
  it('zonder onze controle: geen "Eerst controleren", vaktermen alleen onder Technisch, één knop om door te sturen', () => {
    const html = render(ctx);
    expect(html).not.toContain('Eerst controleren');
    expect(zichtbaar(html)).not.toMatch(/DMARC|SPF|DKIM|rapporten|TXT/);
    expect(html).toContain('Technisch (voor je IT-partner)');
    expect(html).toContain('Kopieer de uitleg voor wie je domein beheert');
  });

  it('wij kijken mee: één zin, geen stappen, geen knop', () => {
    const kaart: DmarcKaart = { soort: 'wacht', domein: 'bakkerij.nl', titel: 'Wij kijken mee met de mail van bakkerij.nl', zin: 'Over 9 dagen laten we weten of de volgende stap veilig kan.', forWho: 'zelf', info: true, record: null, naar: null, naarPagina: false };
    const html = render({ ...ctx, dmarc: { onsAdres: 'x@rapport.qbicle.nl', kaart } });
    expect(html).toContain('Qbicle kijkt mee');
    expect(html).toContain(kaart.titel);
    expect(html).toContain(kaart.zin);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('controleer nu');
  });

  it('vraag over een afzender: één knop naar Mail namens jou', () => {
    const kaart: DmarcKaart = { soort: 'vraag', domein: 'bakkerij.nl', titel: 'Gebruiken jullie Mailchimp?', zin: 'Er gaat mail namens bakkerij.nl via Mailchimp.', forWho: 'zelf', info: false, record: null, naar: null, naarPagina: true };
    const html = render({ ...ctx, dmarc: { onsAdres: 'x@rapport.qbicle.nl', kaart } });
    expect(html).toContain('href="/o/o1/mail-namens-jou"');
    expect(html.match(/class="btn/g)).toHaveLength(1);
  });
});
