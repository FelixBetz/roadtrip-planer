// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, fmtKm, fmtDuration, fmtDayDate, isToday, clockMinutes, fmtClock, type DriveDay, type RestDay } from './plan.js';
import type { RouteData, Stop, StopKind } from './types.js';

let nextId = 1;
function stop(name: string, kind: StopKind, extra: Partial<Stop> = {}): Stop {
    const id = nextId++;
    return {
        id, trip_id: 1, position: id, kind, name, lat: 0, lon: 0, notes: '',
        rest_days: 0, rest_notes: '', visit_minutes: 0,
        lodging_name: '', lodging_address: '', lodging_url: '', lodging_checkin: '', lodging_checkout: '',
        lodging_price: 0, lodging_booking_ref: '', lodging_phone: '', lodging_lat: null, lodging_lon: null,
        parking_kind: '', parking_price: 0, parking_address: '', parking_lat: null, parking_lon: null, parking_notes: '',
        lodging_ztl: false, lodging_ztl_reported: false,
        ...extra,
    };
}

/** Route mit je einem Abschnitt pro Stopp-Paar: [Meter, Sekunden] */
function route(legs: [number, number][]): RouteData {
    return {
        key: 'k', provider: 'ors',
        legs: legs.map(([distance, duration]) => ({ coords: [], distance, duration })),
        distance: legs.reduce((a, l) => a + l[0], 0),
        duration: legs.reduce((a, l) => a + l[1], 0),
    };
}

const drives = (days: { type: string }[]) => days.filter((d): d is DriveDay => d.type === 'drive');
const rests = (days: { type: string }[]) => days.filter((d): d is RestDay => d.type === 'rest');

test('Ulm → Bozen (2 Ruhetage) → Verona → Bologna: Fahrtag, Ruhetage, Fahrtag mit Zwischenziel', () => {
    const ulm = stop('Ulm', 'stage');
    const bozen = stop('Bozen', 'stage', { rest_days: 2 });
    const verona = stop('Verona', 'poi', { visit_minutes: 120 });
    const bologna = stop('Bologna', 'stage');
    const plan = buildPlan([ulm, bozen, verona, bologna], route([[300_000, 14_400], [150_000, 5_400], [140_000, 5_000]]), '2026-05-05');

    assert.deepEqual(plan.days.map((d) => d.type), ['drive', 'rest', 'rest', 'drive']);
    assert.equal(plan.driveDays, 2);
    assert.equal(plan.restDays, 2);
    assert.equal(plan.distance, 590_000);
    assert.equal(plan.duration, 24_800);
    assert.deepEqual(plan.legColor, [0, 1, 1]);

    const [d1, d2] = drives(plan.days);
    assert.equal(d1.from.name, 'Ulm');
    assert.equal(d1.to.name, 'Bozen');
    assert.equal(d1.pois.length, 0);
    assert.deepEqual(d1.legIndices, [0]);

    assert.equal(d2.dayNumber, 4);
    assert.equal(d2.stageNumber, 2);
    assert.equal(d2.from.name, 'Bozen');
    assert.equal(d2.to.name, 'Bologna');
    assert.deepEqual(d2.legIndices, [1, 2]);
    assert.equal(d2.distance, 290_000);
    assert.equal(d2.duration, 10_400);
    assert.equal(d2.visitMinutes, 120);
    assert.equal(d2.pois.length, 1);
    assert.equal(d2.pois[0].stop.name, 'Verona');
    assert.equal(d2.pois[0].fromPrevDistance, 150_000);
    assert.equal(d2.lastLegDistance, 140_000);
    assert.equal(d2.lastLegDuration, 5_000);

    const r = rests(plan.days);
    assert.deepEqual(r.map((d) => [d.at.name, d.restIndex, d.restCount, d.colorIndex]), [['Bozen', 1, 2, 0], ['Bozen', 2, 2, 0]]);
});

