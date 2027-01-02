[README](README.md) > Änderungen

# Änderungen

Alle wichtigen Änderungen am Roadtrip-Planer, im Format von [Keep a Changelog](https://keepachangelog.com/de/1.1.0/).
Bisher gibt es keine Version mit Tag; alles steht unter `Unreleased`, die Einträge sind nach Datum gruppiert
(nachgetragen aus der Git-Historie am 2026-12-29).

## [Unreleased]

### Hinzugefügt

- 2027-01-02: Karte drehen und Blickrichtung: Die Karte lässt sich mit zwei Fingern drehen (am PC rechte Maustaste
  ziehen oder Umschalt + Mausrad). Am eigenen Standort zeigt ein blauer Lichtkegel, wohin das Handy zeigt (Kompass;
  beim Fahren ab etwa 9 km/h die GPS-Fahrtrichtung). Neuer Kompass-Knopf unter dem Satelliten-Knopf: gedreht →
  zurück nach Norden; genordet mit Standort → Karte dreht sich mit der Blickrichtung mit, bis man selbst dreht oder
  wieder tippt. Drehen über `@tomickigrzegorz/leaflet-rotate` (MIT). Keine Datenbankänderung nötig.
- 2027-01-01: Kosten: Ausgabenliste sortierbar nach Datum, Hinzugefügt, Ausgelegt von oder Betrag, mit Knopf zum
  Umdrehen der Reihenfolge. Die Wahl merkt sich jedes Gerät. Keine Datenbankänderung nötig.
- 2027-01-01: Satellitenbild scharf von Esri (World Imagery mit Ortsnamen darüber), sobald in Vercel
  `PUBLIC_ARCGIS_API_KEY` gesetzt ist. Ohne Schlüssel, oder wenn Esri keine Kachel liefert (Schlüssel falsch oder
  abgelaufen), bleibt es bei Sentinel-2. Quellenangabe „Powered by Esri“ und die Datenquellen vom Dienst.
- 2027-01-01: Notiz und Bilder zu Sehenswürdigkeiten: Tippen auf den Namen öffnet ein Fenster mit Abhaken, Name,
  Notiz und Bildern (Screenshots, Fotos, PDFs, mehrere auf einmal, höchstens 10 je Sehenswürdigkeit). Am PC auch
  per Drag & Drop oder mit Strg+V aus der Zwischenablage. Auch vom Pin auf der Karte aus („📝 Notiz und Bilder“). Die Bilder liegen
  wie Tickets im privaten Speicher, zählen zu denselben Grenzen und sind nach dem Öffnen der Reise auch offline da.
  Datenbank: `trip_sights.notes` und `trip_booking_files.sight_id` (setup-db), bis dahin bleibt beides aus.
- 2027-01-01: Sehenswürdigkeiten je Ort zum Abhaken: Beim aufgeklappten Ort in der Ortsliste „＋ Sehenswürdigkeit“,
  dann über die Adresssuche (Treffer in der Nähe zuerst) oder mit „📍 Auf der Karte setzen“ und einem Tipp in die
  Karte. Jede bekommt einen 👀-Pin (abgehakt: ✓, blass) mit Navigieren und Abhaken im Popup; umbenennen, löschen mit
  „Rückgängig“. Neben jeder steht die Luftlinie ab der Unterkunft (ohne Unterkunft ab dem Ort), auch in den
  Suchtreffern und im Pin-Popup. Bei „Heute“ unter „👀 Heute anschauen“ mit großen Haken. Die Route ändern sie nicht. Neue Tabelle
  `trip_sights` (setup-db); ohne sie blendet die App die Sehenswürdigkeiten aus.
- 2027-01-01: Wetter auch bei Zwischenzielen und nach Uhrzeit: Mit eingetragener Abfahrt steht beim Zwischenziel
  das Wetter zur ungefähren Ankunft („11 Uhr ⛅ 4°“), sonst der Tageswert. Tippen auf das Wetter eines Tags klappt für
  Start, Zwischenziele und Ziel die Stunden 6, 9, 12, 15, 18 und 21 Uhr auf (am Handy zum Wischen), die Stunde der
  Abfahrt bzw. Ankunft kommt markiert dazu. In der Tagesübersicht und bei „Heute“.
- 2027-01-01: Wettervorhersage in der Tagesübersicht und bei „Heute“ (heute und morgen): Symbol, Höchst- und
  Tiefstwert und ab 20 % die Regenwahrscheinlichkeit, am Etappenziel bzw. am Ort des Erkundungstags. Gibt es für die
  nächsten 16 Tage, von Open-Meteo (ohne Key, nicht kommerziell, Quelle steht darunter). Die letzte Vorhersage bleibt
  einen Tag im Gerät, damit sie auch im Funkloch da ist.
- 2027-01-01: Satellitenbild auf der Karte: Knopf 🛰️ unter dem Standort-Knopf schaltet zwischen Straßenkarte und
  Satellit um (🗺️ zurück), die Wahl bleibt im Browser. Bilder von EOxCloudless (Sentinel-2, 2024), frei ohne Konto
  für nicht kommerzielle Nutzung mit Quellenangabe unten auf der Karte. Auflösung 10 m: Landschaft und Orte gut,
  einzelne Häuser nicht. Offline gibt es nur die Straßenkarte.
- 2027-01-01: Genauer Zielpunkt im Bearbeiten-Fenster eines Orts: Adresse suchen (Straße mit Hausnummer,
  Parkplatz, Sehenswürdigkeit), Treffer in der Nähe zuerst. Beim Speichern liegt der Punkt dort und die Route wird neu
  berechnet, mit „Rückgängig“. Name, Aufenthalt und Notizen bleiben; liegt der Treffer über 30 km weg, steht eine
  Rückfrage dabei.
- 2027-01-01: Pause steht überall in Klammern bei Abfahrt und Ankunft, z.B. „Abfahrt 06:00 · Ankunft ca. 16:50 (1 h
  Pause)“: Tagesübersicht, „Heute“, senkrechte Gesamtstrecke am Handy, Ortsliste („ab 06:00 (1 h Pause)“) und im
  Bearbeiten-Fenster neben dem Minutenfeld.
- 2027-01-01: Der Tipp zum Bearbeiten über der Ortsliste steht nicht mehr immer da, sondern kommt über ⓘ neben
  „🔒 Route gesperrt“.
- 2027-01-01: Standort „nicht erlaubt“: Es öffnet sich ein Fenster mit den Schritten zum Freigeben für das
  eigene Gerät (iPhone Safari, iPhone Chrome, Android im Browser, Android als App, PC) und „Nochmal versuchen“.
  Ein direkter Link in die Einstellungen geht nicht, das lassen Handy und Browser nicht zu. Der Hinweis auf der
  Karte hat dazu „Wie freigeben?“. Wird die Freigabe in den Einstellungen erteilt, startet der Standort beim
  Zurückkommen von selbst (wo der Browser das meldet).
- 2027-01-01: Auch die Ortsliste der Planung ist standardmäßig gesperrt: ohne „✏️ Route bearbeiten“ keine
  Griffe zum Ziehen, keine ↑ ↓ ✕ und kein „Zurück zum Start“ oder „Wegpunkte entfernen“. Der Schalter über der
  Liste und der Stift auf der Karte sind ein gemeinsamer Schalter. Ansehen, Ort antippen und „✏️ Bearbeiten“ eines
  Orts gehen weiter.
- 2027-01-01: Planung am Handy: Karte und Routenplanung sind zwei eigene Ansichten. Oben schaltet „📋 Route“ /
  „🗺️ Karte“ um, beide nutzen den ganzen Bildschirm. Das Blatt mit den Orten über der Karte entfällt. Bei einem
  ausgewählten Ort springt „🗺️ Auf der Karte“ zur Karte und zeigt ihn dort. Am PC bleibt alles nebeneinander.
- 2027-01-01: Datenbank aktualisieren ohne PC: GitHub-Actions-Workflow „Datenbank aktualisieren“ führt
  `npm run setup-db` von Hand gestartet aus, wahlweise von einem Feature-Branch vor dem Merge. `setup-db` zeigt am
  Ende, welche Tabellen und Spalten neu angelegt wurden.
- 2027-01-01: Route auf der Karte ist standardmäßig gesperrt, damit beim Verschieben der Karte am Handy keine
  Orte oder Wegpunkte mehr versehentlich wandern. Der Knopf „✏️ Route bearbeiten“ oben rechts auf der Karte schaltet
  Verschieben, Strecke ziehen, Wegpunkte entfernen und Orte einfügen frei, „✓ Fertig“ sperrt wieder. Nach dem Neuladen
  ist die Karte wieder gesperrt.
- 2027-01-01: Der Bearbeiten-Knopf auf der Karte zeigt nur noch das Symbol: ✏️ gesperrt, ✓ (gefüllt) beim
  Bearbeiten.
- 2027-01-01: Abfahrt und Pausen je Fahrtag, freiwillig: beim Start und bei jedem Etappenziel im Popup
  „Bearbeiten“ „Abfahrt hier“ (bei Erkundungstagen „Abfahrt nach den Erkundungstagen“) und „Pausen unterwegs
  (Minuten, ungefähr)“. Daraus die ungefähre Ankunft am Etappenziel (Abfahrt + Fahrzeit + Aufenthalte an
  Zwischenzielen + Pausen, auf 5 Minuten gerundet), im Popup, in der Ortsliste („an ca. 17:15 · ab 09:30“), in der
  Tagesübersicht und in „Heute“. Tage ohne Abfahrt bleiben wie bisher. Braucht `npm run setup-db` (Spalten
  `trip_stops.depart_time` und `trip_stops.break_minutes`); vorher ist die Eingabe aus.
- 2026-12-31: Löschen eines Etappenziels, Zwischenziels, Starts oder Ziels in der Planung fragt erst nach
  („„Bozen“ löschen?“, mit Unterkunft, Notizen und Buchungen, die daran hängen). Gezogene Wegpunkte gehen weiter
  ohne Rückfrage; Rückgängig bleibt.
- 2026-12-31: Zwischenstände der Planung: neue Seite „🕓 Zwischenstände“ (Link bei den Reise-Einstellungen).
  „Jetzt sichern“ hält Startdatum, Routen-Optionen und alle Orte mit Ruhetagen, Notizen, Unterkunft und Parken
  fest; „Wiederherstellen“ setzt die Planung darauf zurück. Kosten, Buchungen und die Notizen-Seite bleiben
  unverändert. Vorher nennt die Rückfrage, welche Orte mit wie vielen Buchungen und Dateien wegfallen, und der
  jetzige Stand wird automatisch gesichert (die letzten 5 automatischen bleiben). Braucht `npm run setup-db`
  (Tabelle `trip_snapshots`).
- 2026-12-30: Erinnerung 2 Stunden vor gebuchten Buchungen mit Uhrzeit („In 2 Stunden: …“, Uhrzeit und Ort; mit
  Ticket öffnet ein Tipp das Ticket, sonst die Buchung). Neuer Schalter „Vor Buchungen erinnern“ je Gerät, beim
  Einschalten über die Leiste mit an. Ausgelöst alle 5 Minuten von einer crontab auf dem eigenen Server
  (`/api/cron/reminders`, nicht in `vercel.json`). Braucht `npm run setup-db` (Spalte
  `push_subscriptions.booking_reminder`).
- 2026-12-30: Frage nach Benachrichtigungen kürzer: „Nichts verpassen: Tagesplan und Erinnerungen aufs Handy.“ mit
  „Einschalten“ und „×“ (= Später) (Felix, 2026-12-30).
- 2026-12-30: „Als App installieren“: Leiste oben (angemeldet, nicht auf der Konto-Seite), solange die App nicht
  installiert läuft. In Chrome, Edge und Android mit „Installieren“ (Dialog des Browsers), in Safari auf iPhone und
  iPad mit kurzer Anleitung („Teilen“ → „Zum Home-Bildschirm“); „Später“ fragt frühestens nach 5 Tagen wieder.
  Sie kommt vor der Frage nach Benachrichtigungen. Auf der Konto-Seite steht dazu ein Eintrag „App installieren“.
- 2026-12-30: Die App fragt von sich aus nach Benachrichtigungen: Leiste oben auf jeder Seite (außer Konto) mit
  „Einschalten“ (fragt dann die Erlaubnis an, beide Arten an) und „Später“ (fragt frühestens nach 5 Tagen
  wieder). Nur wenn Push eingerichtet ist, das Gerät es kann, noch kein Abo hat und nicht blockiert ist; am
  iPhone nur in der App vom Home-Bildschirm.
- 2026-12-30: Push-Benachrichtigungen: auf der Konto-Seite „Benachrichtigungen auf diesem Gerät“ einschalten,
  ausschalten und eine Testnachricht senden; einzeln wählbar „Morgens: Tagesüberblick“ (Strecke, Fahrzeit,
  Unterkunft mit Check-in, Buchungen des Tages) und „Abends: Was für morgen noch offen ist“ (Unterkunft fehlt,
  ZTL-Kennzeichen nicht gemeldet, Buchung offen, verschoben oder ohne Ticket; ist nichts offen, kommt nichts).
  Gesendet von zwei täglichen Cron-Läufen (`/api/cron/morning` 06:00 UTC, `/api/cron/evening` 17:00 UTC).
  Abgelaufene Abos werden beim Senden gelöscht. Braucht `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  und `npm run setup-db` (Tabelle `push_subscriptions`); ohne bleibt die Einstellung ausgeblendet. Am iPhone nur
  in der App vom Home-Bildschirm.
- 2026-12-30: Link-Notiz: eine Notiz ist genau ein Link mit eigenem Titel (Felder „Titel“ und „Adresse“, der
  Seitentitel wird nur vorgeschlagen, solange der Titel leer ist); geöffnet zeigt sie einen Knopf „Link öffnen“.
  Ältere Link-Notizen mit mehreren Links bleiben eine Liste.
- 2026-12-30: Link-Notiz mit einem Link: Antippen in der Liste und in der Tagesübersicht öffnet direkt den Link;
  „⋯“ daneben klappt Anpinnen und Bearbeiten auf. Der Knopf „Link öffnen“ entfällt.
- 2026-12-30: Link-Notizen: Link ohne Namen bekommt den Titel der Seite (sonst die kurze Domain); bei bestehenden
  Einträgen, deren Name nur die Adresse ist, steht die kurze Domain statt des ganzen Links.
- 2026-12-30: Notiztypen: beim Anlegen „Text“, „Checkliste“, „Links“ oder „Kontakte“ wählen. Links und Kontakte
  sind Einträge aus Name und Adresse bzw. Nummer und erscheinen als große Knöpfe („Anrufen“, Link öffnen); der Typ
  lässt sich beim Bearbeiten ändern. Bestehende Notizen mit Punkten werden zu Checklisten.
  Braucht `npm run setup-db` (Spalte `trip_notes.kind`).
- 2026-12-30: Notizen pro Reise (neue Seite „📝 Notizen“, letzter Bereich der Navigation nach „Kosten“): mehrere Notizen mit Titel und Text,
  optional mit Punkten zum Abhaken (Packliste, To-dos), Links und Telefonnummern antippbar. Angepinnte Notizen
  stehen oben und erscheinen in der Tagesübersicht. Bearbeiten im Popup mit „Speichern“ und „Abbrechen“, Abhaken
  geht direkt und überschreibt nichts, was Mitplaner gleichzeitig abhaken; offline lesbar.
  Braucht `npm run setup-db` (neue Tabelle `trip_notes`), vorher zeigt die Seite einen Hinweis.
- 2026-12-30: Notizen: Links und Telefonnummern als kurze Knöpfe (🔗 comune.fi.it/…, 📞 Nummer); mit
  [Name](https://…) steht nur der Name da.
- 2026-12-30: Kalender abonnieren, als Beta (Exportieren → „Kalender abonnieren“): geheimer Link je Person und Reise,
  mit Knopf für Google Kalender; neu erzeugen und abschalten möglich, Buchungsnummern nur auf Wunsch.
  Braucht `npm run setup-db` (neue Tabelle `trip_calendar_feeds`).
- 2026-12-30: Kalender-Abo: Uhrzeiten in mitteleuropäischer Zeit (TZID Europe/Berlin), Google zeigte sie vorher eine
  Stunde zu spät.
- 2026-12-30: Kalender-Abo: Link jederzeit wieder kopieren (Exportieren → „Kalender abonnieren“). Abos von vorher
  laufen weiter, für den Link einmal neu erzeugen. Braucht `npm run setup-db` (Spalte `trip_calendar_feeds.token`).
- 2026-10-06: Erste Fassung: Reisen anlegen, Stopps auf der Karte, Route mit OpenRouteService, Tagesübersicht.
- 2026-10-08: Reisen mit anderen teilen, kompakte Routenübersicht, Erkundungstage.
- 2026-10-09: Mautstrecken mit geschätzten Kosten (Beta).
- 2026-11-01: Reise und jeden Fahrtag in Google Maps öffnen; Links zum ADAC für die Maut.
- 2026-11-01: Stopps per Drag and Drop umsortieren.
- 2026-11-01: Ladestationen entlang der Route (Open Charge Map), Schnelllader mit Link zu Google Maps.
- 2026-12-09: Anzahl der Nächte je Aufenthalt in der Tagesübersicht.
- 2026-12-09: Unterkunft je Etappenziel: Name, Adresse, Buchungslink, Check-in und -out, Preis, Buchungsnummer,
  Telefon.
- 2026-12-26: Kostenrechner für gemeinsame Ausgaben einer Reise.
- 2026-12-27: Strecke auf Touch-Geräten mit dem Finger verlegen.
- 2026-12-27: Button „Navigieren“ zur Unterkunft mit Google Maps.
- 2026-12-29: Als App installierbar (PWA); zuvor geöffnete Seiten bleiben ohne Netz lesbar.
- 2026-12-29: Neue Ausgaben auch ohne Netz erfassen; sie warten auf dem Gerät und werden genau einmal gesendet.
- 2026-12-29: Unterkünfte mit Preis als Vorschlag in die Kosten übernehmen.
- 2026-12-29: Dunkelmodus nach Systemeinstellung, umschaltbar (Automatisch, Hell, Dunkel) auf „Meine Reisen“.
- 2026-12-29: Feste Leiste unten am Handy (Planung, Tage, Kosten), mit dem Daumen erreichbar; sie macht der
  Tastatur Platz. Am PC bleiben die Links oben.
- 2026-12-29: „Heute“-Ansicht während der Reise: Ziel, Strecke, Unterkunft mit Check-in, Buchungsnummer, Telefon,
  „Navigieren“, „Ausgabe eintragen“ und ein Ausblick auf morgen. Läuft eine Reise, öffnet die App beim Start dort.
- 2026-12-29: „Rückgängig“ für 8 Sekunden nach dem Löschen oder Verschieben eines Orts und nach dem Löschen einer
  Ausgabe; die Rückfrage vorher entfällt. Wiederhergestellt wird alles (Reihenfolge, Notizen, Unterkunft,
  Aufteilung). Eine ganze Reise löschen fragt weiterhin vorher.
- 2026-12-29: Ein wiederhergestellter Ort, dessen Unterkunft schon in die Kosten übernommen war, bekommt seine alte
  Nummer zurück; die Unterkunft erscheint so nicht noch einmal als Vorschlag.
- 2026-12-29: Ausgaben schneller eintragen: der Betrag steht vorn und hat beim Öffnen den Cursor, Knöpfe für häufige
  Ausgaben (Tanken, Laden, Essen, Einkauf, Parken, Eintritt) füllen „Wofür“, und wer ausgelegt hat und die
  Aufteilung stehen wie bei der letzten Ausgabe vorausgewählt (sichtbar und änderbar).
- 2026-12-29: Routet OpenRouteService nicht (Tageskontingent aufgebraucht, Ausfall), rechnet OSRM die Route als
  Ersatz, und die Planung sagt es: „Routing-Kontingent für heute aufgebraucht, ab 1 Uhr wieder“ bzw. „Routing
  gerade nicht erreichbar, Ersatzdienst wird genutzt“. Bisher kam statt einer Route nur die Fehlermeldung von ORS.
- 2026-12-29: Tests und Typprüfung (`npm test`, `npm run check`) laufen bei jedem Push auf `main` und bei Pull
  Requests auf GitHub.
- 2026-12-29: Exportieren in der Tagesübersicht: Kalender (.ics) mit Fahr- und Erkundungstagen, Check-in und
  Check-out; Route fürs Navi (.gpx) mit einem Abschnitt je Fahrtag und allen Zielen.
- 2026-12-29: Buchungen, Stufe 1 ohne Oberfläche: Tabellen `trip_bookings` und `trip_booking_files` (in
  `setup-db`), Schnittstelle zum Laden, Anlegen, Ändern und Löschen, Tag einer Buchung aus dem Plan,
  Verschiebe-Erkennung und offene Buchungen für „Was fehlt noch?“. Plan in [docs/buchungen.md](docs/buchungen.md).
- 2026-12-29: Buchungen in der Oberfläche: in der Planung beim Ort anlegen (nur Name und Tag, der Rest beim
  Antippen: Art, Uhrzeit, Personen, Preis, Buchungsnummer, Link, Notiz, Status, eigene Adresse mit Vorschlägen).
  Tagesübersicht und „Heute“ zeigen sie nach Uhrzeit mit Status, Buchungsnummer, Link und „Navigieren“; hat sich
  der Tag seit dem Buchen verschoben, kommt ein Hinweis mit „Datum übernehmen“. Offene und verschobene Buchungen
  stehen in „Was fehlt noch?“, gebuchte mit Preis als Vorschlag in den Kosten, mit eigener Adresse als Pin auf der
  Karte. Sie werden mitgedruckt und sind offline lesbar. Löschen einer Buchung und „Rückgängig“ nach dem Löschen
  eines Orts stellen sie wieder her.
- 2026-12-29: Gebuchte Buchungen stehen im Kalender-Export: mit Uhrzeit als Termin (ohne Ende eine Stunde),
  ohne Uhrzeit ganztägig, mit Buchungsnummer, Personen, Link und Notiz.
- 2026-12-29: Tickets an Buchungen (PDF, JPG, PNG bis 10 MB, privat bei Vercel Blob): hochladen oder am Handy
  fotografieren, in der Tagesübersicht und in „Heute“ mit „Ticket öffnen“, auch offline. Ein täglicher
  Aufräumlauf löscht Dateien ohne Buchung nach 24 Stunden.
- 2026-12-29: Tickets öffnen sich in der App statt als Download, auch auf Android und offline: PDFs (pdf.js) und
  Bilder, Zoom mit zwei Fingern, Doppeltipp oder + und −, wischen zum nächsten Ticket, „Hell“ für QR-Codes an der
  Kasse (weißer Hintergrund, Bildschirm bleibt an), Teilen oder Herunterladen. „Zurück“ schließt die Ansicht.
- 2026-12-29: Eigener Knopf „⬇ Herunterladen“ in der Ticket-Ansicht, auf allen Geräten und auch offline (aus der
  schon geladenen Datei). „Teilen“ erscheint nur noch, wo das Gerät Dateien teilen kann.
- 2026-12-29: Buchung aus einer Bestätigungsmail anlegen: auf der Buchungsseite „✉ Aus Mail importieren“, eine
  .eml-Datei wählen oder hineinziehen oder den Text einfügen. Die App schlägt Name, Tag, Uhrzeit, Personen, Preis,
  Buchungsnummer, Link, Adresse und Notiz vor; PDF-Anhänge und Bilder mit QR- oder Barcode werden als Tickets
  vorgeschlagen (Codes scharf neu gezeichnet). Gespeichert wird erst nach dem Prüfen, die Mail verlässt das Gerät nicht.
- 2026-12-29: Parken und ZTL bei der Unterkunft: Art des Parkplatzes, Kosten pro Nacht, eigene Parkadresse (Route und
  „Navigieren“ führen dann dorthin) und Notiz; ZTL-Hinweis für Etappenziele in Italien, „Kennzeichen noch nicht
  gemeldet“ unter „Was fehlt noch?“. Braucht neue Spalten (`npm run setup-db`).
- 2026-12-29: Mitplaner per Einladungslink (7 Tage, mehrfach nutzbar, zurückziehbar); nach Anmelden oder
  Registrieren geht es zurück zum Link.
- 2026-12-29: Konto-Seite: Passwort ändern (andere Geräte werden abgemeldet), Konto löschen mit Übergabe der
  eigenen Reisen an einen Mitplaner. Mit eigenen Ausgaben in einer bleibenden Reise geht das Löschen nicht.
- 2026-12-29: Admin-Seite (`ADMIN_USERNAMES`): vorläufiges Passwort für einen Nutzer setzen, der danach ein
  eigenes wählen muss.
- 2026-12-29: Anmeldebremse: 5 falsche Passwörter sperren einen Benutzernamen 15 Minuten, dazu Grenzen je
  Adresse für Anmelden und Registrieren. Braucht neue Tabellen (`npm run setup-db`).

### Geändert

- 2027-01-01: Kopf der Tagesübersicht kompakter: Zeitraum direkt unter dem Namen, am Handy die Zahlen als Zeile
  („2.193 km · 23:03 h Fahrzeit · 4 Fahrtage …“), Maut und Unterkünfte enger und die Links kurz nebeneinander
  („🧭 Google Maps“, „🟡 ADAC“).
- 2026-12-30: Startseite: das Logo ist größer (64 px, am Handy 48 px) und steht neben Titel und Begrüßung.
- 2026-11-01: Mautschätzung robuster und am ADAC kalibriert.
- 2026-11-02: Ladestationen zeigen standardmäßig nur Schnelllader (ab 50 kW).
- 2026-12-09: OpenRouteService wird über api.heigit.org abgefragt.
- 2026-12-27: Kosten werden zwischen den Mitgliedern der Reise (mit Login) abgerechnet statt mit frei
  eingetragenen Namen.
- 2026-12-27: Kosten: Datum einer neuen Ausgabe ist heute; Aufteilung in Prozent statt in Anteilen; kompakteres
  Layout; Formular wird beim Öffnen angesprungen.
- 2026-12-27: Planung und alle anderen Seiten am Handy bedienbar (größere Tippflächen und Eingabefelder).
- 2026-12-27: Die Route führt bis zur Unterkunft statt in die Ortsmitte.
- 2026-12-29: Einheitliche, ruhigere Gestaltung auf allen Seiten (gemeinsame Farben, Radien, Schatten); Texte mit
  ausreichendem Kontrast, sichtbarer Fokus bei Tastaturbedienung.
- 2026-12-29: Druckansicht überarbeitet: immer hell mit schwarzer Schrift, ohne Knöpfe, Formulare und Leisten, Tage
  werden nicht zerrissen. Tagesübersicht mit kompaktem Kopf und Telefon als Text statt Link; der Streckenstreifen
  nur bei Reisen bis 7 Tage und für A4 angeordnet, auch vom Handy aus. Kosten mit Abrechnung und allen Ausgaben als
  Tabelle (Kopf auf jeder Seite); Planung als Ortsliste statt Karte; „Heute“ ohne Knöpfe. Kosten haben jetzt
  einen Knopf „🖨 Drucken“.
- 2026-12-29: „🖨 Drucken“ fragt zuerst, was gedruckt wird: Tagesübersicht (alle Tage oder von/bis; Zwischenziele,
  Unterkunft, Buchungsnummer und Telefon, Preise und Maut, Notizen einzeln), Abrechnung und Ausgabenliste; alles
  in einem Druck. Die Auswahl wird auf dem Gerät gemerkt; Strg+P druckt weiter die ganze Seite.
- 2026-12-29: „Was fehlt noch?“ in der Planung: fehlende Unterkunft, Adresse ohne Kartenpunkt, fehlender Preis und
  Fahrtage über 8 Stunden. Ein Tipp springt zum Ort, ✕ blendet einen Punkt auf diesem Gerät aus.
- 2026-12-29: Planung am Handy: die Karte füllt den Bildschirm, die Ortsliste liegt als Blatt darüber und lässt
  sich am Griff in drei Stufen ziehen oder antippen (auch mit Pfeiltasten). Ein Ort auf der Karte zieht die Liste
  auf und zeigt ihn. Startdatum und Optionen stehen in einer Zeile zum Aufklappen, die Gesamtstrecke am Ende der
  Liste. Am PC bleibt alles, wie es war.
- 2026-12-29: Kartenkacheln kommen von `tile.openstreetmap.org` statt von `a.`/`b.`/`c.`, wie OpenStreetMap es
  empfiehlt.
- 2026-12-29: Login-Tokens stehen nur noch als SHA-256-Hash in der Datenbank. Nach dem Update meldet sich
  jeder einmal neu an.
- 2026-12-29: Buchungen haben eine eigene Seite „🎫 Buchungen“ in der Leiste: anlegen mit Name und Reisetag, der Ort
  kommt aus dem Tag (am Fahrtag das Ziel, umstellbar auf Zwischenziel oder Start), Liste nach Tagen, offene
  markiert. In der Planung steht am Ort nur noch ein Link „🎫 n Buchungen“.
- 2026-12-29: Unterkünfte stehen auf der Seite „🎫 Buchungen“ am Ankunftstag, zusammen mit den Buchungen, und
  werden dort bearbeitet (mit Parken und ZTL); fehlt eine, steht dort „Unterkunft fehlt“. In der Planung steht am
  Etappenziel nur noch eine Zeile wie „🛏️ Hotel Roma, 2 Nächte →“ mit „Navigieren“ und ggf. „🚫 ZTL“. Gespeichert
  bleibt die Unterkunft am Ort; Route, Kosten, Tagesübersicht, „Heute“ und Exporte ändern sich nicht. Die Punkte
  zur Unterkunft in „Was fehlt noch?“ führen auf die Buchungsseite.
- 2026-12-29: Bestätigungen von Unterkünften (PDF, JPG, PNG) hochladen, ansehen und offline öffnen wie Tickets,
  auf der Buchungsseite und in „Heute“. Braucht `npm run setup-db` (neue Spalte `stop_id` in
  `trip_booking_files`); ohne läuft die App wie bisher.
- 2026-12-29: Buchungsseite: Antippen einer Buchung oder Unterkunft zeigt den Stand zum Lesen (alle eingetragenen
  Felder, Buchungsnummer zum Kopieren, Link und Telefon antippbar, Tickets und Bestätigungen zum Öffnen,
  „Navigieren“); erst „✏ Bearbeiten“ öffnet das Formular, „✓ Fertig“ führt zurück. Neue Buchungen und eine fehlende
  Unterkunft öffnen gleich das Formular. Löschen und „Unterkunft leeren“ gibt es nur beim Bearbeiten.
- 2026-12-29: Tagesköpfe auf der Buchungsseite und in der Tagesübersicht: das Datum groß („Mi, 14. Juli“), „Tag 3 ·
  Ort“ klein darunter oder daneben, am heutigen Tag ein Etikett „Heute“.
- 2026-12-29: Buchungsseite: das Formular zum Anlegen ist zugeklappt; „+ Buchung“ (neben „✉ Mail-Import“) öffnet es,
  „Abbrechen“ oder Anlegen klappt es wieder zu, die neue Buchung steht dann offen in der Liste.
- 2026-12-29: Buchungsseite: nur noch ein Knopf „+ Buchung“; er klappt die Auswahl „✏️ Von Hand eintragen“ oder
  „✉️ Aus Mail importieren“ auf. Der eigene Knopf „✉ Mail-Import“ entfällt.
- 2026-12-29: Buchungsseite: eine aufgeklappte Buchung oder Unterkunft (auch im Formular oder per Sprung aus der
  Planung) wird so gescrollt, dass ihr Kopf oben steht; ist sie schon ganz zu sehen, bleibt die Seite stehen.
- 2026-12-29: Kosten: Namen der Ausgaben und Vorschläge stehen ganz da und brechen um; Datum, wer und für wen samt
  den Knöpfen stehen in einer zweiten Zeile. Auch die Orte in der Planung werden nicht mehr abgeschnitten.
- 2026-12-29: Anlegen und Bearbeiten im Popup: am Handy ein Blatt über fast den ganzen Bildschirm, am PC ein
  Dialog. Oben steht „✏️ Du bearbeitest: …“ oder „➕ Neue …“ mit „✓ Fertig“ oder „✕“; „Zurück“ und Esc schließen,
  Tippen daneben nicht. Wer Eingaben verwerfen würde, wird kurz gefragt. Danach springt die Liste zum Eintrag und
  hebt ihn kurz hervor. Buchungsseite: „+ Buchung“ (von Hand oder aus Mail), Buchung bearbeiten, Unterkunft
  bearbeiten. Kosten: neue, wartende und gespeicherte Ausgaben. Planung: ein ausgewählter Ort zeigt Notizen,
  Unterkunft und Buchungen, „✏️ Bearbeiten“ öffnet das Popup; „👥 Teilen“ und am Handy „⚙️ Einstellungen“ öffnen
  ebenfalls ein Popup. „+ Neue Reise“ und „Was drucken?“ stehen im selben Popup.
- 2026-12-29: Rückfragen im eigenen kleinen Dialog statt im Fenster des Browsers: Titel, ein Satz, „Abbrechen“ und
  ein Knopf, der sagt, was passiert (rot, wenn es endgültig ist); „Zurück“ und Esc brechen ab. Für Mitglied
  entfernen, Reise verlassen und löschen, Einladungslink neu erzeugen oder zurückziehen, Abmelden mit wartenden
  Ausgaben, Konto löschen und vorläufiges Passwort (Admin).
- 2026-12-29: Ohne Rückfrage, dafür mit „Rückgängig“: Ticket oder Bestätigung löschen, wartende Ausgabe verwerfen,
  Ausgleich als bezahlt eintragen, alle gezogenen Wegpunkte entfernen. Ein gelöschtes Ticket bleibt dazu bis zum
  täglichen Aufräumlauf im Speicher.
- 2026-12-29: Liegt ein Adressvorschlag für Unterkunft oder Parkplatz weit vom Ort entfernt, steht ein Hinweis mit
  „Trotzdem übernehmen“ unter dem Feld statt einer Rückfrage.
- 2026-12-29: Bearbeiten im Popup (Buchung, Unterkunft mit Parken und ZTL, Ort, Reise-Einstellungen) ändert erst
  einen Entwurf: „Speichern“ schickt nur die geänderten Felder, „Abbrechen“, ✕, Esc und „Zurück“ verwerfen sie (mit
  Rückfrage, wenn etwas geändert wurde). Neu hochgeladene Tickets werden beim Verwerfen wieder entfernt; Löschen
  eines Tickets gilt sofort, mit „Rückgängig“.
- 2026-12-29: Im Popup steht der Name einer Buchung (neu, bearbeiten, aus Mail), einer Unterkunft und einer Ausgabe
  immer in einer eigenen Zeile über die ganze Breite; ein langer Name bricht um, das Feld wächst mit.
- 2026-12-30: In Popups springt Enter (am Handy „Weiter“) zum nächsten Feld in der sichtbaren Reihenfolge; beim
  letzten Feld schließt sich die Tastatur, gespeichert wird nichts. Nur „Teilen“ fügt mit Enter wie bisher hinzu.
  Mehrzeilige Notizen behalten Enter als Zeilenumbruch.

### Behoben

- 2026-10-08: Routing mit OpenRouteService schlug mit „unerwartete Antwort“ fehl.
- 2026-12-27: Ein angetippter Adressvorschlag der Unterkunft wurde am Handy vom getippten Text überschrieben.
- 2026-12-29: Mit Parkplatz sagt die Planung „Route führt bis zum Parkplatz“ statt „bis zur Unterkunft“.
- 2026-12-29: Popups scrollen nie mehr waagerecht und haben nur noch eine Scrollleiste: die Felder der Ausgabe waren am PC
  breiter als das Popup, und der Rahmen des Popups konnte bei skalierter Anzeige selbst scrollen.
- 2026-12-29: Die Zahl der Buchungen zählt die Hotels mit (jedes Etappenziel mit eingetragener Unterkunft):
  „3 Buchungen · 4 Hotels“ auf der Buchungsseite und am Ort in der Planung, die Summe im Badge am Ort. Mit dem
  Filter auf einen Ort passen Zahl und „offen“ zum Gefilterten.
- 2027-01-01: Handy, Planung: Nach dem Neuladen lag das Ende der Ortsliste (das Ziel in der Gesamtstrecke)
  manchmal unter der Leiste unten. Die Planung endet jetzt an der gemessenen Oberkante der Leiste statt an 100dvh.

## Siehe auch

- [README](README.md)
- [Plan](docs/plan.md)
