/** @jsxImportSource hono/jsx */
import { loadContact, PRIVACY_VERSIE, VOORWAARDEN_CONCEPT, VOORWAARDEN_VERSIE, type SupplierDetails } from '@qbicle/platform';
import { Layout, type PageUser } from '../layout.tsx';

/**
 * Privacybeleid en algemene voorwaarden. CONCEPT: de jurist moet beide teksten nog nalopen
 * (staat op de jurist-agenda). Qbicle is een handelsnaam van Nexpitch BV.
 */

function Afzender(props: { s: SupplierDetails }) {
  const { s } = props;
  return (
    <p>
      {s.handelsnaam} is een handelsnaam van {s.naam}
      {s.adres ? `, ${s.adres}` : ''}
      {s.postcodePlaats ? `, ${s.postcodePlaats}` : ''}
      {s.kvk ? `, ingeschreven bij de Kamer van Koophandel onder nummer ${s.kvk}` : ''}.
    </p>
  );
}

function Concept(props: { versie: string }) {
  return (
    <>
      {VOORWAARDEN_CONCEPT ? (
        <p class="melding warn" role="note">
          Concept. Deze tekst wordt nog juridisch nagekeken en kan veranderen voordat Qbicle officieel live gaat.
        </p>
      ) : null}
      <p class="small muted">Versie {props.versie}</p>
    </>
  );
}

export function PrivacyPage(props: { supplier: SupplierDetails; user?: PageUser | undefined }) {
  const s = props.supplier;
  return (
    <Layout title="Privacybeleid" user={props.user}>
      <article class="card narrow-wide stack-sm juridisch">
        <span class="eyebrow">Privacybeleid</span>
        <h1>Hoe Qbicle met je gegevens omgaat</h1>
        <Concept versie={PRIVACY_VERSIE} />

        <h2>Wie zijn wij</h2>
        <Afzender s={s} />
        <p>Wij zijn verantwoordelijk voor de persoonsgegevens die we voor je account verwerken. Voor de gegevens over jouw systemen die wij voor jou controleren, zijn wij verwerker en sluiten we een verwerkersovereenkomst met je organisatie.</p>

        <h2>Welke gegevens we gebruiken</h2>
        <ul>
          <li>Je e-mailadres, naam en de naam van je bedrijf, om je account te maken en je te laten inloggen.</li>
          <li>
            Meld je je aan met Microsoft of Google, dan krijgen we alleen je naam, je e-mailadres en een vaste account-code van die dienst. We krijgen geen toegang tot je mail,
            agenda of bestanden.
          </li>
          <li>Factuurgegevens, zoals adres en btw-nummer, als je een abonnement afsluit.</li>
          <li>Gegevens over de systemen van je bedrijf die aan het internet hangen, zoals domeinnamen, DNS-instellingen, certificaten en openbare scanresultaten.</li>
          <li>Een logboek met tijdstip en IP-adres van inloggen en belangrijke wijzigingen, voor de beveiliging van je account.</li>
          <li>Wanneer je akkoord ging met dit privacybeleid en de algemene voorwaarden, en met welke versie.</li>
          <li>
            Vraag je een voorstel op maat aan, dan je naam, bedrijf, e-mailadres, eventueel je telefoonnummer, de grootte van je organisatie en je toelichting. We
            gebruiken die alleen om contact met je op te nemen over dat voorstel.
          </li>
        </ul>

        <h2>Waarom we dat doen</h2>
        <ul>
          <li>Om de dienst te leveren die je afneemt (uitvoering van de overeenkomst).</li>
          <li>Om je aanvraag voor een voorstel op maat te beantwoorden (op jouw verzoek, voordat er een overeenkomst is).</li>
          <li>Om te voldoen aan de wet, bijvoorbeeld de bewaarplicht voor facturen.</li>
          <li>Om Qbicle en je account te beveiligen en misbruik te voorkomen (gerechtvaardigd belang).</li>
        </ul>

        <h2>Wie de gegevens nog meer ziet</h2>
        <p>
          We delen gegevens alleen met partijen die we nodig hebben om Qbicle te laten werken: onze hostingpartij in de EU, onze maildienst (Brevo) en de betaalprovider. Met
          hen hebben we afspraken over beveiliging en geheimhouding. We verkopen geen gegevens en gebruiken ze niet voor advertenties.
        </p>

        <h2>Waar en hoe lang</h2>
        <p>Je gegevens staan in de Europese Unie. We bewaren ze zolang je account bestaat. Facturen bewaren we zeven jaar, omdat de wet dat vraagt. Het logboek bewaren we maximaal twee jaar. Een aanvraag voor een voorstel die niet tot een samenwerking leidt, verwijderen we uiterlijk {loadContact().offerte.bewaarMaanden} maanden na het laatste contact.</p>

        <h2>Cookies</h2>
        <p>Qbicle gebruikt alleen cookies die nodig zijn om in te loggen en veilig te blijven. Geen cookies om je te volgen en geen advertentiecookies.</p>

        <h2>Je rechten</h2>
        <p>
          Je mag je gegevens inzien, laten verbeteren of laten verwijderen, en je mag bezwaar maken of je gegevens meenemen. Stuur daarvoor een bericht via het contactadres op
          onze website. Ben je niet tevreden over hoe wij met je gegevens omgaan, dan kun je een klacht indienen bij de Autoriteit Persoonsgegevens.
        </p>

        <h2>Wijzigingen</h2>
        <p>Als we dit privacybeleid inhoudelijk wijzigen, krijgt het een nieuwe versie en laten we het je weten.</p>
        <p class="small">
          <a href="/voorwaarden">Algemene voorwaarden</a> · <a href="/aanmelden">Terug naar aanmelden</a>
        </p>
      </article>
    </Layout>
  );
}

