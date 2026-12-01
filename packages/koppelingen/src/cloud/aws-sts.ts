import { createHash, createHmac } from 'node:crypto';
import { AWS_ROL, AWS_TE_RUIM_BELEID, parseRolArn } from './aws.ts';

/**
 * Echte controle van een AWS-koppeling, zonder SDK: SigV4-ondertekening en de STS/IAM-query-API.
 * Alleen gebruikt als de vlag voor echte koppelingen aan staat (vlag.ts).
 *
 * 1. Qbicle neemt met zijn eigen sleutels de rol van de klant aan (sts:AssumeRole) met de externe
 *    ID van díe organisatie. Klopt de code niet, dan weigert AWS.
 * 2. Met de tijdelijke sleutels (1 uur, niet bewaard) lezen we welk beleid er aan de rol hangt,
 *    zodat we kunnen waarschuwen als hij meer mag dan nodig.
 *
 * Er wordt niets opgeslagen behalve de rol-ARN. Tijdelijke sleutels verlopen vanzelf.
 */

export interface AwsSleutels {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string | undefined;
}

export class AwsFout extends Error {
  constructor(
    readonly code: 'geen_toegang' | 'niet_ingesteld' | 'netwerk' | 'onverwacht',
    message: string,
  ) {
    super(message);
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (k: Buffer | string, s: string) => createHmac('sha256', k).update(s).digest();

/** SigV4 voor een POST met form-body (query-API van STS en IAM). */
export function onderteken(opts: { sleutels: AwsSleutels; regio: string; dienst: string; host: string; body: string; nu?: Date }): Record<string, string> {
  const nu = opts.nu ?? new Date();
  const amzDate = nu.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dag = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
    host: opts.host,
    'x-amz-date': amzDate,
  };
  if (opts.sleutels.sessionToken) headers['x-amz-security-token'] = opts.sleutels.sessionToken;
  const namen = Object.keys(headers).sort();
  const canonical = ['POST', '/', '', ...namen.map((n) => `${n}:${headers[n]}`), '', namen.join(';'), sha(opts.body)].join('\n');
  const scope = `${dag}/${opts.regio}/${opts.dienst}/aws4_request`;
  const teOndertekenen = ['AWS4-HMAC-SHA256', amzDate, scope, sha(canonical)].join('\n');
  const k = hmac(hmac(hmac(hmac(`AWS4${opts.sleutels.secretAccessKey}`, dag), opts.regio), opts.dienst), 'aws4_request');
  const handtekening = createHmac('sha256', k).update(teOndertekenen).digest('hex');
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${opts.sleutels.accessKeyId}/${scope}, SignedHeaders=${namen.join(';')}, Signature=${handtekening}`,
  };
}

const tag = (xml: string, naam: string) => new RegExp(`<${naam}>([^<]*)</${naam}>`).exec(xml)?.[1];
const tags = (xml: string, naam: string) => [...xml.matchAll(new RegExp(`<${naam}>([^<]*)</${naam}>`, 'g'))].map((m) => m[1]!);

type Fetch = typeof fetch;

async function query(f: Fetch, sleutels: AwsSleutels, dienst: 'sts' | 'iam', params: Record<string, string>): Promise<string> {
  const host = dienst === 'sts' ? 'sts.eu-central-1.amazonaws.com' : 'iam.amazonaws.com';
  const regio = dienst === 'sts' ? 'eu-central-1' : 'us-east-1';
  const body = new URLSearchParams(params).toString();
  let res: Response;
  try {
    res = await f(`https://${host}/`, { method: 'POST', headers: onderteken({ sleutels, regio, dienst, host, body }), body, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new AwsFout('netwerk', 'AWS was niet bereikbaar. Probeer het over een paar minuten opnieuw.');
  }
  const xml = await res.text();
  if (!res.ok) {
    const code = tag(xml, 'Code') ?? String(res.status);
    if (code === 'AccessDenied' || res.status === 403) throw new AwsFout('geen_toegang', code);
    throw new AwsFout('onverwacht', code);
  }
  return xml;
}

/** Qbicle's eigen sleutels (AWS_ACCESS_KEY_ID enz., in productie via de containerrol of kluis). */
export function qbicleSleutels(env: Record<string, string | undefined> = process.env): AwsSleutels | null {
  if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) return null;
  return { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, sessionToken: env.AWS_SESSION_TOKEN };
}

export interface AwsControle {
  account: string;
  /** Beleid aan de rol dat te ruim is (let op). */
  teVeel: string[];
}

/** Echte controle: rol aannemen met de externe ID en het beleid aan de rol lezen. */
export async function controleerAwsRol(rolArn: string, externeId: string, sleutels: AwsSleutels | null, f: Fetch = fetch): Promise<AwsControle> {
  if (!sleutels) throw new AwsFout('niet_ingesteld', 'Qbicle heeft nog geen eigen AWS-sleutels ingesteld.');
  const arn = parseRolArn(rolArn);
  if (!arn) throw new AwsFout('onverwacht', 'Ongeldige rol-ARN.');
  let xml: string;
  try {
    xml = await query(f, sleutels, 'sts', { Action: 'AssumeRole', Version: '2011-06-15', RoleArn: rolArn, RoleSessionName: 'qbicle-controle', ExternalId: externeId, DurationSeconds: '900' });
  } catch (e) {
    if (e instanceof AwsFout && e.code === 'geen_toegang')
      throw new AwsFout('geen_toegang', 'AWS laat Qbicle deze rol niet gebruiken. Controleer of de stack klaar is (CREATE_COMPLETE), of je de rol-ARN uit Uitvoer hebt geplakt, en of de code (externe ID) niet is gewijzigd.');
    throw e;
  }
  const tijdelijk: AwsSleutels = { accessKeyId: tag(xml, 'AccessKeyId') ?? '', secretAccessKey: tag(xml, 'SecretAccessKey') ?? '', sessionToken: tag(xml, 'SessionToken') };
  if (!tijdelijk.accessKeyId || !tijdelijk.secretAccessKey) throw new AwsFout('onverwacht', 'Onverwacht antwoord van AWS.');
  const beleid = await query(f, tijdelijk, 'iam', { Action: 'ListAttachedRolePolicies', Version: '2010-05-08', RoleName: arn.rol || AWS_ROL })
    .then((x) => tags(x, 'PolicyName'))
    .catch(() => [] as string[]);
  return { account: arn.account, teVeel: beleid.filter((b) => AWS_TE_RUIM_BELEID.includes(b)) };
}
