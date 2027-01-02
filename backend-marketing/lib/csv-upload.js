const { randomUUID } = require('node:crypto');

const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

class CsvUploadError extends Error {
  constructor(message, code = 'CSV_UPLOAD_INVALID') {
    super(message);
    this.name = 'CsvUploadError';
    this.code = code;
  }
}

function getUploadId(config) {
  if (config?.gcsPath || config?.gcspath) {
    throw new CsvUploadError(
      'Téléversez à nouveau le fichier CSV depuis la page Sources, puis utilisez le nouveau téléversement.',
      'CSV_UPLOAD_REPLACEMENT_REQUIRED'
    );
  }
  const uploadId = config?.uploadId;
  if (uploadId == null) return null;
  if (typeof uploadId !== 'string' || !UPLOAD_ID.test(uploadId)) {
    throw new CsvUploadError('Téléversement CSV invalide. Sélectionnez à nouveau le fichier.');
  }
  return uploadId;
}

function uploadFile({ storage, bucketName, accountId, uploadId }) {
  if (typeof accountId !== 'string' || !accountId || !UPLOAD_ID.test(uploadId)) {
    throw new CsvUploadError('Téléversement CSV invalide. Sélectionnez à nouveau le fichier.');
  }
  if (!storage || !bucketName) throw new Error('Stockage des téléversements CSV indisponible');
  return storage.bucket(bucketName).file(csvUploadObjectKey(accountId, uploadId));
}

async function saveCsvUpload({ storage, bucketName, accountId, buffer, contentType }) {
  const uploadId = randomUUID();
  await uploadFile({ storage, bucketName, accountId, uploadId }).save(buffer, {
    metadata: { contentType },
    preconditionOpts: { ifGenerationMatch: 0 },
  });
  return uploadId;
}

async function validateCsvUpload({ storage, bucketName, accountId, config }) {
  const uploadId = getUploadId(config);
  if (uploadId === null) return;
  const [exists] = await uploadFile({ storage, bucketName, accountId, uploadId }).exists();
  if (!exists) {
    throw new CsvUploadError('Téléversement CSV introuvable pour ce compte. Sélectionnez à nouveau le fichier.');
  }
}

async function readCsvUpload({ storage, bucketName, accountId, config }) {
  const uploadId = getUploadId(config);
  if (uploadId === null) return null;
  try {
    const [content] = await uploadFile({ storage, bucketName, accountId, uploadId }).download();
    return content.toString('utf8');
  } catch (error) {
    if (String(error.code) === '404') {
      throw new CsvUploadError('Fichier CSV introuvable. Téléversez à nouveau le fichier depuis Sources.');
    }
    throw error;
  }
}

function csvUploadObjectPrefix(accountId) {
  const accountNamespace = Buffer.from(accountId).toString('base64url');
  return `imports/csv/${accountNamespace}/`;
}

function csvUploadObjectKey(accountId, uploadId) {
  return `${csvUploadObjectPrefix(accountId)}${uploadId}.csv`;
}

function csvUploadStoragePath(bucketName, accountId, uploadId) {
  return `gs://${bucketName}/${csvUploadObjectKey(accountId, uploadId)}`;
}

async function prepareCsvConfig({ storage, bucketName, accountId, config, existing }) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new CsvUploadError('Configuration CSV invalide.');
  }
  const supplied = config.gcsPath || config.gcspath;
  let uploadId = config.uploadId;
  if (uploadId == null && supplied) {
    // Supporter les éditions de sources préexistantes, sans accepter un autre objet.
    if (supplied === (existing?.gcsPath || existing?.gcspath)) return config;
    const prefix = csvUploadStoragePath(bucketName, accountId, '').slice(0, -4);
    if (typeof supplied === 'string' && supplied.startsWith(prefix) && supplied.endsWith('.csv')) {
      uploadId = supplied.slice(prefix.length, -4);
    } else {
      throw new CsvUploadError('Sélectionnez à nouveau le fichier CSV dans Sources.');
    }
  }
  if (uploadId == null) return config;
  await validateCsvUpload({ storage, bucketName, accountId, config: { uploadId } });
  const gcsPath = csvUploadStoragePath(bucketName, accountId, uploadId);
  if (supplied && supplied !== gcsPath) throw new CsvUploadError('Téléversement CSV invalide.');
  const result = { ...config, uploadId, gcsPath, csvUrl: null };
  delete result.gcspath;
  delete result.csvurl;
  return result;
}

module.exports = { CsvUploadError, readCsvUpload, saveCsvUpload, validateCsvUpload, prepareCsvConfig, csvUploadObjectPrefix, csvUploadStoragePath };
