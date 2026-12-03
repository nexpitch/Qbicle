import { describe, expect, it } from 'vitest';
import { neemUploadPlek } from '../src/app.ts';

const wacht = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('uploadplek', () => {
  it('te lang: verbinding afbreken, maar de plek per gebruiker blijft bezet tot de aanvraag echt klaar is', async () => {
    let afgebroken = 0;
    const vrij = neemUploadPlek('u1', () => afgebroken++, { plek: 10, vangnet: 1_000 })!;
    expect(vrij).toBeTypeOf('function');
    await wacht(30);
    expect(afgebroken).toBe(1);
    // Nog niet klaar: dezelfde gebruiker krijgt geen tweede plek.
    expect(neemUploadPlek('u1', () => {})).toBeNull();
    vrij();
    const weer = neemUploadPlek('u1', () => {});
    expect(weer).toBeTypeOf('function');
    weer!();
  });

  it('hooguit 3 tegelijk per proces; het vangnet geeft alleen de procesteller vrij', async () => {
    const a = neemUploadPlek('a', () => {}, { plek: 1_000, vangnet: 10 })!;
    const b = neemUploadPlek('b', () => {})!;
    const c = neemUploadPlek('c', () => {})!;
    expect(neemUploadPlek('d', () => {})).toBeNull();
    await wacht(30);
    // Vangnet van a is af: er is weer ruimte in het proces, maar a zelf blijft bezet.
    expect(neemUploadPlek('a', () => {})).toBeNull();
    const d = neemUploadPlek('d', () => {})!;
    expect(d).toBeTypeOf('function');
    for (const f of [a, b, c, d]) f();
    // Twee keer vrijgeven telt niet dubbel.
    a();
    const e = [neemUploadPlek('e1', () => {}), neemUploadPlek('e2', () => {}), neemUploadPlek('e3', () => {}), neemUploadPlek('e4', () => {})];
    expect(e.filter(Boolean)).toHaveLength(3);
    for (const f of e) f?.();
  });
});
