/**
 * Vergrendeling in de code: pas op true (met review) als punt 4 in docs/mail-namens-jou.md met echte
 * mail via Brevo is nagelopen, inclusief de aanvalstest, en de echte Headers als testbestand vastliggen.
 * Tot dan telt geen enkel rapport als gecontroleerd, wat de omgevingsvariabelen ook zeggen. Alleen de
 * tests zetten dit object om (niet via een omgevingsvariabele). Bewust niet geëxporteerd uit
 * index.ts; een test bewaakt dat geen code buiten de tests dit omzet.
 */
export const rapportControle = { liveGetest: false };
