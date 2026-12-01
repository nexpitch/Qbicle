import { EXTERNE_ID_PATROON } from './externe-id.ts';
import { gevaarlijkInBereik, isInternetBron, meervoud, sorteerCloud, tien, type CloudAsset, type CloudBevinding, type CloudUitkomst } from './types.ts';
import type { Dekking } from '../google/client.ts';

/**
 * AWS, alleen-lezen via een rol in het account van de klant.
 *
 * Keuze rechten (advies 30-11-2026): géén ReadOnlyAccess (die leest ook bestanden in S3,
 * records in DynamoDB en meer) en ook niet de brede SecurityAudit. We vragen een eigen,
 * korte lijst Describe/List/Get-acties die precies dekt wat Qbicle laat zien:
 * internetgerichte onderdelen (IP's, servers, load balancers, API's, CDN, DNS, opslag,
 * databases) en een paar accountinstellingen (MFA op root, oude sleutels, logging).
 *
 * Daarnaast een expliciete Deny op acties die inhoud of geheimen lezen. Die wint altijd in AWS:
 * ook als iemand later per ongeluk ReadOnlyAccess aan de rol hangt, kan Qbicle die inhoud
 * nog steeds niet lezen.
 *
 * Nadeel: voegen we later een controle toe, dan moet de klant de stack bijwerken. Daarom
 * draagt het sjabloon een versienummer en meldt Qbicle ontbrekende rechten per onderdeel als
 * "niet gecontroleerd" (nooit als "in orde").
 */

export const AWS_SJABLOON_VERSIE = '2026-11-30';
export const AWS_ROL = 'QbicleAlleenLezen';
export const AWS_STACK = 'Qbicle';

export interface AwsRechtGroep {
  onderdeel: string;
  uitleg: string;
  acties: string[];
  /** Alleen voor deze resources (standaard alle). */
  resources?: string[];
}

/** De volledige lijst rechten die de rol krijgt. Alles is lezen; de test bewaakt dat. */
export const AWS_LEESRECHTEN: AwsRechtGroep[] = [
  {
    onderdeel: 'Servers en IP-adressen',
    uitleg: 'Welke servers en vaste IP-adressen vanaf internet bereikbaar zijn, en welke poorten de beveiligingsgroepen openzetten.',
    acties: ['ec2:DescribeRegions', 'ec2:DescribeAddresses', 'ec2:DescribeInstances', 'ec2:DescribeNetworkInterfaces', 'ec2:DescribeSecurityGroups', 'lightsail:GetInstances', 'lightsail:GetStaticIps'],
  },
  {
    onderdeel: 'Load balancers',
    uitleg: 'Load balancers die vanaf internet bereikbaar zijn, en of ze HTTPS gebruiken.',
    acties: ['elasticloadbalancing:DescribeLoadBalancers', 'elasticloadbalancing:DescribeListeners'],
  },
  {
    onderdeel: "API's",
    uitleg: "Adressen van API's in API Gateway en hun eigen domeinnamen. Niet de API-sleutels: die paden staan bewust niet in de lijst.",
    acties: ['apigateway:GET'],
    resources: ['arn:aws:apigateway:*::/restapis', 'arn:aws:apigateway:*::/restapis/*/stages', 'arn:aws:apigateway:*::/apis', 'arn:aws:apigateway:*::/apis/*/stages', 'arn:aws:apigateway:*::/domainnames'],
  },
  {
    onderdeel: 'CDN en DNS',
    uitleg: 'CloudFront-adressen en de domeinen en DNS-records in Route 53.',
    acties: ['cloudfront:ListDistributions', 'route53:ListHostedZones', 'route53:ListResourceRecordSets'],
  },
  {
    onderdeel: 'Opslag',
    uitleg: 'Per bucket of hij openbaar is en of "Block Public Access" aan staat. Niet de bestanden zelf.',
    acties: ['s3:ListAllMyBuckets', 's3:GetBucketLocation', 's3:GetBucketPublicAccessBlock', 's3:GetBucketPolicyStatus', 's3:GetAccountPublicAccessBlock'],
  },
  {
    onderdeel: 'Databases',
    uitleg: 'Of databases (RDS) een openbaar adres hebben. Niet de gegevens erin.',
    acties: ['rds:DescribeDBInstances', 'rds:DescribeDBClusters'],
  },
  {
    onderdeel: 'Accountinstellingen',
    uitleg: 'Of het hoofdaccount (root) MFA heeft, hoe oud toegangssleutels zijn (zonder de sleutels zelf) en of logging aan staat.',
    acties: ['iam:GetAccountSummary', 'iam:GenerateCredentialReport', 'iam:GetCredentialReport', 'cloudtrail:DescribeTrails', 'cloudtrail:GetTrailStatus'],
  },
  {
    onderdeel: 'Eigen rol',
    uitleg: 'Welke beleidsregels aan de Qbicle-rol zelf hangen, zodat we kunnen waarschuwen als hij meer mag dan nodig.',
    acties: ['iam:ListAttachedRolePolicies', 'iam:ListRolePolicies'],
    resources: [`arn:aws:iam::*:role/${AWS_ROL}`],
  },
];

