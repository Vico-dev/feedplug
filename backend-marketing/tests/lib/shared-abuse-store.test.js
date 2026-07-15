const test = require('node:test');
const assert = require('node:assert');
const { createSharedAbuseProtection } = require('../../lib/shared-abuse-store');

/**
 * Faux Prisma en mémoire : émule les 4 requêtes du store partagé
 * (check de migration, upsert compteur, lecture, delete) sur une Map
 * keyée par `${scope}:${ratelimitkey}`.
 */
function createFakePrisma() {
  const rows = new Map();
  return {
    $queryRawUnsafe: async (sql, ...params) => {
      if (sql.includes('information_schema.tables')) {
        return [{ table_name: 'shared_rate_limits' }];
      }
      if (sql.includes('INSERT INTO shared_rate_limits')) {
        const [scope, key, resetAt] = params;
        const id = `${scope}:${key}`;
        const existing = rows.get(id);
        if (!existing || new Date(existing.resetat).getTime() <= Date.now()) {
          rows.set(id, { hitcount: 1, resetat: resetAt });
        } else {
          existing.hitcount += 1;
        }
        const row = rows.get(id);
        return [{ hitcount: row.hitcount, resetat: row.resetat }];
      }
      if (sql.includes('SELECT hitcount')) {
        const [scope, key] = params;
        const row = rows.get(`${scope}:${key}`);
        if (!row || new Date(row.resetat).getTime() <= Date.now()) return [];
        return [{ hitcount: row.hitcount, resetat: row.resetat }];
      }
      throw new Error(`SQL non émulé: ${sql.slice(0, 60)}`);
    },
    $executeRawUnsafe: async (sql, ...params) => {
      if (sql.includes('DELETE FROM shared_rate_limits') && sql.includes('scope = $1')) {
        const [scope, key] = params;
        rows.delete(`${scope}:${key}`);
        return 1;
      }
      if (sql.includes('DELETE FROM shared_rate_limits')) {
        // prune des lignes expirées
        for (const [id, row] of rows) {
          if (new Date(row.resetat).getTime() <= Date.now()) rows.delete(id);
        }
        return 1;
      }
      throw new Error(`SQL non émulé: ${sql.slice(0, 60)}`);
    },
  };
}

function createStore() {
  const prisma = createFakePrisma();
  return createSharedAbuseProtection({
    ensurePrismaReady: async () => true,
    getPrisma: () => prisma,
    getClientIp: (req) => req?.ip || '203.0.113.1',
    jwt: { verify: () => { throw new Error('no jwt in tests'); } },
    getJwtSecret: () => 'test-secret',
    isPreflightRequest: () => false,
    isHealthRequest: () => false,
    normalizeAuthActionToken: (t) => t,
    hashAuthActionToken: (t) => t,
  });
}

test('lockout par IP conservé : 5 échecs depuis la même IP bloquent', async () => {
  const store = createStore();
  for (let i = 0; i < 5; i++) {
    await store.recordLoginFailure('198.51.100.7', `victime${i}@example.com`);
  }
  const status = await store.getLoginFailureStatus('198.51.100.7', 'autre@example.com');
  assert.strictEqual(status.blocked, true);
});

test('lockout par email : brute-force distribué (rotation IP) bloqué au 10e échec', async () => {
  const store = createStore();
  // 9 échecs sur le même compte depuis 9 IPs distinctes : pas encore bloqué.
  for (let i = 0; i < 9; i++) {
    await store.recordLoginFailure(`203.0.113.${i}`, 'cible@example.com');
  }
  let status = await store.getLoginFailureStatus('203.0.113.200', 'cible@example.com');
  assert.strictEqual(status.blocked, false);
  // 10e échec : la clé email dépasse son seuil, peu importe l'IP.
  await store.recordLoginFailure('203.0.113.9', 'cible@example.com');
  status = await store.getLoginFailureStatus('203.0.113.201', 'cible@example.com');
  assert.strictEqual(status.blocked, true);
  // Les autres comptes ne sont pas affectés depuis une IP propre.
  const other = await store.getLoginFailureStatus('203.0.113.202', 'sain@example.com');
  assert.strictEqual(other.blocked, false);
});

test("l'email est normalisé (casse + espaces) pour le compteur", async () => {
  const store = createStore();
  for (let i = 0; i < 10; i++) {
    await store.recordLoginFailure(`192.0.2.${i}`, i % 2 ? 'Cible@Example.COM' : '  cible@example.com ');
  }
  const status = await store.getLoginFailureStatus('192.0.2.100', 'cible@example.com');
  assert.strictEqual(status.blocked, true);
});

test('un login réussi réinitialise les compteurs IP et email', async () => {
  const store = createStore();
  for (let i = 0; i < 9; i++) {
    await store.recordLoginFailure(`203.0.113.${i}`, 'cible@example.com');
  }
  await store.recordLoginSuccess('203.0.113.0', 'cible@example.com');
  await store.recordLoginFailure('203.0.113.50', 'cible@example.com');
  const status = await store.getLoginFailureStatus('203.0.113.51', 'cible@example.com');
  assert.strictEqual(status.blocked, false);
});

test('sans email fourni, le comportement IP seul reste inchangé', async () => {
  const store = createStore();
  for (let i = 0; i < 4; i++) {
    await store.recordLoginFailure('198.51.100.9');
  }
  let status = await store.getLoginFailureStatus('198.51.100.9');
  assert.strictEqual(status.blocked, false);
  await store.recordLoginFailure('198.51.100.9');
  status = await store.getLoginFailureStatus('198.51.100.9');
  assert.strictEqual(status.blocked, true);
});
