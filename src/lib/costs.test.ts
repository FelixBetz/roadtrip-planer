// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareCents, balances, settle, validateExpense, parseEuro, parsePercent, evenPercents, sharePercents, splitLabel, type Expense } from './costs.js';

const people = [{ id: 1, name: 'Felix' }, { id: 2, name: 'Anna' }, { id: 3, name: 'Tom' }, { id: 4, name: 'Lisa' }];

function exp(e: Partial<Expense> & Pick<Expense, 'amount_cents' | 'paid_by' | 'shares'>): Expense {
    return { id: 1, title: 'x', date: '', split_mode: 'equal', kind: 'expense', ...e };
}
const all = (v = 1) => people.map((p) => ({ person_id: p.id, value: v }));

test('equal split: Felix pays 50 EUR for four', () => {
    const e = exp({ amount_cents: 5000, paid_by: 1, shares: all() });
    assert.deepEqual([...shareCents(e)], [[1, 1250], [2, 1250], [3, 1250], [4, 1250]]);
    const b = balances(people, [e]);
    assert.deepEqual(b.map((x) => x.balance), [3750, -1250, -1250, -1250]);
    assert.deepEqual(settle(b), [
        { from: 2, to: 1, cents: 1250 },
        { from: 3, to: 1, cents: 1250 },
        { from: 4, to: 1, cents: 1250 },
    ]);
});

test('equal split: remainder cents add up to the amount', () => {
    const e = exp({ amount_cents: 1000, paid_by: 1, shares: people.slice(0, 3).map((p) => ({ person_id: p.id, value: 1 })) });
    const s = [...shareCents(e).values()];
    assert.equal(s.reduce((a, c) => a + c, 0), 1000);
    assert.deepEqual([...s].sort(), [333, 333, 334]);
});

test('remainder cent rotates between expenses', () => {
    const three = people.slice(0, 3).map((p) => ({ person_id: p.id, value: 1 }));
    const extra = (id: number) => [...shareCents(exp({ id, amount_cents: 100, paid_by: 1, shares: three }))].find(([, c]) => c === 34)![0];
    assert.notEqual(extra(1), extra(2));
});

test('only affected people pay', () => {
    const e = exp({ amount_cents: 3000, paid_by: 2, shares: [{ person_id: 1, value: 1 }, { person_id: 2, value: 1 }] });
    const b = balances(people, [e]);
    assert.deepEqual(b.map((x) => x.balance), [-1500, 1500, 0, 0]);
    assert.deepEqual(settle(b), [{ from: 1, to: 2, cents: 1500 }]);
});

test('shares 2:1:1', () => {
    const e = exp({ amount_cents: 10000, paid_by: 1, split_mode: 'shares', shares: [{ person_id: 1, value: 2 }, { person_id: 2, value: 1 }, { person_id: 3, value: 1 }] });
    assert.deepEqual([...shareCents(e)], [[1, 5000], [2, 2500], [3, 2500]]);
});

test('shares with remainder still add up', () => {
    const e = exp({ amount_cents: 1001, paid_by: 1, split_mode: 'shares', shares: [{ person_id: 1, value: 1 }, { person_id: 2, value: 1 }, { person_id: 3, value: 1 }] });
    assert.equal([...shareCents(e).values()].reduce((a, c) => a + c, 0), 1001);
});

test('fixed amounts', () => {
    const e = exp({ amount_cents: 4000, paid_by: 3, split_mode: 'amounts', shares: [{ person_id: 1, value: 2500 }, { person_id: 3, value: 1500 }] });
    assert.deepEqual([...shareCents(e)], [[1, 2500], [3, 1500]]);
    assert.equal(validateExpense(e), null);
    assert.match(validateExpense({ ...e, amount_cents: 4100 })!, /1,00/);
});

test('validation', () => {
    assert.match(validateExpense(exp({ amount_cents: 0, paid_by: 1, shares: all() }))!, /Betrag/);
    assert.match(validateExpense(exp({ amount_cents: 100, paid_by: 1, shares: [] }))!, /Person/);
    assert.match(validateExpense(exp({ amount_cents: 100, paid_by: 1, split_mode: 'shares', shares: [{ person_id: 1, value: 0 }] }))!, /Person/);
});

test('repayment cancels the debt', () => {
    const e = exp({ amount_cents: 5000, paid_by: 1, shares: all() });
    const repay = exp({ id: 2, kind: 'transfer', split_mode: 'amounts', amount_cents: 1250, paid_by: 2, shares: [{ person_id: 1, value: 1250 }] });
    const b = balances(people, [e, repay]);
    assert.deepEqual(b.map((x) => x.balance), [2500, 0, -1250, -1250]);
    assert.equal(b[0].paid, 5000); // transfers are not counted as spending
    assert.equal(b[0].owed, 1250);
});

test('settle with several creditors uses at most n-1 payments', () => {
    const es = [
        exp({ id: 1, amount_cents: 12000, paid_by: 1, shares: all() }),
        exp({ id: 2, amount_cents: 8000, paid_by: 2, shares: all() }),
        exp({ id: 3, amount_cents: 1999, paid_by: 3, shares: people.slice(1).map((p) => ({ person_id: p.id, value: 1 })) }),
    ];
    const b = balances(people, es);
    assert.equal(b.reduce((a, x) => a + x.balance, 0), 0);
    const t = settle(b);
    assert.ok(t.length <= people.length - 1);
    // applying the payments clears every balance
    const left = new Map(b.map((x) => [x.person_id, x.balance]));
    for (const p of t) { left.set(p.from, left.get(p.from)! + p.cents); left.set(p.to, left.get(p.to)! - p.cents); }
    assert.ok([...left.values()].every((v) => v === 0));
});

