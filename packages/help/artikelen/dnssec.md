---
titel: DNSSEC en CAA voor je domein
acties: dnssec-aanzetten, dnssec-repareren, caa-instellen
trefwoorden: dnssec, caa, dns, domeinbeheerder, certificaatuitgever, handtekening
samenvatting: DNSSEC zet een digitale handtekening op de DNS-gegevens van je domein. Zo kan niemand onderweg nepadressen teruggeven voor je website of mail.
onderwerp: bevindingen
volgorde: 55
---
DNSSEC zet een digitale handtekening op de DNS-gegevens van je domein. Zo kan niemand onderweg nepadressen teruggeven voor je website of mail.

CAA is een DNS-regel die zegt welke partijen een certificaat voor je domein mogen uitgeven. Dat maakt het moeilijker om een vals certificaat te krijgen.

Wat je doet:
- DNSSEC: vraag je domeinbeheerder (registrar) om het aan te zetten. Bij de meeste Nederlandse partijen is het één schakelaar.
- DNSSEC kapot (de handtekening klopt niet): dit moet direct gerepareerd worden, anders kan je domein onbereikbaar worden.
- CAA: voeg een regel toe met de uitgever die je nu gebruikt, bijvoorbeeld Let's Encrypt. Controleer eerst welke uitgever dat is.
