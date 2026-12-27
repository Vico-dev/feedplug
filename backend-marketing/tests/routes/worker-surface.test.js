const test = require('node:test');
const assert = require('node:assert/strict');
const { isWorkerOnlyPathAllowed } = require('../../server-minimal');

test('le worker n’admet que ses sondes et la remise de tâches', () => {
  for (const path of ['/health', '/api/v1/health', '/internal/jobs/run']) {
    assert.equal(isWorkerOnlyPathAllowed(path), true);
  }
  for (const path of ['/api/v1/ready', '/api/v1/ingestion/sources', '/public/feed/fixture/gmc.csv']) {
    assert.equal(isWorkerOnlyPathAllowed(path), false);
  }
});
