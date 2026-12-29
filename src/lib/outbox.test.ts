// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOutbox, writeOutbox, putPending, removePending, pendingFor, forgetUser, outcomeOf, type PendingExpense } from './outbox.js';

function memoryStore() {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const entry = (cid: string, user = 1, trip = 5): PendingExpense => ({
    cid, user, trip, queuedAt: 1, error: null,
    fields: { title: 'Tanken', amount: '50,00', cid },
    preview: { title: 'Tanken', amount_cents: 5000, date: '2026-07-14', paid_by: user, split_mode: 'equal', shares: [] },
});

test('pending expenses survive a reload of the app', () => {
    const store = memoryStore();
    writeOutbox(store, putPending([], entry('a')));
    assert.deepEqual(readOutbox(store).map((e) => e.cid), ['a']);
    assert.deepEqual(readOutbox(memoryStore()), []);
    store.setItem('roadtrip.outbox.v1', 'kaputt');
    assert.deepEqual(readOutbox(store), []);
});

test('changing a pending expense replaces it, discarding removes only that one', () => {
    let list = putPending(putPending([], entry('a')), entry('b'));
    list = putPending(list, { ...entry('a'), fields: { title: 'Maut', cid: 'a' } });
    assert.deepEqual(list.map((e) => [e.cid, e.fields.title]), [['a', 'Maut'], ['b', 'Tanken']]);
    assert.deepEqual(removePending(list, 'a').map((e) => e.cid), ['b']);
});

test('pending expenses belong to one user and one trip', () => {
    const list = [entry('a', 1, 5), entry('b', 2, 5), entry('c', 1, 6)];
    assert.deepEqual(pendingFor(list, 1, 5).map((e) => e.cid), ['a']);
    // logging out (after a warning) forgets only that user's entries
    assert.deepEqual(forgetUser(list, 1).map((e) => e.cid), ['b']);
});

test('server answers: saved, try again later, log in again, or rejected with a reason', () => {
    assert.equal(outcomeOf(200, { type: 'success' }), 'saved');
    // without network the service worker answers 503; server trouble counts the same
    assert.equal(outcomeOf(503, { type: 'error', error: { message: 'Keine Verbindung' } }), 'retry');
    assert.equal(outcomeOf(500, { type: 'error', error: { message: 'Internal Error' } }), 'retry');
    assert.equal(outcomeOf(200, { type: 'redirect', location: '/login' }), 'login');
    assert.deepEqual(outcomeOf(400, { type: 'failure', data: { error: 'Bitte auswählen, wer ausgelegt hat.' } }), { rejected: 'Bitte auswählen, wer ausgelegt hat.' });
    assert.deepEqual(outcomeOf(404, { type: 'error', error: { message: 'Not Found' } }), { rejected: 'Reise nicht gefunden oder kein Zugriff mehr.' });
    assert.deepEqual(outcomeOf(403, { type: 'error', error: { message: 'Forbidden' } }), { rejected: 'Reise nicht gefunden oder kein Zugriff mehr.' });
});