test('Datum läuft über Ruhetage weiter', () => {
    const plan = buildPlan(
        [stop('A', 'stage'), stop('B', 'stage', { rest_days: 1 }), stop('C', 'stage')],
        route([[1, 1], [1, 1]]),
        '2026-05-30',
    );
    const iso = plan.days.map((d) => d.date && `${d.date.getFullYear()}-${d.date.getMonth() + 1}-${d.date.getDate()}`);
    assert.deepEqual(iso, ['2026-5-30', '2026-5-31', '2026-6-1']);
});

test('ohne Startdatum haben die Tage kein Datum', () => {
    const plan = buildPlan([stop('A', 'stage'), stop('B', 'stage')], route([[1, 1]]), '');
    assert.equal(plan.days[0].date, null);
});

test('Ruhetage am letzten Ziel zählen nicht (die Reise ist dort zu Ende)', () => {
    const plan = buildPlan([stop('A', 'stage'), stop('B', 'stage', { rest_days: 3 })], route([[1, 1]]), '');
    assert.equal(plan.days.length, 1);
    assert.equal(plan.restDays, 0);
});

test('mehrere Zwischenziele: Strecke ab dem vorherigen Halt und ab Tagesstart', () => {
    const plan = buildPlan(
        [stop('A', 'stage'), stop('P1', 'poi', { visit_minutes: 30 }), stop('P2', 'poi', { visit_minutes: 45 }), stop('B', 'stage')],
        route([[10_000, 600], [20_000, 1_200], [30_000, 1_800]]),
        '',
    );
    const [d] = drives(plan.days);
    assert.equal(plan.days.length, 1);
    assert.deepEqual(d.pois.map((p) => [p.stop.name, p.fromPrevDistance, p.fromDayStartDistance]), [['P1', 10_000, 10_000], ['P2', 20_000, 30_000]]);
    assert.equal(d.visitMinutes, 75);
    assert.equal(d.lastLegDistance, 30_000);
});

test('unsichtbare Wegpunkte beenden keinen Tag und sind keine Zwischenziele', () => {
    const plan = buildPlan(
        [stop('A', 'stage'), stop('via', 'via'), stop('B', 'stage')],
        route([[5_000, 300], [7_000, 400]]),
        '',
    );
    const [d] = drives(plan.days);
    assert.equal(plan.days.length, 1);
    assert.equal(d.pois.length, 0);
    assert.equal(d.distance, 12_000);
    assert.deepEqual(d.legIndices, [0, 1]);
});

test('Zwischenziel als letzter Stopp beendet die Reise', () => {
    const plan = buildPlan([stop('A', 'stage'), stop('P', 'poi')], route([[1_000, 60]]), '');
    const [d] = drives(plan.days);
    assert.equal(d.to.name, 'P');
    assert.equal(d.pois.length, 0);
});

test('passt die Route nicht zu den Stopps, gibt es Tage ohne km', () => {
    const plan = buildPlan([stop('A', 'stage'), stop('B', 'stage'), stop('C', 'stage')], route([[1_000, 60]]), '');
    assert.equal(plan.driveDays, 2);
    assert.equal(plan.distance, 0);
});

test('ohne Route und mit weniger als zwei Stopps gibt es keine Tage', () => {
    assert.equal(buildPlan([], null, '').days.length, 0);
    assert.equal(buildPlan([stop('A', 'stage')], null, '').days.length, 0);
});

test('fmtKm rundet je nach Länge', () => {
    assert.equal(fmtKm(5_430), '5.4 km');
    assert.equal(fmtKm(54_300), '54 km');
    assert.equal(fmtKm(1_234_000), '1.234 km');
});

test('fmtDuration zeigt Minuten oder Stunden', () => {
    assert.equal(fmtDuration(45 * 60), '45 min');
    assert.equal(fmtDuration(2 * 3600 + 5 * 60), '2:05 h');
    assert.equal(fmtDuration(59.6 * 60), '1:00 h');
});

