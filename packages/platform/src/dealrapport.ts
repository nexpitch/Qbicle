import { buildWebProfiles, type RdapInfo, type ScanReport, type WebProfiel } from '@qbicle/scanner';
import { bouwDdChecklist, leveranciersVanBuitenaf, type DdPakket, type DdRegel, type Leverancier } from './dealchecklist.ts';
import { beoordeelVragenlijst, type KoperPlan, type VragenlijstInvoer, type VragenlijstUitkomst } from './dealvragenlijst.ts';
import { toetsClaims, type BibliotheekOordeel, type ClaimToets, type KluisControle } from './dealbewijs.ts';
import type { DealBewijs } from './dealkluis.ts';
import { ACTIONS, MODEL_VERSION, score, WEIGHTS, type Finding, type Outcome, type Source } from '@qbicle/score';

/**
 * Het rapport van een Qbicle Audit (Quick Scan), opgebouwd uit de scans van de
 * domeinen van de doelonderneming. Pure functie: geen database, geen netwerk.
 *
 * Regels (Qbicle-stijl en eerlijke dekking):
 * - Pagina 1 = één getal (Deal Risk Score 0-100, hoger = meer risico), één zin, één knop.
 * - Wat we niet konden of mochten controleren is grijs: "niet gecontroleerd", nooit groen.
 * - Herstelkosten zijn een bandbreedte en een indicatie; een expert loopt ze na vóór oplevering.
 * - De kolom "voor de deal" is om te bespreken met de jurist van de koper, geen juridisch advies.
 */

export const DEAL_RAPPORT_VERSIE = 'audit-quick-2026.11-v1';
/** Uurtarief voor de indicatie van herstelkosten (excl. btw). Aanname, door een expert te toetsen. */
export const HERSTEL_UURTARIEF_EURO = 110;
export const MAX_RED_FLAGS = 10;

export type Kleur = 'rood' | 'oranje' | 'groen' | 'grijs';

export interface DealDomeinInvoer {
  domain: string;
  status: 'wachtrij' | 'bezig' | 'klaar' | 'mislukt';
  report: ScanReport | null;
  rdap: RdapInfo | null;
  error: string | null;
}

export interface Tegel {
  key: 'buitenkant' | 'software' | 'mail' | 'eigendom' | 'compliance' | 'continuiteit' | 'code';
  titel: string;
  kleur: Kleur;
  zin: string;
}

export interface RedFlag {
  key: string;
  kleur: 'rood' | 'oranje';
  titel: string;
  waarom: string;
  /** Wat we precies zagen, per asset. */
  bewijs: { asset: string; detail: string; zekerheid: string }[];
  bronnen: Source[];
  herstel: { urenLaag: number; urenHoog: number; euroLaag: number; euroHoog: number };
  /** Om te bespreken in de deal. */
  voorDeDeal: string;
  gewicht: number;
}

export interface PlanStap {
  periode: 'Week 1-2' | 'Maand 1' | 'Maand 2-3';
  actie: string;
  wie: string;
  uren: string;
}

export interface AssetRegel {
  soort: string;
  waarde: string;
  extra: string | null;
}

export interface DealRapport {
  versie: string;
  modelVersie: string;
  opgesteldOp: string;
  score: number;
  scoreLabel: string;
  dekkingPct: number;
  zin: string;
  tegels: Tegel[];
  redFlags: RedFlag[];
  herstelTotaal: { euroLaag: number; euroHoog: number };
  honderdDagen: PlanStap[];
  assets: AssetRegel[];
  domeinen: { domein: string; stand: 'gescand' | 'mislukt' | 'nog bezig'; uitleg: string | null; houder: string | null; registrar: string | null; geregistreerdOp: string | null }[];
  nietGecontroleerd: string[];
  websites: { website: string; hosting: string | null; software: string[] }[];
  /** IT- en securitypunten uit de due-diligencechecklist, met wat we ermee deden. */
  ddChecklist: DdRegel[];
  /** Leveranciers die van buitenaf te zien zijn (registrar, DNS, mail, hosting). */
  leveranciers: Leverancier[];
  /** Uitkomst van de vragenlijst van de verkoper; null zolang die niet is ingediend. */
  vragenlijst: VragenlijstUitkomst | null;
  /** Bewijs dat de verkoper in de kluis zette; null als er niets is. */
  bewijs: RapportBewijs | null;
}

