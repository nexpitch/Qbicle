import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrganization, getDashboard } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const MIGRATIE = join(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations/0036_email_asset_per_dienst.sql');

describe.skipIf(!hasDb)('migratie: één e-mailasset per maildienst', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('vijf Google-servers worden één asset, een oude hoster een tweede; bevindingen verhuizen mee', async () => {
    const u = await loginAs(p, 'erik@mailmigratie.nl');
    const org = (await createOrganization(p, u, { name: 'Mailmigratie', kind: 'klant' })).id;
    const dom = (await p.pool.query<{ id: string }>(`INSERT INTO domain (organization_id, name, verification_token, verified_at, verification_method) VALUES ($1, 'mailmigratie.nl', 't', now(), 'dns-txt') RETURNING id`, [org])).rows[0]!.id;
    const ids: Record<string, string> = {};
    for (const h of ['aspmx.l.google.com', 'alt1.aspmx.l.google.com', 'alt2.aspmx.l.google.com', 'alt3.aspmx.l.google.com', 'alt4.aspmx.l.google.com', 'mailstore1.secureserver.net']) {
      ids[h] = (await p.pool.query<{ id: string }>(`INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, exposure) VALUES ($1, $2, 'mailserver', $3, 'scanner', 'primair', 'internet') RETURNING id`, [org, dom, h])).rows[0]!.id;
    }
    await p.pool.query(
      `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen)
       VALUES ($1, 'x', 'x', 'fp-migratie', 'fp-migratie', 'vastgesteld', 't', 'd', now(), now())`,
      [ids['alt3.aspmx.l.google.com']],
    );
    expect((await getDashboard(p, u.userId, org)).groups.find((g) => g.key === 'mail')!.count).toBe(6);

    const c = await p.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(readFileSync(MIGRATIE, 'utf8'));
      await c.query('COMMIT');
    } finally {
      c.release();
    }

    const d = await getDashboard(p, u.userId, org);
    const mail = d.assets.filter((a) => a.type === 'mailserver');
    expect(mail.map((a) => a.label).sort()).toEqual(['E-mail voor mailmigratie.nl · Google Workspace', 'E-mail voor mailmigratie.nl · secureserver.net']);
    expect(d.groups.find((g) => g.key === 'mail')!.count).toBe(2);
    expect(mail.find((a) => a.label.includes('Google'))!.mx!.map((r) => r.host)).toHaveLength(5);
    expect(mail.find((a) => a.label.includes('Google'))!.openFindings).toBe(1);
  });
});