test('Datum eines Tags kurz: Wochentag, Tag, Monat', () => {
    assert.equal(fmtDayDate(new Date(2027, 6, 14)), 'Mi, 14. Juli');
    assert.equal(fmtDayDate(new Date(2027, 0, 1)), 'Fr, 1. Januar');
    assert.equal(fmtDayDate(null), '');
});

test('heute nach dem lokalen Datum des Geräts', () => {
    const now = new Date();
    assert.equal(isToday(new Date(now.getFullYear(), now.getMonth(), now.getDate())), true);
    assert.equal(isToday(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)), false);
    assert.equal(isToday(null), false);
});

test('Abfahrt und Pausen: Ankunft = Abfahrt + Fahrzeit + Aufenthalte + Pausen, nur an Tagen mit Abfahrt', () => {
    const ulm = stop('Ulm', 'stage', { depart_time: '08:30', break_minutes: 45 });
    const bozen = stop('Bozen', 'stage', { rest_days: 1, depart_time: '10:00' });
    const verona = stop('Verona', 'poi', { visit_minutes: 120 });
    const bologna = stop('Bologna', 'stage');
    const rimini = stop('Rimini', 'stage');
    // 4:00 h, dann 1:30 h + 1:23 h (mit 2 h Verona), dann 1:10 h ohne Abfahrt
    const plan = buildPlan([ulm, bozen, verona, bologna, rimini], route([[1, 14_400], [1, 5_400], [1, 5_000], [1, 4_200]]), '');
    const [d1, d2, d3] = drives(plan.days);

    assert.equal(d1.departTime, '08:30');
    assert.equal(d1.breakMinutes, 45);
    assert.equal(fmtClock(d1.arrival!), '13:15'); // 8:30 + 4:00 + 0:45

    assert.equal(d2.departTime, '10:00'); // Abfahrt nach dem Erkundungstag
    assert.equal(fmtClock(d2.arrival!), '14:55'); // 10:00 + 2:53 h Fahrt + 2 h Verona, auf 5 min gerundet

    assert.equal(d3.departTime, '');
    assert.equal(d3.arrival, null);
});

test('Ankunft: ohne Route keine Uhrzeit, über Mitternacht mit Hinweis, ungültige Zeit zählt nicht', () => {
    const a = stop('A', 'stage', { depart_time: '20:00' });
    const b = stop('B', 'stage');
    assert.equal(drives(buildPlan([a, b], null, '').days)[0].arrival, null);

    const late = drives(buildPlan([a, b], route([[1, 6 * 3600]]), '').days)[0];
    assert.equal(fmtClock(late.arrival!), '02:00 (+1 Tag)');

    const bad = drives(buildPlan([stop('C', 'stage', { depart_time: '25:00' }), stop('D', 'stage')], route([[1, 60]]), '').days)[0];
    assert.equal(bad.departTime, '');
    assert.equal(bad.arrival, null);

    assert.equal(clockMinutes('07:05'), 425);
    assert.equal(clockMinutes(''), null);
    assert.equal(clockMinutes(undefined), null);
});

test('Pause lesbar und Tageszeile mit Pause in Klammern', async () => {
    const { fmtBreak, fmtDayTimes } = await import('./plan.js');
    assert.equal(fmtBreak(60), '1 h');
    assert.equal(fmtBreak(90), '1 h 30 min');
    assert.equal(fmtBreak(45), '45 min');
    assert.equal(fmtDayTimes({ departTime: '06:00', breakMinutes: 60, arrival: 1010 }), 'Abfahrt 06:00 · Ankunft ca. 16:50 (1 h Pause)');
    assert.equal(fmtDayTimes({ departTime: '06:00', breakMinutes: 0, arrival: 950 }), 'Abfahrt 06:00 · Ankunft ca. 15:50');
    assert.equal(fmtDayTimes({ departTime: '06:00', breakMinutes: 30, arrival: null }), 'Abfahrt 06:00 (30 min Pause)');
    assert.equal(fmtDayTimes({ departTime: '', breakMinutes: 30, arrival: null }), '');
});