export interface RapportBewijs {
  documenten: { id: string; onderwerp: string; onderwerpNaam: string; bestandsnaam: string; bytes: number; sha256: string; op: string; door: string | null; naOplevering?: boolean }[];
  koppelingen: { bron: 'microsoft365' | 'google'; status: 'toestemming' | 'gelezen' | 'mislukt'; tenantNaam: string | null; melding: string | null; controles: KluisControle[]; test: boolean; gelezenOp: string | null; door: string | null; naOplevering?: boolean }[];
  /** Hoe vaak er bewijs is verwijderd (logboek). */
  verwijderd: number;
  /** Antwoorden van de verkoper naast wat de koppeling zag. */
  claims: ClaimToets[];
  bibliotheken: { applicatie: string; soort: string; bestandsnaam: string; oordeel: BibliotheekOordeel; op: string; door: string | null; naOplevering?: boolean }[];
}

/** Uren (laag, hoog) per actie uit het scoremodel. Extra assets met dezelfde actie: +50% per stuk. */
const HERSTEL_UREN: Record<string, [number, number]> = {
  'cert-vernieuwen': [1, 4],
  'cert-automatisch': [1, 3],
  'spf-instellen': [1, 2],
  'spf-repareren': [1, 3],
  'dmarc-instellen': [2, 4],
  'dmarc-aanscherpen': [2, 8],
  'nagemaakt-domein': [1, 4],
  'https-afdwingen': [1, 2],
  'website-headers': [2, 6],
  'cookies-beveiligen': [1, 4],
  'versies-verbergen': [1, 2],
  'software-bijwerken': [8, 40],
  'server-bijwerken': [4, 24],
  'mail-dichtzetten': [1, 1],
  'mta-sts-instellen': [1, 3],
  'mta-sts-repareren': [1, 2],
  'dkim-vernieuwen': [1, 2],
  'dnssec-aanzetten': [1, 2],
  'dnssec-repareren': [2, 4],
  'caa-instellen': [0.5, 1],
  'securitytxt-plaatsen': [0.5, 1],
};
const HERSTEL_STANDAARD: [number, number] = [2, 8];

const VOOR_DE_DEAL: Record<string, string> = {
  'cert-vernieuwen': 'Laten herstellen vóór closing (opschortende voorwaarde). Klein werk, maar klanten zien nu een waarschuwing.',
  'software-bijwerken': 'Herstelkosten meenemen in de prijs, of een garantie dat de software binnen 30 dagen na closing is bijgewerkt. Vraag of er incidenten zijn geweest.',
  'server-bijwerken': 'Vraag wie de server beheert en of er een onderhoudscontract is. Herstel opnemen in het 100-dagenplan; bij een actief misbruikt lek vóór closing.',
  'dnssec-repareren': 'Laten herstellen vóór closing: het domein kan nu voor een deel van de bezoekers onbereikbaar zijn.',
  'spf-repareren': 'Herstel na closing; vraag in de vragenlijst of er fraude met nagemaakte mail is geweest.',
  'spf-instellen': 'Herstel na closing; vraag in de vragenlijst of er fraude met nagemaakte mail is geweest.',
  'dmarc-instellen': 'Herstel na closing; vraag in de vragenlijst of er fraude met nagemaakte mail is geweest.',
  'nagemaakt-domein': 'Vraag of de verkoper fraude via nagemaakte domeinen heeft gehad, en of er een claim of melding loopt.',
};
const VOOR_DE_DEAL_STANDAARD = 'Herstel opnemen in het 100-dagenplan; geen invloed op de prijs verwacht.';

