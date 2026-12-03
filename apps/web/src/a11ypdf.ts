import type { AssetDetail } from '@qbicle/platform';
import { A11Y_NIET_GECONTROLEERD, A11Y_OPLOSSING, A11Y_SITEBREED, a11yPaginas, a11yPlekken } from '@qbicle/scanner';
import { pdfDocument, pdfText, wrap } from './pdf.ts';
import { meetMoment, perCriterium } from './pages/toegankelijkheidrapport.tsx';

/**
 * Toegankelijkheidsrapport als pdf: A4, Helvetica, zonder externe bibliotheek (zoals "Mijn stand"
 * en het Audit-rapport). Zelfde inhoud als de webpagina: wat we controleerden, per pagina, per
 * WCAG-criterium, wat we niet controleerden. Elke pagina draagt website en meetmoment.
 */

type Rapport = NonNullable<AssetDetail['toegankelijkheid']>;

const W = 595.28;
const H = 841.89;
const M = 50;
const INKT = '0.043 0.165 0.231';
const GRIJS = '0.29 0.39 0.45';
const KLEUR = { warn: '0.710 0.278 0.031', ok: '0.098 0.451 0.431', unk: '0.490 0.565 0.604' } as const;
const STAND = { aandacht: { k: 'warn', label: 'Verbeteren' }, ok: { k: 'ok', label: 'In orde' }, niet: { k: 'unk', label: 'Niet gecontroleerd' } } as const;

