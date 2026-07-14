'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { deleteComparatorAccount, USER_TABLES } = require('../../domains/comparator-account/deletion');

function mockPrisma({ user } = {}) {
  const execs = [];
  return {
    execs,
    async $queryRawUnsafe(sql, ..._params) {
      if (sql.includes('FROM "ComparatorUser"')) return user ? [user] : [];
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      execs.push({ sql, params });
      return 1;
    },
  };
}

test('deleteComparatorAccount: purge toutes les tables user + magic links par e-mail', async () => {
  const prisma = mockPrisma({ user: { id: 'u1', email: 'a@b.fr' } });
  const res = await deleteComparatorAccount(prisma, 'u1');
  assert.strictEqual(res.deleted, true);

  for (const table of USER_TABLES) {
    const del = prisma.execs.find((e) => e.sql.includes(`"${table}"`) && e.sql.startsWith('DELETE'));
    assert.ok(del, `DELETE attendu sur ${table}`);
    assert.deepStrictEqual(del.params, ['u1']);
  }
  const magic = prisma.execs.find((e) => e.sql.includes('"ComparatorMagicLink"'));
  assert.ok(magic && magic.sql.includes('email'), 'magic links purgés par e-mail');
  assert.deepStrictEqual(magic.params, ['a@b.fr']);
});

test('deleteComparatorAccount: ClickEvent ANONYMISÉ (pas supprimé), user supprimé en dernier', async () => {
  const prisma = mockPrisma({ user: { id: 'u1', email: 'a@b.fr' } });
  await deleteComparatorAccount(prisma, 'u1');

  const click = prisma.execs.find((e) => e.sql.includes('"ClickEvent"'));
  assert.ok(click, 'ClickEvent traité');
  assert.ok(click.sql.startsWith('UPDATE') && click.sql.includes('userid = NULL'), 'anonymisation, pas DELETE');

  const last = prisma.execs[prisma.execs.length - 1];
  assert.ok(last.sql.includes('DELETE FROM "ComparatorUser"'), 'ComparatorUser supprimé en dernier');
});

test('deleteComparatorAccount: user inexistant -> idempotent, aucune écriture', async () => {
  const prisma = mockPrisma({ user: null });
  const res = await deleteComparatorAccount(prisma, 'ghost');
  assert.strictEqual(res.deleted, false);
  assert.strictEqual(prisma.execs.length, 0);
});
