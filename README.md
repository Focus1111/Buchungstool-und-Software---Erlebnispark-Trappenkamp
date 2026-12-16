# ErlebnisWald Trappenkamp – Buchungs- und Verwaltungstool

Ein lokal lauffähiger Prototyp für Termin-Anfragen und interne Abläufe des ErlebnisWalds Trappenkamp. Besucher können unverbindliche Anfragen stellen; das Team prüft und bearbeitet sie im geschützten Verwaltungsbereich. Zusätzlich umfasst die Anwendung Angebots- und Preisverwaltung, Bestände, Maschinen, Werkzeug und Fahrzeuge.

> **Wichtig:** Das Projekt ist derzeit ein lokaler Testbetrieb, kein öffentliches Produktivsystem. Es versendet keine E-Mails, bestätigt keine Termine automatisch und ist nicht mit einem externen Kalender oder Zahlungssystem verbunden. Es enthält derzeit keine KI-gestützten Entscheidungen oder Buchungsfunktionen.

## Projektidee und Ziel

### Zum ErlebnisWald Trappenkamp

Der ErlebnisWald Trappenkamp in Schleswig-Holstein verbindet Naturerlebnis, Bewegung und Lernen. Auf einem mehr als 100 Hektar großen Gelände können Besucher verschiedene Erlebnisbereiche entdecken:

