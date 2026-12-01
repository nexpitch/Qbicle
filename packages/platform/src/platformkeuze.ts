import { ownerFor, type WebProfiel } from '@qbicle/scanner';
import { audit, type Actor } from './audit.ts';
import type { Platform } from './context.ts';
import { many, one, type Queryable } from './db.ts';
import { PlatformError } from './errors.ts';
import { authorize, isUuid } from './organizations.ts';
import { effectiveHosting, herkenningVan, platformKeuzeUit, PLATFORM_KEUZES, type PlatformKeuze } from './websiteplatform.ts';

/**
 * "Deze site draait op Wix. Klopt dat?" De klant bevestigt of verbetert het herkende
 * platform per website. Die keuze gaat voor op de herkenning: de eigenaar van de open
 * bevindingen (platform, hoster, webbouwer, IT-partner) verandert meteen mee, en ook na
 * elke volgende scan (testgeval 8 uit het hostingtype-advies van 27-11).
 */

type UserActor = Actor & { userId: string };

export const PLATFORM_KEUZE_KEY = 'web.platform_klant';

/** klopt: de herkenning bevestigen. keuze: een ander platform uit PLATFORM_KEUZES. herkennen: keuze wissen. */
export type PlatformKeuzeInput = { klopt: true } | { keuze: string } | { herkennen: true };

export async function setWebsitePlatform(
  p: Platform,
  actor: UserActor,
  organizationId: string,
  assetId: string,
  input: PlatformKeuzeInput,
): Promise<{ keuze: PlatformKeuze | null }> {
  await authorize(p.pool, actor.userId, organizationId, 'bevindingen:accepteren');
  if (!isUuid(assetId)) throw new PlatformError('niet_gevonden', 'Deze website bestaat niet (meer).');
  const site = await one<{ id: string }>(
    p.pool,
    `SELECT id FROM asset WHERE id = $1 AND organization_id = $2 AND type = 'website'`,
    [assetId, organizationId],
  );
  if (!site) throw new PlatformError('niet_gevonden', 'Deze website bestaat niet (meer).');

  let keuze: PlatformKeuze | null = null;
  if ('herkennen' in input) {
    keuze = null;
  } else if ('klopt' in input) {
    const profiel = await profielVan(p.pool, assetId);
    const auto = herkenningVan(profiel);
    if (auto.status !== 'herkend') throw new PlatformError('ongeldige_invoer', 'We hebben nog geen platform herkend; kies er een uit de lijst.');
    const host = profiel?.hosting;
    const soort: PlatformKeuze['soort'] =
      auto.beheer === 'platform' ? 'platform' : host?.soort === 'cloud' ? 'cloud' : 'hosting';
    keuze = { keuze: 'klopt', naam: auto.beheer === 'platform' ? auto.naam : (host?.naam ?? auto.naam), soort };
  } else {
    const k = PLATFORM_KEUZES.find((x) => x.key === input.keuze);
    if (!k) throw new PlatformError('ongeldige_invoer', 'Kies een platform uit de lijst.');
    keuze = { keuze: k.key, naam: k.naam, soort: k.soort };
  }

  if (keuze) {
    await p.pool.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
       VALUES ($1, $2, $3, now(), 'opgegeven')
       ON CONFLICT (asset_id, key) DO UPDATE SET value = EXCLUDED.value, observed_at = EXCLUDED.observed_at, certainty = EXCLUDED.certainty`,
      [assetId, PLATFORM_KEUZE_KEY, JSON.stringify(keuze)],
    );
  } else {
    await p.pool.query('DELETE FROM asset_attribute WHERE asset_id = $1 AND key = $2', [assetId, PLATFORM_KEUZE_KEY]);
  }
  await herberekenEigenaren(p.pool, assetId);
  await audit(p.pool, actor, {
    organizationId,
    action: 'website.platform_opgegeven',
    subject: assetId,
    detail: { keuze: keuze?.keuze ?? 'herkennen', naam: keuze?.naam ?? null },
  });
  return { keuze };
}

async function profielVan(q: Queryable, assetId: string): Promise<Pick<WebProfiel, 'onderdelen' | 'hosting'> | null> {
  const r = await one<{ value: Pick<WebProfiel, 'onderdelen' | 'hosting'> }>(
    q,
    `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'web.profiel'`,
    [assetId],
  );
  return r?.value ?? null;
}

/** De keuze van de klant voor deze website, of null. */
export async function platformKeuzeVan(q: Queryable, assetId: string): Promise<PlatformKeuze | null> {
  const r = await one<{ value: unknown }>(q, 'SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = $2', [assetId, PLATFORM_KEUZE_KEY]);
  return platformKeuzeUit(r?.value);
}

/**
 * Zet eigenaar en platform van de open bevindingen van een website opnieuw, uit de keuze
 * van de klant of anders uit wat de scan herkende. De worker roept dit na elke scan aan
 * voor websites met een keuze, zodat de keuze voorgaat.
 */
export async function herberekenEigenaren(q: Queryable, assetId: string): Promise<number> {
  const hosting = effectiveHosting(await profielVan(q, assetId), await platformKeuzeVan(q, assetId));
  const open = await many<{ id: string; finding_key: string; owner: string | null; platform: string | null }>(
    q,
    'SELECT id, finding_key, owner, platform FROM finding WHERE asset_id = $1 AND resolved_at IS NULL',
    [assetId],
  );
  let n = 0;
  for (const f of open) {
    const owner = ownerFor(f.finding_key, hosting as Parameters<typeof ownerFor>[1]) ?? null;
    const platform = owner && owner !== 'zelf' && hosting ? hosting.naam.slice(0, 100) : null;
    if (owner === f.owner && platform === f.platform) continue;
    await q.query('UPDATE finding SET owner = $2, platform = $3 WHERE id = $1', [f.id, owner, platform]);
    n++;
  }
  return n;
}
