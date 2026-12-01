---
titel: Beveiligingsinstellingen van je website (headers)
acties: website-headers, cookies-beveiligen, versies-verbergen
trefwoorden: headers, hsts, content-security-policy, csp, x-frame-options, cookies, secure, httponly, versie verbergen
samenvatting: Een website kan de browser van de bezoeker extra instructies meegeven, zogenaamde headers. Die maken bepaalde aanvallen moeilijker, zoals het nabootsen van je site in een frame of het stelen van een inlogcookie.
onderwerp: bevindingen
volgorde: 58
---
Een website kan de browser van de bezoeker extra instructies meegeven, zogenaamde headers. Die maken bepaalde aanvallen moeilijker, zoals het nabootsen van je site in een frame of het stelen van een inlogcookie.

Veelgebruikte instellingen:
- HSTS: de browser gebruikt altijd https.
- Content-Security-Policy: bepaalt welke scripts mogen draaien.
- Cookies met Secure en HttpOnly: inlogcookies gaan alleen over https en zijn niet uit te lezen door scripts.
- Geen softwareversie tonen: aanvallers zien dan niet meteen welke versie je gebruikt.

Wie doet het: je webbouwer. Meestal een kleine wijziging in de instellingen van de server of het CMS. Test daarna of de website nog goed werkt, vooral bij Content-Security-Policy.
