/**
 * Lese-Ansicht einer Buchung oder Unterkunft auf der Buchungsseite: die eingetragenen Felder als
 * Paare „Bezeichnung, Wert“; leere Felder fallen weg. kind sagt, wie der Wert angezeigt wird.
 */
import type { Booking, Stop } from './types.js';
import { BOOKING_KIND_ICON, BOOKING_KIND_LABEL, BOOKING_STATUS_LABEL } from './bookings.js';
import { fmtEuro } from './tolls.js';
import { nights, parkingText } from './lodging.js';

export interface Fact {
    label: string;
    value: string;
    /** ref = Buchungsnummer mit Kopieren, link/phone/address = antippbar, text = mehrzeilig */
    kind?: 'ref' | 'link' | 'phone' | 'address' | 'text';
}

const euro = (v: number) => fmtEuro(v, true).replace(/\u00a0/g, ' ');

const keep = (list: (Fact | false | '' | 0)[]) => list.filter((f): f is Fact => !!f && !!f.value.trim());

/** dayLabel und place kommen aus dem Plan (leer, wenn unbekannt) */
export function bookingFacts(b: Booking, dayLabel: string, place: string): Fact[] {
    const time = b.start_time && (b.end_time ? `${b.start_time}–${b.end_time}` : b.start_time);
    return keep([
        { label: 'Status', value: BOOKING_STATUS_LABEL[b.status] },
        { label: 'Art', value: `${BOOKING_KIND_ICON[b.kind]} ${BOOKING_KIND_LABEL[b.kind]}` },
        { label: 'Tag', value: dayLabel },
        { label: 'Uhrzeit', value: time },
        { label: 'Ort', value: place },
        { label: 'Adresse', value: b.address, kind: 'address' },
        b.people > 0 && { label: 'Personen', value: String(b.people) },
        b.price_cents > 0 && { label: 'Preis', value: euro(b.price_cents / 100) },
        { label: 'Buchungsnummer', value: b.booking_ref, kind: 'ref' },
        { label: 'Link', value: b.url, kind: 'link' },
        { label: 'Notiz', value: b.notes, kind: 'text' },
    ]);
}

export function lodgingFacts(s: Stop): Fact[] {
    const n = nights(s);
    const parking = parkingText({ ...s, lodging_ztl: false }).replace(/^Parken: /, '');
    return keep([
        { label: 'Adresse', value: s.lodging_address, kind: 'address' },
        { label: 'Nächte', value: String(n) },
        s.lodging_checkin && { label: 'Check-in', value: `ab ${s.lodging_checkin}` },
        s.lodging_checkout && { label: 'Check-out', value: `bis ${s.lodging_checkout}` },
        s.lodging_price > 0 && { label: 'Preis', value: `${euro(s.lodging_price)} für ${n} ${n === 1 ? 'Nacht' : 'Nächte'}` },
        { label: 'Buchungsnummer', value: s.lodging_booking_ref, kind: 'ref' },
        { label: 'Telefon', value: s.lodging_phone, kind: 'phone' },
        { label: 'Link', value: s.lodging_url, kind: 'link' },
        { label: 'Parken', value: parking },
        s.lodging_ztl && { label: 'ZTL', value: `Kennzeichen ${s.lodging_ztl_reported ? 'ans Hotel gemeldet' : 'noch nicht ans Hotel gemeldet'}` },
    ]);
}

/** „uffizi.it“ statt der ganzen Adresse */
export function linkText(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return url;
    }
}
