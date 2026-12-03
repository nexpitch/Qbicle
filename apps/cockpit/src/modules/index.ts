import type { CockpitModule } from '../module.ts';
import { abonnementen } from './abonnementen.tsx';
import { agents } from './agents.tsx';
import { audit } from './audit.tsx';
import { beveiliging } from './beveiliging.tsx';
import { bronnen } from './bronnen.tsx';
import { facturen } from './facturen.tsx';
import { gebruik } from './gebruik.tsx';
import { gebruikers } from './gebruikers.tsx';
import { gezondheid } from './gezondheid.tsx';
import { helpagent } from './helpagent.tsx';
import { home } from './home.tsx';
import { incasso } from './incasso.tsx';
import { klanten } from './klanten.tsx';
import { medewerkers } from './medewerkers.tsx';
import { offertes } from './offertes.tsx';
import { placeholder } from './placeholder.tsx';
import { status } from './status.tsx';
import { qbicleAudit } from './qbicle-audit.tsx';
import { shodan } from './shodan.tsx';
import { support } from './support.tsx';

/**
 * Alle onderdelen van de cockpit. Een nieuw onderdeel: maak src/modules/<naam>.tsx
 * met een CockpitModule en zet hem hier in de lijst (zie docs/cockpit.md).
 */
export const MODULES: CockpitModule[] = [
  home,

  // Klanten
  klanten,
  offertes,
  gebruikers,
  qbicleAudit,

  // Financiën
  abonnementen,
  incasso,
  facturen,

  // Techniek en support (packages/ops)
  gebruik,
  shodan,
  gezondheid,
  bronnen,
  status,
  support,
  helpagent,
  agents,
  beveiliging,

  // Beheer
  audit,
  medewerkers,
];
