import { ZELFOPGAVE_LABEL, UPDATE_TERMIJN_DAGEN, type Stand } from '@qbicle/platform';
import { pdfDocument, pdfText, wrap } from './pdf.ts';

/**
 * "Download mijn stand" als pdf: A4, Helvetica, zonder externe bibliotheek (zoals factuur en
 * Audit-rapport). Twee delen die nooit door elkaar lopen: "Gecontroleerd door Qbicle" en
 * "Opgegeven door jou". Elke pagina draagt de datum; niet gecontroleerd staat er letterlijk.
 */

const W = 595.28;
const H = 841.89;
const M = 50;
const INKT = '0.043 0.165 0.231';
const GRIJS = '0.29 0.39 0.45';
const KLEUR = { crit: '0.706 0.137 0.094', warn: '0.710 0.278 0.031', ok: '0.098 0.451 0.431', unk: '0.490 0.565 0.604', info: '0.490 0.565 0.604' } as const;

const datum = (d: Date | string) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
const tijd = (d: Date | string) => new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const kort = (d: Date | string) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Amsterdam' });

export function standPdf(s: Stand): Uint8Array {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 0;
  const kopVoet = () => {
    ops.push(`${GRIJS} rg`);
    ops.push(`BT /F1 8 Tf ${M} ${H - 30} Td ${pdfText(`Qbicle · Stand van ${s.organisatie} · ${datum(s.gemaakt)}`)} Tj ET`);
    ops.push(
      `BT /F1 7.5 Tf ${M} 28 Td ${pdfText(`Momentopname van ${datum(s.gemaakt)}. Qbicle kijkt van buitenaf; "Opgegeven door jou" is niet door Qbicle gecontroleerd. Pagina ${pages.length + 1}`)} Tj ET`,
    );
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
  const tekst = (t: string, o: { size?: number; bold?: boolean; x?: number; width?: number; kleur?: string; na?: number } = {}) => {
    const size = o.size ?? 10;
    const x = o.x ?? M;
    // Grote letters steken boven de regel uit: eerst wat extra ruimte, anders overlappen ze de regel erboven.
    const boven = size > 11 ? size * 0.75 - 8 : 0;
    for (const l of wrap(t, size, o.width ?? W - x - M)) {
      ruimte(size + 4 + boven);
      y -= boven;
      if (o.kleur) ops.push(`${o.kleur} rg`);
      ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfText(l)} Tj ET`);
      if (o.kleur) ops.push(`${INKT} rg`);
      y -= size + 4;
    }
    y -= o.na ?? 0;
  };
  /** Eén regel in kolommen (tabel), zonder afbreken: te lange tekst wordt ingekort. */
  const rij = (cellen: { t: string; x: number; w: number; bold?: boolean; kleur?: string }[], size = 8.5) => {
    ruimte(size + 6);
    for (const c of cellen) {
      const max = Math.max(4, Math.floor(c.w / (size * 0.5)));
      const t = c.t.length > max ? `${c.t.slice(0, max - 3)}...` : c.t;
      if (c.kleur) ops.push(`${c.kleur} rg`);
      ops.push(`BT /${c.bold ? 'F2' : 'F1'} ${size} Tf ${c.x.toFixed(2)} ${y.toFixed(2)} Td ${pdfText(t)} Tj ET`);
      if (c.kleur) ops.push(`${INKT} rg`);
    }
    y -= size + 6;
  };
  const lijn = () => ops.push(`0.85 G 0.5 w ${M} ${(y + 11).toFixed(2)} m ${(W - M).toFixed(2)} ${(y + 11).toFixed(2)} l S`);
  const kop = (t: string, sub?: string) => {
    ruimte(60);
    y -= 10;
    tekst(t, { size: 15, bold: true, na: 2 });
    if (sub) tekst(sub, { size: 9, kleur: GRIJS, na: 4 });
  };
  const blokje = (k: keyof typeof KLEUR, x: number, yy: number) => ops.push(`${KLEUR[k]} rg ${x} ${yy} 7 7 re f ${INKT} rg`);

  const d = s.dashboard;
  const gecontroleerd = Boolean(d.lastScanAt);
  nieuwePagina();

  // Eén getal, één zin.
  tekst('Qbicle · Mijn stand', { size: 11, bold: true, kleur: '0.012 0.302 0.424' });
  tekst(s.organisatie, { size: 22, bold: true, na: 2 });
  tekst(`Gemaakt op ${datum(s.gemaakt)}${gecontroleerd ? ` · laatste controle ${datum(d.lastScanAt!)}` : ''}`, { size: 9, kleur: GRIJS, na: 14 });
  if (gecontroleerd) {
    tekst(`${d.urgency} / 100`, { size: 40, bold: true, na: 4 });
    tekst(`Urgentie: ${d.band.label}. Hoger = meer om op te pakken.${d.coverage ? ` We konden ${d.coverage.pct}% controleren; wat we niet konden controleren telt niet als in orde.` : ''}`, { size: 9, kleur: GRIJS, na: 8 });
  } else {
    tekst('Niet gecontroleerd', { size: 26, bold: true, kleur: KLEUR.unk, na: 4 });
    tekst('Er is nog geen controle afgerond. Dit is dus géén bewijs dat alles in orde is.', { size: 10, na: 8 });
  }
  const updatesZin =
    s.updates.opgelost > 0
      ? `${s.updates.opgelostBinnenTermijn} van de ${s.updates.opgelost} opgeloste updates binnen ${UPDATE_TERMIJN_DAGEN} dagen geïnstalleerd${s.updates.open ? `, ${s.updates.open} ${s.updates.open === 1 ? 'staat' : 'staan'} nog open` : ''}.`
      : s.updates.open
        ? `${s.updates.open} ${s.updates.open === 1 ? 'update staat' : 'updates staan'} nog open.`
        : gecontroleerd
          ? 'Geen achterstallige updates gezien in het afgelopen jaar.'
          : '';
  if (updatesZin) tekst(updatesZin, { size: 12, bold: true, na: 6 });

  // Deel 1
  kop('Gecontroleerd door Qbicle', 'Van buitenaf, zoals een bezoeker of aanvaller het ziet. Zonder in te loggen en zonder iets uit te proberen.');
  tekst('Domeinen', { size: 10, bold: true, na: 2 });
  if (!d.perDomein.length) tekst('Nog geen domein toegevoegd: niet gecontroleerd.', { size: 9 });
  const STAND: Record<string, { label: string; k: keyof typeof KLEUR }> = {
    urgent: { label: 'Direct oppakken', k: 'crit' },
    aandacht: { label: 'Aandacht nodig', k: 'warn' },
    in_orde: { label: 'In orde', k: 'ok' },
    niet_gescand: { label: 'Niet gecontroleerd (nog geen scan)', k: 'unk' },
    onbevestigd: { label: 'Niet gecontroleerd (niet bevestigd)', k: 'unk' },
  };
  for (const dom of d.perDomein) {
    const st = STAND[dom.stand] ?? { label: dom.stand, k: 'unk' as const };
    ruimte(16);
    blokje(st.k, M, y - 1);
    tekst(`${dom.naam}: ${st.label}${dom.acties ? ` · ${dom.acties} ${dom.acties === 1 ? 'actie' : 'acties'}` : ''}`, { x: M + 13, size: 9 });
  }
  y -= 6;
  tekst('Onderdelen', { size: 10, bold: true, na: 2 });
  const groepen = d.groups.filter((g) => g.count > 0);
  if (!groepen.length) tekst('Nog niets gevonden om te laten zien: niet gecontroleerd.', { size: 9 });
  for (const g of groepen) {
    const k: keyof typeof KLEUR = g.level === 'crit' ? 'crit' : g.level === 'warn' ? 'warn' : g.level === 'ok' || g.level === 'info' ? 'ok' : 'unk';
    const zin = g.withIssues ? `${g.withIssues} van ${g.count} met aandachtspunten` : g.level === 'unk' ? `${g.count} gezien, niet volledig gecontroleerd` : `${g.count} gecontroleerd, in orde`;
    ruimte(16);
    blokje(k, M, y - 1);
    tekst(`${g.label}: ${zin}`, { x: M + 13, size: 9 });
  }
  y -= 6;
  const open = d.actions.filter((a) => a.level !== 'info');
  tekst(`Open acties (${open.length})`, { size: 10, bold: true, na: 2 });
  if (!open.length) tekst(gecontroleerd ? 'Geen open acties.' : 'Niet gecontroleerd.', { size: 9 });
  for (const a of open.slice(0, 8)) {
    ruimte(16);
    blokje(a.level === 'crit' ? 'crit' : 'warn', M, y - 1);
    tekst(a.title, { x: M + 13, size: 9 });
  }
  if (open.length > 8) tekst(`en nog ${open.length - 8} meer in Qbicle.`, { x: M + 13, size: 9, kleur: GRIJS });

  // Back-up-bewijs: alleen als we echt back-upmeldingen zagen. Anders blijft back-up "Opgegeven door jou".
  if (s.backup) {
    const b = s.backup;
    y -= 6;
    tekst('Back-up', { size: 10, bold: true, na: 2 });
    ruimte(16);
    blokje(b.niveau, M, y - 1);
    tekst(
      b.laatsteGeslaagd ? `Laatste geslaagde back-up: ${datum(b.laatsteGeslaagd)} om ${tijd(b.laatsteGeslaagd)}. ${b.zin}` : b.zin,
      { x: M + 13, size: 9 },
    );
    for (const t of b.taken.slice(0, 6)) {
      ruimte(14);
      blokje(t.niveau, M + 13, y - 1);
      tekst(`${t.taak}: ${t.laatsteGeslaagd ? `laatst gelukt ${kort(t.laatsteGeslaagd)}` : 'nog geen geslaagde gemeld'}`, { x: M + 26, size: 8.5 });
    }
    if (b.taken.length > 6) tekst(`en nog ${b.taken.length - 6} back-uptaken in Qbicle.`, { x: M + 26, size: 8.5, kleur: GRIJS });
    tekst(
      'Hoe: uit de meldingen die het back-uppakket naar Qbicle stuurt. Dat bewijst dat het pakket meldde dat de back-up lukte; niet waar de back-up staat en niet dat terugzetten werkt.',
      { x: M + 13, size: 8, kleur: GRIJS },
    );
  }

  // Updates
  kop('Updates: hoe lang stonden ze open?', `Verzekeraars vragen vaak of updates binnen ${UPDATE_TERMIJN_DAGEN} dagen geïnstalleerd worden. Gerekend vanaf de dag dat Qbicle de achterstand zag.`);
  if (!s.updates.regels.length) {
    tekst(gecontroleerd ? 'Geen achterstallige updates gezien in de afgelopen 12 maanden.' : 'Niet gecontroleerd.', { size: 9 });
  } else {
    const kol = { wat: M, waar: M + 200, gezien: M + 330, opgelost: M + 400, dagen: M + 470 };
    rij([
      { t: 'Update', x: kol.wat, w: 195, bold: true },
      { t: 'Waar', x: kol.waar, w: 125, bold: true },
      { t: 'Gezien', x: kol.gezien, w: 65, bold: true },
      { t: 'Opgelost', x: kol.opgelost, w: 65, bold: true },
      { t: 'Dagen', x: kol.dagen, w: 50, bold: true },
    ]);
    lijn();
    for (const r of s.updates.regels.slice(0, 40)) {
      rij([
        { t: r.titel, x: kol.wat, w: 195 },
        { t: r.asset, x: kol.waar, w: 125 },
        { t: kort(r.gezien), x: kol.gezien, w: 65 },
        { t: r.opgelost ? kort(r.opgelost) : 'nog open', x: kol.opgelost, w: 65, kleur: r.opgelost ? undefined : KLEUR.warn },
        { t: `${r.dagen}${r.binnenTermijn ? '' : ' (>30)'}`, x: kol.dagen, w: 50, bold: !r.binnenTermijn, kleur: r.binnenTermijn ? KLEUR.ok : KLEUR.crit },
      ]);
    }
    if (s.updates.regels.length > 40) tekst(`en nog ${s.updates.regels.length - 40} meer in Qbicle.`, { size: 9, kleur: GRIJS });
  }

  // Deel 2
  kop('Opgegeven door jou', 'Dit kan Qbicle van buitenaf niet zien. Het staat hier zoals jullie het opgaven, met datum. Qbicle heeft het niet gecontroleerd.');
  for (const z of s.zelfopgave) {
    ruimte(44);
    tekst(z.titel, { size: 10, bold: true });
    tekst(z.tekst, { size: 8.5, kleur: GRIJS });
    if (z.antwoord) {
      tekst(`Antwoord: ${ZELFOPGAVE_LABEL[z.antwoord]}${z.toelichting ? ` · ${z.toelichting}` : ''}`, { size: 9.5, bold: true });
      tekst(`Opgegeven op ${datum(z.op!)}${z.door ? ` door ${z.door}` : ''}.`, { size: 8, kleur: GRIJS, na: 6 });
    } else {
      tekst('Niet opgegeven.', { size: 9.5, bold: true, kleur: KLEUR.unk, na: 6 });
    }
    if (z.vraag === 'backup' && s.backup) tekst('Of het back-uppakket een geslaagde back-up meldt, ziet Qbicle ook zelf: zie "Back-up" onder "Gecontroleerd door Qbicle".', { size: 8, kleur: GRIJS, na: 6 });
  }

  kop('Wat Qbicle niet controleert');
  for (const t of [
    'Wat binnen je netwerk of op laptops gebeurt (behalve wat je zelf koppelt).',
    s.backup
      ? 'Of terugzetten van de back-up werkt, of er een virusscanner draait en of medewerkers getraind zijn: zie "Opgegeven door jou".'
      : 'Of back-ups werken, of er een virusscanner draait en of medewerkers getraind zijn: zie "Opgegeven door jou".',
    'Inloggen of kwetsbaarheden uitproberen: dat doen we nooit.',
  ])
    tekst(`- ${t}`, { size: 9 });
  pages.push(ops);
  return pdfDocument(pages, `Stand van ${s.organisatie} (${kort(s.gemaakt)})`);
}
