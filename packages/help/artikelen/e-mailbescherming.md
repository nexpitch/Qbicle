---
titel: E-mail beschermen tegen nepmail
samenvatting: Met drie DNS-instellingen (SPF, DKIM en DMARC) maak je het veel moeilijker om mail te sturen die van jullie lijkt te komen. Qbicle laat zien wat er staat en wat ontbreekt.
onderwerp: mail
trefwoorden: e-mail, mail, spf, dkim, dmarc, nepmail, phishing, spoofing, nagemaakt, lijkt op, maildienst, mx
volgorde: 10
zieook: google-workspace-koppelen, niet-gecontroleerd
---
Iedereen kan een mail sturen met jouw adres als afzender, tenzij je dat dichtzet. Daarvoor zijn drie instellingen.

## De drie instellingen

- **SPF** zegt welke servers namens jouw domein mogen mailen.
- **DKIM** zet een digitale handtekening onder je mail.
- **DMARC** zegt wat een ontvanger moet doen met mail die niet klopt, en stuurt je daar rapporten over.

Bij een ontbrekende instelling staat een actie met de precieze regel die je moet toevoegen.

## Mailt je domein niet?

Ook dan is het verstandig SPF en DMARC te zetten. Zo kan niemand doen alsof een domein zonder mail van jullie mailt.

## Domeinen die op het jouwe lijken

We zoeken naar domeinen die sterk op het jouwe lijken. Geef per domein aan of het **van ons** of **niet van ons** is. Bij "niet van ons" blijven we kijken, en we waarschuwen als zo'n domein ineens kan mailen of een website krijgt.

## Wat we niet zien zonder koppeling

Via de DNS zien we je instellingen, maar niet of de bescherming in je maildienst zelf aan staat. Daarom heet e-mail zonder koppeling **deels gecontroleerd**.
