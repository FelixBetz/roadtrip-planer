# Roadtrip-Planer

Planer für mehrtägige Auto-Roadtrips (z.B. Ulm → Bozen → Bologna → Rom → Ulm).
Gleicher Tech-Stack wie der [Routenplaner](https://github.com/FelixBetz/Routenplaner):
SvelteKit 5 + TypeScript, Leaflet/OpenStreetMap, Neon Postgres, Hosting auf Vercel.

## Wo finde ich was

- [docs/plan.md](docs/plan.md): aktueller Stand, Entscheidungen, offene Punkte
- [CHANGELOG.md](CHANGELOG.md): was sich wann geändert hat

## Features

- **Strecke von A nach B (und zurück)**: Orte suchen und anhängen, die Autoroute wird automatisch berechnet
  (km + Fahrzeit pro Abschnitt). „↩ Zurück zum Start“ macht daraus eine Rundreise.
- **Etappenziele** (🏨 Übernachtung) teilen die Strecke in Fahrtage. Pro Etappenziel: Notizen, Ruhetage
  und Programm für die Ruhetage.
- **Zwischenziele** (📍 Sehenswürdigkeit, z.B. Verona auf Bozen → Bologna): Fahrzeit ab dem letzten Halt,
  geplante Aufenthaltsdauer, Notizen.
- **Route anpassen per Drag & Drop**: Strecke auf der Karte packen und auf die gewünschte Straße ziehen.
  Dabei entsteht ein unsichtbarer Wegpunkt (verschiebbar, Doppelklick entfernt ihn).
- **Klick auf die Strecke** fügt an dieser Stelle ein Etappen- oder Zwischenziel ein.
- **Autobahn meiden / Maut meiden** pro Reise.
- **Schematische Gesamtstrecke**: horizontale Leiste von Start bis Ziel mit allen Markern, Tagen,
  km und Fahrzeiten.
- **Tagesübersicht** (`/trip/[id]/summary`): Tag für Tag mit Datum, Fahrtagen, Ruhetagen,
  Zwischenzielen und Notizen, druckbar.
- **Exportieren** (Knopf in der Tagesübersicht):
  - **Kalender (.ics)**: Fahr- und Erkundungstage als ganztägige Termine, Check-in und Check-out der Unterkunft
    mit Uhrzeit. Auf Android und iPhone die Datei öffnen und mit der Kalender-App importieren; ein erneuter
    Import aktualisiert die Termine statt sie zu verdoppeln. Braucht ein Startdatum.
  - **Kalender abonnieren** (Beta): geheimer Link je Person und Reise (`/cal/<token>.ics`), der Kalender aktualisiert
    sich dann von selbst (Google alle paar Stunden bis einmal am Tag). Knopf „In Google Kalender abonnieren“
    am PC öffnen; Google kann Abos nur im Browser hinzufügen, danach erscheint der Kalender in der App am
    Handy. Buchungsnummern und Buchungslinks stehen nur drin, wenn man das beim Erzeugen ankreuzt. Neu
    erzeugen macht den alten Link ungültig, „Abschalten“ löscht ihn.
  - **Route fürs Navi (.gpx)**: ein Track mit einem Abschnitt je Fahrtag und alle Etappen- und Zwischenziele,
    z.B. für OsmAnd, Garmin oder Kurviger. Mit `?tag=<n>` an der Adresse nur dieser Fahrtag.
- **Gemeinsam planen**: „👥 Teilen“ auf der Planungsseite gibt eine Reise für andere registrierte Nutzer
  frei. Alle Mitglieder können mitplanen; die Seite holt alle paar Sekunden den aktuellen Stand.
  Ändern zwei gleichzeitig die Route, wird die zweite Änderung abgelehnt statt die erste zu überschreiben.
- **Als App installierbar (PWA)**: iPhone in Safari über Teilen → „Zum Home-Bildschirm“, Android in Chrome
  über das Menü → „App installieren“. Ohne Netz bleiben zuvor geöffnete Seiten lesbar, mit dem Hinweis
  „Offline, Stand von …“; Bearbeiten ist dann gesperrt. Beim Abmelden werden die gespeicherten Seiten gelöscht.
  Neue Ausgaben lassen sich auch ohne Netz erfassen: sie warten auf dem Gerät („⏳ Wartet auf Netz“) und
  werden gesendet, sobald wieder Netz da ist; der Server legt jede nur einmal an.
- **Hell, dunkel oder automatisch** (wie das System), umschaltbar auf „Meine Reisen“; gedruckt wird immer hell.
- **Leiste unten am Handy**: Planung, Tage und Kosten mit dem Daumen erreichbar; am PC stehen die Links oben.
- **„Heute“ während der Reise** (`/trip/<id>/today`): der heutige Tag mit Unterkunft, „Navigieren“ und
  „Ausgabe eintragen“, dazu ein Ausblick auf morgen. Läuft eine Reise (Datum des Geräts), öffnet die App beim
  Start einmal je Sitzung dort; „Meine Reisen“ bleibt über den Link oben erreichbar.
- **Parken und ZTL** je Unterkunft: Parkplatz (am Hotel, öffentlich, keiner), Kosten pro Nacht, eigene
  Parkadresse mit Adresssuche und Notiz. Hat der Parkplatz Koordinaten, enden Route und „Navigieren“ dort statt an
  der Unterkunft. In Italien erklärt ein Hinweis die ZTL (Zufahrtsverbot in Altstädten); „liegt in einer ZTL“ ohne
  „Kennzeichen gemeldet“ steht unter „Was fehlt noch?“. Parken steht auch in Tagesübersicht, „Heute“ und Kalender.
- **Mitplaner per Link einladen**: Im Teilen-Dialog erzeugt der Besitzer einen Einladungslink (7 Tage gültig,
  für beliebig viele Personen, jederzeit zurückziehbar). Wer ihn öffnet, meldet sich an oder registriert sich
  und plant nach einem Tipp auf „Mitplanen“ mit.
- **Konto**: Passwort ändern (meldet alle anderen Geräte ab) und Konto löschen. Eigene Reisen gehen dabei an
  einen Mitplaner, Reisen ohne Mitplaner werden gelöscht; vorher steht da, was mit welcher Reise passiert.
- **Unterkünfte in die Kosten übernehmen**: Unterkünfte mit Preis erscheinen auf der Kosten-Seite als
  Vorschlag; „Übernehmen“ füllt das Formular vor. Jede Unterkunft lässt sich nur einmal übernehmen
  (feste ID je Ort), ändert sich der Preis später, zeigt die Ausgabe den neuen Preis als Hinweis.

## Einrichtung

```sh
npm install
cp .env.example .env   # DATABASE_URL und ORS_API_KEY eintragen
npm run setup-db       # Tabellen anlegen
npm run dev
```

### Datenbank

Am einfachsten ein neues Neon-Projekt (oder einen neuen Branch) anlegen. Die Tabellen `users` und
`auth_sessions` stammen vom Routenplaner, sind aber nicht mehr gleich: `auth_sessions.token` enthält hier
den Hash des Tokens, und das Löschen eines Kontos löscht die Zeile in `users`. Darum eine eigene Datenbank
verwenden, nicht die des Routenplaners.

`npm run setup-db` kann gefahrlos erneut laufen: es legt fehlende Tabellen und Spalten an und lässt
bestehende Daten in Ruhe. Nach einem Update (z.B. für „Gemeinsam planen“) einfach nochmal ausführen. Am Ende
listet es, welche Tabellen und Spalten neu dazukamen.

Ohne PC geht das auch über GitHub Actions: unter Actions den Workflow „Datenbank aktualisieren“ wählen, „Run
workflow“, den Branch eintragen (Standard `main`) und starten. Er braucht das Repo-Secret `DATABASE_URL` (Settings >
Secrets and variables > Actions) und läuft nur von Hand, nie automatisch.

### Sicherheit

- Passwörter mit scrypt; in `auth_sessions` und `trip_invites` steht nur der SHA-256-Hash des Tokens.
- Anmeldebremse (gezählt in `auth_attempts`, weil Vercel sich zwischen Aufrufen nichts merkt): 5 falsche
  Passwörter sperren einen Benutzernamen 15 Minuten; 30 Fehlversuche in 15 Minuten sperren eine Adresse;
  höchstens 5 Registrierungsversuche pro Stunde und Adresse. Die Meldung nennt die Uhrzeit, ab der es
  wieder geht, und verrät nicht, ob es einen Benutzernamen gibt.
- Passwort vergessen: Es gibt keine E-Mail. Admins (`ADMIN_USERNAMES` in `.env`, kommagetrennt) setzen unter
  `/admin` ein vorläufiges Passwort; das meldet den Nutzer überall ab, und beim nächsten Besuch muss er ein
  eigenes wählen. Für alle anderen gibt es `/admin` nicht (404).
- Ohne Anmeldung erreichbar sind nur `/login`, `/register`, `/api/cron/` (prüft selbst `CRON_SECRET`) und
  `/cal/` (Kalender-Abo, der Token im Pfad ist die Anmeldung).
- Kalender-Abo: in `trip_calendar_feeds` steht der Token lesbar (damit man den Link jederzeit wieder kopieren
  kann; er gibt nur die Termine dieser Reise frei), gesucht wird über seinen SHA-256-Hash. Der Link liefert nur, solange
  die Person Besitzer oder Mitplaner der Reise ist; sonst, und bei unbekanntem Token, 404. Buchungsnummern
  und Buchungslinks nur, wenn beim Erzeugen gewählt.

### Routing (OpenRouteService)

Kostenlosen API-Key holen: <https://openrouteservice.org/dev/#/signup> (2.000 Routen/Tag) und als
`ORS_API_KEY` eintragen. Ohne Key nutzt die App den öffentlichen OSRM-Demo-Server und Photon für die
Ortssuche. Das reicht zum Ausprobieren, aber „Autobahn/Maut meiden“ wird dort nicht zuverlässig
unterstützt.

### Ladestationen (Open Charge Map)

Optional: kostenlosen Key auf <https://openchargemap.org> holen (Konto anlegen → My Apps) und als
`OCM_API_KEY` eintragen. Dann kann man auf der Karte Ladestationen für E-Autos entlang der Route
einblenden (bis 2 km neben der Strecke, wahlweise nur Schnelllader ab 50 kW).

### Wetter (Open-Meteo)

Ohne Einrichtung: Tagesübersicht und „Heute“ zeigen für die nächsten 16 Tage die Vorhersage am Etappenziel
bzw. am Ort des Erkundungstags, bei Zwischenzielen zur ungefähren Ankunft; Tippen zeigt sie nach Uhrzeit. Der Browser holt die Daten direkt von <https://open-meteo.com> (ohne Key, bis
10.000 Abfragen am Tag je IP; nicht über den Server, weil sich dort viele die IP teilen; eine Stunde im Gerät
zwischengespeichert). Die freie API ist nur für
nicht-kommerzielle Nutzung; die Quelle steht unter der Vorhersage (CC BY 4.0).

