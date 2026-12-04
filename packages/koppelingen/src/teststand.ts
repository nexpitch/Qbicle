import { createHash, randomBytes } from 'node:crypto';
import { beoordeelCloud } from './google/cloud.ts';
import { testRuwCloud, testRuwWorkspace, TEST_NU } from './google/testmodus.ts';
import { beoordeelWorkspace } from './google/workspace.ts';
import { beoordeelSearchConsole, hoortBij, searchConsoleBevindingen, searchConsoleTestBevindingen, searchConsoleTestRuw, type SearchConsoleUitkomst } from './google/searchconsole.ts';
import type { MailbeschermingRegel } from './google/mailbescherming.ts';
import { inPakket, vindKoppeling, type Koppeling, type KoppelingId, type VoorbeeldBevinding } from './catalogus.ts';
import { beoordeelAws, testRuwAws } from './cloud/aws.ts';
import { beoordeelAzure, testRuwAzure } from './cloud/azure.ts';
import { beoordeelCloudflare, testRuwCloudflare } from './cloud/cloudflare.ts';
import { beoordeelHetzner, testRuwHetzner } from './cloud/hetzner.ts';
import { beoordeelDigitalOcean, testRuwDigitalOcean } from './cloud/digitalocean.ts';
import type { CloudAsset, CloudUitkomst } from './cloud/types.ts';
import type { Dekking } from './google/client.ts';
import { beoordeelM365, type M365Controle } from './microsoft365/controles.ts';
import { M365_TEST_NU, testRuwM365 } from './microsoft365/testmodus.ts';
import type { AppsToegangUitkomst } from './appstoegang/beoordeel.ts';
import { appsToegangAan } from './appstoegang/vlag.ts';
import { testAppsToegang } from './appstoegang/voorbeeld.ts';

/**
 * Testmodus voor koppelingen. Er wordt niets met een echte dienst verbonden:
 * de stand staat in het geheugen van het proces (weg na een herstart) en de
 * "toestemming" van IT wordt nagebootst. Zo kunnen we de hele route voor de klant
 * bouwen en testen voordat er een Entra-app, AWS-rol of BV is.
 *
 * De echte versie (bouwplan stap 2) zet dit in de database met een logboek per
 * ophaalactie en versleutelde tokens; de vorm van KoppelingStand blijft gelijk.
 */

export type KoppelingStatus = 'niet_gekoppeld' | 'wacht_op_it' | 'actief' | 'let_op' | 'fout' | 'ingetrokken';
export type TestUitkomst = 'gelukt' | 'te_veel_rechten' | 'mislukt';

export interface LogRegel {
  tijd: Date;
  tekst: string;
}

export interface KoppelingStand {
  id: KoppelingId;
  status: KoppelingStatus;
  gestartOp: Date | null;
  gekoppeldOp: Date | null;
  laatsteRonde: Date | null;
  ingetrokkenOp: Date | null;
  /** Uitleg bij let_op of fout, in gewone taal. */
  melding: string | null;
  /** Rechten zoals ze bij de dienst echt verleend zijn (testmodus: nagebootst). */
  verleendeRechten: string[];
  bevindingen: VoorbeeldBevinding[];
  /** Alleen Google Workspace: staat de e-mailbescherming van Gmail aan, regel voor regel. */
  mailbescherming?: MailbeschermingRegel[];
  logboek: LogRegel[];
  interesse: boolean;
  /** Bèta: toestemming van de klant (versie van de tekst, wie, wanneer). */
  betaToestemming: { versie: string; door: string; op: Date } | null;
  /** Cloud: internetgerichte onderdelen die we via de koppeling vonden (komen in het register). */
  assets?: CloudAsset[];
  /** Cloud: per onderdeel gecontroleerd of niet. Niet gecontroleerd is niet in orde. */
  dekking?: Dekking[];
  /** Cloud: wat de klant invulde. Nooit een token of sleutel: alleen de laatste 4 tekens. */
  cloud?: CloudGegevens;
  /** Microsoft 365: de vijf controles, elk in orde, aandacht of niet gecontroleerd. */
  controles?: M365Controle[];
  /** Microsoft 365: Secure Score in procenten, ter informatie. */
  secureScore?: number | null;
  /** Microsoft 365 en Google Workspace: apps met toegang en vergeten accounts (vlag QBICLE_APPS_TOEGANG). */
  appsToegang?: AppsToegangUitkomst;
  /**
   * Microsoft 365: aparte toestemming voor de app "Qbicle Apps met toegang" (alleen Directory.Read.All).
   * Los van de koppeling zelf, zodat de klant dit recht apart geeft en apart kan stoppen.
   */
  appsToestemming?: { tenant: string; door: string; op: Date } | null;
  /** Google Search Console: Googles eigen antwoord per eigendom (ook "niet gecontroleerd"). Nooit eigendommen van anderen. */
  searchConsole?: SearchConsoleUitkomst;
}

