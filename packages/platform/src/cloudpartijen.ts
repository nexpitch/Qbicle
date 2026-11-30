import {
  cloudPartijen,
  herkenPartijen,
  PARTIJ_SOORTEN,
  partijControle,
  vindCloudPartij,
  type CloudPartij,
  type HerkendePartij,
  type PartijControle,
  type PartijSignalen,
  type PartijSoort,
} from '@qbicle/koppelingen';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, withTransaction } from './db.ts';
import { notFound, PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { can } from './roles.ts';

/**
 * Cloud-, hosting- en opslagpartijen van een organisatie: uit de catalogus of
 * "Anders, namelijk ...". Zonder API-koppeling is de status "niet gecontroleerd";
 * daarmee zeggen we eerlijk dat Qbicle alleen ziet wat van buiten zichtbaar is.
 * Herkende partijen uit de scan stellen we voor; de klant bevestigt ze zelf.
 */

type UserActor = Actor & { userId: string };

export const MAX_CLOUD_PARTIJEN = 100;

export interface GeregistreerdePartij {
  id: string;
  /** Uit de catalogus, of null bij een eigen naam. */
  partij: CloudPartij | null;
  naam: string;
  soort: PartijSoort;
  waarvoor: string | null;
  bron: 'handmatig' | 'herkend';
  bewijs: string | null;
  controle: PartijControle;
  createdAt: Date;
}

export interface CloudPartijenOverzicht {
  geregistreerd: GeregistreerdePartij[];
  /** Herkend in de scan, nog niet geregistreerd en niet weggeklikt. */
  suggesties: HerkendePartij[];
  catalogus: CloudPartij[];
  magWijzigen: boolean;
}

interface Row {
  id: string;
  partij_id: string | null;
  eigen_naam: string | null;
  soort: PartijSoort;
  waarvoor: string | null;
  bron: 'handmatig' | 'herkend';
  bewijs: string | null;
  created_at: Date;
}

const COLS = 'id, partij_id, eigen_naam, soort, waarvoor, bron, bewijs, created_at';

function naarPartij(r: Row, actief: ReadonlySet<string>): GeregistreerdePartij {
  const partij = r.partij_id ? (vindCloudPartij(r.partij_id) ?? null) : null;
  return {
    id: r.id,
    partij,
    // Een partij die uit de catalogus is gehaald, blijft zichtbaar onder haar id.
    naam: partij?.naam ?? r.eigen_naam ?? r.partij_id ?? 'Onbekend',
    soort: r.soort,
    waarvoor: r.waarvoor,
    bron: r.bron,
    bewijs: r.bewijs,
    controle: partijControle(partij, actief),
    createdAt: r.created_at,
  };
}

/** Aanwijzingen uit de opgeslagen webprofielen van de laatste scans. */
export async function partijSignalen(p: Platform, organizationId: string): Promise<PartijSignalen[]> {
  const rows = await many<{ value: { website?: string; hosting?: PartijSignalen['hosting'] & { soort?: string }; signalen?: { cnames?: string[]; ptrs?: string[]; asn?: number | null } } }>(
    p.pool,
    `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id
      WHERE a.organization_id = $1 AND aa.key = 'web.profiel'`,
    [organizationId],
  );
  return rows.map(({ value: v }) => ({
    bron: (v.website ?? 'je website').replace(/^https?:\/\//, ''),
    hosting: v.hosting?.naam ? { naam: v.hosting.naam, zekerheid: v.hosting.zekerheid, bron: v.hosting.bron, soort: v.hosting.soort } : null,
    cnames: v.signalen?.cnames ?? [],
    ptrs: v.signalen?.ptrs ?? [],
    asn: v.signalen?.asn ?? null,
  }));
}

export async function listCloudPartijen(p: Platform, userId: string, organizationId: string, actieveKoppelingen: ReadonlySet<string> = new Set()): Promise<CloudPartijenOverzicht> {
  const access = await authorize(p.pool, userId, organizationId, 'org:lezen');
  const rows = await many<Row>(p.pool, `SELECT ${COLS} FROM cloud_partij WHERE organization_id = $1 ORDER BY created_at`, [organizationId]);
  const geregistreerd = rows.map((r) => naarPartij(r, actieveKoppelingen)).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  const bekend = new Set(rows.map((r) => r.partij_id).filter(Boolean));
  const afgewezen = new Set(
    (await many<{ partij_id: string }>(p.pool, 'SELECT partij_id FROM cloud_partij_afgewezen WHERE organization_id = $1', [organizationId])).map((r) => r.partij_id),
  );
  const suggesties = herkenPartijen(await partijSignalen(p, organizationId)).filter((h) => !bekend.has(h.partij.id) && !afgewezen.has(h.partij.id));
  return { geregistreerd, suggesties, catalogus: cloudPartijen(), magWijzigen: can(access, 'domeinen:beheren') };
}

export interface CloudPartijInvoer {
  partijId?: string | undefined;
  eigenNaam?: string | undefined;
  soort?: PartijSoort | undefined;
  waarvoor?: string | undefined;
  /** Bevestigd vanuit een herkenning in de scan. */
  herkend?: boolean | undefined;
}

const schoon = (v: string | undefined, max: number) => {
  const t = v?.trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, max) : null;
};

export async function addCloudPartij(p: Platform, actor: UserActor, organizationId: string, input: CloudPartijInvoer): Promise<GeregistreerdePartij> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  const partij = input.partijId ? vindCloudPartij(input.partijId) : undefined;
  if (input.partijId && !partij) throw new PlatformError('ongeldige_invoer', 'Deze partij staat niet in de lijst. Kies "Anders, namelijk" en typ de naam.');
  const eigenNaam = partij ? null : schoon(input.eigenNaam, 120);
  if (!partij && !eigenNaam) throw new PlatformError('ongeldige_invoer', 'Kies een partij of typ de naam bij "Anders, namelijk".');
  // Typt iemand een naam die al in de lijst staat, dan gebruiken we die partij (dan werkt herkenning en koppeling mee).
  const viaNaam = eigenNaam ? cloudPartijen().find((c) => [c.naam, ...c.aliassen].some((n) => n.toLowerCase() === eigenNaam.toLowerCase())) : undefined;
  const gekozen = partij ?? viaNaam ?? null;
  const soort = gekozen?.soort ?? input.soort;
  if (!soort || !PARTIJ_SOORTEN.includes(soort)) throw new PlatformError('ongeldige_invoer', 'Kies wat voor dienst het is.');

  let bewijs: string | null = null;
  if (input.herkend && gekozen) {
    const h = herkenPartijen(await partijSignalen(p, organizationId)).find((x) => x.partij.id === gekozen.id);
    bewijs = h ? h.bewijs.join('; ').slice(0, 500) : null;
  }

  return withTransaction(p.pool, async (q) => {
    await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cloudpartij:${organizationId}`]);
    const n = await one<{ n: number }>(q, 'SELECT count(*)::int AS n FROM cloud_partij WHERE organization_id = $1', [organizationId]);
    if ((n?.n ?? 0) >= MAX_CLOUD_PARTIJEN) throw new PlatformError('ongeldige_invoer', `Je kunt maximaal ${MAX_CLOUD_PARTIJEN} partijen vastleggen.`);
    const dubbel = await one<{ id: string }>(
      q,
      gekozen
        ? 'SELECT id FROM cloud_partij WHERE organization_id = $1 AND partij_id = $2'
        : 'SELECT id FROM cloud_partij WHERE organization_id = $1 AND lower(eigen_naam) = lower($2)',
      [organizationId, gekozen?.id ?? eigenNaam],
    );
    if (dubbel) throw new PlatformError('conflict', `${gekozen?.naam ?? eigenNaam} staat al in je lijst.`);
    const r = await one<Row>(
      q,
      `INSERT INTO cloud_partij (organization_id, partij_id, eigen_naam, soort, waarvoor, bron, bewijs, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLS}`,
      [organizationId, gekozen?.id ?? null, gekozen ? null : eigenNaam, soort, schoon(input.waarvoor, 200), bewijs ? 'herkend' : 'handmatig', bewijs, actor.userId],
    );
    if (gekozen) await q.query('DELETE FROM cloud_partij_afgewezen WHERE organization_id = $1 AND partij_id = $2', [organizationId, gekozen.id]);
    await audit(q, actor, { organizationId, action: 'cloudpartij.toegevoegd', subject: r!.id, detail: { partij: gekozen?.id ?? null, naam: gekozen?.naam ?? eigenNaam } });
    return naarPartij(r!, new Set());
  });
}

export async function removeCloudPartij(p: Platform, actor: UserActor, organizationId: string, id: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  if (!isUuid(id)) throw notFound('Deze partij');
  const r = await one<{ partij_id: string | null; eigen_naam: string | null }>(
    p.pool,
    'DELETE FROM cloud_partij WHERE organization_id = $1 AND id = $2 RETURNING partij_id, eigen_naam',
    [organizationId, id],
  );
  if (!r) throw notFound('Deze partij');
  await audit(p.pool, actor, { organizationId, action: 'cloudpartij.verwijderd', subject: id, detail: { partij: r.partij_id, naam: r.eigen_naam } });
}

/** "Hoort niet bij ons": de herkende partij niet meer voorstellen. */
export async function wijsCloudPartijAf(p: Platform, actor: UserActor, organizationId: string, partijId: string): Promise<void> {
  await authorize(p.pool, actor.userId, organizationId, 'domeinen:beheren');
  if (!vindCloudPartij(partijId)) throw notFound('Deze partij');
  await p.pool.query('INSERT INTO cloud_partij_afgewezen (organization_id, partij_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [organizationId, partijId]);
  await audit(p.pool, actor, { organizationId, action: 'cloudpartij.afgewezen', subject: partijId, detail: {} });
}
