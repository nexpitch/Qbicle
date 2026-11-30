import { describe, expect, it } from 'vitest';
import {
  AWS_ALTIJD_GEWEIGERD,
  AWS_LEESRECHTEN,
  AWS_ORGANISATIE_RECHTEN,
  awsAccountSjabloon,
  awsOrganisatieSjabloon,
  awsSnelleLink,
  azureEigenRol,
  azureToestemmingsLink,
  AZURE_EIGEN_ROL_ACTIES,
  beoordeelAws,
  beoordeelAzure,
  beoordeelCloudflare,
  controleerAwsRol,
  controleerKlantArn,
  EXTERNE_ID_PATROON,
  externeIdVoor,
  isLeesActie,
  koppelGeheim,
  KoppelingenTeststand,
  KOPPELINGEN,
  lijktCloudflareToken,
  onderteken,
  parseRolArn,
  qbicleAws,
  testRuwAws,
  testRuwAzure,
  testRuwCloudflare,
  VERBODEN_RECHTEN,
  verifieerCloudflareToken,
  CloudflareFout,
} from '../src/index.ts';

const GEHEIM = 'x'.repeat(40);
const QB = { rolArn: 'arn:aws:iam::999999999999:role/qbicle-koppelingen' };

describe('externe ID per organisatie', () => {
  it('is uniek per organisatie, stabiel en in het juiste formaat', () => {
    const a = externeIdVoor('org-a', GEHEIM);
    expect(a).toMatch(EXTERNE_ID_PATROON);
    expect(externeIdVoor('org-a', GEHEIM)).toBe(a);
    expect(externeIdVoor('org-b', GEHEIM)).not.toBe(a);
    expect(externeIdVoor('org-a', 'y'.repeat(40))).not.toBe(a);
  });
  it('weigert een te kort geheim, en in productie zonder geheim', () => {
    expect(() => externeIdVoor('org', 'kort')).toThrow();
    expect(() => koppelGeheim({ NODE_ENV: 'production' })).toThrow();
    expect(koppelGeheim({})).toHaveLength(koppelGeheim({}).length);
  });
});

describe('AWS-rechten', () => {
  it('zijn allemaal leesacties, en verbieden inhoud expliciet', () => {
    const acties = [...AWS_LEESRECHTEN.flatMap((g) => g.acties), ...AWS_ORGANISATIE_RECHTEN];
    for (const a of acties) expect(isLeesActie(a), a).toBe(true);
    for (const a of acties) for (const v of VERBODEN_RECHTEN) expect(v.test(a), a).toBe(false);
    expect(AWS_ALTIJD_GEWEIGERD).toEqual(expect.arrayContaining(['s3:GetObject', 'secretsmanager:GetSecretValue', 'dynamodb:Scan', 'kms:Decrypt']));
    for (const a of AWS_ALTIJD_GEWEIGERD) expect(acties).not.toContain(a);
  });
  it('API Gateway alleen op de paden van API\'s en domeinen, nooit op API-sleutels', () => {
    const api = AWS_LEESRECHTEN.find((g) => g.acties.includes('apigateway:GET'))!;
    expect(api.resources).toBeDefined();
    expect(api.resources!.join(' ')).not.toMatch(/apikeys|\*\*|::\/\*$/);
  });
  it('geen brede beheerde beleidsregels zoals ReadOnlyAccess', () => {
    const t = JSON.stringify(awsAccountSjabloon(QB, 'qbicle-' + 'a'.repeat(32)));
    expect(t).not.toMatch(/ReadOnlyAccess|SecurityAudit|ManagedPolicyArns/);
  });
});

