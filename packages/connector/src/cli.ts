#!/usr/bin/env node
/**
 * Qbicle Connector (Docker-versie, bèta). Eén Connector per netwerk; hij kijkt alleen mee.
 *
 *   docker run -d --name qbicle-connector --network host --restart unless-stopped \
 *     -v qbicle-connector:/data -e QBICLE_KOPPELCODE=QB-XXXXX-XXXXX qbicle-connector
 *
 * Opdrachten (laatste argument van docker run, of `docker exec qbicle-connector qbicle-connector <opdracht>`):
 *   start            (standaard) koppelen als dat nog moet, dan elk uur meekijken en doorgeven
 *   koppel <code>    koppelen met een koppelcode uit Qbicle (Apparaten > Netwerk toevoegen)
 *   toon             één ronde, en laat precies zien wat hij zou versturen (verstuurt niets)
 *   eenmalig         één ronde en doorgeven, dan stoppen
 *   status           laat zien of hij gekoppeld is en met welk netwerk
 *   ontkoppel        sleutel en netwerk vergeten (ontkoppel hem ook in Qbicle)
 *
 * Instellingen (omgevingsvariabelen):
 *   QBICLE_KOPPELCODE        koppelcode, alleen de eerste keer nodig
 *   QBICLE_API               standaard https://app.qbicle.nl/api/v1
 *   QBICLE_DATA              map voor de staat, standaard /data
 *   QBICLE_INTERVAL_MINUTEN  standaard 60, minimaal 15
 *   QBICLE_TESTMODUS=aan     alleen lokaal testen: http naar localhost of een compose-dienst toegestaan
 *   QBICLE_TABELLEN          testmap met arp.txt en bonjour.txt (Mac-test, zie scripts/connector-test.sh)
 */
import { ApiFout, controleerApiUrl, QbicleApi } from './api.ts';
import { ronde, type RondeOpties } from './ronde.ts';
import { StaatOpslag, type Staat } from './staat.ts';
import { CONNECTOR_VERSIE } from './versie.ts';

const env = process.env;

const HULP = `Eén Connector per netwerk; hij kijkt alleen mee.

Opdrachten:
  start            (standaard) koppelen als dat nog moet, dan elk uur meekijken en doorgeven
  koppel <code>    koppelen met een koppelcode uit Qbicle (Apparaten > Netwerk toevoegen)
  toon             één ronde, en laat precies zien wat hij zou versturen (verstuurt niets)
  eenmalig         één ronde en doorgeven, dan stoppen
  status           laat zien of hij gekoppeld is en met welk netwerk
  ontkoppel        sleutel en netwerk vergeten (verwijder het netwerk ook in Qbicle)

Voorbeeld: docker exec qbicle-connector qbicle-connector toon`;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a);
const slaap = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Publieke sleutel van Qbicle voor scanopdrachten. Productiesleutel komt bij de release in het image. */
const OPDRACHT_SLEUTEL = env.QBICLE_OPDRACHT_SLEUTEL || undefined;

function rondeOpties(staat: Staat, scanopdracht?: string): RondeOpties {
  return {
    staat,
    scanopdracht,
    opdrachtSleutel: OPDRACHT_SLEUTEL,
    tabellenMap: env.QBICLE_TABELLEN || undefined,
    gateway: env.QBICLE_GATEWAY || undefined,
    subnet: env.QBICLE_SUBNET || undefined,
  };
}

async function koppel(api: QbicleApi, opslag: StaatOpslag, staat: Staat, code: string): Promise<Staat> {
  const r = await ronde(rondeOpties(staat));
  log(`Koppelen met netwerk ${r.netwerk.subnet} (gateway ${r.netwerk.gatewayIp})…`);
  const a = await api.koppel({ code, subnet: r.netwerk.subnet, gateway: r.netwerk.gateway });
  const nieuw: Staat = {
    ...staat,
    sleutel: a.sleutel,
    connectorId: a.connectorId,
    organisatie: a.organisatie,
    netwerkNaam: a.netwerk,
    gekoppeldOp: new Date().toISOString(),
    subnet: r.netwerk.subnet,
    gateway: r.netwerk.gateway,
    gatewayIp: r.netwerk.gatewayIp,
  };
  opslag.bewaar(nieuw);
  log(`Gekoppeld met ${a.organisatie}, netwerk "${a.netwerk}". De koppelcode is nu gebruikt; je kunt hem weggooien.`);
  return nieuw;
}

function samenvatting(o: Awaited<ReturnType<typeof ronde>>['overzicht']): string {
  const onbekend = o.apparaten.filter((a) => a.zekerheid === 'Onbekend').length;
  const risico = o.apparaten.filter((a) => a.risico === 'hoog' || a.risico === 'midden').length;
  return `${o.apparaten.length} apparaten (${onbekend} onbekend, ${risico} met een risico), ${o.zoeken === 'scanopdracht' ? 'met scanopdracht' : 'alleen meegekeken'}`;
}