- **[Wald und Tiere](https://www.erlebniswald-trappenkamp.de/erlebniswelten/wald-und-tiere):** begehbare Wildgehege und Beobachtungsmöglichkeiten für die Tiere des Waldes.
- **[Forscherfreude](https://www.erlebniswald-trappenkamp.de/erlebniswelten/forscherfreude):** Natur- und Bodenerlebnisse, die zum Entdecken und Lernen einladen.
- **[Abenteuerlust](https://www.erlebniswald-trappenkamp.de/erlebniswelten/abenteuerlust):** Spiel- und Abenteuerangebote, darunter ein Naturspielgelände.
- **[Waldgenuss und Grillplätze](https://www.erlebniswald-trappenkamp.de/erlebniswelten/waldgenuss):** Grillmöglichkeiten und Platz für gemeinsame Zeit in der Natur.

Die Beschreibung fasst Informationen der [offiziellen Website](https://www.erlebniswald-trappenkamp.de/) zusammen. Öffnungszeiten, Preise und aktuelle Angebote können sich ändern; maßgeblich sind die Angaben des ErlebnisWalds.

### Was das Projekt erreichen soll

Das Buchungs- und Verwaltungstool soll telefonische Termin-Anfragen ergänzen, nicht ersetzen. Gäste können eine strukturierte, unverbindliche Anfrage mit Wunschtermin, Gruppengröße und Angebot senden. Das Team soll Anfragen und interne Abläufe übersichtlicher bearbeiten können.

Der angestrebte Nutzen:

- wichtige Angaben werden bereits bei der Anfrage gesammelt, damit weniger Informationen nachträglich zusammengesucht werden müssen;
- das Team erhält eine gemeinsame Übersicht, um Anfragen manuell zu prüfen und den Bearbeitungsstatus zu pflegen;
- die Grillplatz-Verfügbarkeit wird anhand der Buchungen und Sperren angezeigt, die im Tool eingetragen sind;
- Verwaltungsbereiche für Angebote, Bestände und Wartungsaufgaben unterstützen weitere interne Abläufe.

Ob diese Ziele im Alltag tatsächlich Zeit sparen oder Rückfragen verringern, muss ein späterer Praxistest zeigen.

### Aktueller Status und Abgrenzung

Das Projekt läuft derzeit lokal als Prototyp und ist kein offizielles, öffentliches Buchungsangebot des ErlebnisWalds. Es ist nicht mit dessen Website, Ticketshop oder externem Kalender verbunden. Eine Anfrage ist unverbindlich und wird erst durch das Team geprüft; Telefonbuchungen oder andere externe Belegungen erscheinen nur dann in der Verfügbarkeitsanzeige, wenn sie im Tool gepflegt werden. Das Tool ersetzt weder die offiziellen Informationen noch die bestehenden Kontaktwege des Parks.

## Inhalt

- [Projektidee und Ziel](#projektidee-und-ziel)
- [So ist das Tool aufgebaut](#so-ist-das-tool-aufgebaut)
- [Tägliche Nutzung](#tägliche-nutzung)
- [Vorschau](#vorschau)
- [Unterstützung der Softwareentwicklung](#unterstützung-der-softwareentwicklung)
- [Unterstützung für ErlebnisWald und Trappi](#unterstützung-für-erlebniswald-und-trappi)
- [Funktionen](#funktionen)
- [Voraussetzungen](#voraussetzungen)
- [Installation und Start](#installation-und-start)
- [Lokales Testpaket](#lokales-testpaket)
- [Konfiguration](#konfiguration)
- [Ersteinrichtung](#ersteinrichtung)
- [Team-Bereich und Rollen](#team-bereich-und-rollen)
- [Projektdateien](#projektdateien)
- [Entwicklung und Wartung](#entwicklung-und-wartung)
- [Daten, Sicherung und Zurücksetzen](#daten-sicherung-und-zurücksetzen)
- [Tests](#tests)
- [Fehlerbehebung](#fehlerbehebung)
- [Grenzen und Hinweise für einen Produktivbetrieb](#grenzen-und-hinweise-für-einen-produktivbetrieb)

## So ist das Tool aufgebaut

Das Projekt ist bewusst klein gehalten und besteht aus einer Node.js-Anwendung, mehreren HTML-Seiten und einer lokalen SQLite-Datenbank:

| Bereich | Beschreibung |
| --- | --- |
| Öffentliche Seite | Aufnahme unverbindlicher Termin- und Verpflegungsanfragen sowie die Anzeige freigegebener Grillplätze und Angebote |
| Familienportal | Separates Familienkonto mit verknüpften Buchungen und interner Rückmeldung nach bestätigten Besuchen |
| Team-Bereich | Anmeldung, Anfragenbearbeitung, Aufgaben, Meldungen, Lager, Fahrzeuge und administrative Einstellungen |
| HTTP-API | Serverseitige Validierung, Berechtigungsprüfung, Datenänderungen, Exporte und Sicherungen |
| SQLite-Datenbank | Dauerhafte Ablage der Anwendungsdaten auf dem Rechner, auf dem der Server läuft |
| Lokale Sicherungen | Automatische tägliche Datenbankkopien und manuell erzeugte Sicherungen |

Die Anwendung benötigt kein separates Datenbankprogramm und nutzt die Node.js-SQLite-Unterstützung sowie die Abhängigkeit `qrcode` für lokale QR-Codes. JavaScript-Dateien werden direkt ausgeführt; es gibt kein Build-System und keinen separaten Frontend-Server.

## Tägliche Nutzung

### Für Besucher

1. Angebot auswählen und Wunschtermin, Personenzahl sowie Kontaktdaten eingeben.
2. Bei einem Grillplatz die Auswahl des vorgeschlagenen Platzes prüfen.
3. Verpflegung und praktische Hinweise optional ergänzen.
4. Anfrage abschicken und auf die manuelle Rückmeldung des Teams warten.

Die Seite erstellt keine verbindliche Reservierung und versendet keine automatische Bestätigung.

### Für Teammitglieder

1. Unter `/team` anmelden.
2. Neue oder offene Anfragen in der Buchungsübersicht prüfen.
3. Verfügbarkeit mit Telefon- und Vor-Ort-Reservierungen abgleichen.
4. Telefonische Belegungen gegebenenfalls als Sperre oder eine tatsächliche Anfrage erfassen.
5. Status auf „bestätigt“ oder „abgelehnt“ setzen und relevante interne Notizen ergänzen.
6. Offene Aufgaben, Meldungen und die freigeschalteten Lager-, Fahrzeug- oder Einkaufsbereiche regelmäßig bearbeiten.
7. Nach bestätigten Grillplatzbesuchen den internen Rückgabebericht für Sauberkeit und Müll erfassen; eingegangene Familienbewertungen bleiben nur im Team-Bereich sichtbar.

### Für Familien im lokalen Prototyp

Das separate `/gast`-Portal zeigt nur Buchungen, die mit dem angemeldeten Familienkonto verknüpft wurden. Nach bestätigten und vergangenen Besuchen können Platz, Verpflegung (falls gebucht), Support/Team und Gesamteindruck bewertet werden. Kommentare und Bewertungen sind ausschließlich intern sichtbar. Konten werden im Prototyp vom Team angelegt; es gibt keine offene Selbstregistrierung oder separaten Kinderkonten.

Angemeldete Familien können außerdem vom Team veröffentlichte Veranstaltungen, Neuigkeiten und Sortimentsänderungen lesen sowie eigene Ideen, Eventwünsche oder allgemeines Feedback an das Team senden. Diese Nachrichten sind privat und werden nicht öffentlich angezeigt. Admins veröffentlichen und archivieren Mitteilungen und aktualisieren intern den Bearbeitungsstatus eingegangener Nachrichten. Familien sehen den Status ihrer eigenen Nachrichten.

Das Familienportal zeigt die in der Angebotsverwaltung freigegebenen Speisen, Getränke und weiteren Artikel mit Verkaufsformaten und Preisen. Angemeldete Familien können dort einen neuen Termin mit Verpflegung unverbindlich anfragen; die Anfrage wird automatisch mit dem Familienkonto verknüpft. Für eigene offene oder bestätigte Termine ab heute können sie auch zusätzliche Artikel mit Format, Menge und optionalem Hinweis anfragen. Das Team sieht diese Zusatzanfragen bei der jeweiligen Buchung, prüft Preis und Verfügbarkeit und kann sie bestätigen oder ablehnen. Erst nach Bestätigung werden die Artikel zur Buchung hinzugefügt; der Termin selbst wird dadurch nicht bestätigt. Die Familie sieht den Bearbeitungsstatus im Konto. Die Anfrage speichert den Artikel- und Preisstand einschließlich Pfand und Rabatten zum Anfragezeitpunkt. Es werden keine E-Mails versendet oder Zahlungen abgewickelt.

Ein Erwachsener kann im angemeldeten Familienkonto den Kinderbereich mit einem bebilderten Waldrätsel, Memory, Malfläche, Waldwissen, einer Entdeckungsliste und einem kleinen Waldkino starten. Das Waldrätsel umfasst zwei Wissens- und 100 zusätzliche Bilder- und Zählrätselteile mit jeweils zwölf Aufgaben. Direkt beim Rätsel kann zwischen Leicht, Mittel und Knifflig gewählt werden; beim Start ist Leicht ausgewählt. Ein Wechsel während eines begonnenen Teils muss bestätigt werden und setzt diesen Teil zurück. Die Auswahl gilt für den laufenden Kinderbereich und wird beim Neuladen zurückgesetzt. Beim Lesen können Erwachsene helfen. Für richtige Antworten beim ersten Versuch gibt es Sterne. Sobald ein Teil abgeschlossen ist, werden dessen Aufgaben, erste Antworten, Lösungen, Sternzahl und Abschlusszeit automatisch in der lokalen Datenbank dem Familienkonto zugeordnet; Namen von Kindern und die gewählte Schwierigkeitsstufe werden nicht erfasst. Nach dem Entsperren sehen Eltern die eigenen Ergebnisse und können einzelne oder alle löschen. Die API gibt sie weder anderen Familienkonten noch der Kindersitzung oder Mitarbeiterkonten aus. Personen mit Zugriff auf Datenbankdatei oder Sicherungen können die Daten technisch einsehen; beim Löschen im Portal bleiben vorhandene Sicherungen unverändert. Eine alte Browser-Rangliste wird nicht mehr verwendet und kann im jeweiligen Browserprofil über den angezeigten Hinweis gelöscht werden.

Beim Tierspuren-Spiel werden 16 Tiere anhand echter Fotos von Fußabdrücken und anderen Spuren erraten; pro Spur stehen vier Tiere zur Auswahl. Eine vereinfachte, nicht maßstabsgetreue Zeichnung lässt sich als Tipp aufklappen. Nach der richtigen Antwort erscheinen zwei Tierfotos und das Spurenfoto nebeneinander. Kann ein Foto nicht geladen werden, erscheint eine Fehlermeldung; bei Spurenfotos wird stattdessen die Zeichnung angezeigt. Sehr ähnliche Spuren werden nicht gleichzeitig als Antwortmöglichkeiten angeboten. Echte Spuren können anders aussehen oder mehreren Tieren zugeordnet werden und die Auswahl umfasst nicht alle Waldtiere. Kurze Animationen begleiten neue Spuren und Antworten; bei der Systemeinstellung für reduzierte Bewegung werden sie nicht abgespielt. Der Spielstand und das Ergebnis werden nicht gespeichert und sind auch im Familienkonto nicht sichtbar. Die Waldgeschichte und eine im Browser erzeugte kurze Melodie beginnen nur auf Knopfdruck. Laufende Spielstände und gemalte Bilder werden nicht gespeichert und gehen beim Neuladen verloren. Bei einem Speicherfehler zeigt das Rätsel eine Meldung und ermöglicht einen erneuten Versuch. Die Entdeckungstour ist für die Begleitung durch Erwachsene gedacht. Im Kinderbereich sperrt der Server für diese Familiensitzung die privaten Familienfunktionen und das Absenden von Buchungsanfragen; nur das Speichern abgeschlossener Rätsel ist erlaubt. Für die Rückkehr ist das Familienkonto-Passwort erforderlich. Andere bereits offene Portal-Tabs sollten vorher geschlossen und Mitarbeiterkonten abgemeldet werden. Dies ist keine Geräte- oder Browsersperre: Öffentliche Seiten und anonyme Buchungsanfragen bleiben außerhalb der Familiensitzung erreichbar. Die Sitzung endet wie üblich bei Ablauf oder Serverneustart.

Die Tier- und Spurenfotos im Tierspuren-Spiel liegen lokal im Ordner `assets/track-photos`. Urheber, Quellen und Lizenzen stehen in den aufklappbaren Bildnachweisen im Familienkonto; dort ist auch die Verkleinerung beziehungsweise der angezeigte Bildausschnitt angegeben. Im Kinderbereich können dieselben Nachweise freiwillig über „Hilfe“ geöffnet werden; sie enthalten Tiernamen und können Lösungen verraten. Bei einer neuen Runde schließt sich die Hilfe wieder. Beim Spielen werden keine Bilder von externen Servern geladen.

Weitere Aktivitäten sind ein Tierstimmen-Rätsel mit vier echten, lokal gespeicherten Vogelaufnahmen, ein Jahreszeiten- und ein Tierwohnungen-Spiel, ein Wald-Wimmelbild sowie ein kleiner Wald zum selbst Gestalten. Die Tonquellen und Lizenzen stehen im Familienkonto; die freiwillige Lösungshilfe ermöglicht das Weiterspielen ohne Ton oder bei einem Ladefehler. Die Aufnahmen starten nur auf Wunsch und werden beim Verlassen der Aktivität angehalten. Die Spielstände und der gestaltete Wald werden nicht gespeichert und gehen beim Neuladen verloren.

Die Aktivitäten im Kinderbereich sind zur Orientierung in „Spielen & Rätseln“, „Tiere & Natur“ und „Kreativ & Erleben“ gruppiert. Die Kategorien verwenden vorhandene, im Familienkonto nachgewiesene Tierfotos als Ausschnitt.

Admins können eine Veranstaltung im Bereich „Familienportal“ zusätzlich ausdrücklich für die öffentliche Buchungsseite freigeben, optional mit HTTPS-Bildadresse. Nur aktive, öffentlich freigegebene Veranstaltungen ab dem aktuellen Tag erscheinen dort. Bestehende und neue Familienmitteilungen bleiben ohne diese Freigabe privat. Externe Bilder werden beim Anzeigen direkt vom angegebenen Anbieter geladen; die nötigen Bildrechte sind vorab zu klären. Die Veranstaltungen werden nicht mit der offiziellen Website synchronisiert und bieten keine Teilnahmebuchung.

### Für Administratoren

Zusätzlich zu den Teamaufgaben:

- persönliche Konten und Bereichsrechte verwalten;
- Angebote, Verkaufsformate und Unterkategorien pflegen;
- Hütten und Grillplätze mit aktuellen Kapazitäten, Preisen und Sperrtagen aktualisieren;
- eingereichte Lageränderungen, Defekte und Lieferbedarfe prüfen;
- Fahrzeuge, Kategorien, Wartungsdaten und Dokumente verwalten;
- Sicherungen prüfen und Exporte für den erforderlichen Auswertungs- oder Archivierungszweck verwenden;
- das Änderungsprotokoll auf Auffälligkeiten kontrollieren.

## Vorschau

![Schematische Vorschau der Grillplatzauswahl im Buchungstool](docs/booking-readme-preview.svg)

*Schematische Beispielansicht; Datum, Kapazitäten und Verfügbarkeiten in der Grafik sind illustrative Beispieldaten und keine Live-Auskunft.*

## Unterstützung der Softwareentwicklung

> ### 💚 Unterstütze die Weiterentwicklung
> Das Buchungstool wurde von [Nickysgames (GitHub: Focus1111)](https://github.com/Focus1111) entwickelt. Der Unterstützungsknopf auf Buchungsseite und Familienportal führt zur externen StreamElements-Tipping-Seite. Andere nachfolgende Unterstützungswege können noch auf ihre Freischaltung warten; ihre Verfügbarkeit ist nicht garantiert.
>
> [![Freiwillig per PayPal unterstützen](https://img.shields.io/badge/PayPal-freiwillig%20unterst%C3%BCtzen-0070BA?logo=paypal&logoColor=white)](https://paypal.me/Nickysgame)
> [![Freiwillig per StreamElements Trinkgeld geben](https://img.shields.io/badge/StreamElements-Trinkgeld%20geben-6441A5)](https://streamelements.com/nickysgames9999/tip)
> [![Ko-fi-Ziel unterstützen](https://img.shields.io/badge/Ko--fi-Ziel%20unterst%C3%BCtzen-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/nickysgames/goal?g=0)
>
> PayPal.Me führt zum Profil `@Nickysgame`; StreamElements öffnet die Tipping-Seite von `nickysgames9999`, und Ko-fi führt zum dort eingerichteten Unterstützungsziel. Alle drei Wege unterstützen den Programmierer dieses Tools, nicht den ErlebnisWald Trappenkamp.

### Wofür die Unterstützung gedacht ist

Freiwillige Beiträge helfen dabei, Zeit und laufende Kosten für Pflege und Weiterentwicklung des Projekts aufzubringen, zum Beispiel für:

- Fehlerbehebungen und technische Wartung;
- Verbesserungen an Buchungsabläufen und Team-Verwaltung;
- Dokumentation, Tests und Kompatibilität mit aktuellen Laufzeitumgebungen;
- gegebenenfalls Hosting oder andere unmittelbar projektbezogene Aufwände.

Die Unterstützung ist freiwillig und unabhängig von Buchungsanfragen oder dem Zugang zum Testpaket. PayPal.Me, die StreamElements-Tipping-Seite und das Ko-fi-Ziel sind externe Wege für freiwillige Beiträge; eine wiederkehrende Mitgliedschaft oder ein bestimmter Sponsoring-Rhythmus wird damit nicht zugesagt. Über diese Links werden keine Zahlungen für den Park entgegengenommen. Bitte prüfe vor einer Zahlung Empfänger, Betrag und Bedingungen, die der jeweilige Dienst anzeigt.

Das Buchungstool wickelt Zahlungen nicht selbst ab: Es speichert keine Zahlungsdaten und erstellt keine Zahlungsbestätigungen. Ein Beitrag ist keine Zahlung für eine Buchung und verspricht keine bestimmten Funktionen, Bearbeitungszeiten oder sonstigen Gegenleistungen. Für Fragen zu einer Zahlung gelten die Angaben und Kontaktmöglichkeiten des jeweiligen Zahlungsdienstes.

## Unterstützung für ErlebnisWald und Trappi

> ### 🌲 Spenden für den ErlebnisWald
> In dieser README ist derzeit kein vom ErlebnisWald bestätigter Spenden- oder Zahlungslink hinterlegt. Die PayPal-, StreamElements- und Ko-fi-Links im Abschnitt darüber unterstützen ausschließlich den Programmierer dieses Tools und sind **keine** Parkspende.
>
> Der GitHub-Button **„Sponsor“** unterstützt ebenfalls ausschließlich den Programmierer dieses Tools. Ein eigener Spendenbutton für den Park wird erst ergänzt, wenn der ErlebnisWald einen offiziellen Zahlungsweg freigegeben hat und die Berechtigung zur Veröffentlichung vorliegt.

### Mögliche Wege, den Park zu unterstützen

Die folgenden Möglichkeiten sind Anregungen und keine Aussage, dass der ErlebnisWald sie derzeit annimmt. Bitte kläre Bedarf, Annahmebedingungen und Übergabe direkt über einen offiziellen Kontakt des Parks, bevor du etwas spendest oder organisierst.

| Möglichkeit | Was vorher zu klären ist |
| --- | --- |
| **Geldspende** | Einen offiziellen Empfänger und Zahlungsweg direkt vom Park bestätigen lassen. Erst danach kann ein freigegebener Link hier ergänzt werden. |
| **Sachspende** | Nachfragen, welche Gegenstände tatsächlich gebraucht und angenommen werden, in welchem Zustand sie sein müssen und wie die Übergabe erfolgen soll. Keine Pakete unangekündigt an nicht bestätigte Adressen schicken. |
| **Unternehmens-Sponsoring** | Umfang, Zweck, mögliche Gegenleistungen, Namens- oder Logo-Nutzung und schriftliche Freigabe mit dem Park vereinbaren. Dieses Projekt bietet selbst kein Sponsoring an. |
| **Ehrenamtliche Hilfe** | Verfügbarkeit, Aufgaben und Voraussetzungen mit dem Park abstimmen. Das Buchungstool vermittelt oder verwaltet keine ehrenamtlichen Einsätze. |
| **Spendenaktion oder Veranstaltung** | Vorher die Zustimmung des Parks einholen und eindeutig kenntlich machen, wer die Aktion organisiert, wer Spenden erhält und wofür sie verwendet werden. |

### Transparenz und Grenzen des Buchungstools

- Das Tool nimmt selbst **keine Spenden** an und enthält keinen Warenkorb oder eingebundenen Zahlungsanbieter. Der Unterstützungsknopf für die Entwicklung führt extern zu StreamElements.
- Spendenwege für den Park werden nicht aus allgemeinen Internetfunden oder privaten Zahlungslinks abgeleitet. Ein Link kommt erst hinein, wenn der Park ihn bestätigt und seine Veröffentlichung erlaubt hat.
- Aus einer Spende folgt weder eine Buchungsbestätigung noch ein Vorteil im Buchungs- oder Familienportal.
- Dieses Projekt kann keine Spendenbescheinigung für den Park ausstellen und macht keine Aussage zur steuerlichen Behandlung. Bei Fragen dazu bitte direkt den tatsächlichen Spendenempfänger ansprechen.
- Für einen später freigegebenen Spendenlink sollten Empfänger, Zweck, zuständige Organisation und die offizielle Quelle nachvollziehbar benannt werden. Veraltete oder nicht mehr bestätigte Links werden entfernt.

## Funktionen

### Termin-Anfragen

- Besucher wählen eines der Angebote „Grillplatz“, „Gruppenangebot“, „Führung“, „Kindergeburtstag“ oder „Sonstiges Angebot“, eine Personenzahl und einen Tag im Kalender aus.
- Bei Gruppenangebot, Führung und Kindergeburtstag zeigen Fotokarten eine Auswahl von Programmen; bei „Sonstiges Angebot“ kann ein Wunsch eingegeben werden. Das gewünschte Programm wird mit der Anfrage gespeichert und im Team- und Familienbereich sowie im Buchungsexport angezeigt. Die Beispiele beruhen auf den verlinkten offiziellen Seiten, werden aber nicht automatisch aktualisiert. Termine, Preise und Durchführung prüft das Team; eine individuelle Führung ist lediglich ein Anfragewunsch.
- Der Kalender dient zur Auswahl eines Wunschtermins. Nach Auswahl des Datums zeigt die Seite verfügbare Grillplätze auf Basis der in diesem Tool erfassten Anfragen und Sperren; externe oder telefonische Buchungen sind nicht automatisch bekannt.
- Name und E-Mail-Adresse sind erforderlich; Telefonnummer ist optional.
- Verpflegung kann selbst mitgebracht oder unverbindlich angefragt werden. Bei einer Anfrage lassen sich freigegebene Artikel, Verkaufsformate und Mengen auswählen. Ein Preisüberblick wird angezeigt; Wünsche und Mengen können zusätzlich notiert werden.
- Anfragen zu rollstuhlgerechtem WC oder barrierefreien Wegen sowie praktische Hinweise lassen sich ergänzen. Es ist keine Diagnose erforderlich.
- Anfragen werden in der lokalen SQLite-Datenbank gespeichert.
- Eine Anfrage ist noch keine Buchungsbestätigung: Das Team prüft Verfügbarkeit und Bedingungen und bearbeitet den Status manuell.
- Für „Grillplatz“ wählen Gäste nach dem Wunschtermin einen an diesem Tag verfügbaren Platz aus. Die Anfrage hält den Platz bis zur Entscheidung des Teams; Ablehnen gibt den Tag wieder frei. Die angegebene Richtkapazität begrenzt die Personenzahl.
- Die Auswahl berücksichtigt offene und bestätigte Anfragen sowie vom Team eingetragene Tages-Sperren und zeigt für den gewählten Tag die Zahl freier, für Gäste freigegebener Einheiten im Verhältnis zur Gesamtzahl an. Telefonische oder anderweitig erfasste Reservierungen müssen vom Team manuell als Sperre eingetragen werden; es gibt keine Live-Synchronisierung mit der offiziellen Website oder dem Telefon.
- Vorausgefüllt sind Ringwall-Pavillon, Finnische Grill-Kota, Grillhaus, Joda-Pavillon, Köhlerhütte, Grillpilz und Grillgarten. Die ungefähren Richtkapazitäten stammen von der [offiziellen Grillplatzseite](https://www.erlebniswald-trappenkamp.de/grillen); die Anzahl einzelner Einheiten ist dort nicht für alle Platztypen angegeben und muss vor dem Livebetrieb im Team geprüft werden. Die Grilltonne wird nicht angeboten, weil die Website dafür keine Reservierung vorsieht.
- Die Platzwahl zeigt für die verfügbaren Grillplätze direkt auswählbare Fotokarten mit Ausstattung und unverbindlichen Richtpreisen; Gäste müssen die Buchungsseite nicht verlassen. Die Bilder werden von der offiziellen ErlebnisWald-Website geladen und in der Auswahl mit Bildquelle versehen. Ein Abrechnungszeitraum wird nur genannt, wenn er auf der offiziellen Seite ausdrücklich steht; andernfalls muss das Team ihn bestätigen. Für die Finnische Grill-Kota steht der Preis auf Anfrage. Interne Teamnotizen werden nicht öffentlich ausgegeben. Ausstattung und Preise lassen sich im Adminbereich pflegen.
- Jeder Datensatz in der Hüttenverwaltung steht für genau eine einzeln buchbare Einheit. Mehrere gleichartige Plätze müssen einzeln angelegt und über den Gruppennamen zusammengefasst werden, z. B. „Grillpilz 1“ und „Grillpilz 2“. Die tatsächliche Anzahl ist vor dem Anlegen vom Team zu prüfen; es werden keine zusätzlichen Einheiten angenommen.
- Gästehinweise und strukturierte Ausstattungsmerkmale sind getrennt von internen Notizen pflegbar. Nicht bestätigte Regeln können leer bleiben. Der Adminbereich bietet außerdem einen Monats-Belegungsplan mit erfassten Anfragen, Bestätigungen, Sperrtagen und Zustandsprüfungen. Nicht im Tool erfasste Reservierungen werden dort nicht automatisch sichtbar.
- Zustandsprüfungen vor und nach der Nutzung dokumentieren Sauberkeit, Vollständigkeit der Ausstattung und gemeldete Schäden mit internen Notizen. Sie werden nach Einheit, Datum und Prüfphase gespeichert; ein erneuter Eintrag für dieselbe Kombination aktualisiert die vorhandene Prüfung.
- Für bestätigte Hüttenbuchungen kann das Team Schlüsselübergabe und -rückgabe samt Zeitstempel, verantwortlichem Konto und Notiz dokumentieren. Bei der Übergabe ist der Name der empfangenden erwachsenen Person erforderlich; zusätzlich kann „Ausweis vorgezeigt“ markiert werden. Ausweisnummern oder -bilder werden nicht gespeichert. Eine Rückgabe ohne vorher erfasste Übergabe ist nicht möglich.
- Familienkonten sind getrennt von Mitarbeiterkonten. Familien sehen nur verknüpfte eigene Buchungen; Feedback ist einmalig pro bestätigtem, vergangenem Besuch möglich. Die Verpflegungsbewertung erscheint nur bei gebuchter Verpflegung. Bewertungen und Kommentare sind intern und werden dem Team in der Buchungsübersicht angezeigt.
- Das Team kann nach bestätigten, vergangenen Grillplatzbuchungen den Platz-Zustand als sauber, leicht vermüllt oder stark vermüllt dokumentieren und intern kommentieren.
- Admins können im Team-Bereich Veranstaltungen, Sortiment-Neuigkeiten und allgemeine Mitteilungen für angemeldete Familien veröffentlichen oder archivieren. Familien können Eventwünsche, Sortimentsideen und allgemeines Feedback einsenden; Nachrichten und Absenderdaten bleiben im geschützten Team-Bereich, wo Admins den Bearbeitungsstatus pflegen.
- Teammitglieder können Hütten-/Grillplatzmängel mit Dringlichkeit und bis zu fünf Fotos (JPEG/PNG/WebP, maximal 1,5 MB je Foto) melden. Admins können Status und interne Rückmeldung pflegen und bei Bedarf eine verknüpfte Aufgabe erstellen. Eine Meldung sperrt keine Buchung automatisch und löst keine Nachricht aus.
- Admins können Belegungen, Schlüsselstatus samt Empfängername und Ausweis-vorgezeigt-Markierung, Zustandschecks und Wartungsmeldungen für einen Zeitraum bis zu 366 Tagen als CSV exportieren. Ausweisnummern oder -bilder werden nicht gespeichert; sensible Gastkontaktangaben sind nicht Teil dieses Verlaufs.
- Für Team-QR-Codes muss `PUBLIC_BASE_URL` auf die öffentlich erreichbare HTTPS-Adresse der Anwendung zeigen. Die QR-Codes öffnen nach der Team-Anmeldung direkt die Mängelmeldung der gewählten Einheit. Die Variable allein veröffentlicht den lokalen Server nicht: Für den Zugriff von Mobilgeräten ist eine erreichbare HTTPS-Weiterleitung bzw. ein entsprechend bereitgestellter Server erforderlich. Ohne Konfiguration bleiben QR-Codes deaktiviert.

### Interne Verwaltung

- Geschützter Team-Bereich mit Zählern für offene, bestätigte und abgelehnte Anfragen.
- Buchungen können offen gelassen, bestätigt oder abgelehnt werden. Interne Teamnotizen sind nur im Team-Bereich sichtbar.
- Das Team sieht die Kontaktangaben, den gewünschten Termin, die Personenzahl, Verpflegungs- und Barrierefreiheitshinweise sowie den Preisstand zum Zeitpunkt der Anfrage.
- Admins können persönliche Teamkonten anlegen und deaktivieren sowie für Team- und Familienkonten ein zufälliges temporäres Passwort erzeugen. Das Kennwort wird nur einmal im Admin-Bereich angezeigt, bestehende Sitzungen werden beendet und der nächste Login erzwingt die Änderung auf ein eigenes Passwort (mindestens 12 Zeichen). Das temporäre Kennwort muss wegen des lokalen Testbetriebs über einen separaten sicheren Weg mitgeteilt werden; es gibt keinen E-Mail-Versand.
- Unter „Verwaltung → Hütten & Grillplätze“ können Admins Plätze pflegen, Richtkapazitäten ändern, Optionen für Gäste aktivieren/deaktivieren sowie einzelne Tage beispielsweise für telefonische Reservierungen oder Wartung sperren.
- Admins können für Teamkonten die Bereiche Buchungen, Lager & Geräte, Fahrzeuge und Lieferbedarf einzeln freischalten. Änderungen erzwingen eine erneute Anmeldung; die API prüft Rechte serverseitig.
- Unter „Verwaltung → Aufgaben & Übersicht“ können Teammitglieder Aufgaben anlegen und abschließen. Admins sehen zusätzlich offene Buchungen, Liefer- und Bestandsfreigaben, Defektmeldungen, Ausleihen sowie fällige Prüfungen und Wartungen.
- Teammitglieder können im Bereich „Aufgaben & Übersicht“ Hüttenmängel einreichen und den Bearbeitungsstatus ihrer eigenen Meldungen sehen. Admins verwalten alle Meldungen unter „Hütten & Grillplätze“.
- Teammitglieder können Defekte an Maschinen und Geräten melden. Admins prüfen Meldungen und setzen sie auf angenommen, abgelehnt oder erledigt.
- Ein datensparsames Änderungsprotokoll speichert erfolgreiche schreibende API-Aktionen mit Konto, Zeit, Status und sicheren Feldnamen, jedoch keine Anfragewerte, Passwörter oder Fotos. Admins sehen die letzten 200 Einträge.
- Admins können Buchungen, Lager & Geräte und Fahrzeuge als CSV exportieren. Tabellenkalkulations-Formeln in exportierten Zellen werden entschärft.
- Die Datenbank wird beim Serverstart und danach täglich (solange der Server läuft) in `data/backups/` gesichert; Sicherungen älter als 14 Tage werden entfernt. Admins können zusätzlich manuell sichern und Sicherungen für eine Wiederherstellung vormerken. Die Wiederherstellung wird erst nach Bestätigung beim nächsten Serverstart angewendet; der vorherige Datenbankstand wird archiviert.
- Die Header-Navigation gruppiert „Bestand“ und „Maschinen & Werkzeug“ unter „Lager & Geräte“, Fahrzeuglisten und Kategorien unter „Fahrzeuge“ sowie Lieferbedarf, Aufgaben/Übersicht, Freigaben/Mängel, Sicherungen/Exporte, Änderungsprotokoll, Artikel/Preise und Konten unter „Verwaltung“. Admin-Unterpunkte sind für Teammitglieder ausgeblendet und serverseitig geschützt.

### Angebots- und Preisverwaltung

- Angebote sind in Ober- und Unterkategorien gegliedert; die Unterkategorien sind administrierbar.
- Artikel unterstützen Größen und unterschiedliche Verkaufsformate, zum Beispiel Einzelflasche und Kiste.
- Voreingestellte Oberkategorien: Getränke, Snacks, Grillgut und Sonstiges. Dazu kommen Unterkategorien wie Wasser, Säfte/Schorlen, Limonaden, Heißgetränke, Süßes, Herzhaftes, Kuchen/Backwaren, Obst, Fleisch, vegetarisch/vegan, Beilagen/Saucen und Geschirr/Zubehör. Admins können Unterkategorien ergänzen und umbenennen.
- Für Verkaufsformate lassen sich Paketname, Stückzahl je Paket, Paketpreis und Pfand pflegen. Ein Rabatt kann für eine Mindestanzahl dieses Formats angegeben werden; Pfand wird separat berechnet und nicht rabattiert.
- Bei Getränken werden gängige Flaschengrößen wie 0,2 l, 0,25 l, 0,33 l, 0,5 l, 0,75 l, 1 l, 1,5 l und 2 l vorgeschlagen. Eigene Größen sind möglich. Verschiedene Sorten und Größen werden als separate Artikel geführt.
- Gäste sehen nur Angebote, die vom Betrieb preislich freigegeben wurden.
- Preis- und Angebotsangaben einer Anfrage werden zum Anfragezeitpunkt gespeichert. Das Team bestätigt Preis und Verfügbarkeit weiterhin manuell.
- Für bestehende Artikel ohne Zuordnung wird keine Unterkategorie geraten; sie erscheinen im Adminbereich als „Noch nicht einsortiert“, bis sie zugeordnet werden.

### Produktquellen und Lieferbedarf

- Admins können eine Produktseite des Hofladens als Quelle hinterlegen und die Quelle manuell prüfen.
- Die Quellenprüfung ist auf HTTPS-Produktseiten und Produktbilder der Domain `www.hofladen-weissenbach.de` begrenzt. Das System versucht, Anbieterpreis, Produktbild und dort vorhandene Zutaten, Allergene, Zusatzstoffe und Nährwerte auszulesen. Fehlende Angaben werden nicht ergänzt oder geschätzt.
- Eine erkannte Änderung des Anbieterpreises wird als interne Prüfung markiert und kann bestätigt werden. Sie ändert nie automatisch den Verkaufspreis. Anbieterpreise und Fehlermeldungen bleiben intern.
- Wasserprodukte können aus dem hinterlegten Händlerkatalog importiert und später abgeglichen werden. Neu importierte Artikel bleiben zunächst verborgen und ohne Verkaufspreis.
- Angemeldete Mitarbeitende können Lieferbedarf mit Menge und Notiz einreichen. Admins können ihn freigeben, ablehnen oder nach einer extern ausgeführten Bestellung als „bestellt“ markieren.
- Die Anfrage speichert Anbieterpreis und geschätzte Gesamtsumme als Momentaufnahme. Freigabe und Statusänderung lösen keine Bestellung, Zahlung oder Nachricht an einen Lieferanten aus.
- Mitarbeitende sehen ihre eigenen eingereichten Bedarfe; Admins sehen und verwalten alle Bedarfe. Nach einer Freigabe kann ein Admin den Bedarf als bestellt markieren oder ablehnen.

Die Quellenprüfung ist ein best-effort HTML-Abgleich, kein bestätigter Produktdaten-Feed. Sie läuft nur, solange der Server aktiv und mit dem Internet verbunden ist. Sie prüft beim Start und anschließend regelmäßig fällige Einträge. Änderungen an einer externen Website können die Erkennung jederzeit unterbrechen.

### Bestand, Maschinen und Werkzeug

- Bestandsartikel in den Kategorien „Maschinen/Geräte“, „Maschinen“, „Werkzeug“, „Essen“, „Getränke“, „Material“ und „Sonstiges“, jeweils mit Einheit und Bestand.
- Optionale Stammdaten umfassen Artikelnummer, Hersteller, Modell, Seriennummer, Lagerort, Anschaffungsdatum und -preis, Lieferant, Beschreibung und Wartungstermin.
- JPEG-, PNG- und WebP-Fotos für Bestandsartikel; maximal 1,5 MB je Foto.
- Mitarbeitende können Zugänge, Entnahmen und Inventurzählungen mit Anlass und optionaler Notiz einreichen. Sie sehen ihre eigenen Einreichungen; Admins sehen und prüfen alle.
- Eine Bestandsänderung wird erst nach Admin-Prüfung verbucht. Prüfer, Zeitpunkt und Bestandsänderung werden protokolliert.
- Entnahmen, die einen negativen Bestand verursachen würden, können nicht freigegeben werden.
- Maschinen und Werkzeug nutzen dieselbe Bestandsverwaltung und können zusätzlich Status (einsatzbereit, in Wartung, defekt, ausgeliehen oder stillgelegt), verantwortliche Person, UVV-/Sicherheitsprüfung, Kostenstelle, Versicherung und Ersatzteile führen.
- Maschinen und Geräte lassen sich in einem hierarchischen Kategorienbaum organisieren. Voreingestellt sind Forstpflege, Grünpflege, Reinigung, Versorgung und Werkstatt unter „Maschinen/Geräte“. Unter Forstpflege gibt es Motorsägen und Häcksler, unter Grünpflege Mäher und Trimmer, unter Reinigung Hochdruckreiniger und Sauger, unter Versorgung Stromerzeuger und Pumpen sowie unter Werkstatt Messgeräte und Schweißtechnik. Admins können weitere Unterkategorien auf mehreren Ebenen ergänzen; die Teamnavigation bietet dafür passende Filter. Bestehende Artikel werden nicht automatisch einer Kategorie zugeordnet und können im Adminbereich bearbeitet werden.
- Die Maschinen-/Geräte-Arbeitsansicht zeigt Kennzahlen für Gesamtbestand, nicht einsortierte Geräte, Defekte, Wartungsfälle und fällige Prüfungen. Eine Suche findet Artikel anhand von Name, Hersteller, Modell, Seriennummer, Standort und Beschreibung. Statusfilter und klickbare Unterkategorienkarten reduzieren die Liste auf die gewünschte Auswahl.
- Im Artikellisten-Formular können Admins Stammdaten, Kategorie, Standort, Wartungs-/Prüftermin, Maschinenstatus, Verantwortliche Person, Versicherung und Beschreibung aktualisieren. Bestehende Bestandsartikel lassen sich als Zubehör oder Anbaugeräte verknüpfen oder durch Mehrfachauswahl wieder entfernen.
- Maschinen können mehrere Dokumentationsfotos erhalten. Beim Anlegen der Fotodokumentation werden Aufnahmedatum, Anlass und optional Notiz für alle ausgewählten Fotos gespeichert; bis zu zehn JPEG-, PNG- oder WebP-Fotos können gleichzeitig hochgeladen werden.
- Maschinen- und Werkzeugartikel erhalten einen lokalen QR-Code mit Link zum Teambereich; QR-Codes werden serverseitig erzeugt und benötigen keinen externen QR-Dienst.
- Ausleihen können mit Ausleiheperson, Datum und geplantem Rückgabedatum erfasst und durch das Team als zurückgegeben abgeschlossen werden.
- Die Maschinenhistorie enthält Ausleihen (Person, Ausleih- und geplantes Rückgabedatum), Wartungseinträge sowie Dokumentverweise. Bei Dokumenten wird ein Link gespeichert, keine Datei hochgeladen.
- Für Maschinenfotos lassen sich Aufnahmedatum, Anlass und optionale Notiz speichern. Pro Sammel-Upload sind bis zu zehn JPEG-, PNG- oder WebP-Fotos möglich (maximal 1,5 MB je Foto). Datum, Anlass und Notiz gelten für alle ausgewählten Fotos; EXIF-Daten werden nicht automatisch ausgelesen.

### Fahrzeugverwaltung

- Fahrzeuge mit Kategorie, interner Nummer, Kennzeichen, FIN, Hersteller/Modell, Verwendungszweck, Farbe, Erstzulassungsjahr, Kraftstoffart, Tankvolumen, Betriebsstunden, Status, nächster Inspektion und Service, verantwortlicher Person, Standort, Versicherungsdaten und weiteren Notizen.
- Voreingestellte Kategorien sind PKW, Transporter, Traktoren, Anhänger und Arbeitsmaschinen unter der Oberkategorie „Fahrzeuge“. Admins können weitere Haupt- und Unterkategorien anlegen; der Kategorienbaum zeigt die Verzweigungen und zugeordnete Fahrzeuge.
- Fahrzeugstatus: einsatzbereit, in Wartung, defekt oder stillgelegt.
- Zubehör wird mit bestehenden Bestandsartikeln verknüpft und nicht als zusätzlicher Bestand geführt.
- Pro Fahrzeug kann ein Fahrzeugfoto (JPEG, PNG oder WebP; maximal 1,5 MB) hinterlegt werden. Es ist ein aktuelles Fahrzeugbild und ersetzt keine datierte Fotohistorie.
- PDF-Dokumente können als Serviceheft, Bedienungsanleitung, Prüfbericht, Zulassung oder Sonstiges kategorisiert werden. Titel, Datum und Anlass lassen sich ergänzen.
- PDF-Dokumente sind auf 5 MB begrenzt und nur nach Team-Anmeldung verfügbar.
- Serviceeinträge enthalten Datum, Anlass, optionale Beschreibung und – falls angegeben – den Betriebsstundenstand. Der Verlauf wird beim Fahrzeug angezeigt.
- Fahrzeugaktualisierungen speichern einen datierten Verlauf mit Anlass, Kilometerstand, Betriebsstunden, Zustand, Beschreibung/Auffälligkeiten, Teilen/Zubehör und Verantwortlicher Person. Admins können bis zu zehn JPEG-, PNG- oder WebP-Fotos je Aktualisierung anhängen; alle Fahrzeuginformationen und Dokumentationsbilder sind nur nach Team-Anmeldung abrufbar.

## Projektdateien

| Datei / Ordner | Zweck |
| --- | --- |
| `index.html` | Öffentliche Seite für unverbindliche Termin- und Verpflegungsanfragen |
| `team.html` | Anmeldung, Buchungen und interne Verwaltungsbereiche |
| `setup.html` | Ersteinrichtung des ersten Admin-Kontos |
| `server.js` | HTTP-Server, API, SQLite-Schema, Validierung und Quellenprüfung |
| `server.test.js` | Integrationstests mit temporärer Testdatenbank |
| `package.json` | Start- und Testbefehle sowie Node.js-Version |
| `start.bat` | Windows-Startdatei |
| `data/bookings.sqlite` | Lokale, dauerhafte Anwendungsdatenbank (wird beim Betrieb erstellt) |

## Entwicklung und Wartung

### Lokale Änderungen testen

Nach einer Änderung am Server oder den HTML-Seiten zuerst die Syntax und Integrationstests prüfen:

```powershell
node --check server.js
node --check server.test.js
npm test
```

Für eine manuelle Prüfung:

1. Anwendung mit `npm start` starten.
2. Öffentliche Seite und `/team` im Browser öffnen.
3. Einen vollständigen Arbeitsablauf mit temporären Testdaten durchlaufen.
4. Nach Abschluss des Tests die Datenbank sichern oder in einem zurückgesetzten Testsystem löschen.

Die Integrationstests verwenden eine temporäre SQLite-Datenbank und sollten das produktive `data/`-Verzeichnis nicht verändern.

### Wartungscheckliste

Vor größeren Änderungen oder Tests mit echten Betriebsdaten:

- eine aktuelle Sicherung erstellen und prüfen;
- Server anhalten, bevor Dateien oder Datenbank direkt kopiert werden;
- Änderungen an Berechtigungen serverseitig und nicht nur in der Oberfläche testen;
- eine Wiederherstellung in einer Kopie üben;
- externe Website- und QR-Funktionen separat prüfen;
- keine Produktivpasswörter, E-Mail-Adressen oder Kundendaten in Testfälle kopieren.

### Architekturhinweise

- Schreibende API-Aktionen werden serverseitig geprüft und in einem begrenzten datensparsamen Protokoll erfasst.
- Berechtigungen werden bei jeder geschützten Anfrage geprüft; ausgeblendete Menüpunkte ersetzen keine Serverprüfung.
- Preise, Anbieterangaben und Angebotsstände werden bei relevanten Vorgängen als Momentaufnahme gespeichert.
- E-Mail-, Kalender-, Zahlungs- und externe Verfügbarkeitsdienste sind nicht eingebunden.
- Die externe Produktprüfung ist bewusst als best-effort-Funktion umgesetzt und darf nicht als verlässlicher Datenfeed behandelt werden.

## Voraussetzungen

- Windows (für `start.bat`) oder eine Umgebung, in der Node.js direkt gestartet werden kann
- **Node.js 24 oder neuer** (`node:sqlite` wird ohne zusätzliche Pakete verwendet)
- npm für die Installation der Abhängigkeit `qrcode`
- Internetzugang wird bei der erstmaligen Installation der npm-Abhängigkeiten benötigt; externe Bilder und die optionale Produktquellen-Prüfung benötigen ebenfalls Internet

Die Abhängigkeiten werden mit `npm ci` aus der Lockdatei installiert.

## Installation und Start

1. Öffne den Projektordner.
2. Installiere die Node.js-Abhängigkeiten einmalig in PowerShell:

   ```powershell
   npm ci
   ```

3. Starte die Anwendung entweder per Doppelklick auf `start.bat` oder in PowerShell:

   ```powershell
   npm start
   ```

   Alternativ:

   ```powershell
   node server.js
   ```

4. Der Server meldet die lokale Adresse im Terminal:

   ```text
   http://127.0.0.1:4177
   ```

5. Öffne diese Adresse im Browser. Die öffentliche Testseite liegt unter `/`, der Team-Bereich unter `/team`.
6. Beim ersten Start zeigt das Terminal einen Einrichtungscode und die Adresse `/setup` an. Richte zuerst das Admin-Konto ein.

Das Terminalfenster muss geöffnet bleiben, solange die Anwendung verwendet wird. Zum Beenden im Serverfenster `Strg+C` drücken. Der Server bindet ausschließlich an `127.0.0.1` und ist damit nur auf diesem Computer erreichbar.

Die HTML-Dateien benötigen für Buchungen und Portale den Anwendungsserver; eine statische Vorschau wie VS Code Live Server auf Port 5500 stellt die API und die Routen `/gast` und `/team` nicht bereit. Auf der Buchungsseite verweist ein Hinweis in dieser Vorschau sowie beim direkten Öffnen der Datei auf den Standardserver auf Port 4177. Bei geändertem `PORT` die im Serverfenster angezeigte Adresse verwenden.

## Lokales Testpaket

`ErlebnisWald-Testpaket.zip` enthält die Anwendung, eine portable Node.js-Laufzeit für Windows 64-bit und Beispieldaten für Buchungen, Bestand, Fahrzeuge, Einkaufsbedarf, Aufgaben, Familienportal-News und eine offene Demo-Familiennachricht. Node.js muss nicht separat installiert werden. Das ZIP zuerst vollständig entpacken und danach `start-testpaket.bat` doppelklicken. Buchungsseite, Familienportal und Mitarbeiterbereich sind unter `http://127.0.0.1:4178/`, `http://127.0.0.1:4178/gast` und `http://127.0.0.1:4178/team` erreichbar. Familien-Demozugang: `test-familie@example.invalid` / `Trappenkamp-Familie-2026!`. Das Portal ist nur für lokale Tests vorgesehen.

Das Paket nutzt eine eigene Datenbank unter `testdaten/bookings.sqlite` und verändert keine vorhandene Projektdatenbank. Der lokale Test-Admin ist `test-admin@example.invalid` mit dem Passwort `Trappenkamp-Test-2026!`. Dieser Zugang ist nur für das isolierte Testpaket bestimmt. Der Server ist nur auf dem Testcomputer erreichbar.

## Konfiguration

Die Anwendung wird über Umgebungsvariablen konfiguriert. Diese gelten nur für den laufenden Serverstart.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `4177` | Lokaler HTTP-Port |
| `DATABASE_PATH` | `data/bookings.sqlite` | Pfad zur SQLite-Datenbank |
| `PUBLIC_BASE_URL` | nicht gesetzt | Öffentlich erreichbare HTTPS-Basisadresse für Team-QR-Codes |

PowerShell-Beispiel für einen alternativen Port:

```powershell
$env:PORT = "4178"
npm start
```

PowerShell-Beispiel für QR-Codes:

```powershell
$env:PUBLIC_BASE_URL = "https://buchung.example.org"
npm start
```

`PUBLIC_BASE_URL` darf keine Zugangsdaten oder Pfadangaben enthalten und muss mit `https://` beginnen. Ohne gültige Konfiguration werden QR-Codes für Hütten und Maschinen nicht ausgegeben. Die Variable ersetzt keine Firewall-, Reverse-Proxy-, TLS- oder Netzwerk-Konfiguration.

## Ersteinrichtung

1. Starte den Server und lies den aktuellen Einrichtungscode im Terminal ab.
2. Öffne `http://127.0.0.1:4177/setup`.
3. Erstelle das erste Admin-Konto mit einer gültigen E-Mail-Adresse und einem Passwort mit mindestens 12 Zeichen.
4. Melde dich anschließend unter `http://127.0.0.1:4177/team` an.
5. Lege weitere persönliche Teamkonten im Admin-Bereich an, falls erforderlich.

Die Ersteinrichtung ist nur verfügbar, solange noch kein Konto in der Datenbank vorhanden ist. Der Einrichtungscode wird nicht als Passwort gespeichert und ist für die einmalige Kontoerstellung gedacht. Verwende den Code aus dem aktuellen Serverstart.

Für QR-Codes kann vor dem Serverstart eine erreichbare HTTPS-Basisadresse gesetzt werden, zum Beispiel in PowerShell:

```powershell
$env:PUBLIC_BASE_URL = "https://buchung.example.org"
npm start
```

Diese Adresse muss von den Teamgeräten erreichbar sein und auf den Team-Bereich dieser Anwendung weiterleiten. Der Standardserver bindet nur an `127.0.0.1`; eine öffentlich erreichbare HTTPS-Adresse setzt daher eine passende Server-/Proxy-Konfiguration voraus. E-Mail-Versand, automatische Freigabe nach Fristablauf und Online-Zahlung sind nicht eingerichtet.

## Team-Bereich und Rollen

| Rolle | Typische Berechtigungen |
| --- | --- |
| **Admin** | Teamkonten verwalten, Angebote und Preise pflegen, Bestände prüfen, Fahrzeuge und Kategorien verwalten sowie Maschinen- und Fahrzeugdaten bearbeiten |
| **Teammitglied** | Nur die vom Admin freigeschalteten Bereiche Buchungen, Lager & Geräte, Fahrzeuge und Lieferbedarf. Teammitglieder können außerdem Aufgaben verwalten, Hüttenmängel melden und – mit Lagerberechtigung – Gerätedefekte einreichen. |
| **Besucher** | Öffentliche Angebote ansehen und unverbindliche Terminanfragen absenden |

Der Admin muss Anfragen und vorgemerkte Bestandsänderungen prüfen. Die Anwendung trifft keine verbindlichen Entscheidungen für den Betrieb.

## Daten, Sicherung und Zurücksetzen

Die Datenbank wird unter `data/bookings.sqlite` gespeichert. Konten, Buchungen, Angebotsdaten, Bestände, Fahrzeuge und deren Einträge bleiben nach einem Serverneustart erhalten. Eine laufende Serverinstanz muss vor dem Kopieren der Datenbank beendet werden.

**Sicherung:** Automatische tägliche Sicherungen liegen im Ordner `data/backups/`; sie werden 14 Tage aufbewahrt. Admins können im Verwaltungsbereich sofort eine zusätzliche Sicherung erstellen. Kopiere wichtige Sicherungen zusätzlich auf einen anderen Computer oder ein anderes Medium: lokale Sicherungen schützen nicht vor Geräteausfall, Diebstahl oder Ransomware.

**Wiederherstellung:** Im Verwaltungsbereich bei einer Sicherung „Wiederherstellung vormerken“ wählen und die Sicherheitsabfrage exakt mit `RESTORE` bestätigen. Danach den Server mit `Strg+C` beenden und neu starten. Beim Start wird die ausgewählte Sicherung geprüft und angewendet; der vorherige Datenbankstand wird in einem `pre-restore-*`-Ordner archiviert. Eine Wiederherstellung überschreibt den aktuellen Stand. Bei Fehlern nicht weiterarbeiten oder Dateien löschen, sondern zuerst den archivierten Stand sichern.

**Kompletter Reset:** Server beenden und `data/bookings.sqlite` löschen. Beim nächsten Start ist eine neue Ersteinrichtung möglich. Dadurch werden **alle** gespeicherten Konten, Anfragen und Verwaltungsdaten gelöscht. Vorher unbedingt eine Sicherung anlegen, wenn Daten erhalten bleiben sollen.

Ein Serverneustart beendet aktive Anmeldungen; gespeicherte Daten bleiben bestehen.

## Tests

Die Integrationstests starten eine temporäre Datenbank und einen lokalen Testserver. Sie verändern nicht die reguläre Datenbank unter `data/`.

```powershell
npm test
```

Syntaxprüfungen für den Server und die Tests:

```powershell
node --check server.js
node --check server.test.js
```

## Fehlerbehebung

### `node` wird nicht erkannt oder die Node-Version ist zu alt

Installiere Node.js 24 oder neuer, öffne danach ein neues Terminal und prüfe:

```powershell
node --version
```

### Die Seite lässt sich nicht öffnen

- Prüfe, ob das Serverfenster noch läuft.
- Verwende genau die im Terminal angezeigte Adresse.
- Wenn Port `4177` bereits belegt ist, starte mit einem anderen Port:

  ```powershell
  $env:PORT = "4178"
  npm start
  ```

  Öffne anschließend `http://127.0.0.1:4178`.

### Einrichtungscode oder Passwort funktioniert nicht

- Verwende den Einrichtungscode, der im aktuellen Serverfenster angezeigt wird.
- Die Einrichtung funktioniert nur, wenn noch kein Konto existiert.
- Passwörter können in dieser Anwendung nicht wiederhergestellt werden. Das Löschen der Datenbank setzt zwar die Einrichtung zurück, löscht aber auch sämtliche gespeicherten Daten.

### Produktdaten werden nicht erkannt

Die Quellenprüfung hängt von der Struktur und Erreichbarkeit der externen Website ab. Prüfe die Quelle manuell und erfasse Anbieter- und Verkaufspreise bei Bedarf selbst. Ein fehlgeschlagener Abruf ist keine bestätigte Preis- oder Produktangabe.

## Grenzen und Hinweise für einen Produktivbetrieb

Diese Version ist für lokale Tests mit Beispieldaten gedacht. Vor einer Veröffentlichung oder Verwendung mit echten Personen und Betriebsdaten müssen mindestens folgende Punkte fachlich und technisch geprüft und eingerichtet werden:

- Hosting, HTTPS und sichere, dauerhaft betriebene Serverumgebung
- Datenschutz, Aufbewahrungsfristen, Zugriffs- und Löschkonzept
- sichere Sitzungsverwaltung, Zugangsschutz und Wiederherstellung von Konten
- verlässliche Backups und getestete Wiederherstellung
- E-Mail-Versand, echte Buchungsregeln, Verfügbarkeitsprüfung und Kalenderintegration
- Barrierefreiheit, Rechtstexte und Freigabe externer Bilder und Produktdaten
- Produktquellen und Nutzungsrechte; externe HTML-Auslesung ist nicht verlässlich garantiert
- Überwachung, Fehlerprotokollierung und Schutz vor missbräuchlicher Nutzung

Bitte keine echten Kundendaten oder vertraulichen Betriebsdaten in diesem lokalen Testsystem verwenden.