const WIE: Record<string, string> = { zelf: 'Koper (nieuwe eigenaar)', 'it-partner': 'IT-partner', webbouwer: 'Webbouwer', hosting: 'Hostingpartij' };

const SOFTWARE_KEYS = /^web\.(software|server|bibliotheek)_|^web\.version_disclosed$/;
const MAIL_CHECKS = new Set(['mail.mx', 'mail.spf', 'mail.dmarc', 'mail.dkim', 'mail.mtasts', 'dns.dnssec', 'dns.caa', 'mail.nagemaakt']);
const COMPLIANCE_KEYS = /^web\.(securitytxt|cookie)_/;

function tegelVoorFindings(
  key: Tegel['key'],
  titel: string,
  findings: Finding[],
  uitgevoerd: number,
  teksten: { rood: string; oranje: string; groen: string; grijs: string },
): Tegel {
  if (uitgevoerd === 0) return { key, titel, kleur: 'grijs', zin: teksten.grijs };
  const b = Math.max(0, ...findings.map((f) => (f.certainty === 'onbekend' ? 0 : (WEIGHTS[f.key]?.b ?? 5))));
  const kev = findings.some((f) => f.vulns?.some((v) => v.inKev));
  if (b >= 25 || kev) return { key, titel, kleur: 'rood', zin: teksten.rood };
  if (b >= 5) return { key, titel, kleur: 'oranje', zin: teksten.oranje };
  return { key, titel, kleur: 'groen', zin: teksten.groen };
}

const euro = (uren: number) => Math.round((uren * HERSTEL_UURTARIEF_EURO) / 50) * 50;