/** Eén ronde meekijken en doorgeven. Geeft de scanopdracht voor de volgende ronde terug. */
async function rondeEnDoorgeven(api: QbicleApi, opslag: StaatOpslag, staat: Staat, scanopdracht?: string): Promise<{ scanopdracht?: string; ingetrokken?: boolean }> {
  const r = await ronde(rondeOpties(staat, scanopdracht));
  if (r.anderNetwerk) log('Ander netwerk dan bij het koppelen: niets gedaan.');
  if (r.opdrachtReden) log(`Scanopdracht niet uitgevoerd: ${r.opdrachtReden}`);
  log(`Ronde klaar: ${samenvatting(r.overzicht)}.`);
  try {
    const a = await api.stuurOverzicht(staat.sleutel!, r.overzicht);
    if (a.ingetrokken) return { ingetrokken: true };
    return { scanopdracht: a.scanopdracht };
  } catch (e) {
    if (e instanceof ApiFout && e.status === 401) return { ingetrokken: true };
    throw e;
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const opdracht = args[0] ?? 'start';
  if (opdracht === 'help' || opdracht === '--help' || opdracht === '-h') {
    console.log(`Qbicle Connector ${CONNECTOR_VERSIE}\n\n${HULP}`);
    return 0;
  }
  const opslag = new StaatOpslag(env.QBICLE_DATA || '/data');
  let staat = opslag.laad();
  const testmodus = env.QBICLE_TESTMODUS === 'aan';
  const api = new QbicleApi(controleerApiUrl(env.QBICLE_API || 'https://app.qbicle.nl/api/v1', testmodus));

  switch (opdracht) {
    case 'status':
      console.log(
        staat.sleutel
          ? `Gekoppeld met ${staat.organisatie}, netwerk "${staat.netwerkNaam}" (${staat.subnet}, gateway ${staat.gatewayIp}) sinds ${staat.gekoppeldOp}.`
          : 'Niet gekoppeld. Maak in Qbicle een koppelcode (Apparaten > Netwerk toevoegen).',
      );
      return 0;
    case 'ontkoppel':
      opslag.wis();
      console.log('Sleutel en netwerk vergeten. Ontkoppel de Connector ook in Qbicle (Apparaten), dan is hij daar ook weg.');
      return 0;
    case 'toon': {
      const r = await ronde(rondeOpties(staat));
      console.log('Dit stuurt de Connector naar Qbicle (er is nu niets verstuurd):\n');
      console.log(JSON.stringify(r.overzicht, null, 2));
      return 0;
    }
    case 'koppel': {
      const code = args[1] ?? env.QBICLE_KOPPELCODE;
      if (!code) {
        console.error('Geef de koppelcode mee: qbicle-connector koppel QB-XXXXX-XXXXX');
        return 2;
      }
      staat = await koppel(api, opslag, staat, code);
      return 0;
    }
    case 'eenmalig':
    case 'start':
      break;
    default:
      console.error(`Onbekende opdracht "${opdracht}". Zie: qbicle-connector help`);
      return 2;
  }

  if (!staat.sleutel) {
    const code = env.QBICLE_KOPPELCODE;
    if (!code) {
      log('Nog niet gekoppeld en geen QBICLE_KOPPELCODE. Maak in Qbicle een koppelcode (Apparaten > Netwerk toevoegen) en start de Connector opnieuw met -e QBICLE_KOPPELCODE=…');
      // Niet meteen stoppen: anders herstart Docker hem elke seconde.
      if (opdracht === 'start') await slaap(5 * 60_000);
      return 2;
    }
    try {
      staat = await koppel(api, opslag, staat, code);
    } catch (e) {
      log(`Koppelen lukte niet: ${e instanceof Error ? e.message : 'onbekende fout'}`);
      if (opdracht === 'start') await slaap(5 * 60_000);
      return 1;
    }
  }

  const interval = Math.max(15, Number(env.QBICLE_INTERVAL_MINUTEN) || 60) * 60_000;
  // De laatste opdracht van Qbicle (hooguit een dag geldig) overleeft een herstart; de Connector controleert hem elke ronde opnieuw.
  let scanopdracht: string | undefined = staat.scanopdracht;
  let fouten = 0;
  for (;;) {
    let extraRonde = false;
    try {
      const vorige = scanopdracht;
      const a = await rondeEnDoorgeven(api, opslag, staat, scanopdracht);
      if (a.ingetrokken) {
        log('Deze Connector is in Qbicle ontkoppeld. Sleutel vergeten; hij doet niets meer. Koppel opnieuw met een nieuwe code als dat de bedoeling is.');
        opslag.wis();
        if (opdracht === 'start') await slaap(5 * 60_000);
        return 3;
      }
      scanopdracht = a.scanopdracht;
      if (staat.scanopdracht !== scanopdracht) {
        staat = { ...staat, scanopdracht };
        if (!scanopdracht) delete staat.scanopdracht;
        opslag.bewaar(staat);
        if (Boolean(scanopdracht) !== Boolean(vorige)) {
          log(scanopdracht ? 'Scanopdracht ontvangen van Qbicle: de volgende ronde zoekt de Connector ook actief.' : 'Geen scanopdracht (meer): de Connector kijkt alleen mee.');
        }
      }
      // Net een opdracht gekregen: na 10 minuten (de grens van Qbicle) meteen een ronde met zoeken.
      extraRonde = Boolean(scanopdracht && !vorige);
      fouten = 0;
    } catch (e) {
      fouten++;
      log(`Ronde mislukt: ${e instanceof Error ? e.message : 'onbekende fout'}`);
    }
    if (opdracht === 'eenmalig') return fouten ? 1 : 0;
    // Bij storingen langzaam vaker proberen, nooit vaker dan eens per 10 minuten.
    const wacht = fouten ? Math.min(interval, 10 * 60_000 * fouten) : extraRonde ? 10 * 60_000 + 5_000 : interval;
    await slaap(wacht);
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    log(`Gestopt: ${e instanceof Error ? e.message : 'onbekende fout'}`);
    process.exit(1);
  },
);