/** Alleen in het beheeraccount van een AWS-organisatie: de lijst accounts lezen. */
export const AWS_ORGANISATIE_RECHTEN = ['organizations:DescribeOrganization', 'organizations:ListAccounts'];

/**
 * Inhoud en geheimen: expliciet geweigerd. Een Deny wint in AWS altijd van een Allow, dus
 * dit blijft gelden als iemand later een ruimer beleid aan de rol hangt.
 */
export const AWS_ALTIJD_GEWEIGERD = [
  's3:GetObject',
  's3:GetObjectVersion',
  'dynamodb:GetItem',
  'dynamodb:BatchGetItem',
  'dynamodb:Query',
  'dynamodb:Scan',
  'secretsmanager:GetSecretValue',
  'ssm:GetParameter',
  'ssm:GetParameters',
  'ssm:GetParametersByPath',
  'kms:Decrypt',
  'lambda:GetFunction',
  'ec2:GetPasswordData',
  'ec2:GetConsoleOutput',
  'ec2:GetConsoleScreenshot',
  'logs:GetLogEvents',
  'logs:FilterLogEvents',
  'rds:DownloadDBLogFilePortion',
  'athena:GetQueryResults',
  'sqs:ReceiveMessage',
  'kinesis:GetRecords',
];

/** Beleid dat te ruim is als het aan de Qbicle-rol hangt. */
export const AWS_TE_RUIM_BELEID = ['AdministratorAccess', 'PowerUserAccess', 'ReadOnlyAccess', 'ViewOnlyAccess', 'SecurityAudit', 'IAMFullAccess', 'AmazonS3FullAccess', 'AmazonS3ReadOnlyAccess'];

/** Een recht mag alleen lezen. Gebruikt door de test en als vangnet bij het maken van het sjabloon. */
export function isLeesActie(actie: string): boolean {
  const naam = actie.split(':')[1] ?? '';
  if (actie === 'apigateway:GET' || actie === 'iam:GenerateCredentialReport') return true; // GenerateCredentialReport maakt alleen het rapport klaar
  return /^(Describe|List|Get)[A-Z]/.test(naam);
}

// ---------------------------------------------------------------------------------------
// Sjablonen (CloudFormation, JSON)
// ---------------------------------------------------------------------------------------

export interface QbicleAws {
  /** De rol van Qbicle die bij klanten binnenkomt, bijv. arn:aws:iam::<account>:role/qbicle-koppelingen. */
  rolArn: string | null;
}

/** QBICLE_AWS_ROL_ARN: de eigen rol van Qbicle (Erik maakt die aan op het AWS-account van de BV). */
export function qbicleAws(env: Record<string, string | undefined> = process.env): QbicleAws {
  const r = (env.QBICLE_AWS_ROL_ARN ?? '').trim();
  return { rolArn: parseRolArn(r) ? r : null };
}

export interface RolArn {
  partitie: string;
  account: string;
  rol: string;
}

const ARN = /^arn:(aws|aws-cn|aws-us-gov):iam::(\d{12}):role\/((?:[\w+=,.@-]+\/)*)([\w+=,.@-]{1,64})$/;

export function parseRolArn(s: string): RolArn | null {
  const m = ARN.exec(s.trim());
  if (!m) return null;
  return { partitie: m[1]!, account: m[2]!, rol: m[4]! };
}

/** Controle van de rol-ARN die de klant plakt. Geeft een foutmelding in gewone taal, of null. */
export function controleerKlantArn(s: string, qbicle: QbicleAws): string | null {
  const t = (s ?? '').trim();
  if (!t) return 'Plak de rol-ARN uit het tabblad Uitvoer (Outputs) van de stack.';
  if (/^\d{12}$/.test(t)) return 'Dit is een accountnummer. We hebben de hele rol-ARN nodig: die begint met arn:aws:iam:: en eindigt op role/QbicleAlleenLezen.';
  if (t.startsWith('arn:aws:cloudformation')) return 'Dit is de ARN van de stack. Kopieer de waarde bij RolArn in het tabblad Uitvoer (Outputs).';
  const arn = parseRolArn(t);
  if (!arn) return 'Dit lijkt geen rol-ARN. Hij ziet eruit als arn:aws:iam::123456789012:role/QbicleAlleenLezen.';
  if (qbicle.rolArn && parseRolArn(qbicle.rolArn)?.account === arn.account) return 'Dit is het accountnummer van Qbicle zelf. Gebruik de rol uit jullie eigen AWS-account.';
  return null;
}

