---
titel: Wat is SPF?
acties: spf-instellen, spf-repareren, mail-dichtzetten
trefwoorden: spf, txt, include, mailservers, -all, ~all, te veel lookups
samenvatting: SPF is een regel in het DNS van je domein met de lijst van servers die namens jou mogen mailen, bijvoorbeeld Microsoft 365, Google of je nieuwsbriefdienst.
onderwerp: mail
volgorde: 53
---
SPF is een regel in het DNS van je domein met de lijst van servers die namens jou mogen mailen, bijvoorbeeld Microsoft 365, Google of je nieuwsbriefdienst.

Zonder goede SPF komt je mail vaker in de spam terecht en kunnen anderen makkelijker uit jouw naam mailen.

Belangrijk:
- Er mag maar één SPF-regel per domein zijn. Twee regels betekent dat SPF niet werkt.
- SPF mag maximaal 10 keer naar andere lijsten verwijzen (include). Daarboven werkt hij niet meer.
- Vergeet geen dienst die namens jou mailt. Anders komt die mail niet meer aan.
- Mail je helemaal niet vanaf een domein? Dan kun je dat domein dichtzetten met "v=spf1 -all". Doe dat alleen als je zeker weet dat er geen mail vanaf gaat.

Wie doet het: je IT-partner of DNS-beheerder. Een kleine wijziging, meestal binnen een kwartier gedaan.
