/** @jsxImportSource hono/jsx */
import { describe, expect, it } from 'vitest';
import { maakPlan } from '@qbicle/dmarc';
import { MailNamensJouPage } from '../src/pages/mailnamensjou.tsx';

const ONS = 'dmarc-abcdefghij0123456789@rapport.qbicle.nl';
const render = (o: unknown) => (<MailNamensJouPage user={{ email: 'a@b.nl' } as never} org={{ id: 'o1', name: 'X' } as never} o={o as never} magBeoordelen={true} />).toString();
const domein = (records: string[]) => ({ domainId: 'd1', domein: 'x.nl', bevestigd: true, plan: maakPlan({ domein: 'x.nl', dns: { status: 'ok', records }, onsAdres: ONS, eersteRapport: null, beleidSinds: null, afzenders: [] }), afzenders: [], onbekendDezeWeek: 0, berichten: 0, rapporten: 0, rapporteurs: [], aantalRapporteurs: 0, laatsteRapport: null });

describe('pagina Mail namens jou', () => {
  it('ontvangst uit: niet gecontroleerd, nooit in orde', () => {
    const html = render({ adres: null, laatstOntvangen: null, domeinen: [domein([])], onbekendDezeWeek: 0, meetdagen: 14 });
    expect(html).toContain('niet gecontroleerd');
    expect(html).not.toContain('Volledig beschermd');
  });
  it('geen DMARC: één knop naar stap 1 met het record om te kopiëren', () => {
    const html = render({ adres: ONS, laatstOntvangen: null, domeinen: [domein([])], onbekendDezeWeek: 0, meetdagen: 14 });
    expect(html).toContain('Rapporten aanzetten');
    expect(html).toContain(`v=DMARC1; p=none; rua=mailto:${ONS}`);
    expect(html).toContain('Kopieer bericht voor je IT-partner');
  });
});