describe('CloudFormation-sjablonen', () => {
  const id = externeIdVoor('org-a', GEHEIM);
  it('één account: één rol, vertrouwt alleen de rol van Qbicle met de code van deze organisatie', () => {
    const t = awsAccountSjabloon(QB, id) as any;
    expect(Object.keys(t.Resources)).toEqual(['QbicleRol']);
    const st = t.Resources.QbicleRol.Properties.AssumeRolePolicyDocument.Statement[0];
    expect(st.Principal.AWS).toBe(QB.rolArn);
    expect(st.Condition.StringEquals['sts:ExternalId']).toEqual({ Ref: 'ExterneId' });
    expect(t.Parameters.ExterneId.Default).toBe(id);
    expect(t.Outputs.RolArn.Value).toEqual({ 'Fn::GetAtt': ['QbicleRol', 'Arn'] });
    const deny = t.Resources.QbicleRol.Properties.Policies[0].PolicyDocument.Statement.find((s: any) => s.Effect === 'Deny');
    expect(deny.Action).toEqual(AWS_ALTIJD_GEWEIGERD);
  });
  it('bevat niets van een andere partij', () => {
    for (const t of [awsAccountSjabloon(QB, id), awsOrganisatieSjabloon(QB, id), awsAccountSjabloon({ rolArn: null }, null)]) {
      const s = JSON.stringify(t);
      expect(s).not.toMatch(/intruder/i);
      expect(s).not.toContain('123311413059');
      expect(s).not.toContain('28ed34c8');
    }
  });
  it('organisatie: rol in het beheeraccount met de lijst accounts, plus StackSet met automatische uitrol', () => {
    const t = awsOrganisatieSjabloon(QB, id) as any;
    const beleid = t.Resources.QbicleRol.Properties.Policies[0].PolicyDocument.Statement;
    expect(beleid.some((s: any) => s.Action === AWS_ORGANISATIE_RECHTEN)).toBe(true);
    const ss = t.Resources.QbicleInAlleAccounts.Properties;
    expect(ss.PermissionModel).toBe('SERVICE_MANAGED');
    expect(ss.AutoDeployment.Enabled).toBe(true);
    expect(ss.StackInstancesGroup[0].DeploymentTargets.OrganizationalUnitIds).toEqual([{ Ref: 'Organisatiewortel' }]);
    const lid = JSON.parse(ss.TemplateBody);
    expect(lid.Parameters.ExterneId.Default).toBeUndefined(); // de code gaat via de parameter van de StackSet
    expect(ss.Parameters).toContainEqual({ ParameterKey: 'ExterneId', ParameterValue: { Ref: 'ExterneId' } });
    expect(JSON.stringify(lid)).not.toContain('organizations:');
  });
  it('testmodus zonder eigen AWS-account: de rol van Qbicle wordt een parameter, nooit een verzonnen account', () => {
    const t = awsAccountSjabloon({ rolArn: null }, id) as any;
    expect(t.Parameters.QbicleRol).toBeDefined();
    expect(t.Resources.QbicleRol.Properties.AssumeRolePolicyDocument.Statement[0].Principal.AWS).toEqual({ Ref: 'QbicleRol' });
    expect(t.Description).toContain('TESTMODUS');
  });
  it('snelle link alleen met een sjabloon op S3', () => {
    expect(awsSnelleLink(undefined, id)).toBeNull();
    expect(awsSnelleLink('https://evil.example/t.json', id)).toBeNull();
    const l = awsSnelleLink('https://qbicle-sjablonen.s3.eu-central-1.amazonaws.com/aws-account.json', id)!;
    expect(l).toContain('quickcreate');
    expect(l).toContain(`param_ExterneId=${id}`);
  });
});

describe('rol-ARN van de klant', () => {
  it('herkent geldige ARN en geeft hulp bij veelgemaakte fouten', () => {
    expect(parseRolArn('arn:aws:iam::123456789012:role/QbicleAlleenLezen')).toEqual({ partitie: 'aws', account: '123456789012', rol: 'QbicleAlleenLezen' });
    expect(controleerKlantArn('arn:aws:iam::123456789012:role/QbicleAlleenLezen', QB)).toBeNull();
    expect(controleerKlantArn('', QB)).toContain('Plak');
    expect(controleerKlantArn('123456789012', QB)).toContain('accountnummer');
    expect(controleerKlantArn('arn:aws:cloudformation:eu-central-1:123456789012:stack/Qbicle/abc', QB)).toContain('stack');
    expect(controleerKlantArn('arn:aws:iam::999999999999:role/x', QB)).toContain('Qbicle zelf');
    expect(controleerKlantArn('hallo', QB)).toContain('geen rol-ARN');
  });
  it('QBICLE_AWS_ROL_ARN alleen als het een geldige ARN is', () => {
    expect(qbicleAws({ QBICLE_AWS_ROL_ARN: QB.rolArn }).rolArn).toBe(QB.rolArn);
    expect(qbicleAws({ QBICLE_AWS_ROL_ARN: '999999999999' }).rolArn).toBeNull();
    expect(qbicleAws({}).rolArn).toBeNull();
  });
});

