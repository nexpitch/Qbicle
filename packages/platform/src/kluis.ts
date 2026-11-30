import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Kluis voor geheimen die we moeten kunnen teruglezen (bijvoorbeeld een webhook-adres).
 * AES-256-GCM, sleutel buiten de database, gebonden aan organisatie en doel (AAD).
 * Zelfde formaat en sleutelring als de SecretBox in @qbicle/devices
 * (QBICLE_SECRETS_KEYS="id:<base64 32 bytes>,..."; eerste = huidige), zodat één ring volstaat.
 */
export interface Kluis {
  seal(plain: string, ctx: { organizationId: string; sourceId: string }): string;
  open(sealed: string, ctx: { organizationId: string; sourceId: string }): string;
}

const aad = (c: { organizationId: string; sourceId: string }) => Buffer.from(`qbicle-geheim|${c.organizationId}|${c.sourceId}`, 'utf8');

export function kluisUitSleutels(value: string): Kluis {
  const keys = new Map<string, Buffer>();
  let current = '';
  for (const part of value.split(',').map((x) => x.trim()).filter(Boolean)) {
    const [id, b64] = part.split(':');
    if (!id || !b64 || !/^[a-z0-9-]{1,32}$/i.test(id)) throw new Error('Ongeldige sleutelring: verwacht id:base64');
    const key = Buffer.from(b64, 'base64');
    if (key.length !== 32) throw new Error(`Sleutel ${id} is geen 32 bytes`);
    keys.set(id, key);
    current ||= id;
  }
  if (!current) throw new Error('Lege sleutelring');
  return {
    seal(plain, ctx) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', keys.get(current)!, iv);
      c.setAAD(aad(ctx));
      const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return ['v1', current, iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
    },
    open(sealed, ctx) {
      const [v, id, iv, tag, data] = sealed.split('.');
      const key = id ? keys.get(id) : undefined;
      if (v !== 'v1' || !key || !iv || !tag || data === undefined) throw new Error('Geheim kon niet worden ontsleuteld');
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      d.setAAD(aad(ctx));
      d.setAuthTag(Buffer.from(tag, 'base64url'));
      try {
        return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
      } catch {
        throw new Error('Geheim kon niet worden ontsleuteld');
      }
    },
  };
}

/** Kluis uit de omgeving, of undefined als er geen sleutel is ingesteld. */
export function kluisFromEnv(env: NodeJS.ProcessEnv = process.env): Kluis | undefined {
  const v = env.QBICLE_SECRETS_KEYS?.trim();
  return v ? kluisUitSleutels(v) : undefined;
}