### Tickets (Vercel Blob)

Optional: Tickets (PDF, JPG, PNG bis 10 MB) an Buchungen hängen. Dazu in Vercel unter Storage einen
Blob-Store mit Zugriff **privat** anlegen und mit dem Projekt verbinden; Vercel setzt dann
`BLOB_READ_WRITE_TOKEN`. Für lokal den Wert in `.env` eintragen. Ohne Token läuft die App normal, nur
ohne Tickets. `CRON_SECRET` schützt den täglichen Aufräumlauf (`vercel.json`), der Dateien ohne
Buchung nach 24 Stunden löscht. Hintergrund in [docs/buchungen.md](docs/buchungen.md).

### Push-Benachrichtigungen

Optional: Nachrichten aufs Handy während der Reise, morgens der Tagesüberblick, abends was für morgen noch
offen ist. Dazu ein Schlüsselpaar mit `npx web-push generate-vapid-keys` erzeugen und `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` sowie `VAPID_SUBJECT` (`mailto:` mit einer eigenen Adresse) setzen, dazu `CRON_SECRET`.
Ohne die Schlüssel fehlt die Einstellung auf der Konto-Seite. Gesendet wird von den Cron-Läufen
`/api/cron/morning` und `/api/cron/evening` (`vercel.json`; im Hobby-Tarif einmal täglich, irgendwann in der
angegebenen Stunde UTC). Die Erinnerung 2 Stunden vor einer Buchung braucht einen Lauf alle 5 Minuten; den
erlaubt der Hobby-Tarif nicht, deshalb ruft ein eigener Server `/api/cron/reminders` per crontab auf:

