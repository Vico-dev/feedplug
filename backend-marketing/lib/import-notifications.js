const { createHash } = require('node:crypto');
const { createNotification } = require('./notifications');
const { sendImportFailureEmail } = require('../email/email-service');

async function getImportNotificationPreference(prisma, accountId, userId) {
  const [row] = await prisma.$queryRawUnsafe(
    `SELECT COALESCE(p.email_on_failure, TRUE) AS "emailOnFailure"
     FROM "User" u
     LEFT JOIN import_notification_preferences p ON p.userid = u.id
     WHERE u.accountid = $1::text AND u.id = $2::text AND u.status = 'ACTIVE'`,
    accountId, userId
  );
  return row || null;
}

async function saveImportNotificationPreference(prisma, accountId, userId, emailOnFailure) {
  const [row] = await prisma.$queryRawUnsafe(
    `INSERT INTO import_notification_preferences (userid, email_on_failure)
     SELECT id, $3::boolean FROM "User"
     WHERE accountid = $1::text AND id = $2::text AND status = 'ACTIVE'
     ON CONFLICT (userid) DO UPDATE SET email_on_failure = EXCLUDED.email_on_failure
     RETURNING email_on_failure AS "emailOnFailure"`,
    accountId, userId, emailOnFailure
  );
  return row || null;
}

async function notifyImportFailure(prisma, accountId, { feedName, eventKey } = {}, sendEmail = sendImportFailureEmail) {
  if (!prisma || !accountId) return;
  const source = String(feedName || 'flux').slice(0, 200);
  const id = eventKey
    ? 'import-failure-' + createHash('sha256').update(JSON.stringify([accountId, eventKey])).digest('hex')
    : undefined;
  const notification = await createNotification(prisma, accountId, {
    id,
    type: 'error',
    priority: 'high',
    title: `Échec de la synchronisation — ${source}`,
    message: 'Vérifiez l’état de la source et les détails du dernier import dans FeedPlug.',
    actionUrl: '/sources',
  });
  if (!notification) return;

  try {
    const recipients = await prisma.$queryRawUnsafe(
      `SELECT u.email FROM "User" u
       LEFT JOIN import_notification_preferences p ON p.userid = u.id
       WHERE u.accountid = $1::text AND u.status = 'ACTIVE'
         AND u.email IS NOT NULL AND COALESCE(p.email_on_failure, TRUE)`,
      accountId
    );
    const deliveries = await Promise.allSettled(
      recipients.filter(({ email }) => email).map(async ({ email }) => sendEmail(email, source))
    );
    if (deliveries.some(({ status }) => status === 'rejected')) {
      console.warn('Envoi incomplet des alertes e-mail d’import.');
    }
  } catch {
    console.warn('Destinataires des alertes d’import indisponibles.');
  }
}

module.exports = { getImportNotificationPreference, saveImportNotificationPreference, notifyImportFailure };