test('parseEuro', () => {
    assert.equal(parseEuro('50'), 5000);
    assert.equal(parseEuro('12,5'), 1250);
    assert.equal(parseEuro('1.234,56'), 123456);
    assert.equal(parseEuro('3.99'), 399);
    assert.equal(parseEuro('abc'), null);
    assert.equal(parseEuro('-5'), null);
});

test('percent 70/30 of 50 EUR', () => {
    const e = exp({ amount_cents: 5000, paid_by: 1, split_mode: 'percent', shares: [{ person_id: 1, value: 7000 }, { person_id: 2, value: 3000 }] });
    assert.deepEqual([...shareCents(e)], [[1, 3500], [2, 1500]]);
    assert.equal(validateExpense(e), null);
});

test('percent 33.34/33.33/33.33 of 100 EUR', () => {
    const e = exp({ amount_cents: 10000, paid_by: 1, split_mode: 'percent', shares: [{ person_id: 1, value: 3334 }, { person_id: 2, value: 3333 }, { person_id: 3, value: 3333 }] });
    assert.deepEqual([...shareCents(e)], [[1, 3334], [2, 3333], [3, 3333]]);
});

test('percent must add up to exactly 100', () => {
    const e = exp({ amount_cents: 10000, paid_by: 1, split_mode: 'percent', shares: [{ person_id: 1, value: 6000 }, { person_id: 2, value: 3000 }] });
    assert.match(validateExpense(e)!, /90/);
    assert.match(validateExpense({ ...e, shares: [{ person_id: 1, value: 6000 }, { person_id: 2, value: 4500 }] })!, /105/);
});

test('parsePercent', () => {
    assert.equal(parsePercent('70'), 7000);
    assert.equal(parsePercent('33,34'), 3334);
    assert.equal(parsePercent('12.5'), 1250);
    assert.equal(parsePercent('100'), 10000);
    assert.equal(parsePercent('101'), null);
    assert.equal(parsePercent('1,234'), null);
    assert.equal(parsePercent('x'), null);
});

test('evenPercents adds up to 100', () => {
    assert.deepEqual(evenPercents(3), [3334, 3333, 3333]);
    assert.deepEqual(evenPercents(4), [2500, 2500, 2500, 2500]);
    assert.deepEqual(evenPercents(0), []);
});

test('old share-based expenses keep their cents and show as percent', () => {
    const e = exp({ amount_cents: 10000, paid_by: 1, split_mode: 'shares', shares: [{ person_id: 1, value: 2 }, { person_id: 2, value: 1 }, { person_id: 3, value: 1 }] });
    assert.deepEqual([...shareCents(e)], [[1, 5000], [2, 2500], [3, 2500]]);
    assert.deepEqual([...sharePercents(e)], [[1, 5000], [2, 2500], [3, 2500]]);
    const odd = exp({ ...e, shares: [{ person_id: 1, value: 1 }, { person_id: 2, value: 1 }, { person_id: 3, value: 1 }] });
    assert.equal([...sharePercents(odd).values()].reduce((a, v) => a + v, 0), 10000);
});
test('who an expense is for, in words', () => {
    const two = [{ id: 1, name: 'Felix' }, { id: 2, name: 'Anna' }, { id: 3, name: 'Tom', former: true }];
    const both = [{ person_id: 1, value: 1 }, { person_id: 2, value: 1 }];
    assert.equal(splitLabel(exp({ amount_cents: 100, paid_by: 1, shares: both }), two), 'alle');
    assert.equal(splitLabel(exp({ amount_cents: 100, paid_by: 1, shares: [{ person_id: 2, value: 1 }] }), two), 'Anna');
    assert.equal(splitLabel(exp({ amount_cents: 100, paid_by: 1, split_mode: 'amounts', shares: both }), two), 'alle, feste Beträge');
    assert.equal(splitLabel(exp({ amount_cents: 100, paid_by: 1, split_mode: 'percent', shares: [{ person_id: 1, value: 7000 }, { person_id: 2, value: 3000 }] }), two), 'Felix 70 %, Anna 30 %');
});
test('sortExpenses: Datum, Hinzugefügt, Ausgelegt von, Betrag', async () => {
    const { sortExpenses } = await import('./costs.js');
    const list = [
        exp({ id: 1, date: '2026-07-14', amount_cents: 500, paid_by: 3, shares: all() }),
        exp({ id: 2, date: '', amount_cents: 9000, paid_by: 1, shares: all() }),
        exp({ id: 3, date: '2026-07-16', amount_cents: 1200, paid_by: 2, shares: all() }),
        exp({ id: 4, date: '2026-07-14', amount_cents: 1200, paid_by: 1, shares: all() }),
    ];
    const name = (id: number) => people.find((p) => p.id === id)!.name;
    const ids = (by: Parameters<typeof sortExpenses>[1], desc: boolean) => sortExpenses(list, by, desc, name).map((e) => e.id);
    assert.deepEqual(ids('date', true), [3, 4, 1, 2]);
    assert.deepEqual(ids('date', false), [4, 1, 3, 2]); // ohne Datum bleibt am Ende
    assert.deepEqual(ids('added', true), [4, 3, 2, 1]);
    assert.deepEqual(ids('added', false), [1, 2, 3, 4]);
    assert.deepEqual(ids('amount', true), [2, 4, 3, 1]);
    assert.deepEqual(ids('amount', false), [1, 4, 3, 2]);
    assert.deepEqual(ids('paid_by', false), [3, 4, 2, 1]); // Anna, Felix (4 vor 2), Tom
    assert.deepEqual(list.map((e) => e.id), [1, 2, 3, 4]); // Original unverändert
});