export function VoorwaardenPage(props: { supplier: SupplierDetails; user?: PageUser | undefined }) {
  const s = props.supplier;
  return (
    <Layout title="Algemene voorwaarden" user={props.user}>
      <article class="card narrow-wide stack-sm juridisch">
        <span class="eyebrow">Algemene voorwaarden</span>
        <h1>Algemene voorwaarden van Qbicle</h1>
        <Concept versie={VOORWAARDEN_VERSIE} />

        <h2>1. Wie wij zijn en wanneer deze voorwaarden gelden</h2>
        <Afzender s={s} />
        <p>Deze voorwaarden gelden voor elk account, elke proefperiode, elk abonnement en elke Qbicle Audit-opdracht. Qbicle is bedoeld voor bedrijven, niet voor consumenten.</p>

        <h2>2. Je account</h2>
        <p>
          Je geeft juiste gegevens op en houdt de toegang tot je account en je e-mail veilig. Wie zich met Microsoft of Google aanmeldt, gebruikt hetzelfde Qbicle-account als met
          het e-mailadres van dat account.
        </p>

        <h2>3. Wat Qbicle doet</h2>
        <p>
          Qbicle brengt de systemen van je bedrijf die aan het internet hangen in kaart en laat zien waar updates of risico's openstaan. We gebruiken daarvoor openbare informatie
          en controles die geen schade doen. We proberen nooit kwetsbaarheden uit. Actief poorten scannen doen we alleen als jij daar per netwerk opdracht voor geeft en
          aantoont dat het van jou is.
        </p>
        <p>Qbicle geeft inzicht en advies. We kunnen niet garanderen dat we elk risico vinden of dat er nooit iets misgaat.</p>

        <h2>4. Wat je met Qbicle mag doen</h2>
        <p>Je voegt alleen domeinen, systemen en netwerken toe die van je bedrijf zijn of waarvoor je toestemming hebt. Je gebruikt Qbicle niet om anderen aan te vallen of te benadelen.</p>

        <h2>5. Proef, prijzen en betalen</h2>
        <p>
          Een abonnement begint met een gratis proefperiode van 14 dagen; je geeft daarbij vooraf een betaalmethode op en opzeggen binnen de proef kost niets. Daarna betaal je per maand of per jaar vooraf, meestal via automatische incasso. Prijzen zijn
          exclusief btw. Een duurder pakket gaat meteen in tegen bijbetaling naar rato; een goedkoper pakket of een andere betaaltermijn gaat in na de betaalde periode.
          Van een jaarabonnement naar een goedkoper pakket of naar maandbetaling kan dus pas na afloop van het jaar. Kies je dat later dan de opzegtermijn voor het einde, dan
          verlengt het jaar eerst nog één keer, net als bij opzeggen.
        </p>

        <h2>6. Looptijd en opzeggen</h2>
        <p>Een abonnement loopt per maand of per jaar en wordt na afloop automatisch verlengd met dezelfde termijn. Je kunt opzeggen met een opzegtermijn van één maand.</p>

        <h2>7. Aansprakelijkheid</h2>
        <p>Onze aansprakelijkheid is beperkt tot het bedrag dat je in de twaalf maanden voor de schade aan ons hebt betaald. Voor indirecte schade, zoals gemiste omzet, zijn we niet aansprakelijk, behalve bij opzet of grove schuld.</p>

        <h2>8. Gegevens en geheimhouding</h2>
        <p>We gaan vertrouwelijk om met alles wat we over je systemen te weten komen. Hoe we met persoonsgegevens omgaan staat in ons <a href="/privacy">privacybeleid</a> en in de verwerkersovereenkomst.</p>

        <h2>9. Wijzigingen en toepasselijk recht</h2>
        <p>Als we deze voorwaarden inhoudelijk wijzigen, krijgen ze een nieuwe versie en laten we het je vooraf weten. Op deze voorwaarden is Nederlands recht van toepassing.</p>
        <p class="small">
          <a href="/privacy">Privacybeleid</a> · <a href="/aanmelden">Terug naar aanmelden</a>
        </p>
      </article>
    </Layout>
  );
}
