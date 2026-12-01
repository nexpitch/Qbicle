/** Ingekorte echte voorbeelden van de bronnen (opgehaald 29-11-2026). */

export const NCSC_NIEUW_CSV = [
  '"2026/cve-2026-138383.json","2026-11-29T16:24:40.131448+00:00"',
  '"2026/cve-2026-138382.json","2026-11-29T16:24:40.013991+00:00"',
  '"2015/cve-2015-20131.json","2026-11-29T16:24:39.884239+00:00"',
  '"2017/cve-2017-20292.json","2026-11-29T16:24:39.754329+00:00"',
  '"2026/cve-2026-138380.json","2026-11-29T13:39:13.478441+00:00"',
  '"2026/cve-2026-138380.json","2026-11-29T13:39:13.478441+00:00"',
  'kapotte regel',
  '"2026/cve-2026-134864.json","2026-11-22T21:38:46.121475+00:00"',
].join('\r\n');

const metriek = (versie: string, score: number) => ({
  source: 'psirt@voorbeeld.test',
  type: 'Secondary',
  cvssData: { version: versie, baseScore: score },
});

export const NVD_ANTWOORD = {
  resultsPerPage: 5,
  startIndex: 0,
  totalResults: 5,
  format: 'NVD_CVE',
  version: '2.0',
  vulnerabilities: [
    { cve: { id: 'CVE-2026-138383', published: '2026-11-29T16:20:00.000', vulnStatus: 'Received', metrics: { cvssMetricV40: [metriek('4.0', 9.3)], cvssMetricV31: [metriek('3.1', 8.1)] } } },
    { cve: { id: 'CVE-2026-138382', published: '2026-11-29T16:19:00.000', vulnStatus: 'Received', metrics: { cvssMetricV31: [metriek('3.1', 7.8)] } } },
    { cve: { id: 'CVE-2015-20131', published: '2026-11-29T16:18:00.000', vulnStatus: 'Received', metrics: { cvssMetricV31: [metriek('3.1', 3.1)] } } },
    { cve: { id: 'CVE-2026-138380', published: '2026-11-29T13:30:00.000', vulnStatus: 'Received', metrics: {} } },
    { cve: { id: 'CVE-2026-100000', published: '2026-11-29T12:00:00.000', vulnStatus: 'Rejected', metrics: {} } },
  ],
};

export const NCSC_RSS = `<rss version="2.0"><channel><title>NCSC Security Advisories</title>
<item><title>NCSC-2026-0526 [1.01] [M/H] Kwetsbaarheden verholpen in GeoServer</title><pubDate>Sun, 29 Nov 2026 10:01:48 +0000</pubDate></item>
<item><title>NCSC-2026-0527 [1.00] [M/H] Kwetsbaarheden verholpen in Linux kernel</title><pubDate>Sun, 29 Nov 2026 16:04:58 +0000</pubDate></item>
<item><title>NCSC-2026-0524 [1.00] [H/H] Kwetsbaarheid verholpen in Drupal core</title><pubDate>Thu, 26 Nov 2026 13:56:03 +0000</pubDate></item>
</channel></rss>`;

export const KEV = {
  title: 'CISA Catalog of Known Exploited Vulnerabilities',
  vulnerabilities: [
    { cveID: 'CVE-2026-50751', dateAdded: '2026-11-29' },
    { cveID: 'CVE-2025-57819', dateAdded: '2026-11-27' },
    { cveID: 'CVE-2025-7850', dateAdded: '2026-11-27' },
    { cveID: 'CVE-2024-1', dateAdded: '2026-10-01' },
  ],
};
