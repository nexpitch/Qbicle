import { modemKeuze, poortUitleg, type ModemWaarneming } from './binnenkant.ts';
import type { Bereikbaarheid } from './bereikbaar.ts';
import { omschrijving, type Herkenning } from './herken.ts';
import { kiesRoute, type Route } from './route.ts';

/**
 * Wat de klant ziet: één getal, één zin, één knop. Drie lagen, elk met een eerlijke status:
 *
 *   1. Herkend  : welke aansluiting (provider, vast/wisselend, gedeeld). Passief.
 *   2. Van buiten: wat er van buiten bekend is over het adres (Shodan, PR 109) en eventueel de
 *                  bereikbaarheidscheck. "Niets gezien" is een momentopname, geen "in orde".
 *   3. Van binnen: wat het modem of de router zelf zegt over doorgezette poorten.
 *
 * Het getal:
 *   - zijn er doorgezette poorten of diensten van buiten gezien: dat aantal (rood);
 *   - anders: hoeveel van de drie lagen gecontroleerd zijn ("1 van 3"). Groen alleen als
 *     alle drie gecontroleerd zijn en nergens iets openstaat. "Niet gecontroleerd" is nooit groen.
 */

export type Stand = 'ok' | 'warn' | 'crit' | 'unk';

export type BuitenStatus =
  | { status: 'niet-gecontroleerd' }
  | { status: 'niets-gezien'; at: Date }
  | { status: 'gezien'; diensten: number; at: Date };

export interface WeergaveInvoer {
  bevestiging: { herkenning: Herkenning; bevestigdAt: Date; geldig: boolean } | null;
  buiten: BuitenStatus | null;
  binnen: ModemWaarneming | null;
  bereikbaar: Bereikbaarheid | null;
  modemKeuze: string | null;
  /** Waar de knoppen heen gaan. buiten = null als de pagina "Van buiten gezien" (nog) niet aan staat. */
  links: { buiten: string | null; binnen: string };
}

export interface Laag {
  key: 'herkend' | 'buiten' | 'binnen';
  titel: string;
  stand: Stand;
  status: string;
  tekst: string;
}

export interface Knop {
  label: string;
  /** Link, of 'bevestigen' voor de knop "Dit is ons kantooradres" (formulier op de pagina). */
  href: string | 'bevestigen';
}

export interface Weergave {
  getal: string;
  getalLabel: string;
  stand: Stand;
  zin: string;
  sub: string | null;
  knop: Knop;
  lagen: Laag[];
  route: Route | null;
}

const NIET = 'Niet gecontroleerd';

