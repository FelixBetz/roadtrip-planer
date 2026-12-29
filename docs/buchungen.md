[README](../README.md) > [Plan](plan.md) > Buchungen

# Plan: Buchungen (Events, Tickets)

Stand 2026-12-29, mit Felix abgestimmt. Stufe 1 und Stufe 2 sind umgesetzt; Stufe 3 (Tickets) ist
gebaut und wartet auf den Blob-Store in Vercel.

## Ziel
Museen, Führungen, Konzerte, Fähren, Restaurants usw. an der Reise festhalten, damit man unterwegs Uhrzeit, Buchungsnummer und Ticket sofort parat hat, auch offline. Grundsatz: Bedienbarkeit vor Aussehen.

## Was eine Buchung ist
- Hängt immer an einem Ort der Reise (Etappenziel oder Zwischenziel) und an einem Tag.
  Bei einem Etappenziel mit Ruhetagen wählt man, an welchem Tag (Ankunftstag oder Ruhetag 1..n).
- Optional eine eigene Adresse (z.B. „Uffizien, Florenz“). Die gilt nur für Navi und Karte und ändert die Route nicht.
- Felder: Name, Art (Museum, Führung, Event, Fähre, Restaurant, Sonstiges), Uhrzeit von und bis (optional),
  Anzahl Personen, Preis, Buchungsnummer, Link, Notiz, Status (Idee, noch buchen, gebucht), Ticket-Dateien.

## Datenmodell (neue Tabellen, `setup-db` nur mit Felix' OK)
`trip_bookings`
- id, trip_id → trips (ON DELETE CASCADE), stop_id → trip_stops (ON DELETE CASCADE)
- day_offset INTEGER (0 = Ankunftstag am Ort, 1..n = Ruhetag n)
- planned_date TEXT: Datum zum Zeitpunkt der Buchung, für die Verschiebe-Warnung
- title, kind, start_time, end_time, people, price_cents, booking_ref, url, notes, status
- address, lat, lon (optional, nur Navi/Karte)
- created_by, updated_at

`trip_booking_files`
- id, booking_id → trip_bookings (ON DELETE CASCADE), blob_path, filename, mime, size_bytes, created_at

Der Tag wird wie heute aus Startdatum, Etappen und Ruhetagen berechnet (`plan.ts`). `planned_date` dient nur dem Abgleich.

## Tickets (Vercel Blob, privat)
- Privater Blob-Store, Upload per Client-Upload (keine Transferkosten). Erlaubt: PDF, PNG, JPG, max. 10 MB pro Datei.
- Ausliefern nur über eine eigene Route, die prüft, ob die Person Mitglied der Reise ist. Keine öffentlichen URLs.
- Ein Ticket löschen löscht Zeile und Blob sofort. Alle anderen Wege (Buchung, Ort, Reise, Konto) löschen nur die
  Zeilen; ein täglicher Aufräumlauf (Vercel Cron, `CRON_SECRET`) löscht Blobs ohne Zeile, die älter als 24 Stunden
  sind. So bringt „Rückgängig“ die Tickets einer gelöschten Buchung mit zurück.
- Grenzen: 10 MB je Datei, 5 Tickets je Buchung, 100 MB je Reise, 200 MB je Besitzer (jeder kann sich registrieren).
- Ablauf: Der Server gibt ein Upload-Token für genau einen Pfad `trips/<Reise>/bookings/<Buchung>/<uuid>-<Name>`,
  Typ und Größe (10 Minuten gültig). Nach dem Upload meldet das Gerät die Datei; der Server prüft sie im Speicher
  (`head`) und trägt sie erst dann ein.
- Hobby-Grenze 1 GB (etwa 5.000 Tickets). Bei Überschreitung ist Blob 30 Tage gesperrt; die App zeigt dann einen klaren Hinweis.
- Neue Umgebungsvariablen `BLOB_READ_WRITE_TOKEN` (Vercel: Storage → Blob anlegen und mit dem Projekt verbinden)
  und `CRON_SECRET`. Ohne Token läuft die App ohne Tickets.
- Hängt am Sicherheitskonzept (Zugriffsschutz), wird dort mit besprochen.

## Import aus Bestätigungsmails
- Auf der Buchungsseite „✉ Aus Mail importieren“: .eml wählen oder hineinziehen, oder den Mailtext einfügen.
- Gelesen wird nur im Browser (`postal-mime`, MIT-0); die Mail geht nicht an den Server. Das HTML der Mail wird nie
  als HTML eingesetzt, sondern nur als Text gelesen; externe Bilder und Links werden nicht geladen.
- Vorschläge (`mailImport.ts`), was nicht eindeutig ist, bleibt leer: Name aus dem Betreff ohne WG:/AW: und ohne
  „Buchungsbestätigung“; das erste Datum, das in der Reise liegt (bei 05/01 zuerst Tag vor Monat); als Beginn die
  Uhrzeit in der Zeile des Datums, sonst die früheste, die übrigen in die Notiz; Personen, Preis (nur mit Währung neben
  „Gesamt“/„Total“), Buchungsnummer, Link, Adresse (nur mit „Adresse:“), Hinweise wie Treffpunkt in die Notiz.