```
*/5 * * * * curl -fsS -m 60 -H "Authorization: Bearer <CRON_SECRET>" https://roadtrip.felix-betz.de/api/cron/reminders > /dev/null
```

## Deployment (Vercel)

Wie beim Routenplaner: Repo in Vercel importieren und die Umgebungsvariablen `DATABASE_URL` und
`ORS_API_KEY` setzen (optional `OCM_API_KEY`, für Tickets `BLOB_READ_WRITE_TOKEN` und `CRON_SECRET`, für Benachrichtigungen `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` und `CRON_SECRET`, für scharfe Satellitenbilder von Esri `PUBLIC_ARCGIS_API_KEY`, sonst Sentinel-2). `@sveltejs/adapter-vercel` ist bereits konfiguriert.

## Projektstruktur

```
src/lib/
  db.ts                     Neon-Zugriff (Users, Sessions, Trips, Stops, Route-Cache)
  plan.ts                   Tagesplanung aus Stopps + Route ableiten, Formatierung
  server/routing.ts         ORS/OSRM-Routing, Geocoding
  server/trip.ts            Berechtigung (Besitzer/Mitglied) + Route neu berechnen, wenn Stopps sich ändern
  components/TripMap.svelte Leaflet-Karte inkl. Drag & Drop
  components/RouteStrip.svelte  schematische Gesamtstrecke
  pwa.ts                    Regeln des Service Workers (was offline aufgehoben wird)
  offline.svelte.ts         Offline-Zustand der Seite, Cache beim Abmelden leeren
  theme.ts                  Hell/Dunkel/Automatisch (Wahl auf dem Gerät)
  tripNav.ts                Leiste unten am Handy (Einträge, Platz für die Tastatur)
  today.ts                  Welcher Reisetag ist heute, läuft gerade eine Reise
  undo.ts                   Rückgängig: alten Stand von Orten und Ausgaben wiederherstellen
  undoToast.svelte.ts       Hinweis „… gelöscht · Rückgängig“
  quickExpense.ts           Ausgaben schneller: häufige Titel, Aufteilung wie zuletzt
  printOptions.ts           Auswahl beim Drucken (Teile, Tage, was je Tag), gemerkt auf dem Gerät
  printNow.ts               Mit Auswahl drucken, auch nach Wechsel auf die andere Seite
  gaps.ts                   „Was fehlt noch?“: Lücken der Planung
  push.ts                   Text der Benachrichtigungen (morgens Tagesüberblick, abends offene Punkte)
  server/push.ts            Push-Abos, Senden (web-push), tägliche Läufe
src/app.css                 Gemeinsame Gestaltung: Farben, Abstände, Radien, hell und dunkel
src/service-worker.ts       Service Worker: App-Dateien, Seiten ohne Netz, Kartenkacheln, Benachrichtigungen
src/routes/
  trip/[id]/                Planung (Karte + Stopp-Liste)
  trip/[id]/summary/        Tagesübersicht
  api/trips/[id]/...        GET Stand (Abgleich), PATCH Reise, PUT Stopps, PATCH einzelner Stopp,
                            members (Teilen)
static/manifest.webmanifest App-Manifest; die Icons in static/icons/ erzeugt scripts/make-icons.ps1
  api/geocode/...           Ortssuche + Reverse-Geocoding
  api/push/                 Benachrichtigungen auf diesem Gerät (ein-/ausschalten, Schalter, Test)
  api/cron/                 Läufe (tickets, morning, evening; reminders vom eigenen Server), geschützt mit CRON_SECRET
```
