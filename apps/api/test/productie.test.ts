import { describe, expect, it } from 'vitest';
import { productionProblems } from '../src/platform-from-env.ts';

describe('veiligheidsgrenzen in productie', () => {
  it('niets te melden buiten productie', () => {
    expect(productionProblems({ NODE_ENV: 'development', QBICLE_SECURE_COOKIES: 'uit', QBICLE_DEMODATA: 'aan' })).toEqual([]);
  });

  it('weigert testinstellingen in productie', () => {
    const p = productionProblems({
      NODE_ENV: 'production',
      QBICLE_SECURE_COOKIES: 'uit',
      QBICLE_DEMODATA: 'aan',
      QBICLE_MAIL_CONSOLE: 'aan',
      QBICLE_APP_ORIGIN: 'http://qbicle.nl',
    });
    expect(p).toHaveLength(4);
  });

  it('mail-links mogen in productie nooit naar localhost wijzen', () => {
    expect(productionProblems({ NODE_ENV: 'production' })).toContain('QBICLE_APP_ORIGIN ontbreekt (links in mails zouden naar localhost wijzen)');
    expect(productionProblems({ NODE_ENV: 'production', QBICLE_APP_ORIGIN: 'https://localhost:3300' })).toContain('QBICLE_APP_ORIGIN wijst naar localhost');
  });

  it('een nette productie-instelling is in orde', () => {
    expect(productionProblems({ NODE_ENV: 'production', QBICLE_APP_ORIGIN: 'https://app.qbicle.nl', QBICLE_COCKPIT_ORIGIN: 'https://cockpit.qbicle.nl' })).toEqual([]);
  });
});
