export interface User {
    id: number;
    username: string;
    created_at: string;
    /** Vom Admin vorläufig gesetztes Passwort: muss beim nächsten Besuch geändert werden */
    must_change_password?: boolean;
}

export interface Trip {
    id: number;
    user_id: number;
    name: string;
    description: string;
    start_date: string;     // ISO-Datum "2026-05-05" oder ''
    avoid_highways: number; // 0/1
    avoid_tolls: number;    // 0/1
    created_at: string;
    /** steigt bei jeder Änderung (für den Abgleich zwischen mehreren Bearbeitern) */
    version: number;
    /** steigt nur, wenn sich die Liste der Orte ändert (Hinzufügen, Löschen, Reihenfolge, Position) */
    stops_version: number;
    /** wer zuletzt etwas geändert hat */
    updated_by: number | null;
    updated_by_name: string | null;
    owner_name: string;
}

export interface TripMember {
    user_id: number;
    username: string;
    is_owner: boolean;
}

export type NewTrip = Pick<Trip, 'user_id' | 'name' | 'description'>;

/**
 * stage = Etappenziel / Übernachtung (beendet einen Fahrtag)
 * poi   = Zwischenziel / Sehenswürdigkeit unterwegs
 * via   = unsichtbarer Wegpunkt, nur um die Route über eine Straße zu ziehen
 */
export type StopKind = 'stage' | 'poi' | 'via';

export interface Stop {
    id: number;
    trip_id: number;
    position: number; // 1-basierte Reihenfolge
    kind: StopKind;
    name: string;
    lat: number;
    lon: number;
    notes: string;
    rest_days: number;     // Ruhetage nach Ankunft (nur bei stage)
    rest_notes: string;    // Programm für die Ruhetage
    visit_minutes: number; // geplante Aufenthaltsdauer (nur bei poi)
    lodging_name: string;    // Unterkunft (nur bei stage)
    lodging_address: string; // Adresse der Unterkunft
    lodging_url: string;         // Buchungslink
    lodging_checkin: string;     // "15:00" oder ''
    lodging_checkout: string;    // "10:00" oder ''
    lodging_price: number;       // Gesamtpreis für den Aufenthalt in €, 0 = unbekannt
    lodging_booking_ref: string; // Buchungsnummer
    lodging_phone: string;
    lodging_lat: number | null;  // Unterkunft aus der Adresssuche; null = Route endet in der Ortsmitte
    lodging_lon: number | null;
    parking_kind: ParkingKind;
    parking_price: number;       // € pro Nacht, 0 = unbekannt oder kostenlos
    parking_address: string;     // eigener Parkplatz, z.B. Garage vor der ZTL
    parking_lat: number | null;  // gesetzt: Route und „Navigieren“ führen zum Parkplatz statt zur Unterkunft
    parking_lon: number | null;
    parking_notes: string;
    lodging_ztl: boolean;          // Unterkunft liegt in einer Zone mit Zufahrtsverbot (ZTL)
    lodging_ztl_reported: boolean; // Kennzeichen ans Hotel gemeldet
    /** Abfahrt hier am Beginn des Fahrtags, „08:30“ oder ''; fehlt, solange setup-db die Spalte nicht angelegt hat */
    depart_time?: string;
    /** ungefähre Pausen unterwegs an diesem Fahrtag in Minuten; fehlt wie depart_time */
    break_minutes?: number;
}

/** '' = unbekannt */
export type ParkingKind = '' | 'hotel' | 'public' | 'none';

export type NewStop = Omit<Stop, 'id' | 'trip_id' | 'position'>;

/** Eintrag beim Speichern der Ortsliste: bestehende Orte mit id, neue ohne. */
export type StopInput = NewStop & {
    id?: number | null;
    /** Rückgängig: alte id eines gelöschten Orts (nur angenommen, wenn erlaubt, siehe allowedRestoreIds) */
    restore_id?: number | null;
};

/** Buchung an einem Ort der Reise (Museum, Führung, Fähre, Restaurant …) */
export type BookingKind = 'museum' | 'tour' | 'event' | 'ferry' | 'restaurant' | 'other';

/** idea = nur vorgemerkt, to_book = muss noch gebucht werden, booked = gebucht */
export type BookingStatus = 'idea' | 'to_book' | 'booked';

export interface Booking {
    id: number;
    trip_id: number;
    stop_id: number;
    /** 0 = Ankunftstag am Ort (beim Startort: erster Tag), 1..n = Ruhetag n */
    day_offset: number;
    /** Datum (ISO) zum Zeitpunkt der Buchung, nur für die Verschiebe-Warnung; '' = keins */
    planned_date: string;
    title: string;
    kind: BookingKind;
    start_time: string; // "HH:MM" oder ''
    end_time: string;
    people: number;      // 0 = keine Angabe
    price_cents: number; // 0 = unbekannt
    booking_ref: string;
    url: string;
    notes: string;
    status: BookingStatus;
    /** eigene Adresse, nur für Navi und Karte; ändert die Route nicht */
    address: string;
    lat: number | null;
    lon: number | null;
    created_by: number | null;
    updated_at: string;
}