export interface CloudGegevens {
  /** AWS: één account of de hele organisatie. */
  soort?: 'account' | 'organisatie';
  rolArn?: string;
  /** Azure en Microsoft 365: tenant (komt terug van Microsoft na toestemming, nooit ingetypt). */
  tenant?: string;
  /** Cloudflare, Hetzner, DigitalOcean: laatste 4 tekens van het token, ter herkenning. */
  tokenEinde?: string;
}

export class KoppelingFout extends Error {
  constructor(
    readonly code: 'niet_gevonden' | 'niet_beschikbaar' | 'niet_in_pakket' | 'verkeerde_stap' | 'verlopen',
    message: string,
  ) {
    super(message);
  }
}

export interface DeelLink {
  token: string;
  verlooptOp: Date;
}

interface Gedeeld {
  organizationId: string;
  koppeling: KoppelingId;
  verlooptOp: Date;
}

/** Nagebootst "te veel" recht per koppeling, in de taal van die dienst. */
const TE_VEEL_TEST: Partial<Record<KoppelingId, string>> = {
  'google-workspace': 'drive.readonly',
  microsoft365: 'Mail.Read',
  'google-cloud': 'roles/storage.objectViewer',
  'google-search-console': 'Volledig (in plaats van Beperkt)',
  aws: 'ReadOnlyAccess',
  azure: 'Contributor (Bijdrager)',
  cloudflare: 'Zone → DNS → Bewerken',
  digitalocean: 'droplet:update',
  hetzner: 'Read & Write',
};

const DEEL_DAGEN = 7;
const DEEL_PREFIX = 'qbk_';
const MAX_LOG = 50;
const MAX_ORGS = 5_000;

const hash = (t: string) => createHash('sha256').update(t).digest('hex');

function leeg(id: KoppelingId): KoppelingStand {
  return {
    id,
    status: 'niet_gekoppeld',
    gestartOp: null,
    gekoppeldOp: null,
    laatsteRonde: null,
    ingetrokkenOp: null,
    melding: null,
    verleendeRechten: [],
    bevindingen: [],
    logboek: [],
    interesse: false,
    betaToestemming: null,
  };
}

/** Cloud: de echte beoordeling op voorbeelddata (testmodus). */
function testCloud(k: Koppeling, s: KoppelingStand): CloudUitkomst | null {
  if (k.id === 'aws') return beoordeelAws(testRuwAws(s.cloud?.soort === 'organisatie'));
  if (k.id === 'azure') return beoordeelAzure(testRuwAzure());
  if (k.id === 'cloudflare') return beoordeelCloudflare(testRuwCloudflare());
  if (k.id === 'hetzner') return beoordeelHetzner(testRuwHetzner());
  if (k.id === 'digitalocean') return beoordeelDigitalOcean(testRuwDigitalOcean());
  if (k.id === 'microsoft365') return beoordeelM365(testRuwM365(), M365_TEST_NU);
  if (k.id === 'google-cloud') {
    const u = beoordeelCloud(testRuwCloud());
    return { ...u, assets: u.assets.map((a) => ({ ...a, soort: a.soort === 'url' ? 'api' : a.soort === 'domein' ? 'dns-zone' : a.soort, scannen: a.openbaar && a.soort !== 'bucket' })) };
  }
  return null;
}

/** Google Workspace: de echte beoordeling op voorbeelddata. Cloud: zie testCloud. Andere: de voorbeelden uit de catalogus. */
function testBevindingen(k: Koppeling, cloud: CloudUitkomst | null): VoorbeeldBevinding[] {
  if (k.id === 'google-search-console') return searchConsoleTestBevindingen();
  const u = k.id === 'google-workspace' ? beoordeelWorkspace(testRuwWorkspace(), TEST_NU) : cloud;
  if (!u) return structuredClone(k.voorbeeldBevindingen);
  return u.bevindingen.map(({ urgentie, titel, actie }) => ({ urgentie, titel, actie }));
}

