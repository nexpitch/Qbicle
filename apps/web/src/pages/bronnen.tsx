/** @jsxImportSource hono/jsx */
import { SHODAN_BRON } from '@qbicle/shodan';
import { Layout, type PageUser } from '../layout.tsx';

/**
 * Bronnen: welke openbare bronnen Qbicle gebruikt. In de lopende tekst noemen we bronnen niet
 * steeds bij naam; hier staan ze allemaal, met link. Shodan alleen als die koppeling aanstaat.
 */
const BRONNEN: { naam: string; url: string; waarvoor: string }[] = [
  { naam: 'NVD (NIST)', url: 'https://nvd.nist.gov', waarvoor: 'bekende kwetsbaarheden (CVE) en hun ernst' },
  { naam: 'EUVD (ENISA)', url: 'https://euvd.enisa.europa.eu', waarvoor: 'Europese databank met kwetsbaarheden' },
  { naam: 'CISA KEV', url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', waarvoor: 'kwetsbaarheden die aantoonbaar misbruikt worden' },
  { naam: 'EPSS (FIRST)', url: 'https://www.first.org/epss', waarvoor: 'kans dat een kwetsbaarheid binnenkort misbruikt wordt' },
  { naam: 'NCSC', url: 'https://www.ncsc.nl', waarvoor: 'beveiligingsadviezen en dreigingsnieuws' },
  { naam: 'endoflife.date', url: 'https://endoflife.date', waarvoor: 'tot wanneer software updates krijgt' },
  { naam: 'WordPress.org', url: 'https://wordpress.org', waarvoor: 'actuele versies van WordPress, plug-ins en thema’s' },
  { naam: 'Certificate Transparency (crt.sh)', url: 'https://crt.sh', waarvoor: 'certificaten en subdomeinen van je domeinen' },
  { naam: 'NIS2-richtlijn (EUR-Lex)', url: 'https://eur-lex.europa.eu/eli/dir/2022/2555/oj', waarvoor: 'welke sectoren en welke grootte onder NIS2 vallen, voor de indicatie bij "Geldt NIS2 voor jullie?"' },
  { naam: 'NCSC: Cyberbeveiligingswet', url: 'https://www.ncsc.nl/api/media/sites/default/files/Informatiebrochure%20Cyberbeveiligingswet.pdf', waarvoor: 'de Nederlandse uitwerking van NIS2' },
  {
    naam: 'Open Cookie Database',
    url: 'https://github.com/jkwakman/Open-Cookie-Database',
    waarvoor: 'cookienamen in de cookiecheck die niet in onze eigen trackerlijst staan (licentie Apache 2.0)',
  },
];

export function BronnenPage(props: { user?: PageUser | undefined; shodan: boolean }) {
  const lijst = props.shodan
    ? [...BRONNEN, { naam: SHODAN_BRON.naam, url: SHODAN_BRON.url, waarvoor: 'diensten die van buiten te zien zijn op je vaste adressen ("Van buiten gezien") en, als dat aanstaat, namen onder je domein uit openbare DNS-gegevens' }]
    : BRONNEN;
  return (
    <Layout title="Bronnen" user={props.user}>
      <article class="card narrow-wide stack-sm">
        <span class="eyebrow">Bronnen</span>
        <h1>Waar onze gegevens vandaan komen</h1>
        <p class="lead">Naast onze eigen controles gebruiken we deze openbare bronnen. Op pagina's met hun gegevens staat de bron ook onderaan.</p>
        <ul class="stack-xs">
          {lijst.map((b) => (
            <li>
              <a href={b.url} rel="noopener noreferrer" target="_blank">
                {b.naam}
              </a>
              : {b.waarvoor}
            </li>
          ))}
        </ul>
        {props.shodan ? <p class="small muted">{SHODAN_BRON.uitleg}</p> : null}
      </article>
    </Layout>
  );
}
