# Ontwerpregels Qbicle

Qbicle moet voelen als een Apple-product: eenvoudig aan de oppervlakte, echte techniek eronder. Elk scherm, elke mail en elke pagina van de website toetsen we aan deze acht regels. Ze bouwen op de merkidentiteit v0.1 (kleuren nacht, petrol, aqua, salie; Manrope, Inter, JetBrains Mono).

Vastgesteld door Erik op 29-11-2026, na de analyse van Intruder.

| # | Regel | Wat het betekent | Merk |
| --- | --- | --- | --- |
| 1 | **Eén getal, één zin, één knop** | Het eerste scherm toont de score, wat nu het belangrijkste is en één knop om het te doen. Verder niets. | Score in Manrope 800; de knop is het enige aqua-element. |
| 2 | **Rust door weglaten** | Hoogstens drie blokken boven de vouw. Geen tabellen op het overzicht. Lege ruimte is bewust. | Mist en wit als grond, nacht voor tekst. |
| 3 | **Zeg wat het voor jou betekent** | "Iemand kan jouw webshop overnemen" in plaats van "CVE met score 9,8". Het bewijs staat één tik verder. | Gewone taal in Inter; geen afkortingen in koppen. |
| 4 | **Diepte op aanvraag** | Drie lagen: overzicht, uitleg, technisch. De technische laag is volledig: CVE, CVSS, EPSS, bron, tijdstip van meting. | JetBrains Mono alleen in de technische laag (`<details>` "Technisch"). |
| 5 | **Laat zien dat het werkt** | Een rustige regel "laatst gecontroleerd 12 minuten geleden". Alleen wat echt draait, nooit gespeeld. | Salie voor in orde; statuslabels zoals in het platform. |
| 6 | **Eerlijk over wat we niet zien** | Niet gecontroleerd is geen groen. Grijs, met "Dit hebben we nog niet kunnen bekijken" en de stap om het aan te zetten. | Grijs is een eigen status. |
| 7 | **Slimme standaard, geen instellingen vooraf** | Starten met alleen een domein. Meldingen staan meteen goed. Instellingen bestaan, maar niemand hoeft ze te zoeken. | Onboarding in één scherm, één invoerveld. |
| 8 | **Beweging met betekenis** | De score telt rustig op of af als er iets verandert. Een opgeloste actie schuift weg. Geen effecten zonder reden. | Korte, zachte overgangen; uit bij `prefers-reduced-motion`. |

## Toetsvragen bij elk scherm

- Wat is de ene volgende actie, en is die in twee seconden te vinden?
- Staat er jargon in een kop of knop? Verplaats het naar "Technisch".
- Ziet "niet gecontroleerd" er anders uit dan "in orde"?
- Kan iemand zonder IT-kennis zeggen wat hij nu moet doen, en wie dat kan (zelf, IT-partner, webbouwer, hosting)?
- Is elke bewering waar te maken met wat we echt gemeten hebben?

## Voorbeeld

"Raakt dit nieuws jou?" op de bewakingspagina volgt de regels: één zin als antwoord, alleen de lekken die jullie raken als lijst, de rest ingeklapt, de technische gegevens (CVE, EPSS, datum) achter "Technisch".