describe('AWS-beoordeling', () => {
  it('vindt internetgerichte onderdelen, open poorten en openbare opslag', () => {
    const u = beoordeelAws(testRuwAws());
    const codes = u.bevindingen.map((b) => b.code);
    expect(codes).toEqual(expect.arrayContaining(['aws.s3.openbaar', 'aws.sg.open', 'aws.rds.openbaar', 'aws.sg.ssh', 'aws.elb.http', 'aws.iam.sleutels', 'aws.sg.ongebruikt']));
    expect(u.bevindingen[0]!.urgentie).toBe('crit');
    const waarden = u.assets.map((a) => a.waarde);
    expect(waarden).toEqual(expect.arrayContaining(['203.0.113.10', 'webshop-123.eu-central-1.elb.amazonaws.com', 'https://a1b2c3.execute-api.eu-central-1.amazonaws.com/prod', 'https://api.voorbeeld.nl', 'cdn.voorbeeld.nl', 's3://facturen-backup']));
    expect(waarden).not.toContain('internal-789.eu-central-1.elb.amazonaws.com'); // interne load balancer
    expect(waarden).not.toContain('https://d4e5f6.execute-api.eu-central-1.amazonaws.com'); // privé-API
    expect(u.assets.find((a) => a.waarde === '203.0.113.99')!.scannen).toBe(false); // niet in gebruik
    expect(u.assets.filter((a) => a.soort === 'bucket').every((a) => !a.scannen)).toBe(true);
  });
  it('dekking is eerlijk: een regio die niet te lezen is staat op niet gecontroleerd', () => {
    const u = beoordeelAws(testRuwAws());
    const eu = u.dekking.find((d) => d.onderdeel.includes('eu-west-1 servers'))!;
    expect(eu.status).toBe('niet_gecontroleerd');
  });
  it('organisatie: accounts zonder rol tellen als niet gecontroleerd; root zonder MFA is kritiek', () => {
    const u = beoordeelAws(testRuwAws(true));
    expect(u.dekking.some((d) => d.onderdeel === 'account 333333333333' && d.status === 'niet_gecontroleerd')).toBe(true);
    expect(u.bevindingen.find((b) => b.code === 'aws.root.mfa')!.urgentie).toBe('crit');
  });
  it('te ruim beleid aan de rol geeft let op', () => {
    const r = testRuwAws();
    r.accounts[0]!.rolBeleid = ['ReadOnlyAccess'];
    expect(beoordeelAws(r).teVeelRechten).toEqual(['111111111111: ReadOnlyAccess']);
  });
  it('bucket waarvan we niet weten of hij openbaar is, wordt niet groen', () => {
    const r = testRuwAws();
    r.accounts[0]!.buckets = [{ naam: 'onbekend', openbaar: null, blokkeert: null }];
    expect(beoordeelAws(r).bevindingen.some((b) => b.code === 'aws.s3.onbekend')).toBe(true);
  });
});