- Tickets (`mailTickets.ts`): PDF-Anhänge, und Bilder nur mit QR- oder Barcode (BarcodeDetector, sonst `jsqr`,
  Apache-2.0). Ein Code wird ausgeschnitten, schwarz-weiß und vergrößert als PNG neu gezeichnet. Hochgeladen wird
  über denselben Weg wie sonst, mit denselben Grenzen; jedes Ticket ist abwählbar.
- Gespeichert wird als „gebucht“, erst nach „Speichern“.

## Offline
- Beim Öffnen einer Reise legt der Service Worker alle Tickets dieser Reise auf dem Gerät ab (Cache `tickets-v1`,
  beim Abmelden geleert wie die übrigen Reisedaten).
- In „Heute“ öffnet ein Tipp aufs Ticket die Datei, auch im Flugmodus.
- Angezeigt wird in einer eigenen Ansicht in der App (`TicketViewer.svelte`), weil Chrome auf Android PDFs nur
  herunterlädt. PDFs rendert pdf.js (`pdfjs-dist`, Apache-2.0), erst beim ersten PDF geladen; der Worker liegt bei den
  App-Dateien und ist damit offline da. Die strenge CSP der Ticket-Route bleibt, die Ansicht holt die Datei per fetch.

## Wo Buchungen auftauchen
- **Seite „Buchungen“** (Leiste unten, seit 2026-12-29, Felix): anlegen mit Name und Reisetag; der Ort kommt aus dem
  Tag (Erkundungstag: der Ort; Fahrtag: das Ziel, umstellbar auf Zwischenziel oder Start). Gespeichert wird weiter
  Ort und day_offset. Liste nach Tagen, offene markiert, aufklappen zum Bearbeiten.
- ~~**Planung**: beim Ort ein Abschnitt „Buchungen“ mit „+ Buchung“, schnelles Anlegen mit nur Name und Tag, Rest optional.~~
- **Planung**: am Ort nur ein Link „🎫 n Buchungen“ auf die Seite, gefiltert auf den Ort.
- **Unterkünfte** (seit 2026-12-29): stehen auf der Seite „Buchungen“ am Ankunftstag des Etappenziels und werden
  dort bearbeitet, mit Parken und ZTL (`LodgingForm.svelte`, Tage aus `lodgingEntries.ts`). Gespeichert bleiben sie
  am Ort (`trip_stops`), weil Route, Navigieren, Parken, ZTL und Nächte daran hängen. In der Planung steht am Ort
  nur eine Zeile „🛏️ Hotel Roma, 2 Nächte →“ auf den Eintrag (`?stop=<id>#lodging-<id>`).
- **Bestätigungen von Unterkünften** (PDF oder Bild): wie Tickets, aber in `trip_booking_files` mit `stop_id`
  (Etappenziel, ON DELETE CASCADE) statt `booking_id`; genau eins von beiden ist gesetzt. Pfad
  `trips/<Reise>/lodging/<Ort>/<uuid>-<Name>`, Routen unter `/api/trips/<id>/stops/<Ort>/files`. Ansehen, Löschen,
  Offline-Ablage, Kontingente (5 je Unterkunft) und Aufräumlauf sind dieselben. Braucht `npm run setup-db`; bis
  dahin läuft alles wie vorher und die Seite sagt, dass das Datenbank-Update fehlt. In „Heute“ öffnet
  „📄 Bestätigung“ die Datei.
- **Tagesübersicht**: unter dem Tag, nach Uhrzeit sortiert, mit Status-Markierung.
- **Heute**: Uhrzeit, Buchungsnummer, Link, Ticket öffnen, Navi zur eigenen Adresse.
- **Karte**: eigenes Symbol, wenn eine eigene Adresse gesetzt ist.
- **Kalender-Export (Punkt 8)**: als Termin mit Uhrzeit, ohne Uhrzeit als Ganztagstermin.
- **Kosten**: Knopf „In Kosten übernehmen“ wie bei der Unterkunft (`lodgingCosts.ts` als Vorbild, feste client_id je Buchung).
- **„Was fehlt noch?“**: Buchungen mit Status „Idee“ oder „noch buchen“ erscheinen dort.

## Warnung bei verschobenen Tagen
Wenn sich durch geänderte Ruhetage, Etappen oder Startdatum der berechnete Tag einer gebuchten Buchung vom `planned_date` unterscheidet:
„Uffizien am 14.7. gebucht, du bist laut Plan aber am 15.7. in Florenz.“ Mit Knöpfen „Plan anpassen“ (nur Hinweis) und „Datum übernehmen“ (setzt planned_date neu, wenn umgebucht wurde).

## Umsetzung in Stufen
1. Tabellen, API, Anlegen und Bearbeiten in der Planung, Anzeige in Tagesübersicht und „Heute“, Status und „Was fehlt noch?“.
2. Verschiebe-Warnung, Kosten übernehmen, Kalender-Export.
3. Ticket-Upload mit Vercel Blob und Offline-Ablage (nach dem Sicherheitskonzept).

Tests: Tagberechnung mit day_offset und Verschiebe-Warnung in `src/lib` (wie `plan.test.ts`).

## Abhängigkeiten
- Erst nach dem Umbau der Oberfläche (anderer Thread), damit Planung, Tagesübersicht und „Heute“ nicht doppelt angefasst werden.
- Stufe 3 erst nach dem Sicherheitskonzept.

## Siehe auch

- [Plan](plan.md)
- [README](../README.md)