const vertrouwen = (qbicleRol: string | { Ref: string }) => ({
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'AlleenQbicleMetJullieCode',
      Effect: 'Allow',
      Principal: { AWS: qbicleRol },
      Action: 'sts:AssumeRole',
      Condition: { StringEquals: { 'sts:ExternalId': { Ref: 'ExterneId' } } },
    },
  ],
});

function beleid(metOrganisatie: boolean) {
  const statements: object[] = AWS_LEESRECHTEN.map((g, i) => ({
    Sid: `Lezen${i + 1}`,
    Effect: 'Allow',
    Action: g.acties,
    Resource: g.resources ?? '*',
  }));
  if (metOrganisatie) statements.push({ Sid: 'OrganisatieLezen', Effect: 'Allow', Action: AWS_ORGANISATIE_RECHTEN, Resource: '*' });
  statements.push({ Sid: 'NooitInhoudOfGeheimen', Effect: 'Deny', Action: AWS_ALTIJD_GEWEIGERD, Resource: '*' });
  return { Version: '2012-10-17', Statement: statements };
}

function rolResource(qbicleRol: string | { Ref: string }, metOrganisatie: boolean) {
  return {
    Type: 'AWS::IAM::Role',
    Properties: {
      RoleName: AWS_ROL,
      Description: `Qbicle: alleen-lezen, alleen internetgerichte onderdelen en beveiligingsinstellingen. Nooit inhoud. Versie ${AWS_SJABLOON_VERSIE}.`,
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: vertrouwen(qbicleRol),
      Policies: [{ PolicyName: 'QbicleAlleenLezen', PolicyDocument: beleid(metOrganisatie) }],
      Tags: [
        { Key: 'qbicle:versie', Value: AWS_SJABLOON_VERSIE },
        { Key: 'qbicle:doel', Value: 'alleen-lezen' },
      ],
    },
  };
}

const externeIdParameter = (externeId: string | null) => ({
  Type: 'String',
  Description: 'Jullie eigen code van Qbicle. Niet wijzigen: zonder deze code kan niemand de rol gebruiken.',
  AllowedPattern: EXTERNE_ID_PATROON.source,
  ConstraintDescription: 'De code begint met qbicle- en staat in Qbicle bij AWS koppelen.',
  ...(externeId ? { Default: externeId } : {}),
});

/** Parameter voor de rol van Qbicle als die (lokaal, testmodus) nog niet bekend is. */
const qbicleRolParameter = {
  Type: 'String',
  Description: 'De rol van Qbicle (testmodus: Qbicle heeft nog geen eigen AWS-account ingesteld).',
  AllowedPattern: ARN.source,
};

const notitie = (qbicleRol: string | null) =>
  qbicleRol
    ? 'Maakt één rol aan waarmee alleen Qbicle, met jullie eigen code, instellingen kan lezen. Nooit inhoud van opslag of databases, en niets wijzigen.'
    : 'TESTMODUS: Qbicle heeft nog geen eigen AWS-account ingesteld. Gebruik dit bestand alleen om te proberen.';

/**
 * Sjabloon voor één AWS-account. Eén rol, één uitvoer (RolArn).
 * @param externeId  de code van deze organisatie; null = leeg laten (voor het openbare sjabloon achter de snelle link)
 */
export function awsAccountSjabloon(qbicle: QbicleAws, externeId: string | null): object {
  const qbicleRol = qbicle.rolArn ?? { Ref: 'QbicleRol' };
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description: `Qbicle alleen-lezen koppeling voor één AWS-account (versie ${AWS_SJABLOON_VERSIE}). ${notitie(qbicle.rolArn)}`,
    Parameters: {
      ExterneId: externeIdParameter(externeId),
      ...(qbicle.rolArn ? {} : { QbicleRol: qbicleRolParameter }),
    },
    Resources: { QbicleRol: rolResource(qbicleRol, false) },
    Outputs: {
      RolArn: { Description: 'Kopieer deze waarde en plak hem in Qbicle.', Value: { 'Fn::GetAtt': ['QbicleRol', 'Arn'] } },
    },
  };
}

/**
 * Sjabloon voor een hele AWS-organisatie, in één bestand voor het beheeraccount:
 * - de rol in het beheeraccount zelf (met daarbij het lezen van de lijst accounts);
 * - een StackSet die dezelfde rol in elk ander account zet, ook in accounts die later
 *   bijkomen (automatische uitrol). Een StackSet komt niet in het beheeraccount zelf, daarom
 *   staat die rol er los bij.
 * Voorwaarde: "vertrouwde toegang" voor StackSets staat aan in AWS Organizations (één klik).
 */
