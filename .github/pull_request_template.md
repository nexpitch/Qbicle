## Wat
<!-- Wat verandert er, in gewone taal. Eén alinea is genoeg. -->

## Testen
<!-- Welke commando's draaiden, met uitkomst (bijv. "npx vitest run packages/devices: 12 bestanden groen"). -->

## Kwaliteitscheck
<!-- Verplicht (CI-check "PR-kwaliteitscheck"). Vink alles aan. Geldt iets niet, vink het aan en schrijf "n.v.t." met de reden. -->
- [ ] **Review**: zelf de hele diff nagelezen; architect-agent heeft gereviewd of draait op deze PR
- [ ] **Tests**: nieuwe of aangepaste code heeft tests, en alle tests zijn groen
- [ ] **Validatie**: typecheck, lint en `bash scripts/scripts-check.sh` (bij scripts) zijn groen
- [ ] **Security**: geen geheimen in code, invoer gecontroleerd, scangrenzen gerespecteerd; Beveiliging-checks groen

**Op echte omgeving getest:** <!-- ja / nee / n.v.t. -->
<!-- ja: waar en hoe (bijv. "op Eriks Mac via Remote Control, volledige run, exit 0").
     nee: waarom niet en wat nog getest moet worden, en door wie.
     n.v.t.: alleen voor tekst, documentatie of CI. -->
