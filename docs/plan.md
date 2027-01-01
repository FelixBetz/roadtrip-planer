[README](../README.md) > Plan

# Plan

## Aktueller Stand / Nächster Schritt

Stand 2026-12-29: Der Planer läuft auf Vercel (Deploy aus `main`), mit Planung, Karte, Tagesübersicht,
Unterkünften, Kostenrechner und als installierbare App (PWA) mit Offline-Lesen und Offline-Erfassen neuer
Ausgaben. Zuletzt dazugekommen: Unterkünfte als Vorschlag in die Kosten übernehmen.

Nächster Schritt: offen; Kandidaten stehen unter „Offene Punkte“. Felix testet gerade am Handy: PWA im
Flugmodus, Ausgaben offline erfassen, Unterkunft übernehmen, Navigieren aus der installierten App, Strecke mit
dem Finger verlegen.

## Schritte

Bisher ohne Schrittnummern entwickelt; die Änderungen stehen im [CHANGELOG](../CHANGELOG.md).

| Bereich                                         | Status   |
|-------------------------------------------------|----------|
| Reisen, Stopps, Route, Tagesübersicht, Teilen   | erledigt |
| Maut (Beta), Ladestationen, Google Maps, ADAC   | erledigt |
| Unterkunft je Etappenziel, Navigieren dorthin   | erledigt |
| Kostenrechner                                   | erledigt |
| Bedienung am Handy                              | erledigt |
| PWA, offline lesen, Ausgaben offline erfassen   | erledigt |
| Unterkünfte in die Kosten übernehmen            | erledigt |
| Gestaltung und Dunkelmodus                      | erledigt |
| Leiste unten am Handy                           | erledigt |
| „Heute“-Ansicht                                 | erledigt |
| Rückgängig nach Löschen und Verschieben         | erledigt |
| Ausgaben schneller eintragen                    | erledigt |
| Druckansicht und Auswahl beim Drucken           | erledigt |
| „Was fehlt noch?“                               | erledigt |
| Karte groß mit Ortsliste (eigener Branch)       | erledigt |
| Sicherheit: Anmeldebremse, Konto, Admin, Einladungslink | entwickelt, Test durch Felix offen, nicht gepusht |
| Buchungen (Events, Tickets)                     | Stufe 1 und 2 erledigt, Stufe 3 (Tickets) gebaut, wartet auf Blob-Store, siehe [buchungen.md](buchungen.md) |
| Notizen pro Reise (Seite „Notizen“, Abhaken, Anpinnen) | entwickelt, braucht `setup-db` (nur mit Felix' OK) |
| Push-Benachrichtigungen (morgens Tagesüberblick, abends offene Punkte) | entwickelt, Test durch Felix offen; braucht VAPID-Variablen in Vercel |
| Unterkünfte auf der Buchungsseite (Branch `feat/lodging-bookings`) | entwickelt, Test durch Felix offen; Bestätigungen brauchen `setup-db` (nur mit Felix' OK) |
| Zwischenstände der Planung sichern und wiederherstellen | erledigt |
| Handy: Karte und Routenplanung als zwei Ansichten zum Umschalten | erledigt |
| Abfahrt und Pausen je Fahrtag, Ankunft daraus | erledigt, Test durch Felix offen |
| Karte auf Satellit umschalten (Esri, sonst Sentinel-2) | erledigt, Schlüssel in Vercel und Test durch Felix offen |

## Entscheidungen

- Planung am Handy: Karte und Routenplanung getrennt, zum Umschalten statt übereinander oder geteilt
  („sonst ist es zu klein“). (Felix, 2027-01-01)
- Grundsatz: Bedienbarkeit immer vor Aussehen. (Felix, 2026-12-29)
- Nach jedem Commit gleich pushen. (Felix, 2026-12-09)
- Bei den Kosten nur Mitglieder der Reise mit Login, keine frei eingetragenen Namen. (Felix, 2026-12-27)
- Aufteilung in Prozent statt in Anteilen. (Felix, 2026-12-27)
- Datum einer neuen Ausgabe ist standardmäßig heute. (Felix, 2026-12-27)
- Alles muss am Handy bedienbar sein; die Strecke lässt sich mit dem Finger verlegen. (Felix, 2026-12-27)
- Offline nur neue Ausgaben erfassen (Warteschlange auf dem Gerät); gespeicherte Ausgaben bearbeiten, löschen
  oder als bezahlt markieren nur mit Netz. (Felix, 2026-12-29)
- Braucht eine Änderung eine neue Spalte, läuft `npm run setup-db` immer vor dem Push, und nur mit Felix'
  ausdrücklichem OK. (Felix, 2026-12-29)
- ~~Keine Abfahrtszeit je Fahrtag und keine Warnung bei später Ankunft. (Felix, 2026-12-29)~~ Doch eine Abfahrtszeit
  an manchen Tagen, freiwillig, mit ungefährer Pausenzeit; daraus die Ankunft am Abend. Weiter keine Warnung bei
  später Ankunft. (Felix, 2027-01-01)
- Maut nicht als Ausgabe übernehmen, die Werte sind nur geschätzt. (Felix, 2026-12-29)
- Jeder darf sich registrieren. (Felix, 2026-12-29)
- Passwort vergessen: keine E-Mail; ein Admin setzt ein vorläufiges Passwort. (Felix, 2026-12-29)
- ~~Kein Kalender-Abo per Link, nur der Download. (Felix, 2026-12-29)~~ Doch ein Abo per geheimem Link,
  neu erzeugbar und abschaltbar, Buchungsnummern nur auf Wunsch. (Felix, 2026-12-30)
- Nach 5 falschen Passwörtern 15 Minuten Sperre. (Felix, 2026-12-29)
- Passwort ändern auf einer Konto-Seite; andere Geräte werden abgemeldet. (Felix, 2026-12-29)
- Konto löschen: eigene Reisen gehen an Mitplaner. (Felix, 2026-12-29) Ohne Mitplaner wird die Reise
  gelöscht, mit mehreren bekommt sie der, der am längsten dabei ist (wählbar). (Vorschlag, 2026-12-29)
- Login-Tokens gehasht speichern; alle melden sich einmal neu an. (Felix, 2026-12-29)
- Mitplaner auch per Einladungslink. (Felix, 2026-12-29)
- Allgemeine Notizen pro Reise auf einer eigenen Seite: mehrere kurze Notizen mit Abhaken und Anpinnen, angepinnte
  auch in der Tagesübersicht; Notizen zu einem Ort bleiben beim Ort. (Felix, 2026-12-30)
- Notiztypen Text, Checkliste, Links und Kontakte, beim Anlegen zu wählen. (Felix, 2026-12-30)
- Route auf der Karte standardmäßig gesperrt, Bearbeiten per Knopf einschalten. (Felix, 2027-01-01)
- Satellit auf der Karte scharf von Esri mit Felix' ArcGIS-Schlüssel (`PUBLIC_ARCGIS_API_KEY`), ohne Schlüssel
  Sentinel-2. (Felix, 2027-01-01)

## Offene Punkte

- ~~Maut als Ausgabe in die Kosten übernehmen.~~
- ~~Warnung bei zu später Ankunft an der Unterkunft.~~
- ~~Kartenkacheln über `tile.openstreetmap.org` laden.~~ Erledigt (2026-12-29).
- Beim Bearbeiten einer Ausgabe mit ✎ gleich ins Titelfeld springen.

## Siehe auch

- [README](../README.md)
- [CHANGELOG](../CHANGELOG.md)
- [Plan: Buchungen](buchungen.md)
