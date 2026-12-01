---
titel: Wat is DMARC en waarom heb je het nodig?
acties: dmarc-instellen, dmarc-aanscherpen
trefwoorden: dmarc, nepmail, phishing, spoofing, mail uit mijn naam, p=none, p=reject, rapporten
samenvatting: DMARC is een regel in het DNS van je domein. Die vertelt mailservers wat ze moeten doen met mail die zegt dat hij van jouw domein komt, maar niet door SPF of DKIM is goedgekeurd.
onderwerp: mail
volgorde: 52
---
DMARC is een regel in het DNS van je domein. Die vertelt mailservers wat ze moeten doen met mail die zegt dat hij van jouw domein komt, maar niet door SPF of DKIM is goedgekeurd.

Zonder DMARC kan iedereen mail sturen die eruitziet alsof hij van jou komt. Criminelen gebruiken dat voor nepfacturen en phishing richting je klanten.

Hoe je het aanpakt:
1. Begin altijd in de meekijkstand (p=none). Er verandert dan nog niets aan de bezorging, maar je krijgt rapporten over wie namens jou mailt.
2. Kijk een paar weken mee. Gaat alle echte mail goed (ook nieuwsbrieven, facturatiesoftware, je webshop)?
3. Zet het daarna stap voor stap strenger: eerst quarantine, dan reject.

Wie doet het: meestal je IT-partner of degene die je DNS beheert. Het is één DNS-regel; het meekijken kost een paar weken.

Let op: zet DMARC niet meteen op reject. Dan kan echte mail van bijvoorbeeld je nieuwsbriefdienst geweigerd worden.
