import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    hashToken, newToken, lockedUntil, LOGIN_USER, REGISTER_IP, safeNext, isAdmin,
    deletionPlan, inviteActive, INVITE_DAYS, inviteExpiresAt, tempPassword, isPublicPath, calendarFeedToken, googleSubscribeUrl,
} from './security.js';

const MIN = 60_000;
const at = (min: number) => new Date(Date.UTC(2026, 11, 29, 12, 0) + min * MIN);

test('a token is stored as its SHA-256 hash, never as itself', () => {
    const t = newToken();
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(newToken(), t);
    assert.equal(hashToken('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.notEqual(hashToken(t), t);
});

test('four wrong passwords are fine, the fifth locks for 15 minutes from then', () => {
    const fails = [at(0), at(1), at(2), at(3)];
    assert.equal(lockedUntil(fails, at(4), LOGIN_USER), null);
    fails.push(at(4));
    assert.deepEqual(lockedUntil(fails, at(4), LOGIN_USER), at(19));
    assert.deepEqual(lockedUntil(fails, at(18), LOGIN_USER), at(19));
    assert.equal(lockedUntil(fails, at(19), LOGIN_USER), null);
});

test('old failures outside the window do not count', () => {
    const fails = [at(0), at(1), at(20), at(21), at(22)];
    assert.equal(lockedUntil(fails, at(23), LOGIN_USER), null);
    assert.equal(lockedUntil([], at(0), LOGIN_USER), null);
});

test('registration: the sixth new account in an hour from one address waits an hour', () => {
    const regs = [at(0), at(10), at(20), at(30), at(40)];
    assert.deepEqual(lockedUntil(regs, at(41), REGISTER_IP), at(100));
    assert.equal(lockedUntil(regs.slice(1), at(41), REGISTER_IP), null);
});

test('after login only paths on this site are followed', () => {
    assert.equal(safeNext('/invite/abc'), '/invite/abc');
    assert.equal(safeNext('/trip/3?x=1'), '/trip/3?x=1');
    assert.equal(safeNext('//evil.example'), '/');
    assert.equal(safeNext('/\\evil.example'), '/');
    assert.equal(safeNext('https://evil.example'), '/');
    assert.equal(safeNext(''), '/');
    assert.equal(safeNext(null), '/');
});

test('admins come from a comma separated list, case does not matter', () => {
    assert.equal(isAdmin('Felix', 'felix, anna'), true);
    assert.equal(isAdmin('anna', 'felix, anna'), true);
    assert.equal(isAdmin('bob', 'felix, anna'), false);
    assert.equal(isAdmin('felix', ''), false);
    assert.equal(isAdmin('felix', undefined), false);
});

const member = (user_id: number, username: string, added_at: string) => ({ user_id, username, added_at });

test('deleting an account: trips go to the longest member, or to the chosen one, else they are deleted', () => {
    const trips = [
        { id: 1, name: 'Toskana', members: [member(3, 'anna', '2026-05-02'), member(4, 'ben', '2026-05-01')] },
        { id: 2, name: 'Allein', members: [] },
        { id: 3, name: 'Wahl', members: [member(3, 'anna', '2026-05-01'), member(4, 'ben', '2026-05-02')] },
    ];
    assert.deepEqual(deletionPlan(trips, { 3: 4 }), [
        { trip_id: 1, name: 'Toskana', action: 'transfer', to: 4, toName: 'ben' },
        { trip_id: 2, name: 'Allein', action: 'delete' },
        { trip_id: 3, name: 'Wahl', action: 'transfer', to: 4, toName: 'ben' },
    ]);
});

test('a choice that is not a member of that trip is ignored', () => {
    const trips = [{ id: 1, name: 'T', members: [member(3, 'anna', '2026-05-01')] }];
    assert.deepEqual(deletionPlan(trips, { 1: 99 }), [{ trip_id: 1, name: 'T', action: 'transfer', to: 3, toName: 'anna' }]);
});

test('an invite link is valid for 7 days', () => {
    assert.equal(INVITE_DAYS, 7);
    const exp = inviteExpiresAt(at(0));
    assert.deepEqual(exp, new Date(at(0).getTime() + 7 * 24 * 60 * MIN));
    assert.equal(inviteActive({ expires_at: exp.toISOString() }, at(1)), true);
    assert.equal(inviteActive({ expires_at: exp.toISOString() }, exp), false);
    assert.equal(inviteActive(null, at(1)), false);
});

test('a temporary password is easy to read out and long enough', () => {
    const p = tempPassword();
    assert.match(p, /^[a-km-z2-9]{4}-[a-km-z2-9]{4}-[a-km-z2-9]{4}$/);
    assert.notEqual(tempPassword(), p);
});

test('without login only the login pages and the cron endpoints are open', () => {
    assert.equal(isPublicPath('/login'), true);
    assert.equal(isPublicPath('/register'), true);
    assert.equal(isPublicPath('/api/cron/x'), true);
    assert.equal(isPublicPath('/api/cron/tickets'), true);
    assert.equal(isPublicPath('/api/cronx'), false);
    assert.equal(isPublicPath('/api/cron'), false);
    assert.equal(isPublicPath('/api/trips'), false);
    assert.equal(isPublicPath('/loginx'), false);
    assert.equal(isPublicPath('/'), false);
});

test('calendar feed: /cal/ is reachable without login, the token comes from the file name', () => {
    assert.equal(isPublicPath('/cal/abc.ics'), true);
    assert.equal(isPublicPath('/cal'), false);
    assert.equal(isPublicPath('/calendar'), false);
    const t = newToken();
    assert.equal(calendarFeedToken(`${t}.ics`), t);
    assert.equal(calendarFeedToken(t), null);
    assert.equal(calendarFeedToken('kurz.ics'), null);
    assert.equal(calendarFeedToken(`${t}x.ics`), null);
    assert.equal(calendarFeedToken(`../${t.slice(3)}.ics`), null);
});

test('Google subscribe link carries the feed as webcal URL', () => {
    assert.equal(googleSubscribeUrl('https://rt.example/cal/T.ics'),
        'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Frt.example%2Fcal%2FT.ics');
});