export function awsOrganisatieSjabloon(qbicle: QbicleAws, externeId: string | null): object {
  const qbicleRol = qbicle.rolArn ?? { Ref: 'QbicleRol' };
  const lid = awsAccountSjabloon(qbicle, null) as { Parameters: Record<string, object> };
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description: `Qbicle alleen-lezen koppeling voor een hele AWS-organisatie (versie ${AWS_SJABLOON_VERSIE}). Uitvoeren in het beheeraccount. ${notitie(qbicle.rolArn)}`,
    Parameters: {
      ExterneId: externeIdParameter(externeId),
      Organisatiewortel: {
        Type: 'String',
        Description: 'Het id van de wortel (Root) van jullie organisatie, bijv. r-ab12. Te vinden in AWS Organizations, bovenaan de lijst met accounts.',
        AllowedPattern: '^(r-[0-9a-z]{4,32}|ou-[0-9a-z]{4,32}-[a-z0-9]{8,32})$',
        ConstraintDescription: 'Het id begint met r- (de wortel) of ou- (een organisatie-eenheid).',
      },
      ...(qbicle.rolArn ? {} : { QbicleRol: qbicleRolParameter }),
    },
    Resources: {
      QbicleRol: rolResource(qbicleRol, true),
      QbicleInAlleAccounts: {
        Type: 'AWS::CloudFormation::StackSet',
        Properties: {
          StackSetName: 'Qbicle',
          Description: 'Zet de alleen-lezen rol van Qbicle in elk account van de organisatie, ook in nieuwe accounts.',
          PermissionModel: 'SERVICE_MANAGED',
          AutoDeployment: { Enabled: true, RetainStacksOnAccountRemoval: false },
          Capabilities: ['CAPABILITY_NAMED_IAM'],
          OperationPreferences: { FailureTolerancePercentage: 100, MaxConcurrentPercentage: 100, RegionConcurrencyType: 'PARALLEL' },
          Parameters: [
            { ParameterKey: 'ExterneId', ParameterValue: { Ref: 'ExterneId' } },
            ...(qbicle.rolArn ? [] : [{ ParameterKey: 'QbicleRol', ParameterValue: { Ref: 'QbicleRol' } }]),
          ],
          StackInstancesGroup: [{ DeploymentTargets: { OrganizationalUnitIds: [{ Ref: 'Organisatiewortel' }] }, Regions: [{ Ref: 'AWS::Region' }] }],
          TemplateBody: JSON.stringify({ ...lid, Parameters: lid.Parameters }),
        },
      },
    },
    Outputs: {
      RolArn: { Description: 'Kopieer deze waarde en plak hem in Qbicle (de rol in het beheeraccount).', Value: { 'Fn::GetAtt': ['QbicleRol', 'Arn'] } },
    },
  };
}

/**
 * Snelle link: opent CloudFormation met het sjabloon en de code al ingevuld. Werkt alleen als
 * het openbare sjabloon (zonder code) op S3 van Qbicle staat (QBICLE_AWS_SJABLOON_URL).
 */