export function a11yPdf(site: string, r: Rapport): Uint8Array {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 0;
  const moment = meetMoment(r.gezienOp);
  const kopVoet = () => {
    ops.push(`${GRIJS} rg`);
    ops.push(`BT /F1 8 Tf ${M} ${H - 30} Td ${pdfText(`Qbicle · Toegankelijkheid van ${site} · gemeten op ${moment}`)} Tj ET`);
    ops.push(`BT /F1 7.5 Tf ${M} 28 Td ${pdfText(`Automatische controle van een deel van WCAG 2.1 AA. Niet gecontroleerd is niet in orde. Geen juridisch advies. Pagina ${pages.length + 1}`)} Tj ET`);
    ops.push(`BT /F1 7.5 Tf ${M} 18 Td ${pdfText('Qbicle is een handelsnaam van Nexpitch BV.')} Tj ET`);
    ops.push(`${INKT} rg`);
  };
  const nieuwePagina = () => {
    if (ops.length) pages.push(ops);
    ops = [];
    kopVoet();
    y = H - M - 20;
  };
  const ruimte = (h: number) => {
    if (y - h < 56) nieuwePagina();
  };
  const tekst = (t: string, o: { size?: number; bold?: boolean; x?: number; kleur?: string; na?: number } = {}) => {
    const size = o.size ?? 10;
    const x = o.x ?? M;
    const boven = size > 11 ? size * 0.75 - 8 : 0;
    // Helvetica in WinAnsi kent geen pijl.
    for (const l of wrap(t.replace(/→/g, '->'), size, W - x - M)) {
      ruimte(size + 4 + boven);
      y -= boven;
      if (o.kleur) ops.push(`${o.kleur} rg`);
      ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfText(l)} Tj ET`);
      if (o.kleur) ops.push(`${INKT} rg`);
      y -= size + 4;
    }
    y -= o.na ?? 0;
  };
  const kop = (t: string, sub?: string) => {
    ruimte(60);
    y -= 10;
    tekst(t, { size: 15, bold: true, na: 2 });
    if (sub) tekst(sub, { size: 9, kleur: GRIJS, na: 4 });
  };
  const blokje = (k: keyof typeof KLEUR, x: number, yy: number) => ops.push(`${KLEUR[k]} rg ${x} ${yy} 7 7 re f ${INKT} rg`);

  const paginas = a11yPaginas(r);
  const gelezen = paginas.filter((x) => x.beoordeeld);
  const aandacht = r.punten.filter((p) => p.stand === 'aandacht').length;
  const ok = r.punten.filter((p) => p.stand === 'ok').length;
  const pag = (n: number) => `${n} ${n === 1 ? 'pagina' : "pagina's"}`;

  nieuwePagina();
  tekst('Qbicle · Toegankelijkheidsrapport', { size: 11, bold: true, kleur: '0.012 0.302 0.424' });
  tekst(site, { size: 22, bold: true, na: 2 });
  tekst(`Gemeten op ${moment} · ${pag(gelezen.length)} gecontroleerd${paginas.length > gelezen.length ? ` · ${pag(paginas.length - gelezen.length)} niet gecontroleerd` : ''}`, {
    size: 9,
    kleur: GRIJS,
    na: 12,
  });
  if (!r.beoordeeld) tekst(`Niet gecontroleerd. ${r.reden ?? ''}`, { size: 14, bold: true, kleur: KLEUR.unk, na: 6 });
  else if (aandacht) tekst(`${aandacht} van de ${aandacht + ok} punten ${aandacht === 1 ? 'kan' : 'kunnen'} beter.`, { size: 16, bold: true, na: 6 });
  else tekst(`Alle ${ok} punten die we konden controleren zijn in orde.`, { size: 16, bold: true, na: 6 });

  kop('Wat we controleerden', "Elke pagina één keer gelezen, zoals een bezoeker hem krijgt. Niets ingevuld, niets aangeklikt, niet ingelogd.");
  for (const x of paginas) {
    const fout = r.punten.filter((p) => !A11Y_SITEBREED.has(p.key) && a11yPlekken(r, p).some((z) => z.url === x.url && z.stand === 'aandacht')).length;
    const k: keyof typeof KLEUR = !x.beoordeeld ? 'unk' : fout ? 'warn' : 'ok';
    ruimte(16);
    blokje(k, M, y - 1);
    tekst(`${x.url}: ${!x.beoordeeld ? `niet gecontroleerd (${x.reden ?? 'onbekend'})` : fout ? `${fout} ${fout === 1 ? 'punt' : 'punten'} verbeteren` : 'geen punten gevonden'}`, { x: M + 13, size: 9 });
  }

  if (r.beoordeeld) {
    kop('Bevindingen per pagina');
    for (const p of r.punten.filter((z) => A11Y_SITEBREED.has(z.key) && z.stand === 'aandacht')) {
      tekst('Voor de hele website', { size: 11, bold: true, na: 2 });
      ruimte(40);
      blokje('warn', M, y - 1);
      tekst(p.titel, { x: M + 13, size: 9.5, bold: true });
      tekst(p.zin, { x: M + 13, size: 8.5 });
      if (A11Y_OPLOSSING[p.key]) tekst(`Zo los je het op: ${A11Y_OPLOSSING[p.key]}`, { x: M + 13, size: 8.5, kleur: GRIJS });
      y -= 4;
    }
    for (const x of gelezen) {
      ruimte(40);
      y -= 4;
      tekst(x.url, { size: 11, bold: true, na: 2 });
      const hier = r.punten.filter((p) => !A11Y_SITEBREED.has(p.key)).flatMap((p) => {
        const plek = a11yPlekken(r, p).find((z) => z.url === x.url && z.stand === 'aandacht');
        return plek ? [{ p, plek }] : [];
      });
      if (!hier.length) tekst('Geen punten gevonden van wat we automatisch controleren.', { size: 9, na: 4 });
      for (const { p, plek } of hier) {
        ruimte(40);
        blokje('warn', M, y - 1);
        tekst(`${p.titel}${plek.aantal && p.key !== 'koppen' ? ` · ${plek.aantal}x` : ''}${p.wcag.length ? ` · WCAG ${p.wcag.join(', ')}` : ''}`, { x: M + 13, size: 9.5, bold: true });
        if (plek.voorbeelden?.length) tekst(`Bijvoorbeeld: ${plek.voorbeelden.join('; ')}`, { x: M + 13, size: 8.5 });
        if (A11Y_OPLOSSING[p.key]) tekst(`Zo los je het op: ${A11Y_OPLOSSING[p.key]}`, { x: M + 13, size: 8.5, kleur: GRIJS });
        y -= 4;
      }
    }

    kop('Per WCAG-criterium');
    for (const rij of perCriterium(r)) {
      const st = STAND[rij.punt.stand];
      ruimte(16);
      blokje(st.k, M, y - 1);
      tekst(`${rij.sc} ${rij.naam} · ${rij.punt.titel}: ${st.label}${rij.fout.length ? ` op ${pag(rij.fout.length)}` : ''}`, { x: M + 13, size: 9 });
    }
  }

  kop('Wat we niet controleerden', 'Niet gecontroleerd betekent niet dat het in orde is. Automatisch vind je ongeveer een derde van de problemen.');
  for (const p of r.punten.filter((z) => z.stand === 'niet')) tekst(`- ${p.titel}: ${p.zin}`, { size: 9 });
  for (const x of paginas.filter((z) => !z.beoordeeld)) tekst(`- ${x.url}: ${x.reden ?? 'niet gecontroleerd'}`, { size: 9 });
  for (const z of A11Y_NIET_GECONTROLEERD) tekst(`- ${z}`, { size: 9 });

  pages.push(ops);
  return pdfDocument(pages, `Toegankelijkheid van ${site} (${moment})`);
}