export function bouwDealRapport(
  domeinen: DealDomeinInvoer[],
  opts: {
    now?: Date;
    doelNaam?: string | null;
    pakket?: DdPakket;
    vragenlijst?: { invoer: VragenlijstInvoer; plan: KoperPlan; ingediendOp: Date; ingediendDoor?: string | null; gewijzigdOp?: Date | null; gewijzigdDoor?: string | null } | null;
    bewijs?: DealBewijs | null;
    /** Moment van goedkeuring door de reviewer: wat daarna is aangeleverd, is niet beoordeeld. */
    opgeleverdOp?: Date | null;
  } = {},
): DealRapport {
  const klaar = domeinen.filter((d) => d.status === 'klaar' && d.report);
  const b = opts.bewijs ?? { documenten: [], koppelingen: [], bibliotheken: [], verwijderd: 0 };
  // Nagebootste koppelingen (testomgeving) tellen nooit mee als meting: alleen beweren wat we echt lazen.
  const gelezen = b.koppelingen.filter((k) => k.status === 'gelezen' && !k.test);
  const opgeleverd = opts.opgeleverdOp ?? null;
  const naOplevering = (d: Date | null | undefined) => Boolean(opgeleverd && d && d.getTime() > opgeleverd.getTime());
  const bibliotheken = b.bibliotheken.map((x) => ({ applicatie: x.applicatie, soort: x.soort, bestandsnaam: x.bestandsnaam, oordeel: x.oordeel, op: x.op.toISOString(), door: x.door ?? null, naOplevering: naOplevering(x.op) }));
  // Documenten en lijsten die na de oplevering kwamen, tellen niet mee in tegels en checklist (wel zichtbaar, gemarkeerd).
  const beoordeeldeDocumenten = b.documenten.filter((d) => !naOplevering(d.op));
  const claims = opts.vragenlijst ? toetsClaims(opts.vragenlijst.invoer.antwoorden, gelezen.flatMap((k) => k.controles)) : [];
  const reports = klaar.map((d) => d.report!);
  const findings = reports.flatMap((r) => r.findings);
  const checks = reports.flatMap((r) => r.checks);
  const outcomes: Outcome[] = checks.map((c) => c.outcome);
  // Een domein dat niet gescand kon worden telt als niet gecontroleerd, niet als "in orde".
  for (const d of domeinen) if (d.status !== 'klaar') outcomes.push('unknown');
  const s = score({ findings, outcomes });

  const uitgevoerd = (pred: (c: (typeof checks)[number]) => boolean) =>
    checks.filter((c) => pred(c) && (c.outcome === 'ok' || c.outcome === 'finding')).length;

  // Red flags: per actie gegroepeerd, zwaarste eerst.
  const byFp = new Map(findings.map((f) => [f.fingerprint, f]));
  const perActie = new Map<string, { gewicht: number; fps: string[] }>();
  for (const c of s.contributions) {
    if (c.weight <= 0) continue;
    const a = perActie.get(c.action) ?? { gewicht: 0, fps: [] };
    a.gewicht += c.weight;
    a.fps.push(c.fingerprint);
    perActie.set(c.action, a);
  }
  const alleFlags: RedFlag[] = [...perActie.entries()]
    .sort((a, b) => b[1].gewicht - a[1].gewicht)
    .map(([actie, { gewicht, fps }]) => {
      const fs = fps.map((fp) => byFp.get(fp)!).filter(Boolean);
      const def = ACTIONS[actie] ?? { title: 'Laat deze bevinding beoordelen door een IT-partner', why: 'Hier is nog geen vaste uitleg voor.', forWho: 'it-partner' as const };
      const [laag, hoog] = HERSTEL_UREN[actie] ?? HERSTEL_STANDAARD;
      const assets = new Set(fs.map((f) => f.asset.value)).size;
      const factor = 1 + 0.5 * Math.max(0, assets - 1);
      const urenLaag = Math.round(laag * factor * 2) / 2;
      const urenHoog = Math.round(hoog * factor * 2) / 2;
      const zwaarste = Math.max(...fs.map((f) => WEIGHTS[f.key]?.b ?? 5));
      const kev = fs.some((f) => f.vulns?.some((v) => v.inKev));
      const bronnen = new Map<string, Source>();
      for (const f of fs) for (const b of f.sources ?? []) bronnen.set(b.url, b);
      return {
        key: actie,
        kleur: zwaarste >= 25 || kev ? ('rood' as const) : ('oranje' as const),
        titel: def.title,
        waarom: def.why,
        bewijs: fs.slice(0, 8).map((f) => ({ asset: f.asset.value, detail: f.detail, zekerheid: f.certainty })),
        bronnen: [...bronnen.values()].slice(0, 6),
        herstel: { urenLaag, urenHoog, euroLaag: euro(urenLaag), euroHoog: euro(urenHoog) },
        voorDeDeal: VOOR_DE_DEAL[actie] ?? VOOR_DE_DEAL_STANDAARD,
        gewicht: Math.round(gewicht * 10) / 10,
      };
    });
  const redFlags = alleFlags.slice(0, MAX_RED_FLAGS);
  const herstelTotaal = alleFlags.reduce(
    (t, f) => ({ euroLaag: t.euroLaag + f.herstel.euroLaag, euroHoog: t.euroHoog + f.herstel.euroHoog }),
    { euroLaag: 0, euroHoog: 0 },
  );

  // Tegels.
  const fBuiten = findings.filter((f) => (f.checkKey.startsWith('web.') || f.checkKey.startsWith('tls.')) && !SOFTWARE_KEYS.test(f.key) && !COMPLIANCE_KEYS.test(f.key));
  const fSoftware = findings.filter((f) => SOFTWARE_KEYS.test(f.key));
  const fMail = findings.filter((f) => MAIL_CHECKS.has(f.checkKey) || f.key.startsWith('spf.') || f.key.startsWith('dmarc.') || f.key.startsWith('dnssec.') || f.key.startsWith('caa.') || f.key.startsWith('lookalike.'));
  const fCompliance = findings.filter((f) => COMPLIANCE_KEYS.test(f.key));

  const profielen: WebProfiel[] = reports.flatMap((r) => buildWebProfiles(r.checks));
  const hostingNamen = [...new Set(profielen.map((p) => p.hosting?.naam).filter((x): x is string => Boolean(x)))];

  const rdaps = domeinen.map((d) => d.rdap);
  const metHouder = rdaps.filter((r) => r?.houder).length;
  const zonderRdap = rdaps.filter((r) => !r).length;
  const eigendom: Tegel =
    zonderRdap === domeinen.length
      ? { key: 'eigendom', titel: 'Eigendom domeinen', kleur: 'grijs', zin: 'De registratiegegevens waren niet op te vragen. Vraag de verkoper om bewijs van eigendom.' }
      : metHouder === domeinen.length
        ? { key: 'eigendom', titel: 'Eigendom domeinen', kleur: 'groen', zin: `Alle domeinen staan op naam van een organisatie. Controleer of dat ${opts.doelNaam ? opts.doelNaam : 'de doelonderneming'} is.` }
        : {
            key: 'eigendom',
            titel: 'Eigendom domeinen',
            kleur: 'oranje',
            zin: `Van ${domeinen.length - metHouder} van de ${domeinen.length} domeinen is de houder niet openbaar. Vraag de verkoper aan te tonen dat ze van het bedrijf zijn, niet van een oprichter of bureau.`,
          };

  const tegels: Tegel[] = [
    tegelVoorFindings('buitenkant', 'Websites en certificaten', fBuiten, uitgevoerd((c) => c.group === 'website' || c.group === 'certificaat'), {
      rood: 'Er is iets kapot dat bezoekers of klanten direct merken.',
      oranje: 'Basismaatregelen ontbreken; herstel is klein werk.',
      groen: 'Websites en certificaten zijn op orde.',
      grijs: 'Geen website gevonden of niet gecontroleerd.',
    }),
    tegelVoorFindings('software', 'Software en updates', fSoftware, uitgevoerd((c) => c.checkKey === 'web.software' || c.checkKey === 'web.version_disclosure'), {
      rood: 'Er draait software met bekende lekken of zonder updates.',
      oranje: 'Software loopt achter op updates.',
      groen: 'Geen verouderde software gezien aan de buitenkant.',
      grijs: 'Software was van buitenaf niet vast te stellen.',
    }),
    tegelVoorFindings('mail', 'E-mail en domeinen', fMail, uitgevoerd((c) => c.group === 'e-mail' || c.group === 'domein'), {
      rood: 'Mail of domein is ernstig misbruikbaar.',
      oranje: 'Mail van dit bedrijf is na te maken; herstel is klein werk.',
      groen: 'Mail- en domeininstellingen zijn op orde.',
      grijs: 'Mail en domein niet gecontroleerd.',
    }),
    eigendom,
    tegelVoorFindings('compliance', 'Compliance (buitenkant)', fCompliance, uitgevoerd((c) => c.checkKey === 'web.security_txt' || c.checkKey === 'web.cookies'), {
      rood: 'Er ontbreekt iets wat wettelijk of contractueel verwacht wordt.',
      oranje: 'Meldpunt voor lekken of cookie-instellingen ontbreken. Toestemming voor cookies en AVG zitten in de Deal Scan.',
      groen: 'security.txt en cookie-instellingen op orde. Cookietoestemming, AVG en NIS2 zitten in de Deal Scan.',
      grijs: 'Niet gecontroleerd. Cookietoestemming, AVG en NIS2 zitten in de Deal Scan.',
    }),
    {
      key: 'continuiteit',
      titel: 'Hosting en leveranciers',
      kleur: 'grijs',
      zin: hostingNamen.length
        ? `Websites draaien bij ${hostingNamen.join(', ')}. Contracten, back-ups en sleutelpersonen beoordelen we in de Deal Scan.`
        : 'Niet beoordeeld in de Quick Scan. Contracten, back-ups en sleutelpersonen zitten in de Deal Scan.',
    },
    codeTegel(bibliotheken),
  ];

  const rood = redFlags.filter((f) => f.kleur === 'rood');
  const mislukt = domeinen.filter((d) => d.status === 'mislukt').length;
  const zin =
    klaar.length === 0
      ? 'We konden nog geen domein van de doelonderneming controleren.'
      : rood.length > 0
        ? `${rood.length === 1 ? 'Eén punt vraagt' : `${rood.length} punten vragen`} aandacht vóór signing: ${rood
            .slice(0, 2)
            .map((f) => f.titel.charAt(0).toLowerCase() + f.titel.slice(1))
            .join(' en ')}.`
        : redFlags.length > 0
          ? `Geen deal-killers aan de buitenkant; ${redFlags.length} ${redFlags.length === 1 ? 'herstelpunt' : 'herstelpunten'} voor na de overname.`
          : 'Aan de buitenkant zien we geen punten die de deal raken.';

  const honderdDagen: PlanStap[] = [];
  for (const f of redFlags) {
    const def = ACTIONS[f.key];
    honderdDagen.push({
      periode: f.kleur === 'rood' ? 'Week 1-2' : f.gewicht >= 5 ? 'Maand 1' : 'Maand 2-3',
      actie: f.titel,
      wie: WIE[def?.forWho ?? 'it-partner'] ?? 'IT-partner',
      uren: `${f.herstel.urenLaag}-${f.herstel.urenHoog} uur`,
    });
  }
  honderdDagen.push(
    { periode: 'Week 1-2', actie: 'Beheerdersrechten van domeinen, hosting en mail overdragen aan de koper; oude accounts intrekken', wie: 'Koper met IT-partner', uren: '4-8 uur' },
    { periode: 'Maand 1', actie: 'Domeinen op naam van de nieuwe eigenaar zetten bij de registrar', wie: 'Koper', uren: '1-2 uur' },
    { periode: 'Maand 1', actie: 'Doorlopende bewaking aanzetten, zodat nieuwe lekken en verlopen certificaten direct opvallen', wie: 'Koper', uren: '1 uur' },
  );
  const volgorde = { 'Week 1-2': 0, 'Maand 1': 1, 'Maand 2-3': 2 } as const;
  honderdDagen.sort((a, b) => volgorde[a.periode] - volgorde[b.periode]);

  const assetMap = new Map<string, AssetRegel>();
  for (const r of reports) for (const a of r.assets) assetMap.set(`${a.type}|${a.value}`, { soort: a.type, waarde: a.value, extra: null });
  const websites = profielen.map((p) => ({
    website: p.website,
    hosting: p.hosting?.naam ?? null,
    software: p.onderdelen.map((o) => `${o.naam}${o.versie ? ` ${o.versie}` : ''}${o.status === 'einde' ? ' (geen updates meer)' : o.status === 'achter' ? ' (loopt achter)' : ''}`),
  }));
  for (const w of websites) {
    const a = assetMap.get(`website|${w.website}`);
    if (a) a.extra = [w.hosting, ...w.software].filter(Boolean).join(' · ') || null;
  }

  const vragenlijst = opts.vragenlijst
    ? beoordeelVragenlijst(opts.vragenlijst.invoer, opts.vragenlijst.plan, {
        scan:
          klaar.length > 0
            ? {
                softwareAchter: tegels.some((t) => t.key === 'software' && (t.kleur === 'rood' || t.kleur === 'oranje')),
                mailNaTeMaken: findings.some((f) => (f.key.startsWith('spf.') || f.key.startsWith('dmarc.')) && f.certainty !== 'onbekend'),
                geenMeldpunt: findings.some((f) => f.key.startsWith('web.securitytxt')),
              }
            : null,
        domeinHouderOnbekend: domeinen.some((d) => !d.rdap?.houder),
        ingediendOp: opts.vragenlijst.ingediendOp,
        koppeling: claims,
        bibliotheken: bibliotheken.map((x) => ({
          applicatie: x.applicatie,
          zin: x.oordeel.zin,
          kwetsbaar: x.oordeel.kwetsbaar.length,
          sterkCopyleft: x.oordeel.sterkCopyleft.length,
          kwetsbaarGecontroleerd: x.oordeel.kwetsbaarGecontroleerd,
        })),
      })
    : null;

  if (vragenlijst && opts.vragenlijst) {
    vragenlijst.ingediendDoor = opts.vragenlijst.ingediendDoor ?? null;
    vragenlijst.gewijzigdOp = opts.vragenlijst.gewijzigdOp?.toISOString() ?? null;
    vragenlijst.gewijzigdDoor = opts.vragenlijst.gewijzigdDoor ?? null;
    vragenlijst.naOplevering = naOplevering(opts.vragenlijst.gewijzigdOp ?? opts.vragenlijst.ingediendOp);
  }

  return {
    versie: DEAL_RAPPORT_VERSIE,
    modelVersie: MODEL_VERSION,
    opgesteldOp: (opts.now ?? new Date()).toISOString(),
    score: s.urgency,
    scoreLabel: s.band.label,
    dekkingPct: s.coverage.pct,
    zin,
    tegels,
    redFlags,
    herstelTotaal,
    honderdDagen,
    assets: [...assetMap.values()].sort((a, b) => a.soort.localeCompare(b.soort) || a.waarde.localeCompare(b.waarde)),
    domeinen: domeinen.map((d) => ({
      domein: d.domain,
      stand: d.status === 'klaar' ? 'gescand' : d.status === 'mislukt' ? 'mislukt' : 'nog bezig',
      uitleg: d.error,
      houder: d.rdap?.houder ?? null,
      registrar: d.rdap?.registrar ?? null,
      geregistreerdOp: d.rdap?.geregistreerdOp ?? null,
    })),
    nietGecontroleerd: [
      ...(mislukt ? [`${mislukt} ${mislukt === 1 ? 'domein kon' : 'domeinen konden'} niet gescand worden`] : []),
      ...(bibliotheken.length ? [] : ['Eigen software, broncode-afhankelijkheden en open-source-licenties (Deal Scan, Plus)']),
      'Cookietoestemming, privacyverklaring en AVG-verwerkers (Deal Scan)',
      'NIS2-relevantie en ISO-ready-indicatie (Deal Scan)',
      ...(gelezen.length ? [] : ['Microsoft 365 of Google Workspace: beheerders, MFA en oude accounts (Deal Scan, met toestemming verkoper)']),
      'Inhoud van documenten in de kluis: we controleren of een bestand echt een pdf, afbeelding of Office-bestand is, niet wat erin staat',
      'Contracten met IT-leveranciers, back-ups en sleutelpersonen (Deal Scan)',
      'Interne netwerken en apparaten: we kijken alleen van buitenaf en proberen niets uit',
    ],
    websites,
    ddChecklist: bouwDdChecklist(checks, {
      pakket: opts.pakket ?? 'quick',
      beantwoord: vragenlijst?.beantwoordePunten,
      bewijs: {
        documenten: beoordeeldeDocumenten.reduce<Record<string, number>>((t, d) => ({ ...t, [d.onderwerp]: (t[d.onderwerp] ?? 0) + 1 }), {}),
        koppeling: gelezen.length > 0,
        bibliotheken: bibliotheken.some((x) => !x.naOplevering),
      },
    }),
    leveranciers: leveranciersVanBuitenaf(reports, domeinen.map((d) => d.rdap), profielen),
    vragenlijst,
    bewijs:
      b.documenten.length || b.koppelingen.length || bibliotheken.length || b.verwijderd
        ? {
            documenten: b.documenten.map((d) => ({ id: d.id, onderwerp: d.onderwerp, onderwerpNaam: d.onderwerpNaam, bestandsnaam: d.bestandsnaam, bytes: d.bytes, sha256: d.sha256, op: d.op.toISOString(), door: d.door, naOplevering: naOplevering(d.op) })),
            koppelingen: b.koppelingen.map((k) => ({ bron: k.bron, status: k.status, tenantNaam: k.tenantNaam, melding: k.melding, controles: k.controles, test: k.test, gelezenOp: k.gelezenOp?.toISOString() ?? null, door: k.door ?? null, naOplevering: naOplevering(k.gelezenOp) })),
            verwijderd: b.verwijderd,
            claims,
            bibliotheken,
          }
        : null,
  };
}

