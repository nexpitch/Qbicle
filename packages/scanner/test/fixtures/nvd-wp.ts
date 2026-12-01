/** Verzonnen NVD-record (API 2.0) voor tests: WordPress 6.0 tot 6.8.3 kwetsbaar. */
export const NVD_WP = {
  vulnerabilities: [
    {
      cve: {
        id: 'CVE-2026-40001',
        descriptions: [{ lang: 'en', value: 'Test: WordPress core before 6.8.3.' }],
        metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.1 } }] },
        configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:a:wordpress:wordpress:*:*:*:*:*:*:*:*', versionStartIncluding: '6.0', versionEndExcluding: '6.8.3' }] }] }],
      },
    },
  ],
};