/** Ticket-Datei einer Buchung oder Bestätigung einer Unterkunft (privater Blob-Speicher); genau eins von beiden ist gesetzt */
export interface BookingFile {
    id: number;
    booking_id: number | null;
    /** Etappenziel, dessen Unterkunft die Datei gehört; null bei Buchungen (und mit alter Datenbank) */
    stop_id: number | null;
    /** Sehenswürdigkeit, zu der das Bild gehört; null sonst (und mit alter Datenbank) */
    sight_id?: number | null;
    blob_path: string;
    filename: string;
    mime: string;
    size_bytes: number;
    created_at: string;
}

export interface RouteLeg {
    /** [lat, lon]-Paare, vereinfacht */
    coords: [number, number][];
    distance: number; // Meter
    duration: number; // Sekunden
}

export interface RouteData {
    /** Fingerabdruck der Stopps + Optionen, für die die Route berechnet wurde */
    key: string;
    provider: 'ors' | 'osrm';
    legs: RouteLeg[]; // legs[i] verbindet stops[i] mit stops[i+1]
    distance: number;
    duration: number;
    warning?: string;
    /** Mautpflichtige Abschnitte (nur mit OpenRouteService bekannt) */
    tolls?: {
        lines: [number, number][][]; // [lat, lon]-Linienzüge
        distance: number;            // Meter
        /** zusammenhängende Mautabschnitte mit Land (ISO-Code, z.B. „IT“, „?“ = unbekannt) */
        sections?: TollSection[];
        /** Autobahn-km je Etappe und Land (für Vignettenpflicht, z.B. Österreich) */
        motorways?: MotorwayUse[];
    };
}

export interface TollSection {
    country: string;
    distance: number; // Meter
    /** Index in route.legs (Abschnitt zwischen zwei Orten), auf dem dieser Mautabschnitt liegt */
    leg?: number;
    /** gleiche Nummer = dieselbe zusammenhängende Mautstrecke (auch wenn sie über mehrere Etappen geht) */
    part?: number;
    /** Mittelpunkt [lat, lon] – um bekannte Sondermautstrecken (Brenner, Timmelsjoch …) zu erkennen */
    at?: [number, number];
    /** Bekannte Sondermautstrecke (Name aus SPECIAL_ROADS), auf der der Abschnitt überwiegend liegt */
    road?: string;
}

/** Autobahn-km je Etappe und Land – außerhalb bekannter Sondermautstrecken (dort gilt keine Vignettenpflicht) */
export interface MotorwayUse {
    country: string;
    leg: number;
    distance: number; // Meter
}

export interface GeocodeResult {
    name: string;
    label: string;
    lat: number;
    lon: number;
}

/** Ladestation für E-Autos (aus Open Charge Map) */
export interface Charger {
    id: number;
    name: string;
    lat: number;
    lon: number;
    address: string;
    operator: string | null;
    /** höchste Ladeleistung in kW (null = unbekannt) */
    maxKw: number | null;
    /** Steckertypen, z.B. „CCS (Type 2)“, „Type 2 (Socket Only)“ */
    connectors: string[];
    /** Anzahl Ladepunkte */
    points: number | null;
    cost: string | null;
    /** false = laut Datenbank außer Betrieb */
    operational: boolean | null;
}

/** Punkt zum Abhaken in einer Notiz (Packliste, To-do) */
export interface NoteItem {
    /** feste Kennung, damit Abhaken auch klappt, wenn jemand anders gerade Punkte ergänzt */
    id: string;
    text: string;
    done: boolean;
    /** bei Links die Adresse (https://…), bei Kontakten die Telefonnummer; sonst leer */
    value?: string;
}

/** Art der Notiz: bestimmt, welche Felder es gibt und wie sie angezeigt wird */
export type NoteKind = 'text' | 'checklist' | 'links' | 'contacts';

/** Allgemeine Notiz einer Reise (Packliste, ZTL-Regeln, Notfallnummern …), nicht an einen Ort gebunden */
export interface TripNote {
    id: number;
    trip_id: number;
    title: string;
    kind: NoteKind;
    body: string;
    items: NoteItem[];
    /** angepinnt: steht oben und erscheint auch in der Tagesübersicht */
    pinned: boolean;
    created_by: number | null;
    updated_by: number | null;
    updated_by_name: string | null;
    updated_at: string;
}

/** Sehenswürdigkeit an einem Ort der Reise: nur Karte, Navi und Abhaken, ändert die Route nicht */
export interface Sight {
    id: number;
    trip_id: number;
    stop_id: number;
    title: string;
    /** Adresse aus der Suche; '' bei einem Punkt, der auf der Karte gesetzt wurde */
    address: string;
    lat: number;
    lon: number;
    done: boolean;
    /** eigene Notiz, z.B. Öffnungszeiten; '' solange setup-db die Spalte nicht angelegt hat */
    notes: string;
    created_by: number | null;
    updated_at: string;
}
