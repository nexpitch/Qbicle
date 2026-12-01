import type { Deal, DealRapport, Kleur } from '@qbicle/platform';
import { pdfText } from './pdf.ts';

/**
 * Het Audit-rapport als pdf voor de dataroom, zonder externe bibliotheek (zoals de
 * factuur): A4, Helvetica, meerdere pagina's met automatische regelafbreking.
 * Elke pagina draagt de codenaam, de datum en "Vertrouwelijk".
 */

const W = 595.28;
const H = 841.89;
const M = 50;
const KLEUR_RGB: Record<Kleur, string> = { rood: '0.784 0.255 0.310', oranje: '0.761 0.478 0.090', groen: '0.180 0.541 0.373', grijs: '0.490 0.565 0.604' };
const KLEUR_LABEL: Record<Kleur, string> = { rood: 'Rood', oranje: 'Oranje', groen: 'Groen', grijs: 'Niet gecontroleerd' };

const euroHeel = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eur = (e: number) => euroHeel.format(e).replace(/ /g, ' ');
const datum = (d: Date | string) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

/** Breekt tekst af op woordgrenzen; Helvetica is gemiddeld zo'n 0,5 em per teken. */
function wrap(s: string, size: number, width: number): string[] {
  const max = Math.max(10, Math.floor(width / (size * 0.5)));
  const out: string[] = [];
  let line = '';
  for (const w of s.replace(/\s+/g, ' ').trim().split(' ')) {
    if (!line) line = w;
    else if ((line + ' ' + w).length <= max) line += ' ' + w;
    else {
      out.push(line);
      line = w;
    }
    while (line.length > max) {
      out.push(line.slice(0, max));
      line = line.slice(max);
    }
  }
  if (line) out.push(line);
  return out;
}

