import { auditKluisAan, type Deal, type DealRapport, type Kleur } from '@qbicle/platform';
import { pdfDocument, pdfText, wrap } from './pdf.ts';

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

  const kluis = auditKluisAan(deal.organizationId);
  const u = r.vragenlijst;
  if (kluis) kop('Volwassenheid, software en integratie');
  if (!kluis) {
    // Vragenlijst en Bewijs staan uit (vlag QBICLE_AUDIT_KLUIS): geen lege secties in het rapport.
  } else if (!u) {
    tekst('Niet gecontroleerd: de verkoper heeft de vragenlijst nog niet ingediend.', { size: 9 });
  } else {
    tekst(`Ingediend op ${u.ingediendOp?.slice(0, 10) ?? '-'}${u.ingediendDoor ? ` door ${u.ingediendDoor}` : ''}${u.gewijzigdOp ? `; daarna gewijzigd op ${u.gewijzigdOp.slice(0, 10)}${u.gewijzigdDoor ? ` door ${u.gewijzigdDoor}` : ''}` : ''}${u.naOplevering ? ' (na de oplevering, niet beoordeeld)' : ''}.`, { size: 8, kleur: '0.31 0.41 0.46' });
    tekst(`Volwassenheid volgens de verkoper: ${u.volwassenheid.niveau === null ? 'onbekend' : `niveau ${u.volwassenheid.niveau} van 5`}. ${u.volwassenheid.zin}`, { size: 9, bold: true });
    for (const d of u.volwassenheid.domeinen) tekst(`${d.naam}: ${d.niveau === null ? 'onbekend' : `niveau ${d.niveau}`} (${d.bron}, ${d.beantwoord} van ${d.vragen} beantwoord)`, { size: 9 });
    for (const t of u.volwassenheid.tegenstrijdigheden) tekst(`${t.bron === 'koppeling' ? 'Koppeling' : 'Scan'} ziet iets anders: ${t.tekst}`, { size: 9 });
    y -= 6;
    tekst('Software als bezit', { size: 10, bold: true });
    if (!u.software.length) tekst('Geen applicaties ingevuld.', { size: 9 });
    for (const a of u.software) tekst(`${a.app.naam}: ${a.oordeel}. ${a.redenen.join(' ')}${a.bibliotheken ? ` Bibliotheken: ${a.bibliotheken}` : ''}`, { size: 9 });
    y -= 6;
    tekst(
      `Integratie bij de koper: ${u.integratie.totaalWeken ? `${u.integratie.totaalWeken.laag} tot ${u.integratie.totaalWeken.hoog} weken` : 'nog niet te schatten'}`,
      { size: 10, bold: true },
    );
    for (const f of u.integratie.fases) tekst(`${f.wanneer} (${f.wekenLaag}-${f.wekenHoog} weken): ${f.wat}${f.let_op.length ? ` Let op: ${f.let_op.join(' ')}` : ''}`, { size: 9 });
    if (u.integratie.onbekend.length) tekst(`Nog onbekend: ${u.integratie.onbekend.join(' ')}`, { size: 8, kleur: '0.31 0.41 0.46' });
  }

  const b = r.bewijs;
  if (kluis) kop('Bewijs in de kluis');
  if (!kluis) {
    // uit
  } else if (!b) {
    tekst('Niet gecontroleerd: de verkoper heeft nog geen bewijs aangeleverd. Antwoorden blijven claims.', { size: 9 });
  } else {
    for (const c of b.claims) tekst(`${c.uitkomst}: ${c.tekst}`, { size: 9, bold: c.uitkomst === 'tegengesproken' });
    for (const k of b.koppelingen) {
      tekst(`${k.bron === 'microsoft365' ? 'Microsoft 365' : 'Google Workspace'}${k.test ? ' (testomgeving, nagebootst, telt niet mee)' : ''}: ${k.status}${k.gelezenOp ? `, gelezen ${k.gelezenOp.slice(0, 10)}` : ''}${k.door ? `, door ${k.door}` : ''}`, { size: 10, bold: true });
      for (const c of k.controles) tekst(`${c.titel}: ${c.stand === 'in_orde' ? 'in orde' : c.stand === 'aandacht' ? 'aandacht' : 'niet gecontroleerd'}. ${c.zin}`, { size: 9 });
    }
    for (const x of b.bibliotheken) tekst(`Bibliotheken ${x.applicatie} (${x.soort}${x.door ? `, door ${x.door}` : ''}${x.naOplevering ? ', na de oplevering aangeleverd, niet beoordeeld' : ''}): ${x.oordeel.zin}`, { size: 9 });
    for (const d of b.documenten) tekst(`Document bij ${d.onderwerpNaam}: ${d.bestandsnaam} (SHA-256 ${d.sha256.slice(0, 16)}, ${d.op.slice(0, 10)}${d.door ? `, door ${d.door}` : ''}${d.naOplevering ? ', na de oplevering aangeleverd, niet beoordeeld' : ''})`, { size: 9 });
    if (b.verwijderd) tekst(`Let op: er is ${b.verwijderd} keer bewijs uit de kluis gehaald (zie logboek).`, { size: 9, bold: true });
    if (b.documenten.length) tekst('Qbicle controleert of een bestand echt is wat het lijkt, niet wat erin staat.', { size: 8, kleur: '0.31 0.41 0.46' });
  }

  if (r.leveranciers?.length) {
    kop('Leveranciers die we van buitenaf zien');
    for (const l of r.leveranciers) tekst(`${l.rol}: ${l.naam} (${l.bron})`, { size: 9 });
  }

  if (r.ddChecklist?.length) {
    kop('Due-diligencechecklist: IT en security');
    for (const d of r.ddChecklist) {
      ruimte(30);
      tekst(`${d.onderwerp} · ${d.stand}`, { size: 9, bold: true });
      tekst(`${d.checklist}. ${d.uitleg}`, { size: 8, kleur: '0.31 0.41 0.46' });
      if ((d.stand === 'opvragen bij verkoper' || d.stand === 'deels') && d.vraag) tekst(`Vraag aan de verkoper: ${d.vraag}`, { size: 8 });
    }
  }

  kop('Niet gecontroleerd');
  for (const x of r.nietGecontroleerd) tekst(`- ${x}`, { size: 9 });
  y -= 10;
  tekst(`Rapportversie ${r.versie}, scoremodel ${r.modelVersie}. Nagekeken door een Qbicle-expert vóór oplevering.`, { size: 8, kleur: '0.31 0.41 0.46' });
  pages.push(ops);

  return pdfDocument(pages, `Qbicle Audit ${deal.codenaam}`);
}
