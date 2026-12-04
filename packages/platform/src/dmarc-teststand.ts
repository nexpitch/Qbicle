/**
 * Alleen voor tests: laat de harde blokkade van "kan veilig" los zodat de kaart getest kan worden.
 * Bewust niet geëxporteerd uit index.ts; productiecode en scripts zetten dit nooit om (een test
 * controleert dat `volgendeStapLos` nergens anders in de broncode wordt gezet).
 */
export const dmarcTestStand = { volgendeStapLos: false };
