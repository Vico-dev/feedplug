const test = require('node:test');
const assert = require('node:assert/strict');

const { CsvUploadError, prepareCsvConfig, saveCsvUpload } = require('../../lib/csv-upload');

test('un CSV chargé peut être réutilisé par le compte qui l’a déposé', async () => {
  const files = new Map();
  const storage = {
    bucket(name) {
      assert.equal(name, 'fixture-uploads');
      return {
        file(key) {
          return {
            async save(data, options) {
              assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
              files.set(key, data);
            },
            async exists() { return [files.has(key)]; },
          };
        },
      };
    },
  };
  const upload = { storage, bucketName: 'fixture-uploads', accountId: 'fixture-owner' };
  const uploadId = await saveCsvUpload({ ...upload, buffer: Buffer.from('id,title\n1,Sample') });
  const ownerConfig = await prepareCsvConfig({ ...upload, config: { uploadId } });
  assert.equal(ownerConfig.uploadId, uploadId);
  assert.equal(ownerConfig.csvUrl, null);
  const legacyClientConfig = await prepareCsvConfig({ ...upload, config: { gcsPath: ownerConfig.gcsPath } });
  assert.deepEqual(legacyClientConfig, ownerConfig);
  await assert.rejects(prepareCsvConfig({
    ...upload, accountId: 'fixture-other', config: { uploadId },
  }), CsvUploadError);
});

test('la modification d’une source peut conserver un chemin déjà enregistré', async () => {
  const existing = { gcsPath: 'gs://fixture-uploads/uploads/migrated.csv' };
  const options = { bucketName: 'fixture-uploads', accountId: 'fixture-owner', config: { ...existing } };
  assert.deepEqual(await prepareCsvConfig({ ...options, existing }), existing);
  await assert.rejects(prepareCsvConfig(options), CsvUploadError);
});
