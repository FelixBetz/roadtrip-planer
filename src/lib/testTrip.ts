/** Testreise für die Export-Tests: Ulm → Bozen (1 Ruhetag) → Verona (Zwischenziel) → Bologna. */
import type { RouteData, Stop, StopKind, Trip } from './types.js';

export function stop(id: number, name: string, kind: StopKind, lat: number, lon: number, extra: Partial<Stop> = {}): Stop {
    return {
        id, trip_id: 7, position: id, kind, name, lat, lon, notes: '',
        rest_days: 0, rest_notes: '', visit_minutes: 0,
        lodging_name: '', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '',
        lodging_price: 0, lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null,
        parking_kind: '', parking_price: 0, parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '',
        lodging_ztl: false, lodging_ztl_reported: false,
        ...extra,
    };
}

export function testTrip(startDate = '2026-05-05') {
    const trip: Trip = {
        id: 7, user_id: 1, name: 'Italien 2026', description: '', start_date: startDate,
        avoid_highways: 0, avoid_tolls: 0, created_at: '', version: 1, stops_version: 1,
        updated_by: null, updated_by_name: null, owner_name: 'felix',
    };
    const stops = [
        stop(11, 'Ulm', 'stage', 48.4011, 9.9876),
        stop(12, 'Bozen', 'stage', 46.4983, 11.3548, {
            rest_days: 1, rest_notes: 'Seiser Alm', notes: 'Parken im Hof',
            lodging_name: 'Hotel Laurin', lodging_address: 'Laurinstraße 4, 39100 Bozen',
            lodging_checkin: '15:00', lodging_checkout: '10:00', lodging_lat: 46.4990, lodging_lon: 11.3530,
        }),
        stop(13, 'Verona', 'poi', 45.4384, 10.9916, { visit_minutes: 120, notes: 'Arena; Tickets <online> & vorab' }),
        stop(14, 'Bologna', 'stage', 44.4949, 11.3426),
    ];
    const route: RouteData = {
        key: 'k', provider: 'ors',
        legs: [
            { coords: [[48.4011, 9.9876], [47.5, 10.8], [46.4990, 11.3530]], distance: 320_000, duration: 15_000 },
            { coords: [[46.4990, 11.3530], [45.4384, 10.9916]], distance: 150_000, duration: 5_400 },
            { coords: [[45.4384, 10.9916], [44.4949, 11.3426]], distance: 140_000, duration: 5_000 },
        ],
        distance: 610_000, duration: 25_400,
    };
    return { trip, stops, route };
}
