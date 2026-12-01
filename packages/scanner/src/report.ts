import { buildWebProfiles } from './profiel.ts';
import type { ScanReport } from './scan.ts';

const STATUS_NL: Record<string, string> = {
  einde: 'GEEN UPDATES MEER',
  binnenkort: 'updates stoppen binnenkort',
  achter: 'updates beschikbaar',
  'nieuwere-reeks': 'ondersteund, nieuwere versie beschikbaar',
  actueel: 'actueel',
  onbekend: 'niet te beoordelen',
  beheerd: 'bijgewerkt door leverancier',
};

const OUTCOME_NL = {
  ok: 'In orde',
  finding: 'Aandacht nodig',
  unknown: 'Onbekend',
  error: 'Niet gelukt',
  not_applicable: 'Niet van toepassing',
} as const;

const CERTAINTY_NL = {
  vastgesteld: 'Gemeten',
  mogelijk: 'Mogelijk risico',
  onbekend: 'Onbekend',
  opgegeven: 'Door jou opgegeven',
} as const;

const FOR_WHO_NL = { zelf: 'Zelf', 'it-partner': 'IT-partner', webbouwer: 'Webbouwer', hosting: 'Hostingpartij', platform: 'Platform' } as const;

/** Korte samenvatting in gewone taal voor de opdrachtregel. */
export function formatReport(r: ScanReport): string {
  const s = r.score;
  const lines: string[] = [];
  lines.push(`Qbicle Light scan van ${r.domain}`);
  lines.push(`Scanner ${r.scannerVersion} · scoremodel ${s.modelVersion} · ${new Date(r.finishedAt).toLocaleString('nl-NL')}`);
  lines.push('');
  lines.push(`Urgentie: ${s.urgency}/100 (${s.band.label})`);
  lines.push(`Dekking: ${s.coverage.pct}% (${s.coverage.done} van ${s.coverage.applicable} controles afgerond)`);
  if (s.coverageWarning) lines.push(s.coverageWarning);
  lines.push('');
  if (s.topActions.length === 0) {
    lines.push('Geen acties nodig op basis van wat we konden controleren.');
  } else {
    lines.push(`Belangrijkste acties (${s.topActions.length} van ${s.actionCount}):`);
    s.topActions.forEach((a, i) => {
      lines.push(`${i + 1}. ${a.title}  [${FOR_WHO_NL[a.forWho]}${a.platform ? `, via ${a.platform}` : ''}]`);
      lines.push(`   ${a.why}`);
    });
  }
  for (const n of s.platformNotes) {
    lines.push('');
    lines.push(`Ligt bij ${n.platform} (${n.fingerprints.length} ${n.fingerprints.length === 1 ? 'bevinding' : 'bevindingen'}, telt niet mee):`);
    lines.push(`   ${n.platform} bepaalt deze instellingen. Dit kun je doen: vraag ${n.platform} hoe zij je website beveiligen en neem dat op bij je leveranciers.`);
  }
  for (const p of buildWebProfiles(r.checks)) {
    if (!p.onderdelen.length) continue;
    lines.push('');
    lines.push(`Software en server van ${new URL(p.website).hostname}${p.kennisStand ? ` (kennis endoflife.date ${p.kennisStand})` : ''}:`);
    for (const o of p.onderdelen) {
      const zeker = !o.versie ? 'versie verborgen' : o.versieZekerheid === 'zeker' && o.productZekerheid === 'zeker' ? 'zeker' : 'waarschijnlijk';
      lines.push(`- ${o.naam}${o.versie ? ` ${o.versie}` : ''} [${zeker}] ${STATUS_NL[o.status] ?? o.status} · ${o.wie}`);
    }
  }
  lines.push('');
  lines.push('Alle controles:');
  for (const c of r.checks) {
    const where = c.asset.type === 'website' ? ` (${new URL(c.asset.value).hostname})` : c.asset.type === 'subdomein' ? ` (${c.asset.value})` : '';
    lines.push(`- ${OUTCOME_NL[c.outcome].padEnd(19)} ${c.title}${where}`);
    const contrib = new Map(s.contributions.map((x) => [x.fingerprint, x]));
    for (const f of c.findings) {
      const x = contrib.get(f.fingerprint);
      const tag = x?.p === 0 ? `, ligt bij ${f.platform ?? 'het platform'}` : x?.info ? ', ter info' : '';
      lines.push(`    · ${f.title} [${CERTAINTY_NL[f.certainty]}${tag}]`);
      if (f.vulns?.length) lines.push(`      ${f.detail}`);
      for (const src of f.sources ?? []) lines.push(`      Bron: ${src.name} ${src.url}`);
    }
    if (c.message && c.outcome !== 'finding') lines.push(`    ${c.message}`);
  }
  if (r.subdomeinen) {
    lines.push('');
    lines.push(`Subdomeinen (${r.subdomeinen.subdomeinen.length}${r.subdomeinen.certificaatlogboek ? '' : ', certificaatlogboek niet geraadpleegd'}):`);
    for (const s of r.subdomeinen.subdomeinen) lines.push(`- ${s.naam}${s.cname ? ` -> ${s.cname}` : ''} [${s.bronnen.join(', ')}]`);
  }
  if (r.verwanteDomeinen?.length) {
    lines.push('');
    lines.push('Hoort dit ook bij jullie?');
    for (const v of r.verwanteDomeinen) lines.push(`- ${v.domein} (${v.dienst}; ${v.bewijs.map((b) => `${b.soort} via ${b.via}`).join(', ')})`);
  }
  return lines.join('\n');
}
