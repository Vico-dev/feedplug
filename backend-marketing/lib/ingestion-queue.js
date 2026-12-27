const { randomUUID } = require('node:crypto');

function getStaleRunTimeoutMinutes() {
  return Math.max(30, Number.parseInt(process.env.STALE_RUN_TIMEOUT_MIN, 10) || 30);
}

async function enqueueIngestionRun(prisma, { feedId, accountId, trigger, enqueue, jobType }) {
  const run = await prisma.$transaction(async tx => {
    const [feed] = await tx.$queryRawUnsafe(
      'SELECT id FROM "Feed" WHERE id = $1 AND accountid = $2 FOR UPDATE',
      feedId, accountId,
    );
    if (!feed) throw new Error('Flux introuvable pour ce compte');
    const [pending] = await tx.$queryRawUnsafe(
      `SELECT id, status FROM "IngestionRun"
       WHERE feedid = $1 AND status IN ('PENDING', 'RUNNING')
         AND COALESCE(startedat, scheduledat) >= NOW() - ($2::int * INTERVAL '1 minute')
       ORDER BY COALESCE(startedat, scheduledat) DESC LIMIT 1`,
      feedId, getStaleRunTimeoutMinutes(),
    );
    if (pending) return pending;
    const id = randomUUID();
    await tx.$executeRawUnsafe(
      `INSERT INTO "IngestionRun" (id, feedid, status, scheduledat) VALUES ($1, $2, 'PENDING', NOW())`,
      id, feedId,
    );
    return { id, status: 'PENDING', created: true };
  });
  if (run.created) {
    try {
      await enqueue(jobType, { feedId, accountId, ingestionRunId: run.id, trigger }, {
        dedupKey: `ingest:${run.id}`,
      });
    } catch (error) {
      await prisma.$executeRawUnsafe(
        `UPDATE "IngestionRun" SET status = 'FAILED', finishedat = NOW(), errormessage = $1
         WHERE id = $2 AND feedid = $3 AND status = 'PENDING'`,
        'Impossible de placer l’import dans la file de traitement.', run.id, feedId,
      );
      throw error;
    }
  }
  return { id: run.id, status: run.status, created: Boolean(run.created) };
}

module.exports = { enqueueIngestionRun, getStaleRunTimeoutMinutes };