/**
 * Google Search Console: alleen tonen wat hoort bij domeinen met actueel DNS-bewijs. Vervalt of verhuist een
 * domein, dan verdwijnt de eerder gelezen uitkomst meteen, overal waar standen getoond of teruggegeven worden
 * (het serviceaccount is gedeeld door alle klanten). Andere koppelingen blijven ongemoeid.
 */
export function searchConsoleZichtbaar(s: KoppelingStand, domeinen: string[]): KoppelingStand {
  if (s.id !== 'google-search-console' || !s.searchConsole) return s;
  const eigendommen = s.searchConsole.eigendommen.filter((e) => hoortBij(e.eigendom, domeinen));
  if (eigendommen.length === s.searchConsole.eigendommen.length) return s;
  const searchConsole: SearchConsoleUitkomst = { ...s.searchConsole, eigendommen };
  if (eigendommen.length) return { ...s, searchConsole, bevindingen: searchConsoleBevindingen(searchConsole) };
  const melding = 'Er is geen domein meer met een actueel DNS-bewijs. Bevestig je domein via DNS en klik op Controleren.';
  return { ...s, status: 'fout', melding, bevindingen: [], searchConsole: { ...searchConsole, leeg: melding } };
}

export class KoppelingenTeststand {
  private readonly orgs = new Map<string, Map<KoppelingId, KoppelingStand>>();
  /** Deellinks op hash van het token: het token zelf bewaren we niet. */
  private readonly links = new Map<string, Gedeeld>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  private koppeling(id: string): Koppeling {
    const k = vindKoppeling(id);
    if (!k) throw new KoppelingFout('niet_gevonden', 'Deze koppeling bestaat niet.');
    return k;
  }

  private stand(org: string, id: KoppelingId): KoppelingStand {
    let m = this.orgs.get(org);
    if (!m) {
      if (this.orgs.size >= MAX_ORGS) this.orgs.delete(this.orgs.keys().next().value!);
      m = new Map();
      this.orgs.set(org, m);
    }
    let s = m.get(id);
    if (!s) {
      s = leeg(id);
      m.set(id, s);
    }
    return s;
  }

  private log(s: KoppelingStand, tekst: string) {
    s.logboek.unshift({ tijd: this.now(), tekst });
    if (s.logboek.length > MAX_LOG) s.logboek.length = MAX_LOG;
  }

  lijst(org: string): KoppelingStand[] {
    const m = this.orgs.get(org);
    return [...(m?.values() ?? [])].map((s) => structuredClone(s));
  }

  get(org: string, id: string): KoppelingStand {
    const k = this.koppeling(id);
    return structuredClone(this.orgs.get(org)?.get(k.id) ?? leeg(k.id));
  }

  /** Klant kiest de koppeling: daarna is het wachten op IT. */
  starten(org: string, id: string, plan: string | null, door: string, opties: { beta?: boolean } = {}): KoppelingStand {
    const k = this.koppeling(id);
    if (opties.beta && k.beta && this.stand(org, k.id).betaToestemming?.versie !== k.beta.versie) {
      throw new KoppelingFout('verkeerde_stap', 'Geef eerst toestemming voor de bèta.');
    }
    if (k.beschikbaarheid !== 'testmodus') throw new KoppelingFout('niet_beschikbaar', `${k.naam} komt binnenkort. Je kunt laten weten dat je hem wilt gebruiken.`);
    if (!inPakket(k, plan)) throw new KoppelingFout('niet_in_pakket', `${k.naam} zit in Qbicle Business.`);
    const s = this.stand(org, k.id);
    if (s.status === 'actief' || s.status === 'let_op') throw new KoppelingFout('verkeerde_stap', 'Deze koppeling is al actief.');
    Object.assign(s, { ...leeg(k.id), interesse: s.interesse, logboek: s.logboek, betaToestemming: s.betaToestemming });
    delete s.assets;
    delete s.dekking;
    delete s.cloud;
    delete s.controles;
    delete s.secureScore;
    delete s.appsToegang;
    delete s.appsToestemming;
    delete s.searchConsole;
    s.status = 'wacht_op_it';
    s.gestartOp = this.now();
    this.log(s, `Koppeling gestart door ${door}. Wacht op toestemming van IT.`);
    return structuredClone(s);
  }

  /** Link met het stappenplan voor de IT-beheerder, 7 dagen geldig, zonder klantgegevens. */
  deelLink(org: string, id: string, door: string): DeelLink {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    const token = DEEL_PREFIX + randomBytes(24).toString('base64url');
    const verlooptOp = new Date(this.now().getTime() + DEEL_DAGEN * 86_400_000);
    this.opruimen();
    this.links.set(hash(token), { organizationId: org, koppeling: k.id, verlooptOp });
    this.log(s, `Stappenplan gedeeld met IT door ${door} (link geldig tot ${verlooptOp.toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam' })}).`);
    return { token, verlooptOp };
  }