/** Tegel "Code en licenties": grijs zonder lijst met bibliotheken, anders op basis van kwetsbaarheden en licenties. */
function codeTegel(lijsten: { applicatie: string; oordeel: BibliotheekOordeel; naOplevering?: boolean }[]): Tegel {
  const titel = 'Code en licenties';
  if (lijsten.length === 0) return { key: 'code', titel, kleur: 'grijs', zin: 'Niet gecontroleerd. De verkoper kan per maatwerkapplicatie een lijst met bibliotheken (SBOM of lockbestand) in de kluis zetten, zonder broncode.' };
  const kwetsbaar = lijsten.reduce((t, l) => t + l.oordeel.kwetsbaar.length, 0);
  const sterk = lijsten.reduce((t, l) => t + l.oordeel.sterkCopyleft.length, 0);
  const nietGetoetst = lijsten.filter((l) => !l.oordeel.kwetsbaarGecontroleerd).length;
  const totaal = lijsten.reduce((t, l) => t + l.oordeel.aantal, 0);
  if (kwetsbaar || sterk) {
    const delen = [kwetsbaar ? `${kwetsbaar} met een bekende kwetsbaarheid` : null, sterk ? `${sterk} met een licentie die kan verplichten eigen code te delen` : null].filter(Boolean);
    return { key: 'code', titel, kleur: 'oranje', zin: `Van ${totaal} bibliotheken: ${delen.join(' en ')}. Herstel is meestal bijwerken; licenties met de jurist bespreken.` };
  }
  if (nietGetoetst === lijsten.length) return { key: 'code', titel, kleur: 'grijs', zin: `${totaal} bibliotheken aangeleverd, maar bekende kwetsbaarheden konden we niet (volledig) controleren (geen versies, eigen pakketten of de database antwoordde niet).` };
  // Groen alleen als alles getoetst is én vóór de oplevering beoordeeld kon worden: "niet gecontroleerd" is nooit "in orde".
  const naOplevering = lijsten.filter((l) => l.naOplevering).length;
  if (nietGetoetst || naOplevering) {
    const getoetst = lijsten.reduce((t, l) => t + l.oordeel.getoetst, 0);
    const delen = [nietGetoetst ? `${getoetst} van ${totaal} getoetst op bekende kwetsbaarheden, daarin geen gevonden` : null, naOplevering ? `${naOplevering} ${naOplevering === 1 ? 'lijst is' : 'lijsten zijn'} na de oplevering aangeleverd en niet beoordeeld` : null].filter(Boolean);
    return { key: 'code', titel, kleur: 'grijs', zin: `${totaal} bibliotheken: ${delen.join('; ')}. Geen licenties gevonden die verplichten eigen code te delen.` };
  }
  return {
    key: 'code',
    titel,
    kleur: 'groen',
    zin: `${totaal} bibliotheken: geen bekende kwetsbaarheden en geen licenties die verplichten eigen code te delen. Gaat over de aangeleverde lijst, niet over de code zelf.`,
  };
}