describe('echte AWS-controle (nagebootst netwerk)', () => {
  const arn = 'arn:aws:iam::123456789012:role/QbicleAlleenLezen';
  const sleutels = { accessKeyId: 'AKIDVOORBEELD', secretAccessKey: 'geheim-voorbeeld' };
  it('neemt de rol aan met de externe ID en leest het beleid van de rol', async () => {
    const verzoeken: { url: string; body: string; auth: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      verzoeken.push({ url, body: String(init.body), auth: (init.headers as Record<string, string>).authorization! });
      if (url.includes('sts.'))
        return new Response('<AssumeRoleResponse><Credentials><AccessKeyId>ASIATMP</AccessKeyId><SecretAccessKey>tmp</SecretAccessKey><SessionToken>tok</SessionToken></Credentials></AssumeRoleResponse>');
      return new Response('<ListAttachedRolePoliciesResponse><AttachedPolicies><member><PolicyName>ReadOnlyAccess</PolicyName></member></AttachedPolicies></ListAttachedRolePoliciesResponse>');
    }) as unknown as typeof fetch;
    const r = await controleerAwsRol(arn, 'qbicle-' + 'b'.repeat(32), sleutels, f);
    expect(r).toEqual({ account: '123456789012', teVeel: ['ReadOnlyAccess'] });
    expect(verzoeken[0]!.body).toContain('ExternalId=qbicle-');
    expect(verzoeken[0]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDVOORBEELD\/\d{8}\/eu-central-1\/sts\/aws4_request/);
    expect(verzoeken[1]!.auth).toContain('ASIATMP');
  });
  it('geweigerd: melding in gewone taal', async () => {
    const f = (async () => new Response('<ErrorResponse><Error><Code>AccessDenied</Code></Error></ErrorResponse>', { status: 403 })) as unknown as typeof fetch;
    await expect(controleerAwsRol(arn, 'qbicle-' + 'b'.repeat(32), sleutels, f)).rejects.toThrow(/laat Qbicle deze rol niet gebruiken/);
  });
  it('zonder eigen sleutels: niet ingesteld', async () => {
    await expect(controleerAwsRol(arn, 'x', null)).rejects.toThrow(/nog geen eigen AWS-sleutels/);
  });
  it('SigV4 is deterministisch en tekent host, datum en body', () => {
    const h = onderteken({ sleutels, regio: 'eu-central-1', dienst: 'sts', host: 'sts.eu-central-1.amazonaws.com', body: 'Action=GetCallerIdentity', nu: new Date('2026-11-30T12:00:00Z') });
    expect(h['x-amz-date']).toBe('20261130T120000Z');
    expect(h.authorization).toContain('SignedHeaders=content-type;host;x-amz-date');
    const h2 = onderteken({ sleutels, regio: 'eu-central-1', dienst: 'sts', host: 'sts.eu-central-1.amazonaws.com', body: 'Action=GetCallerIdentity', nu: new Date('2026-11-30T12:00:00Z') });
    expect(h2.authorization).toBe(h.authorization);
  });
});

describe('Azure', () => {
  it('eigen rol heeft alleen leesacties, geen data-acties', () => {
    for (const a of AZURE_EIGEN_ROL_ACTIES) expect(a.endsWith('/read'), a).toBe(true);
    const r = azureEigenRol('11111111-1111-1111-1111-111111111111') as any;
    expect(r.properties.permissions[0].dataActions).toEqual([]);
    expect(r.properties.assignableScopes).toEqual(['/subscriptions/11111111-1111-1111-1111-111111111111']);
  });
  it('toestemmingslink alleen met een geldig client-id', () => {
    expect(azureToestemmingsLink(undefined, 'https://app/terug', 's')).toBeNull();
    expect(azureToestemmingsLink('11111111-1111-1111-1111-111111111111', 'https://app/terug', 's')).toContain('/adminconsent?client_id=');
  });
  it('beoordeling vindt open poorten, openbare opslag, open database en assets', () => {
    const u = beoordeelAzure(testRuwAzure());
    expect(u.bevindingen.map((b) => b.code)).toEqual(expect.arrayContaining(['az.nsg.open', 'az.opslag.openbaar', 'az.db.open', 'az.web.http']));
    expect(u.assets.map((a) => a.waarde)).toEqual(expect.arrayContaining(['198.51.100.30', 'klant.voorbeeld.nl', 'https://voorbeeld-apim.azure-api.net']));
    expect(u.assets.find((a) => a.waarde === '198.51.100.31')!.scannen).toBe(false);
  });
  it('geen abonnement zichtbaar: niet gecontroleerd, nooit in orde', () => {
    const u = beoordeelAzure({ abonnementen: [] });
    expect(u.dekking[0]!.status).toBe('niet_gecontroleerd');
  });
});