export function weergave(inv: WeergaveInvoer): Weergave {
  const b = inv.bevestiging;
  const binnenTitel = 'Van binnen (modem)';
  const buitenTitel = 'Van buiten';

  if (!b || !b.geldig) {
    const verlopen = Boolean(b && !b.geldig);
    return {
      getal: '?',
      getalLabel: 'niet gecontroleerd',
      stand: 'unk',
      zin: verlopen ? 'De bevestiging van jullie kantooradres is verlopen.' : 'We weten nog niet via welke internetaansluiting jullie kantoor online is.',
      sub: 'Klik op kantoor, verbonden met het kantoornetwerk (niet via VPN of de hotspot van je telefoon).',
      knop: { label: verlopen ? 'Bevestig opnieuw' : 'Dit is ons kantooradres', href: 'bevestigen' },
      lagen: [
        { key: 'herkend', titel: 'Aansluiting', stand: 'unk', status: verlopen ? 'Verlopen' : NIET, tekst: 'Nog niet bevestigd vanaf kantoor.' },
        { key: 'buiten', titel: buitenTitel, stand: 'unk', status: NIET, tekst: 'Kan pas als we het kantooradres kennen.' },
        { key: 'binnen', titel: binnenTitel, stand: 'unk', status: NIET, tekst: 'Koppel je modem of router, of kies hieronder welk modem jullie hebben.' },
      ],
      route: null,
    };
  }

  const h = b.herkenning;
  const route = kiesRoute(h);

  // Geen kantooraansluiting (VPN, cloud, hosting, niet-openbaar): eerst opnieuw vanaf kantoor.
  if (route.buiten === 'geen') {
    return {
      getal: '?',
      getalLabel: 'niet gecontroleerd',
      stand: 'warn',
      zin: `Dit lijkt geen kantooraansluiting, maar een ${omschrijving(h)}.`,
      sub: route.waarom,
      knop: { label: 'Bevestig opnieuw vanaf kantoor', href: 'bevestigen' },
      lagen: [
        { key: 'herkend', titel: 'Aansluiting', stand: 'warn', status: 'Geen kantooraansluiting', tekst: h.lijn.reden },
        { key: 'buiten', titel: buitenTitel, stand: 'unk', status: NIET, tekst: 'Niet zinvol voor dit adres.' },
        { key: 'binnen', titel: binnenTitel, stand: 'unk', status: NIET, tekst: 'Nog niet uitgelezen.' },
      ],
      route,
    };
  }

  // --- Laag 1: herkend ---
  const herkend: Laag = {
    key: 'herkend',
    titel: 'Aansluiting',
    stand: 'ok',
    status: 'Herkend',
    tekst: `${hoofdletter(omschrijving(h))}. ${h.gedeeld.waarde === 'ja' ? 'Gedeeld adres. ' : ''}${route.waarom}`,
  };

  // --- Laag 2: van buiten ---
  let buiten: Laag;
  const bu = inv.buiten ?? { status: 'niet-gecontroleerd' as const };
  if (route.buiten === 'niet-per-klant' || route.buiten === 'ipv6') {
    buiten = { key: 'buiten', titel: buitenTitel, stand: 'unk', status: 'Niet per klant te zien', tekst: route.waarom };
  } else if (bu.status === 'gezien') {
    buiten = {
      key: 'buiten',
      titel: buitenTitel,
      stand: 'crit',
      status: `${bu.diensten} ${bu.diensten === 1 ? 'dienst' : 'diensten'} zichtbaar`,
      tekst: 'Van buiten is iets op jullie kantooradres bereikbaar.',
    };
  } else if (bu.status === 'niets-gezien') {
    buiten = { key: 'buiten', titel: buitenTitel, stand: 'ok', status: 'Niets gezien', tekst: 'Van buiten niets gezien. Dat is een momentopname, geen garantie.' };
  } else {
    buiten = { key: 'buiten', titel: buitenTitel, stand: 'unk', status: NIET, tekst: 'Nog niet opgezocht wat er van buiten bekend is over dit adres.' };
  }
  if (inv.bereikbaar && inv.bereikbaar.adres === h.ip) {
    const open = inv.bereikbaar.poorten.filter((p) => p.antwoord === 'open').map((p) => poortUitleg(p.poort));
    const zin = open.length
      ? ` Er antwoordt een ${open.join(' en ')} op jullie adres; controleer of dat de bedoeling is.`
      : ' De webpoorten antwoorden niet (de andere poorten hebben we niet bekeken).';
    buiten = { ...buiten, tekst: buiten.tekst + zin, stand: open.length && buiten.stand !== 'crit' ? 'warn' : buiten.stand };
  }

  // --- Laag 3: van binnen ---
  let binnen: Laag;
  const w = inv.binnen;
  const keuze = modemKeuze(inv.modemKeuze);
  if (w && w.doorgezet) {
    binnen = w.doorgezet.length
      ? {
          key: 'binnen',
          titel: binnenTitel,
          stand: 'crit',
          status: `${w.doorgezet.length} ${w.doorgezet.length === 1 ? 'poort' : 'poorten'} doorgezet`,
          tekst: `Doorgezet: ${w.doorgezet.slice(0, 3).map((p) => poortUitleg(p.extern)).join(', ')}${w.doorgezet.length > 3 ? ' en meer' : ''}.`,
        }
      : { key: 'binnen', titel: binnenTitel, stand: 'ok', status: 'Niets doorgezet', tekst: 'Het modem zet geen poorten door naar apparaten op kantoor.' };
  } else {
    binnen = {
      key: 'binnen',
      titel: binnenTitel,
      stand: 'unk',
      status: NIET,
      tekst: keuze
        ? `Jullie modem: ${keuze.label}. ${keuze.routerbeta === 1 ? 'Dit modem komt als eerste in de routerbèta.' : 'Koppel het onder Koppelingen om de doorgezette poorten uit te lezen.'}`
        : 'Nog niet uitgelezen welke poorten het modem doorzet.',
    };
  }

  const lagen = [herkend, buiten, binnen];
  const gecontroleerd = lagen.filter((l) => l.stand !== 'unk').length;
  const open = w?.doorgezet?.length ? w.doorgezet.length : bu.status === 'gezien' && buiten.stand === 'crit' ? bu.diensten : 0;

  if (open > 0) {
    return {
      getal: String(open),
      getalLabel: open === 1 ? 'deur open' : 'deuren open',
      stand: 'crit',
      zin: `${open === 1 ? 'Eén apparaat op kantoor is' : `${open} apparaten op kantoor zijn`} van buiten bereikbaar.`,
      sub: `${hoofdletter(omschrijving(h))}.`,
      knop: { label: 'Bekijk wat open staat', href: w?.doorgezet?.length ? inv.links.binnen : (inv.links.buiten ?? inv.links.binnen) },
      lagen,
      route,
    };
  }

  const nietGedaan = lagen.filter((l) => l.stand === 'unk').map((l) => l.titel.toLowerCase().replace(/ \(.*\)$/, ''));
  const stand: Stand = gecontroleerd === 3 ? (lagen.some((l) => l.stand === 'warn') ? 'warn' : 'ok') : lagen.some((l) => l.stand === 'warn') ? 'warn' : 'unk';
  const knop: Knop =
    binnen.stand === 'unk'
      ? { label: route.binnen === 'modem-kpn-ziggo' ? 'Modem laten uitlezen' : 'Router koppelen', href: inv.links.binnen }
      : buiten.stand === 'unk' && inv.links.buiten && (route.buiten === 'opzoeken' || route.buiten === 'opzoeken-tot-wissel')
        ? { label: 'Van buiten bekijken', href: inv.links.buiten }
        : { label: 'Bekijk details', href: '#lagen' };

  return {
    getal: `${gecontroleerd} van 3`,
    getalLabel: 'gecontroleerd',
    stand,
    zin: `${hoofdletter(omschrijving(h))}.`,
    sub: nietGedaan.length
      ? `${hoofdletter(nietGedaan.join(' en '))} nog niet gecontroleerd. Dat betekent niet dat het in orde is.`
      : 'Van buiten en van binnen staat niets open. Van buiten is dat een momentopname.',
    knop,
    lagen,
    route,
  };
}

function hoofdletter(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