export function awsSnelleLink(sjabloonUrl: string | undefined, externeId: string, regio = 'eu-central-1'): string | null {
  if (!sjabloonUrl || !/^https:\/\/[a-z0-9.-]+\.s3[.-]([a-z0-9-]+\.)?amazonaws\.com\//.test(sjabloonUrl)) return null;
  const q = new URLSearchParams({ templateURL: sjabloonUrl, stackName: AWS_STACK, param_ExterneId: externeId });
  return `https://console.aws.amazon.com/cloudformation/home?region=${regio}#/stacks/quickcreate?${q.toString()}`;
}

// ---------------------------------------------------------------------------------------
// Beoordeling: wat de rol leest → assets, bevindingen en eerlijke dekking
// ---------------------------------------------------------------------------------------

export interface AwsRegel {
  van?: number;
  tot?: number;
  protocol: string;
  bronnen: string[];
}
export interface AwsBeveiligingsgroep {
  id: string;
  naam: string;
  regels: AwsRegel[];
  /** Hangt aan iets met een openbaar IP? Zo niet, dan alleen een waarschuwing. */
  inGebruikOpenbaar: boolean;
}
export interface AwsRegioRuw {
  regio: string;
  /** null = niet kunnen lezen (reden in fouten). */
  servers: { id: string; naam?: string; openbaarIp?: string; openbareNaam?: string }[] | null;
  ipAdressen: { ip: string; inGebruik: boolean }[] | null;
  beveiligingsgroepen: AwsBeveiligingsgroep[] | null;
  loadbalancers: { naam: string; dnsNaam: string; internet: boolean; luisteraars: { protocol: string; poort: number }[] }[] | null;
  apis: { naam: string; url: string; soort: 'REST' | 'HTTP' | 'WEBSOCKET'; prive: boolean }[] | null;
  databases: { naam: string; motor: string; openbaar: boolean; adres?: string }[] | null;
  lightsail: { naam: string; ip: string }[] | null;
  fouten: Record<string, string>;
}
export interface AwsAccountRuw {
  account: string;
  naam?: string;
  regios: AwsRegioRuw[];
  buckets: { naam: string; openbaar: boolean | null; blokkeert: boolean | null }[] | null;
  accountBlokkeertOpenbaar: boolean | null;
  cloudfront: { domein: string; aliassen: string[] }[] | null;
  dnsZones: { naam: string; prive: boolean; records: { naam: string; type: string; waarde: string }[] }[] | null;
  apiDomeinen: { naam: string }[] | null;
  rootMfa: boolean | null;
  sleutels: { gebruiker: string; dagenOud: number }[] | null;
  logging: boolean | null;
  /** Beleid dat aan de Qbicle-rol hangt (namen). */
  rolBeleid: string[] | null;
  fouten: Record<string, string>;
}
export interface AwsRuw {
  /** Organisatie: alle accounts; anders één. */
  accounts: AwsAccountRuw[];
  /** Accounts in de organisatie waar de rol (nog) niet in staat. */
  zonderRol: string[];
}

const SLEUTEL_DAGEN = 365;

export function beoordeelAws(r: AwsRuw): CloudUitkomst {
  const dekking: Dekking[] = [];
  const assets: CloudAsset[] = [];
  const teVeel: string[] = [];
  const v = {
    sgOpen: [] as string[],
    sgSsh: [] as string[],
    sgOngebruikt: [] as string[],
    buckets: [] as string[],
    bucketsOnbekend: [] as string[],
    db: [] as string[],
    lbHttp: [] as string[],
    rootMfa: [] as string[],
    sleutels: [] as string[],
    logging: [] as string[],
  };
  const voeg = (a: CloudAsset) => {
    if (!assets.some((x) => x.soort === a.soort && x.waarde === a.waarde)) assets.push(a);
  };

  for (const z of r.zonderRol) dekking.push({ onderdeel: `account ${z}`, status: 'niet_gecontroleerd', reden: 'De Qbicle-rol staat (nog) niet in dit account. Controleer de StackSet.' });

  for (const a of r.accounts) {
    const naam = a.naam ? `${a.naam} (${a.account})` : a.account;
    const dek = (onderdeel: string, ok: boolean, fouten: Record<string, string> = a.fouten, sleutel = onderdeel) =>
      dekking.push(ok ? { onderdeel: `${naam}: ${onderdeel}`, status: 'gecontroleerd' } : { onderdeel: `${naam}: ${onderdeel}`, status: 'niet_gecontroleerd', reden: fouten[sleutel] ?? 'Niet kunnen lezen. Werk de stack bij naar de nieuwste versie.' });

    for (const g of a.rolBeleid ?? []) if (AWS_TE_RUIM_BELEID.includes(g)) teVeel.push(`${a.account}: ${g}`);

    for (const rg of a.regios) {
      const bron = (x: string) => `AWS ${a.account} ${rg.regio}: ${x}`;
      const d = (onderdeel: string, ok: boolean) => dek(`${rg.regio} ${onderdeel}`, ok, rg.fouten, onderdeel);
      d('servers', rg.servers !== null);
      for (const s of rg.servers ?? []) {
        if (s.openbaarIp) voeg({ soort: 'server', waarde: s.openbaarIp, bron: bron(`server ${s.naam ?? s.id}`), openbaar: true, scannen: true });
      }
      d('ip-adressen', rg.ipAdressen !== null);
      for (const ip of rg.ipAdressen ?? []) voeg({ soort: 'ip', waarde: ip.ip, bron: bron(ip.inGebruik ? 'vast IP-adres' : 'vast IP-adres (niet in gebruik)'), openbaar: true, scannen: ip.inGebruik });
      for (const l of rg.lightsail ?? []) voeg({ soort: 'server', waarde: l.ip, bron: bron(`Lightsail ${l.naam}`), openbaar: true, scannen: true });
      d('beveiligingsgroepen', rg.beveiligingsgroepen !== null);
      for (const sg of rg.beveiligingsgroepen ?? []) {
        const open = new Set<string>();
        for (const regel of sg.regels) {
          if (!regel.bronnen.some(isInternetBron)) continue;
          if (regel.protocol === '-1') open.add('alle poorten');
          else if (regel.protocol === 'tcp' || regel.protocol === '6') for (const p of gevaarlijkInBereik(regel.van, regel.tot)) open.add(p);
        }
        if (!open.size) continue;
        const tekst = `${a.account} ${rg.regio} ${sg.naam} (${sg.id}): ${[...open].join(', ')}`;
        const alleenSsh = open.size === 1 && [...open][0]!.startsWith('22 ');
        if (!sg.inGebruikOpenbaar) v.sgOngebruikt.push(tekst);
        else if (alleenSsh) v.sgSsh.push(tekst);
        else v.sgOpen.push(tekst);
        voeg({ soort: 'beveiligingsgroep', waarde: `${sg.naam} (${sg.id})`, bron: bron('beveiligingsgroep'), openbaar: true, scannen: false });
      }
      d('load-balancers', rg.loadbalancers !== null);
      for (const lb of rg.loadbalancers ?? []) {
        if (!lb.internet) continue;
        voeg({ soort: 'loadbalancer', waarde: lb.dnsNaam, bron: bron(`load balancer ${lb.naam}`), openbaar: true, scannen: true });
        const https = lb.luisteraars.some((x) => ['HTTPS', 'TLS', 'SSL'].includes(x.protocol.toUpperCase()));
        if (!https && lb.luisteraars.some((x) => x.protocol.toUpperCase() === 'HTTP')) v.lbHttp.push(`${a.account} ${rg.regio} ${lb.naam}`);
      }
      d("api's", rg.apis !== null);
      for (const api of rg.apis ?? []) if (!api.prive) voeg({ soort: 'api', waarde: api.url, bron: bron(`${api.soort}-API ${api.naam}`), openbaar: true, scannen: true });
      d('databases', rg.databases !== null);
      for (const db of rg.databases ?? []) {
        if (!db.openbaar) continue;
        v.db.push(`${a.account} ${rg.regio} ${db.naam} (${db.motor})`);
        if (db.adres) voeg({ soort: 'database', waarde: db.adres, bron: bron(`database ${db.naam}`), openbaar: true, scannen: false });
      }
    }

    dek('opslag', a.buckets !== null);
    for (const b of a.buckets ?? []) {
      const openbaar = b.openbaar === true && a.accountBlokkeertOpenbaar !== true;
      voeg({ soort: 'bucket', waarde: `s3://${b.naam}`, bron: `AWS ${a.account}`, openbaar, scannen: false });
      if (openbaar) v.buckets.push(`${a.account}/${b.naam}`);
      else if (b.openbaar === null && b.blokkeert !== true && a.accountBlokkeertOpenbaar !== true) v.bucketsOnbekend.push(`${a.account}/${b.naam}`);
    }
    dek('cloudfront', a.cloudfront !== null);
    for (const c of a.cloudfront ?? []) {
      voeg({ soort: 'cdn', waarde: c.domein, bron: `AWS ${a.account}: CloudFront`, openbaar: true, scannen: true });
      for (const al of c.aliassen) voeg({ soort: 'hostnaam', waarde: al, bron: `AWS ${a.account}: CloudFront ${c.domein}`, openbaar: true, scannen: true });
    }
    dek('dns', a.dnsZones !== null);
    for (const z of a.dnsZones ?? []) {
      if (z.prive) continue;
      voeg({ soort: 'dns-zone', waarde: z.naam.replace(/\.$/, ''), bron: `AWS ${a.account}: Route 53`, openbaar: true, scannen: false });
      for (const rec of z.records)
        if (['A', 'AAAA', 'CNAME'].includes(rec.type)) voeg({ soort: 'hostnaam', waarde: rec.naam.replace(/\.$/, ''), bron: `AWS ${a.account}: Route 53 ${rec.type} → ${rec.waarde}`, openbaar: true, scannen: true });
    }
    for (const dn of a.apiDomeinen ?? []) voeg({ soort: 'api', waarde: `https://${dn.naam}`, bron: `AWS ${a.account}: eigen domein van API Gateway`, openbaar: true, scannen: true });

    dek('root-mfa', a.rootMfa !== null);
    if (a.rootMfa === false) v.rootMfa.push(naam);
    dek('toegangssleutels', a.sleutels !== null);
    for (const s of a.sleutels ?? []) if (s.dagenOud > SLEUTEL_DAGEN) v.sleutels.push(`${a.account} ${s.gebruiker}: ${s.dagenOud} dagen`);
    dek('logging', a.logging !== null);
    if (a.logging === false) v.logging.push(naam);
  }

  const b: CloudBevinding[] = [];
  const n = (xs: unknown[]) => xs.length;
  if (n(v.rootMfa))
    b.push({ code: 'aws.root.mfa', onderdeel: 'accountinstellingen', urgentie: 'crit', titel: `Het hoofdaccount (root) heeft geen MFA${n(v.rootMfa) > 1 ? ` in ${n(v.rootMfa)} accounts` : ''}`, actie: 'Log in als root en zet MFA aan via Beveiligingsreferenties. Gebruik root daarna alleen in noodgevallen.', bewijs: tien(v.rootMfa) });
  if (n(v.buckets))
    b.push({ code: 'aws.s3.openbaar', onderdeel: 'opslag', urgentie: 'crit', titel: `${n(v.buckets)} ${meervoud(n(v.buckets), 'opslagbucket is', 'opslagbuckets zijn')} leesbaar voor iedereen`, actie: 'Zet "Block Public Access" aan op de bucket (of op het hele account), tenzij de bestanden bewust openbaar zijn, zoals afbeeldingen van een website.', bewijs: tien(v.buckets) });
  if (n(v.sgOpen))
    b.push({ code: 'aws.sg.open', onderdeel: 'beveiligingsgroepen', urgentie: 'crit', titel: `${n(v.sgOpen)} ${meervoud(n(v.sgOpen), 'beveiligingsgroep zet', 'beveiligingsgroepen zetten')} beheer- of databasepoorten open voor heel internet`, actie: 'Sta deze poorten alleen toe vanaf het IP-adres van kantoor of via een VPN.', bewijs: tien(v.sgOpen) });
  if (n(v.db))
    b.push({ code: 'aws.rds.openbaar', onderdeel: 'databases', urgentie: 'crit', titel: `${n(v.db)} ${meervoud(n(v.db), 'database heeft', 'databases hebben')} een openbaar adres`, actie: 'Zet "Openbaar toegankelijk" uit in RDS, tenzij er een goede reden is. Een database hoort niet vanaf heel internet bereikbaar te zijn.', bewijs: tien(v.db) });
  if (n(v.sgSsh))
    b.push({ code: 'aws.sg.ssh', onderdeel: 'beveiligingsgroepen', urgentie: 'warn', titel: `SSH (poort 22) open voor heel internet in ${n(v.sgSsh)} ${meervoud(n(v.sgSsh), 'beveiligingsgroep', 'beveiligingsgroepen')}`, actie: 'Gebruik Session Manager of EC2 Instance Connect, of beperk SSH tot het IP-adres van kantoor.', bewijs: tien(v.sgSsh) });
  if (n(v.lbHttp))
    b.push({ code: 'aws.elb.http', onderdeel: 'load-balancers', urgentie: 'warn', titel: `${n(v.lbHttp)} ${meervoud(n(v.lbHttp), 'load balancer werkt', 'load balancers werken')} alleen zonder versleuteling (HTTP)`, actie: 'Voeg een HTTPS-luisteraar toe met een certificaat van AWS Certificate Manager en stuur HTTP door naar HTTPS.', bewijs: tien(v.lbHttp) });
  if (n(v.sleutels))
    b.push({ code: 'aws.iam.sleutels', onderdeel: 'accountinstellingen', urgentie: 'warn', titel: `${n(v.sleutels)} ${meervoud(n(v.sleutels), 'toegangssleutel is', 'toegangssleutels zijn')} ouder dan een jaar`, actie: 'Maak een nieuwe sleutel, zet hem in gebruik en verwijder de oude.', bewijs: tien(v.sleutels) });
  if (n(v.logging))
    b.push({ code: 'aws.cloudtrail.uit', onderdeel: 'accountinstellingen', urgentie: 'warn', titel: 'Logging (CloudTrail) staat niet aan', actie: 'Zet een CloudTrail-trail aan voor alle regio’s. Dan kun je na een incident zien wat er gebeurd is.', bewijs: tien(v.logging) });
  if (n(v.bucketsOnbekend))
    b.push({ code: 'aws.s3.onbekend', onderdeel: 'opslag', urgentie: 'warn', titel: `Van ${n(v.bucketsOnbekend)} ${meervoud(n(v.bucketsOnbekend), 'bucket', 'buckets')} konden we niet vaststellen of ${meervoud(n(v.bucketsOnbekend), 'hij', 'ze')} openbaar ${meervoud(n(v.bucketsOnbekend), 'is', 'zijn')}`, actie: 'Niet gecontroleerd is niet hetzelfde als in orde. Zet "Block Public Access" aan op het hele account, dan weten we het zeker.', bewijs: tien(v.bucketsOnbekend) });
  if (n(v.sgOngebruikt))
    b.push({ code: 'aws.sg.ongebruikt', onderdeel: 'beveiligingsgroepen', urgentie: 'ok', titel: `${n(v.sgOngebruikt)} ${meervoud(n(v.sgOngebruikt), 'beveiligingsgroep staat', 'beveiligingsgroepen staan')} wijd open, maar ${meervoud(n(v.sgOngebruikt), 'hangt', 'hangen')} nu nergens aan`, actie: 'Nu geen risico. Ruim ze op, zodat niemand ze later per ongeluk gebruikt.', bewijs: tien(v.sgOngebruikt) });

  return { bevindingen: sorteerCloud(b), dekking, assets, teVeelRechten: teVeel };
}

/** Voorbeelddata voor testmodus en tests. Verzonnen accounts en adressen (documentatiebereiken). */
export function testRuwAws(organisatie = false): AwsRuw {
  const regio = (r: string, extra: Partial<AwsRegioRuw> = {}): AwsRegioRuw => ({
    regio: r,
    servers: [],
    ipAdressen: [],
    beveiligingsgroepen: [],
    loadbalancers: [],
    apis: [],
    databases: [],
    lightsail: [],
    fouten: {},
    ...extra,
  });
  const hoofd: AwsAccountRuw = {
    account: '111111111111',
    naam: 'productie',
    regios: [
      regio('eu-central-1', {
        servers: [
          { id: 'i-0a1', naam: 'web-01', openbaarIp: '203.0.113.10' },
          { id: 'i-0a2', naam: 'intern-01' },
        ],
        ipAdressen: [
          { ip: '203.0.113.10', inGebruik: true },
          { ip: '203.0.113.99', inGebruik: false },
        ],
        beveiligingsgroepen: [
          { id: 'sg-01', naam: 'web', inGebruikOpenbaar: true, regels: [{ van: 443, tot: 443, protocol: 'tcp', bronnen: ['0.0.0.0/0'] }, { van: 3389, tot: 3389, protocol: 'tcp', bronnen: ['0.0.0.0/0'] }] },
          { id: 'sg-02', naam: 'beheer', inGebruikOpenbaar: true, regels: [{ van: 22, tot: 22, protocol: 'tcp', bronnen: ['0.0.0.0/0'] }] },
          { id: 'sg-03', naam: 'oud-test', inGebruikOpenbaar: false, regels: [{ protocol: '-1', bronnen: ['0.0.0.0/0'] }] },
        ],
        loadbalancers: [
          { naam: 'webshop', dnsNaam: 'webshop-123.eu-central-1.elb.amazonaws.com', internet: true, luisteraars: [{ protocol: 'HTTPS', poort: 443 }, { protocol: 'HTTP', poort: 80 }] },
          { naam: 'koppeling-oud', dnsNaam: 'koppeling-456.eu-central-1.elb.amazonaws.com', internet: true, luisteraars: [{ protocol: 'HTTP', poort: 80 }] },
          { naam: 'intern', dnsNaam: 'internal-789.eu-central-1.elb.amazonaws.com', internet: false, luisteraars: [{ protocol: 'HTTP', poort: 80 }] },
        ],
        apis: [
          { naam: 'bestellingen', url: 'https://a1b2c3.execute-api.eu-central-1.amazonaws.com/prod', soort: 'REST', prive: false },
          { naam: 'intern', url: 'https://d4e5f6.execute-api.eu-central-1.amazonaws.com', soort: 'HTTP', prive: true },
        ],
        databases: [{ naam: 'klanten-db', motor: 'postgres', openbaar: true, adres: 'klanten-db.abc.eu-central-1.rds.amazonaws.com' }],
      }),
      regio('eu-west-1', { servers: null, fouten: { servers: 'Deze regio staat uit in jullie account.' } }),
    ],
    buckets: [
      { naam: 'website-afbeeldingen', openbaar: true, blokkeert: false },
      { naam: 'facturen-backup', openbaar: true, blokkeert: false },
      { naam: 'logboeken', openbaar: false, blokkeert: true },
    ],
    accountBlokkeertOpenbaar: false,
    cloudfront: [{ domein: 'd111abc.cloudfront.net', aliassen: ['cdn.voorbeeld.nl'] }],
    dnsZones: [{ naam: 'voorbeeld.nl.', prive: false, records: [{ naam: 'api.voorbeeld.nl.', type: 'CNAME', waarde: 'webshop-123.eu-central-1.elb.amazonaws.com' }, { naam: 'www.voorbeeld.nl.', type: 'A', waarde: '203.0.113.10' }] }],
    apiDomeinen: [{ naam: 'api.voorbeeld.nl' }],
    rootMfa: true,
    sleutels: [{ gebruiker: 'deploy-oud', dagenOud: 412 }],
    logging: true,
    rolBeleid: [],
    fouten: {},
  };
  if (!organisatie) return { accounts: [hoofd], zonderRol: [] };
  const test: AwsAccountRuw = {
    ...hoofd,
    account: '222222222222',
    naam: 'test',
    regios: [regio('eu-central-1', { servers: [{ id: 'i-0b1', naam: 'test-01', openbaarIp: '198.51.100.20' }] })],
    buckets: [],
    cloudfront: [],
    dnsZones: [],
    apiDomeinen: [],
    rootMfa: false,
    sleutels: [],
    logging: false,
  };
  return { accounts: [hoofd, test], zonderRol: ['333333333333'] };
}