export function dealPdf(deal: Deal, r: DealRapport): Uint8Array {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 0;
  const kopVoet = () => {
    ops.push('0.31 0.41 0.46 rg');
    ops.push(`BT /F1 8 Tf ${M} ${H - 30} Td ${pdfText(`Qbicle Audit · ${deal.codenaam} · Vertrouwelijk`)} Tj ET`);
    ops.push(`BT /F1 8 Tf ${M} 28 Td ${pdfText(`Waarneming van de buitenkant op ${datum(r.opgesteldOp)}. Geen juridisch, fiscaal of financieel advies en geen waardering. Pagina ${pages.length + 1}`)} Tj ET`);
    ops.push('0.043 0.165 0.231 rg');
  };
  const nieuwePagina = () => {
    if (ops.length) pages.push(ops);
    ops = [];
    kopVoet();
    y = H - M - 20;
  };
  const ruimte = (h: number) => {
    if (y - h < 50) nieuwePagina();
  };
  const tekst = (s: string, o: { size?: number; bold?: boolean; x?: number; width?: number; kleur?: string; na?: number } = {}) => {
    const size = o.size ?? 10;
    const x = o.x ?? M;
    const lines = wrap(s, size, o.width ?? W - x - M);
    for (const l of lines) {
      ruimte(size + 4);
      if (o.kleur) ops.push(`${o.kleur} rg`);
      ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfText(l)} Tj ET`);
      if (o.kleur) ops.push('0.043 0.165 0.231 rg');
      y -= size + 4;
    }
    y -= o.na ?? 0;
  };
  const kop = (s: string) => {
    ruimte(40);
    y -= 8;
    tekst(s, { size: 14, bold: true, na: 4 });
  };
  const blokje = (k: Kleur, x: number, yy: number) => ops.push(`${KLEUR_RGB[k]} rg ${x} ${yy} 8 8 re f 0.043 0.165 0.231 rg`);

  nieuwePagina();
  // Pagina 1: één getal, één zin.
  tekst('Qbicle Audit', { size: 11, bold: true, kleur: '0.012 0.302 0.424' });
  tekst(deal.doelNaam ?? deal.codenaam, { size: 22, bold: true });
  tekst(`${deal.pakketNaam} · deal ${deal.codenaam} · ${deal.domeinen.join(', ')}`, { size: 9, kleur: '0.31 0.41 0.46', na: 16 });
  tekst('Deal Risk Score', { size: 10, bold: true });
  tekst(`${r.score} / 100`, { size: 40, bold: true, na: 6 });
  tekst(`${r.scoreLabel} · ${r.dekkingPct}% gecontroleerd. Hoger = meer risico. Wat we niet konden controleren telt niet als in orde.`, { size: 9, kleur: '0.31 0.41 0.46', na: 8 });
  tekst(r.zin, { size: 13, bold: true, na: 10 });
  tekst(`Herstelkosten, indicatie: ${eur(r.herstelTotaal.euroLaag)} tot ${eur(r.herstelTotaal.euroHoog)} excl. btw`, { size: 11, bold: true, na: 12 });

  kop('In één oogopslag');
  for (const t of r.tegels) {
    ruimte(30);
    blokje(t.kleur, M, y - 1);
    tekst(`${t.titel} · ${KLEUR_LABEL[t.kleur]}`, { x: M + 14, bold: true });
    tekst(t.zin, { x: M + 14, size: 9, na: 4 });
  }

  kop(`Red flags (${r.redFlags.length})`);
  if (r.redFlags.length === 0) tekst('Geen punten gevonden die de deal raken.');
  r.redFlags.forEach((f, i) => {
    ruimte(60);
    blokje(f.kleur, M, y - 1);
    tekst(`${i + 1}. ${f.titel}`, { x: M + 14, bold: true });
    tekst(f.waarom, { x: M + 14, size: 9 });
    tekst(`Herstel: ${f.herstel.urenLaag}-${f.herstel.urenHoog} uur, ${eur(f.herstel.euroLaag)} tot ${eur(f.herstel.euroHoog)}`, { x: M + 14, size: 9 });
    tekst(`Voor de deal (om te bespreken): ${f.voorDeDeal}`, { x: M + 14, size: 9 });
    for (const b of f.bewijs.slice(0, 4)) tekst(`Bewijs: ${b.asset}: ${b.detail} (${b.zekerheid})`, { x: M + 14, size: 8, kleur: '0.31 0.41 0.46' });
    if (f.bronnen.length) tekst(`Bronnen: ${f.bronnen.map((b) => `${b.name} (${b.url})`).join(', ')}`, { x: M + 14, size: 8, kleur: '0.31 0.41 0.46' });
    y -= 6;
  });

  kop('Na de overname: de eerste 100 dagen');
  for (const s of r.honderdDagen) tekst(`${s.periode} · ${s.actie} · ${s.wie} · ${s.uren}`, { size: 9 });

  kop('Assetregister');
  for (const a of r.assets) tekst(`${a.soort}: ${a.waarde}${a.extra ? ` · ${a.extra}` : ''}`, { size: 9 });
  y -= 6;
  for (const d of r.domeinen) {
    tekst(
      `${d.domein}: ${d.stand}${d.registrar ? ` · registrar ${d.registrar}` : ''}${d.houder ? ` · houder ${d.houder}` : ' · houder niet openbaar'}${d.geregistreerdOp ? ` · sinds ${datum(d.geregistreerdOp)}` : ''}`,
      { size: 9 },
    );
  }

  kop('Niet gecontroleerd');
  for (const x of r.nietGecontroleerd) tekst(`- ${x}`, { size: 9 });
  y -= 10;
  tekst(`Rapportversie ${r.versie}, scoremodel ${r.modelVersie}. Nagekeken door een Qbicle-expert vóór oplevering.`, { size: 8, kleur: '0.31 0.41 0.46' });
  pages.push(ops);

  // PDF opbouwen: catalogus, pagina's, twee lettertypen, inhoud per pagina.
  const n = pages.length;
  const objs: string[] = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const content = p.join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
  });
  objs.push(`<< /Title ${pdfText(`Qbicle Audit ${deal.codenaam}`)} /Producer (Qbicle) >>`);
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}
