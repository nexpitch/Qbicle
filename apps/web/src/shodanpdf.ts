import type { ShodanOverzicht } from '@qbicle/platform';
import { eersteKeerGezien, NIET_GEZIEN_IS_NIET_IN_ORDE, SHODAN_BRON } from '@qbicle/shodan';
import { pdfText } from './pdf.ts';

/**
 * "Van buiten gezien" als pdf, zonder externe bibliotheek (zoals de factuur en het
 * Audit-rapport). Voorwaarde van Shodan: op elke pagina met Shodan-gegevens staat
 * "Bron: Shodan". Dat staat daarom in de voet van ELKE pagina; in de lopende tekst
 * noemen we de naam niet (Erik, 1-12-2026).
 */

const W = 595.28;
const H = 841.89;
const M = 50;
const NACHT = '0.043 0.165 0.231';
const GRIJS = '0.31 0.41 0.46';
const KLEUR = { crit: '0.784 0.255 0.310', warn: '0.761 0.478 0.090', info: '0.490 0.565 0.604', unk: '0.490 0.565 0.604' } as const;
const URG = { crit: 'Nu dichtzetten', warn: 'Nalopen', info: 'Ter info' } as const;

const datum = (d: Date | string) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });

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

/** De voettekst van elke pagina; los geëxporteerd zodat de test kan controleren dat hij overal staat. */
export const SHODAN_PDF_VOET = `${SHODAN_BRON.tekst} (${SHODAN_BRON.url}). Passieve waarneming: niet gezien is niet hetzelfde als dicht.`;

export function shodanPdf(o: ShodanOverzicht & { organisatie: string; opgesteldOp: Date }): Uint8Array {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 0;
  const kopVoet = () => {
    ops.push(`${GRIJS} rg`);
    ops.push(`BT /F1 8 Tf ${M} ${H - 30} Td ${pdfText(`Qbicle · Van buiten gezien · ${o.organisatie} · ${datum(o.opgesteldOp)}`)} Tj ET`);
    ops.push(`BT /F1 8 Tf ${M} 28 Td ${pdfText(`${SHODAN_PDF_VOET} Pagina ${pages.length + 1}`)} Tj ET`);
    ops.push(`${NACHT} rg`);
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
  const tekst = (s: string, opt: { size?: number; bold?: boolean; x?: number; kleur?: string; na?: number } = {}) => {
    const size = opt.size ?? 10;
    const x = opt.x ?? M;
    // Grote letters hebben meer ruimte boven de regel nodig dan de vorige (kleinere) regel liet.
    if (size > 12) y -= size - 10;
    for (const l of wrap(s, size, W - x - M)) {
      ruimte(size + 4);
      if (opt.kleur) ops.push(`${opt.kleur} rg`);
      ops.push(`BT /${opt.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfText(l)} Tj ET`);
      if (opt.kleur) ops.push(`${NACHT} rg`);
      y -= size + 4;
    }
    y -= opt.na ?? 0;
  };
  const blokje = (k: keyof typeof KLEUR, x: number, yy: number) => ops.push(`${KLEUR[k]} rg ${x} ${yy} 8 8 re f ${NACHT} rg`);

  nieuwePagina();
  const s = o.samenvatting;
  tekst('Van buiten gezien', { size: 11, bold: true, kleur: '0.012 0.302 0.424' });
  tekst(o.organisatie, { size: 22, bold: true, na: 12 });
  tekst(s.getal === null ? '-' : String(s.getal), { size: 40, bold: true });
  tekst(s.getal === null ? 'nog geen gegevens' : 'om op te pakken', { size: 9, kleur: GRIJS, na: 6 });
  tekst(s.zin, { size: 13, bold: true, na: 6 });
  tekst('We sturen zelf niets naar je adressen. Dit zijn openbare waarnemingen van buitenaf, alleen voor adressen die bij je bevestigde domein horen.', { size: 8, kleur: GRIJS, na: 10 });

  for (const a of o.adressen) {
    if (a.regel === 'uitsluiten') continue;
    ruimte(70);
    y -= 6;
    tekst(a.adres, { size: 14, bold: true });
    const w = a.waarneming;
    if (!a.actief || !w) {
      tekst(a.wachtOp ?? 'Nog niet opgehaald.', { size: 9, kleur: GRIJS, na: 4 });
      continue;
    }
    if (w.geenGegevens || !w.diensten.length) {
      tekst(`Van buiten zijn op dit adres geen open diensten te zien. ${NIET_GEZIEN_IS_NIET_IN_ORDE}`, { size: 9 });
    }
    for (const d of w.diensten) {
      ruimte(50);
      blokje(d.urgentie, M, y - 1);
      tekst(`${URG[d.urgentie]} · ${d.dienst} · poort ${d.poort}${d.transport === 'udp' ? '/udp' : ''}`, { x: M + 14, bold: true });
      tekst(d.betekenis, { x: M + 14, size: 9 });
      tekst(`Wat te doen: ${d.actie}`, { x: M + 14, size: 9 });
      const sinds = eersteKeerGezien(a.sindsWanneer, d.poort, d.transport);
      if (sinds) tekst(`Voor het eerst van buiten gezien op ${datum(sinds)}.`, { x: M + 14, size: 8, kleur: GRIJS });
      const tech = [d.product, d.versie].filter(Boolean).join(' ');
      if (tech || d.gezienOp) tekst(`${tech}${d.gezienOp ? `${tech ? ' · ' : ''}gezien op ${datum(d.gezienOp)}` : ''}`, { x: M + 14, size: 8, kleur: GRIJS });
      if (d.cves.length) tekst(`Vermoed op basis van de versie, niet door ons bevestigd: ${d.cves.slice(0, 12).join(', ')}${d.cves.length > 12 ? ' ...' : ''}`, { x: M + 14, size: 8, kleur: GRIJS });
      y -= 4;
    }
    const zinnen = a.historie.filter((h) => h.zin).slice(0, 5);
    for (const h of zinnen) tekst(`${datum(h.opgehaaldAt)}: ${h.zin}`, { size: 8, kleur: GRIJS });
    tekst(`Bijgewerkt ${a.laatstOpgehaaldAt ? datum(a.laatstOpgehaaldAt) : 'onbekend'}.`, {
      size: 8,
      kleur: GRIJS,
      na: 4,
    });
  }
  pages.push(ops);

  const n = pages.length;
  const objs: string[] = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const content = p.join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
  });
  objs.push(`<< /Title ${pdfText(`Qbicle Van buiten gezien ${o.organisatie}`)} /Producer (Qbicle) /Subject ${pdfText(SHODAN_BRON.tekst)} >>`);
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objs.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}
