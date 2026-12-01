# Zelf inloggen als klant (lokaal, met testdata)

Voor Erik op de Mac: Docker Desktop en GitHub Desktop, map `~/Claude/qbicle`. Duurt de eerste keer ongeveer 10 minuten, daarna 2.
Getest op 1-12-2026 met een schone database: account maken, inloggen, voorbeelddata vullen en testbetaling werken.

## 1. Bijwerken

1. Open **GitHub Desktop**, kies de repository **qbicle** en de branch **main**.
2. Klik **Fetch origin** en daarna **Pull origin**.

## 2. Starten (database bijwerken gaat vanzelf)

1. Open **Docker Desktop** en wacht tot het walvisje stil staat.
2. Open **Terminal** en typ:

   ```
   cd ~/Claude/qbicle
   bash scripts/klantomgeving.sh
   ```

3. Het script doet vier stappen: database starten, database bijwerken (migraties), app en scanner bouwen, wachten. Aan het eind staat het adres in een kader, meestal **http://localhost:3000** (is poort 3000 bezet, dan 3300). De browser opent vanzelf.
4. Laat het Terminal-venster open. Stoppen doe je met **Ctrl+C**.

## 3. Account maken zonder mail (aanbevolen)

Er is geen vast voorbeeldaccount: Qbicle werkt zonder wachtwoord. Je maakt in een halve minuut zelf een testaccount, en kunt daarmee altijd weer inloggen.

1. Op de pagina **Aanmelden**: vul bij *Naam van je bedrijf* een nepnaam in, bijvoorbeeld `Bakkerij De Testkrent BV`.
2. Kies MKB of Corporate, zet het vinkje bij akkoord.
3. Klik op **Microsoft** (onder "of maak een account met"). Je komt op een **testpagina** (geel kader "Testmodus"): er wordt niets met Microsoft verbonden.
4. Vul een nep-e-mailadres in, bijvoorbeeld `demo@testkrent.example`, en klik **Doorgaan**.
5. Je bent ingelogd en ziet **Welkom bij Qbicle**.

**Later opnieuw inloggen:** ga naar `/inloggen`, klik **Microsoft**, vul hetzelfde nepadres in, **Doorgaan**.

Liever de echte route met e-mail? Vul je eigen adres in en klik **Account aanmaken**. Staat je Brevo-sleutel in `.env`, dan komt de inloglink in je mailbox; anders staat hij in het Terminal-venster (regel met `inloggen/bevestigen`). Kopieer die link naar je browser. Hij werkt 15 minuten en één keer.

## 4. Voorbeelddata vullen

1. Klik op de welkomstpagina **Naar mijn overzicht**.
2. Klik op **Vul met voorbeelddata**. Na een paar seconden zie je een verzonnen bedrijf met domein `voorbeeldbedrijf.example`: urgentiescore, 11 acties, websites, mail, modem, NAS en meer.
3. Opnieuw beginnen? Onderaan het overzicht staat **Voorbeelddata opnieuw vullen** (vervangt alles) en **Voorbeelddata verwijderen**.

## 5. Testbetaling en factuur (optioneel)

1. Klik rechtsboven op je letter (account), dan **Abonnement en betalen**, dan **Nu betalen**.
2. Laat Nederland staan, klik **Akkoord, naar betalen**.
3. Op de testpagina klik **Betaling geslaagd**. Er gaat geen geld af. Onder **Facturen** staat nu een testfactuur met pdf.

## 6. Bètafuncties aanzetten (optioneel)

Zet in het bestand `.env` (in de map qbicle) de regels die je wilt zien, en start daarna opnieuw met `bash scripts/klantomgeving.sh`:

```
QBICLE_PARTNERPORTAAL=aan
QBICLE_DATALEK=aan
QBICLE_AANSLUITING=aan
QBICLE_CONNECTOR=aan
```

Partnerportaal: daarvoor heb je een organisatie van het soort IT-partner nodig (dat zet de cockpit) en tweestapsverificatie met een authenticator-app.

## Gaat er iets mis?

- **"Docker draait niet"**: open Docker Desktop en wacht even.
- **De pagina laadt niet**: kijk welk adres het script in het kader noemt (3000 of 3300).
- **"Deze inloglink is verlopen"**: vraag een nieuwe aan of gebruik de Microsoft-testknop.
- **De Microsoft-knop opent de echte Microsoft**: dan staan er Microsoft-sleutels in `.env`. Gebruik dan de route met e-mail.
