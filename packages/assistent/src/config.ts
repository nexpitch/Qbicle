/**
 * Instellingen van de Qbicle Assistent.
 *
 * Besluit Erik (30-11-2026): MVP bij livegang, met een harde cap van $2 per
 * organisatie per kalendermaand op het gebruik van de assistent. De cap is in
 * dollars omdat Anthropic in dollars rekent; de gebruiksmeting (ai_call) slaat
 * micro-euro's op en rekent terug met dollarNaarEuro uit config/gebruik.json.
 */
export interface AssistentConfig {
  /**
   * 'aan': aan voor alle organisaties (tenzij een beheerder hem uitzet).
   * 'beta': alleen voor organisaties waar Qbicle assistent_stand = 'aan' heeft gezet.
   */
  modus: 'aan' | 'beta';
  /** Model voor vragen en uitleg. */
  model: string;
  /**
   * Helpagent: model voor helpvragen zonder klantgegevens (alleen kennisbank). Goedkoper;
   * gaat de vraag toch over de eigen situatie, dan neemt `model` het over.
   */
  helpModel: string;
  /** Zoveel kennisbankartikelen gaan mee naar het helpmodel. */
  helpArtikelen: number;
  /** Harde cap per organisatie per kalendermaand (Europe/Amsterdam), in dollars. */
  capDollarPerMaand: number;
  /** Vanaf dit percentage van de cap tonen we een melding. */
  waarschuwingProcent: number;
  /** Maximaal aantal modelaanroepen per vraag (vraag, tools, antwoord). */
  maxRondes: number;
  /** Maximaal aantal uitvoertokens per aanroep (inclusief denken). */
  maxTokensUit: number;
  /** Langste vraag in tekens. */
  maxVraagTekens: number;
  /** Zoveel eerdere vragen en antwoorden gaan mee als context. */
  maxGeschiedenis: number;
  /** Zo lang hergebruiken we een "Leg uit" voor dezelfde bevinding (scheelt kosten). */
  uitlegGeldigDagen: number;
  /** Bewaartermijn van gesprekken. */
  bewaarDagen: number;
}

export const DEFAULT_ASSISTENT_CONFIG: AssistentConfig = {
  modus: 'beta',
  model: 'claude-sonnet-5-5',
  helpModel: 'claude-haiku-5-5',
  helpArtikelen: 3,
  capDollarPerMaand: 2,
  waarschuwingProcent: 80,
  maxRondes: 5,
  maxTokensUit: 2000,
  maxVraagTekens: 1000,
  maxGeschiedenis: 6,
  uitlegGeldigDagen: 30,
  bewaarDagen: 90,
};

/** Overschrijfbaar via de omgeving, zodat Erik de cap zonder codewijziging kan aanpassen. */
export function assistentConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AssistentConfig {
  const n = (k: string, d: number) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && v > 0 ? v : d;
  };
  const d = DEFAULT_ASSISTENT_CONFIG;
  return {
    ...d,
    modus: env.QBICLE_ASSISTENT === 'aan' ? 'aan' : 'beta',
    model: env.QBICLE_ASSISTENT_MODEL?.trim() || d.model,
    helpModel: env.QBICLE_HELPAGENT_MODEL?.trim() || d.helpModel,
    capDollarPerMaand: n('QBICLE_ASSISTENT_CAP_DOLLAR', d.capDollarPerMaand),
    bewaarDagen: n('QBICLE_ASSISTENT_BEWAARDAGEN', d.bewaarDagen),
  };
}
