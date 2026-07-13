'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { summarize, splitByUnlock } = require('../../domains/cashback/wallet');

test('summarize: ventile pending / available / paid', () => {
  const w = summarize([
    { status: 'pending', total: 3.5, n: 2 },
    { status: 'validated', total: 4, n: 1 },
    { status: 'payable', total: 2, n: 1 },
    { status: 'paid', total: 10, n: 3 },
    { status: 'rejected', total: 99, n: 1 }, // ignoré
  ]);
  assert.strictEqual(w.pending, 3.5);
  assert.strictEqual(w.available, 6);      // validated + payable
  assert.strictEqual(w.paid, 10);
  assert.strictEqual(w.lifetime, 16);      // available + paid
  assert.strictEqual(w.currency, 'EUR');
});

test('summarize: wallet vide', () => {
  const w = summarize([]);
  assert.deepStrictEqual(w, { pending: 0, available: 0, paid: 0, lifetime: 0, currency: 'EUR' });
});

test('splitByUnlock: verrouillé → tout le validé est "locked", rien de retirable', () => {
  const w = splitByUnlock({ pending: 2, available: 6, paid: 0 }, false);
  assert.strictEqual(w.unlocked, false);
  assert.strictEqual(w.withdrawable, 0);
  assert.strictEqual(w.locked, 6);
  assert.strictEqual(w.pending, 2); // le pending reste à part, jamais retirable
});

test('splitByUnlock: débloqué → le validé devient retirable', () => {
  const w = splitByUnlock({ pending: 2, available: 6, paid: 0 }, true);
  assert.strictEqual(w.unlocked, true);
  assert.strictEqual(w.withdrawable, 6);
  assert.strictEqual(w.locked, 0);
});
