import { testRuwWorkspace, TEST_NU } from '../google/testmodus.ts';
import { M365_TEST_NU, testRuwM365, type M365TestVariant } from '../microsoft365/testmodus.ts';
import { beoordeelAppsToegang, type AppsBron, type AppsToegangRuw, type AppsToegangUitkomst } from './beoordeel.ts';
import { appsToegangUitWorkspace } from './google.ts';
import { appsUitM365 } from './microsoft.ts';
import { APPS_TEST_CLIENT, testAppsM365 } from './testmodus.ts';

/**
 * Dezelfde voorbeelddata als de nagemaakte Graph en Google, direct als ruwe uitkomst (zonder netwerk),
 * voor de teststand van de klantpagina. Een test bewaakt dat dit gelijk is aan de leesroute.
 */
export function testRuwAppsToegang(bron: AppsBron, variant: M365TestVariant = 'normaal'): AppsToegangRuw {
  if (bron === 'google-workspace') return appsToegangUitWorkspace(testRuwWorkspace());
  const m = testRuwM365(variant);
  const a = testAppsM365(variant === 'alles_goed');
  return {
    bron,
    apps: appsUitM365(a.sps, a.grants, a.rollen, ['00000000-0000-4000-8000-000000000abc', APPS_TEST_CLIENT]),
    accounts: (m.gebruikers ?? []).map((u) => ({
      id: u.id,
      adres: u.userPrincipalName,
      gast: u.userType === 'Guest',
      aan: u.accountEnabled !== false,
      gemaakt: u.createdDateTime ?? null,
      laatsteInlog: u.signInActivity?.lastSignInDateTime ?? null,
      uitnodigingOpenSinds: u.externalUserState === 'PendingAcceptance' ? (u.externalUserStateChangeDateTime ?? u.createdDateTime ?? null) : null,
    })),
    laatsteInlogBekend: m.laatsteInlogBekend,
    fouten: m.fouten['laatste inlog'] ? { 'laatste inlog': m.fouten['laatste inlog'] } : {},
  };
}

export function testAppsToegang(bron: AppsBron, variant: M365TestVariant = 'normaal'): AppsToegangUitkomst {
  return beoordeelAppsToegang(testRuwAppsToegang(bron, variant), bron === 'google-workspace' ? TEST_NU : M365_TEST_NU);
}