  /** Voor de openbare IT-pagina. Geeft alleen de koppeling terug, geen organisatie. */
  openDeelLink(token: string): { koppeling: Koppeling; verlooptOp: Date } {
    if (typeof token !== 'string' || !token.startsWith(DEEL_PREFIX) || token.length > 64) throw new KoppelingFout('niet_gevonden', 'Deze link bestaat niet.');
    const g = this.links.get(hash(token));
    if (!g) throw new KoppelingFout('niet_gevonden', 'Deze link bestaat niet.');
    if (g.verlooptOp <= this.now()) throw new KoppelingFout('verlopen', 'Deze link is verlopen. Vraag om een nieuwe.');
    return { koppeling: this.koppeling(g.koppeling), verlooptOp: g.verlooptOp };
  }

  /** Testmodus: doe alsof IT toestemming gaf bij de dienst en de eerste ronde draait. */
  testToestemming(org: string, id: string, uitkomst: TestUitkomst): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it' && s.status !== 'fout') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    const nu = this.now();
    if (uitkomst === 'mislukt') {
      s.status = 'fout';
      s.melding = 'We vonden geen toestemming. Controleer of de stappen helemaal zijn doorlopen, of deel het stappenplan opnieuw met IT.';
      this.log(s, 'Controle mislukt: geen toestemming gevonden.');
      return structuredClone(s);
    }
    s.verleendeRechten = k.rechten.map((r) => r.naam);
    s.status = 'actief';
    s.melding = null;
    if (uitkomst === 'te_veel_rechten') {
      s.status = 'let_op';
      s.verleendeRechten.push(TE_VEEL_TEST[k.id] ?? (k.categorie === 'cloud' ? 'AdministratorAccess' : 'Directory.ReadWrite.All'));
      s.melding = 'Er zijn meer rechten gegeven dan Qbicle nodig heeft. We gebruiken ze niet, maar haal ze voor de zekerheid weg.';
    }
    s.gekoppeldOp = nu;
    s.laatsteRonde = nu;
    const cloud = testCloud(k, s);
    s.bevindingen = testBevindingen(k, cloud);
    if (cloud) {
      s.assets = cloud.assets;
      s.dekking = cloud.dekking;
    }
    if (k.id === 'microsoft365') {
      const m = beoordeelM365(testRuwM365(), M365_TEST_NU);
      s.controles = m.controles;
      s.secureScore = m.secureScore;
      delete s.assets;
    }
    if (k.id === 'google-search-console') s.searchConsole = { ...beoordeelSearchConsole(searchConsoleTestRuw('problemen')), overgeslagen: [] };
    if (k.id === 'google-workspace') s.mailbescherming = beoordeelWorkspace(testRuwWorkspace(), TEST_NU).mailbescherming;
    // Google: geen extra recht nodig. Microsoft: pas na een eigen toestemming (appsToestemming).
    if (k.id === 'google-workspace' && appsToegangAan(org)) s.appsToegang = testAppsToegang(k.id);
    this.log(s, 'Toestemming gevonden. Rechten gecontroleerd.');
    this.log(s, `Eerste ronde: instellingen gelezen, ${s.bevindingen.length} bevindingen.`);
    return structuredClone(s);
  }

  intrekken(org: string, id: string, door: string): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status === 'niet_gekoppeld' || s.status === 'ingetrokken') throw new KoppelingFout('verkeerde_stap', 'Deze koppeling is niet actief.');
    s.status = 'ingetrokken';
    s.ingetrokkenOp = this.now();
    s.betaToestemming = null;
    s.verleendeRechten = [];
    s.bevindingen = [];
    delete s.mailbescherming;
    delete s.controles;
    delete s.secureScore;
    delete s.appsToegang;
    delete s.appsToestemming;
    delete s.assets;
    delete s.dekking;
    delete s.cloud;
    delete s.searchConsole;
    s.melding = null;
    for (const [h, g] of this.links) if (g.organizationId === org && g.koppeling === k.id) this.links.delete(h);
    this.log(s, `Ingetrokken door ${door}. Sleutels en tokens gewist; opgehaalde instellingen worden binnen 30 dagen verwijderd.`);
    return structuredClone(s);
  }

  /**
   * Cloud: leg vast wat de klant invulde (rol-ARN, soort, laatste 4 tekens van een token).
   * Een token of sleutel zelf komt hier nooit: die gaat versleuteld naar de kluis, of wordt niet bewaard.
   */
  cloudGegevens(org: string, id: string, gegevens: CloudGegevens, door: string): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it' && s.status !== 'fout') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    s.cloud = { ...s.cloud, ...gegevens };
    const wat = gegevens.rolArn ? `rol ${gegevens.rolArn}` : gegevens.tokenEinde ? `token eindigend op …${gegevens.tokenEinde}` : gegevens.tenant ? `tenant ${gegevens.tenant}` : gegevens.soort ? `keuze ${gegevens.soort === 'organisatie' ? 'hele organisatie' : 'één account'}` : 'gegevens';
    this.log(s, `Ingevuld door ${door}: ${wat}.`);
    return structuredClone(s);
  }

  /**
   * Echte controle gelukt (vlag aan). Zolang de dagelijkse uitlezing nog niet gebouwd is, staan
   * alle onderdelen eerlijk op "niet gecontroleerd" tenzij er een uitkomst is meegegeven.
   */
  echtGecontroleerd(org: string, id: string, r: { teVeel: string[]; uitkomst?: CloudUitkomst & { controles?: M365Controle[]; secureScore?: number | null }; notitie: string; ontbrekend?: string[]; appsToegang?: AppsToegangUitkomst }): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it' && s.status !== 'fout') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    const nu = this.now();
    s.status = r.teVeel.length ? 'let_op' : 'actief';
    s.melding = r.teVeel.length ? 'Er zijn meer rechten gegeven dan Qbicle nodig heeft. We gebruiken ze niet, maar haal ze voor de zekerheid weg.' : null;
    s.verleendeRechten = [...k.rechten.map((x) => x.naam).filter((x) => !r.ontbrekend?.includes(x)), ...r.teVeel];
    s.gekoppeldOp = nu;
    s.laatsteRonde = r.uitkomst ? nu : null;
    s.bevindingen = r.uitkomst ? r.uitkomst.bevindingen.map(({ urgentie, titel, actie }) => ({ urgentie, titel, actie })) : [];
    s.assets = r.uitkomst?.assets ?? [];
    s.dekking = r.uitkomst?.dekking ?? [{ onderdeel: 'alles', status: 'niet_gecontroleerd', reden: 'De koppeling werkt. De dagelijkse uitlezing wordt nog gebouwd.' }];
    if (r.uitkomst?.controles) {
      s.controles = r.uitkomst.controles;
      s.secureScore = r.uitkomst.secureScore ?? null;
      delete s.assets; // Microsoft 365 levert geen internetgerichte onderdelen op
    }
    if (r.appsToegang) s.appsToegang = r.appsToegang;
    else if (!s.appsToestemming) delete s.appsToegang;
    this.log(s, r.notitie);
    return structuredClone(s);
  }

  /**
   * Google Search Console, echte controle (vlag aan): Googles antwoord vastleggen. `uitkomst.overgeslagen`
   * wordt hier altijd leeggemaakt: het serviceaccount is gedeeld, dus dat zijn eigendommen van anderen.
   */
  searchConsoleGelezen(org: string, r: { uitkomst: SearchConsoleUitkomst; teVeel: string[]; bevindingen: VoorbeeldBevinding[]; notitie: string }): KoppelingStand {
    const k = this.koppeling('google-search-console');
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it' && s.status !== 'fout' && s.status !== 'actief' && s.status !== 'let_op') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    if (!r.uitkomst.eigendommen.length) {
      // Nog niets te lezen: niet "actief" noemen. Eerlijk zeggen wat er mist.
      s.status = 'fout';
      s.melding = r.uitkomst.leeg ?? 'We zien nog geen Search Console-eigendom van je bevestigde domeinen.';
      delete s.searchConsole;
      this.log(s, 'Controle: nog geen eigendom van jullie bevestigde domeinen gevonden.');
      return structuredClone(s);
    }
    const nu = this.now();
    s.status = r.teVeel.length ? 'let_op' : 'actief';
    s.melding = r.teVeel.length ? 'Er zijn meer rechten gegeven dan Qbicle nodig heeft. We gebruiken ze niet, maar haal ze voor de zekerheid weg.' : null;
    s.verleendeRechten = [...k.rechten.map((x) => x.naam), ...r.teVeel];
    s.gekoppeldOp ??= nu;
    s.laatsteRonde = nu;
    s.bevindingen = r.bevindingen;
    s.searchConsole = { ...r.uitkomst, overgeslagen: [] };
    this.log(s, r.notitie);
    return structuredClone(s);
  }

  /** Microsoft 365: de klant gaf de app "Qbicle Apps met toegang" toestemming. Alleen voor dezelfde tenant als de koppeling. */
  appsToestemmingGegeven(org: string, tenant: string, door: string): KoppelingStand {
    const s = this.stand(org, 'microsoft365');
    if (s.status !== 'actief' && s.status !== 'let_op') throw new KoppelingFout('verkeerde_stap', 'Koppel eerst Microsoft 365.');
    if (!s.cloud?.tenant || s.cloud.tenant.toLowerCase() !== tenant.toLowerCase()) throw new KoppelingFout('verkeerde_stap', 'Deze toestemming hoort bij een andere Microsoft 365-omgeving dan jullie koppeling.');
    s.appsToestemming = { tenant: s.cloud.tenant, door, op: this.now() };
    this.log(s, `Toestemming voor Apps met toegang (leesrecht Directory.Read.All) gegeven door ${door}.`);
    return structuredClone(s);
  }

  /** Microsoft 365: uitkomst van Apps met toegang vastleggen (na de aparte toestemming). */
  appsGelezen(org: string, uitkomst: AppsToegangUitkomst, notitie: string): KoppelingStand {
    const s = this.stand(org, 'microsoft365');
    if (!s.appsToestemming) throw new KoppelingFout('verkeerde_stap', 'Geef eerst toestemming voor Apps met toegang.');
    s.appsToegang = uitkomst;
    this.log(s, notitie);
    return structuredClone(s);
  }

  /** Stoppen met Apps met toegang: uitkomst direct gewist. Het recht zelf haalt de klant weg bij Microsoft. */
  appsStoppen(org: string, door: string): KoppelingStand {
    const s = this.stand(org, 'microsoft365');
    if (!s.appsToestemming && !s.appsToegang) throw new KoppelingFout('verkeerde_stap', 'Apps met toegang staat niet aan.');
    delete s.appsToestemming;
    delete s.appsToegang;
    this.log(s, `Apps met toegang gestopt door ${door}. Uitkomst gewist. Verwijder bij Microsoft de app "Qbicle Apps met toegang" om het leesrecht in te trekken.`);
    return structuredClone(s);
  }

  /** Echte controle mislukt (vlag aan): melding in gewone taal, geen technische details. */
  echtMislukt(org: string, id: string, melding: string): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    if (s.status !== 'wacht_op_it' && s.status !== 'fout') throw new KoppelingFout('verkeerde_stap', 'Start eerst de koppeling.');
    s.status = 'fout';
    s.melding = melding;
    this.log(s, 'Controle mislukt.');
    return structuredClone(s);
  }

  /** Bèta: klant geeft toestemming voor precies deze versie van de tekst. Vastleggen in het audit-log doet de API. */
  betaToestemming(org: string, id: string, versie: string, door: string): KoppelingStand {
    const k = this.koppeling(id);
    if (!k.beta) throw new KoppelingFout('niet_beschikbaar', `${k.naam} heeft geen bèta.`);
    if (versie !== k.beta.versie) throw new KoppelingFout('verkeerde_stap', 'De tekst is intussen gewijzigd. Ververs de pagina en lees hem opnieuw.');
    const s = this.stand(org, k.id);
    s.betaToestemming = { versie, door, op: this.now() };
    this.log(s, `Toestemming voor de bèta gegeven door ${door} (${versie}).`);
    return structuredClone(s);
  }

  /** "Laat me weten" bij een koppeling die nog niet beschikbaar is. */
  interesse(org: string, id: string): KoppelingStand {
    const k = this.koppeling(id);
    const s = this.stand(org, k.id);
    s.interesse = true;
    return structuredClone(s);
  }

  private opruimen() {
    const nu = this.now();
    for (const [h, g] of this.links) if (g.verlooptOp <= nu) this.links.delete(h);
  }
}

const perPlatform = new WeakMap<object, KoppelingenTeststand>();

/** Eén teststand per platform-instantie (gedeeld door API en web-app in hetzelfde proces). */
export function teststandVoor(platform: object): KoppelingenTeststand {
  let t = perPlatform.get(platform);
  if (!t) {
    t = new KoppelingenTeststand();
    perPlatform.set(platform, t);
  }
  return t;
}
