import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Wat de Connector onthoudt, in één bestand in zijn eigen volume (/data/connector.json, alleen
 * leesbaar voor de Connector zelf). De sleutel voor Qbicle staat alleen hier; bij Qbicle staat
 * alleen een hash. De lokale sleutel maakt van MAC-adressen vaste, niet terug te rekenen id's en
 * verlaat het apparaat nooit.
 */
export interface Staat {
  versie: 1;
  /** Sleutel voor Qbicle ("qbc_…"); leeg zolang de Connector niet gekoppeld is. */
  sleutel?: string;
  connectorId?: string;
  organisatie?: string;
  netwerkNaam?: string;
  gekoppeldOp?: string;
  /** Het netwerk waarin de Connector gekoppeld is. In een ander netwerk doet hij niets. */
  subnet?: string;
  gateway?: string;
  gatewayIp?: string;
  /** Laatste ondertekende scanopdracht van Qbicle; wordt elke ronde opnieuw gecontroleerd. */
  scanopdracht?: string;
  /** 32 bytes, base64. */
  lokaleSleutel: string;
}

export class StaatOpslag {
  readonly pad: string;
  constructor(private readonly map: string) {
    this.pad = join(map, 'connector.json');
  }

  laad(): Staat {
    if (existsSync(this.pad)) {
      const s = JSON.parse(readFileSync(this.pad, 'utf8')) as Staat;
      if (s.versie === 1 && typeof s.lokaleSleutel === 'string') return s;
    }
    const nieuw: Staat = { versie: 1, lokaleSleutel: randomBytes(32).toString('base64') };
    this.bewaar(nieuw);
    return nieuw;
  }

  bewaar(s: Staat): void {
    mkdirSync(this.map, { recursive: true, mode: 0o700 });
    const tmp = `${this.pad}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.pad);
  }

  /** Ontkoppelen: sleutel en netwerk vergeten. Een nieuwe koppeling krijgt ook een nieuwe lokale sleutel. */
  wis(): void {
    rmSync(this.pad, { force: true });
  }
}

export const lokaleSleutel = (s: Staat): Buffer => Buffer.from(s.lokaleSleutel, 'base64');
