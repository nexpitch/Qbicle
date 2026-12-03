import { describe, expect, it } from 'vitest';
import { minimumSnelheid, neemUploadPlek } from '../src/app.ts';

const wacht = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('uploadplek', () => {
  it('te traag: na de wachttijd minder dan het minimum binnen en nog niet compleet = afbreken', async () => {
    let af = 0;
    const traag = { complete: false, socket: { bytesRead: 0 } };
    minimumSnelheid(traag, () => af++, 10, 100);
    traag.socket.bytesRead = 50;
    await wacht(30);
    expect(af).toBe(1);
    // Snel genoeg, of al compleet (bijvoorbeeld nog bezig met de toets bij OSV): niet afbreken.
    const snel = { complete: false, socket: { bytesRead: 0 } };
    minimumSnelheid(snel, () => af++, 10, 100);
    snel.socket.bytesRead = 500;
    const klaar = { complete: true, socket: { bytesRead: 0 } };
    minimumSnelheid(klaar, () => af++, 10, 100);
    minimumSnelheid(undefined, () => af++, 10, 100);
    await wacht(30);
    expect(af).toBe(1);
  });

  it('te lang: verbinding afbreken, maar de plek per gebruiker blijft bezet tot de aanvraag echt klaar is', async () => {
    let afgebroken = 0;
    const vrij = neemUploadPlek('u1', 'd1', () => afgebroken++, { plek: 10, vangnet: 1_000 })!;
    expect(vrij).toBeTypeOf('function');
    await wacht(30);
    expect(afgebroken).toBe(1);
    // Nog niet klaar: dezelfde gebruiker krijgt geen tweede plek.
    expect(neemUploadPlek('u1', 'deal-u1', () => {})).toBeNull();
    vrij();
    const weer = neemUploadPlek('u1', 'deal-u1', () => {});
    expect(weer).toBeTypeOf('function');
    weer!();
  });

  it('per deal één tegelijk, ook voor een andere gebruiker in dezelfde deal', () => {
    const a = neemUploadPlek('x1', 'zelfde', () => {})!;
    expect(neemUploadPlek('x2', 'zelfde', () => {})).toBeNull();
    a();
    const b = neemUploadPlek('x2', 'zelfde', () => {});
    expect(b).toBeTypeOf('function');
    b!();
  });

  it('hooguit 3 tegelijk per proces; het vangnet geeft alleen de procesteller vrij', async () => {
    const a = neemUploadPlek('a', 'deal-a', () => {}, { plek: 1_000, vangnet: 10 })!;
    const b = neemUploadPlek('b', 'deal-b', () => {})!;
    const c = neemUploadPlek('c', 'deal-c', () => {})!;
    expect(neemUploadPlek('d', 'deal-d', () => {})).toBeNull();
    await wacht(30);
    // Vangnet van a is af: er is weer ruimte in het proces, maar a zelf blijft bezet.
    expect(neemUploadPlek('a', 'deal-a', () => {})).toBeNull();
    const d = neemUploadPlek('d', 'deal-d', () => {})!;
    expect(d).toBeTypeOf('function');
    for (const f of [a, b, c, d]) f();
    // Twee keer vrijgeven telt niet dubbel.
    a();
    const e = [neemUploadPlek('e1', 'deal-e1', () => {}), neemUploadPlek('e2', 'deal-e2', () => {}), neemUploadPlek('e3', 'deal-e3', () => {}), neemUploadPlek('e4', 'deal-e4', () => {})];
    expect(e.filter(Boolean)).toHaveLength(3);
    for (const f of e) f?.();
  });
});