describe('Cloudflare', () => {
  it('herkent de vorm van een token, niet de Global API Key', () => {
    expect(lijktCloudflareToken('a'.repeat(40))).toBe(true);
    expect(lijktCloudflareToken('a'.repeat(37))).toBe(false);
  });
  it('beoordeling: SSL flexibel, geen HTTPS, oude TLS, en adressen die rechtstreeks naar een server gaan', () => {
    const u = beoordeelCloudflare(testRuwCloudflare());
    expect(u.bevindingen.map((b) => b.code)).toEqual(expect.arrayContaining(['cf.ssl.flexibel', 'cf.https', 'cf.tls.oud', 'cf.dns.direct']));
    const ip = u.assets.filter((a) => a.soort === 'ip').map((a) => a.waarde);
    expect(ip).toEqual(['198.51.100.7', '198.51.100.8']); // niet 10.0.0.5 (privé) en niet de adressen achter Cloudflare
  });
  it('token komt nooit in een foutmelding', async () => {
    const token = 'z'.repeat(40);
    const f = (async () => new Response('{"success":false}', { status: 401 })) as unknown as typeof fetch;
    const fout = await verifieerCloudflareToken(token, f).catch((e) => e);
    expect(fout).toBeInstanceOf(CloudflareFout);
    expect(String(fout.message)).not.toContain(token);
  });
});

describe('catalogus en teststand voor de clouds', () => {
  it('AWS, Azure en Cloudflare staan erin, met bèta-tekst en zonder verboden rechten', () => {
    for (const id of ['aws', 'azure', 'cloudflare'] as const) {
      const k = KOPPELINGEN.find((x) => x.id === id)!;
      expect(k.beschikbaarheid).toBe('testmodus');
      expect(k.beta?.versie).toMatch(new RegExp(`^${id}-beta-`));
      expect(k.stappen).toHaveLength(5);
      expect(k.verdieping?.schermen).toHaveLength(5);
      for (const r of k.rechten) for (const v of VERBODEN_RECHTEN) expect(v.test(r.naam), r.naam).toBe(false);
    }
  });
  it('na toestemming staan assets en dekking op de stand; intrekken wist ze', () => {
    const t = new KoppelingenTeststand();
    t.starten('o', 'aws', 'business', 'erik@test');
    t.cloudGegevens('o', 'aws', { rolArn: 'arn:aws:iam::123456789012:role/QbicleAlleenLezen', soort: 'organisatie' }, 'erik@test');
    const s = t.testToestemming('o', 'aws', 'gelukt');
    expect(s.assets!.length).toBeGreaterThan(5);
    expect(s.dekking!.some((d) => d.status === 'niet_gecontroleerd')).toBe(true);
    expect(s.logboek.some((l) => l.tekst.includes('rol arn:aws:iam::123456789012'))).toBe(true);
    const weg = t.intrekken('o', 'aws', 'erik@test');
    expect(weg.assets).toBeUndefined();
    expect(weg.cloud).toBeUndefined();
  });
  it('Cloudflare: alleen de laatste 4 tekens van het token in het logboek', () => {
    const t = new KoppelingenTeststand();
    t.starten('o', 'cloudflare', 'mkb', 'a@b');
    const s = t.cloudGegevens('o', 'cloudflare', { tokenEinde: 'WXYZ' }, 'a@b');
    expect(JSON.stringify(s)).toContain('…WXYZ');
  });
  it('echte controle zonder uitlezing: actief, maar eerlijk niet gecontroleerd', () => {
    const t = new KoppelingenTeststand();
    t.starten('o', 'aws', 'business', 'a@b');
    const s = t.echtGecontroleerd('o', 'aws', { teVeel: [], notitie: 'ok' });
    expect(s.status).toBe('actief');
    expect(s.dekking).toEqual([{ onderdeel: 'alles', status: 'niet_gecontroleerd', reden: expect.any(String) }]);
    const t2 = new KoppelingenTeststand();
    t2.starten('o', 'aws', 'business', 'a@b');
    expect(t2.echtGecontroleerd('o', 'aws', { teVeel: ['ReadOnlyAccess'], notitie: 'ok' }).status).toBe('let_op');
  });
});
