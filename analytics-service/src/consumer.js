import { pool } from './db.js';
import { config } from './config.js';
import { blockingRedis, workerRedis } from './redis.js';

const STREAM = 'clicks:stream';
const GROUP = 'analytics';
const IDEMPOTENCY_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_TRANSACTION_ATTEMPTS = 5;

function parseFields(fields) {
  const values = {};
  for (let index = 0; index < fields.length; index += 2) {
    values[fields[index]] = fields[index + 1];
  }

  const timestamp = Number(values.ts);
  if (
    typeof values.code !== 'string'
    || !/^[0-9a-zA-Z]{6,16}$/.test(values.code)
    || !Number.isSafeInteger(timestamp)
    || timestamp <= 0
    || typeof values.country !== 'string'
    || !/^[A-Z]{2}$/.test(values.country)
    || typeof values.device !== 'string'
    || !/^[a-zA-Z0-9_-]{1,32}$/.test(values.device)
  ) {
    throw new Error('El evento de clic tiene campos inválidos.');
  }

  return {
    code: values.code,
    timestamp,
    date: new Date(timestamp).toISOString().slice(0, 10),
    country: values.country,
    device: values.device,
  };
}

async function getLinkMeta(code) {
  const cacheKey = `link:meta:${code}`;
  const cached = await workerRedis.get(cacheKey);

  if (cached !== null) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      await workerRedis.del(cacheKey);
      console.warn(`Caché de metadatos inválida para ${code}; se consultará PostgreSQL.`);
    }
  }

  const { rows } = await pool.query(
    'SELECT user_id, campaign FROM links WHERE code = $1',
    [code],
  );
  const meta = rows[0]
    ? { userId: rows[0].user_id, campaign: rows[0].campaign }
    : null;

  await workerRedis.set(cacheKey, JSON.stringify(meta), 'EX', config.linkMetaTtlSeconds);
  return meta;
}

async function recordClick(eventId, event, meta) {
  const markerKey = `analytics:processed:${eventId}`;
  const linkPrefix = `clicks:${event.code}`;
  const campaignPrefix = meta?.campaign
    ? `campaign:${meta.userId}:${meta.campaign}`
    : null;

  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    await workerRedis.watch(markerKey);

    try {
      if (await workerRedis.get(markerKey)) {
        await workerRedis.unwatch();
        return;
      }

      const transaction = workerRedis.multi();
      transaction.set(markerKey, '1', 'EX', IDEMPOTENCY_TTL_SECONDS);
      transaction.incr(linkPrefix);
      transaction.incr(`${linkPrefix}:${event.date}`);
      transaction.hincrby(`${linkPrefix}:country`, event.country, 1);
      transaction.hincrby(`${linkPrefix}:device`, event.device, 1);

      if (campaignPrefix) {
        transaction.incr(`${campaignPrefix}:total`);
        transaction.incr(`${campaignPrefix}:daily:${event.date}`);
        transaction.hincrby(`${campaignPrefix}:country`, event.country, 1);
        transaction.hincrby(`${campaignPrefix}:device`, event.device, 1);
      }

      const results = await transaction.exec();
      if (results === null) continue;

      const failedCommand = results.find(([error]) => error);
      if (failedCommand) throw failedCommand[0];
      return;
    } catch (error) {
      await workerRedis.unwatch();
      throw error;
    }
  }

  throw new Error(`No se pudo confirmar el evento ${eventId} tras varios intentos.`);
}

async function processMessage(message, logger) {
  const [eventId, fields] = message;

  try {
    const event = parseFields(fields);
    const meta = await getLinkMeta(event.code);
    await recordClick(eventId, event, meta);
    await workerRedis.xack(STREAM, GROUP, eventId);
  } catch (error) {
    logger.error({ err: error, eventId }, 'No se pudo procesar el evento; queda pendiente');
  }
}

async function reclaimPending(logger) {
  let cursor = '0-0';

  do {
    const [nextCursor, messages] = await blockingRedis.xautoclaim(
      STREAM,
      GROUP,
      config.consumerName,
      0,
      cursor,
      'COUNT',
      config.streamBatchSize,
    );

    for (const message of messages) {
      await processMessage(message, logger);
    }

    cursor = nextCursor;
  } while (cursor !== '0-0');
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function consume(logger, isStopping) {
  try {
    await reclaimPending(logger);
  } catch (error) {
    logger.error({ err: error }, 'No se pudieron reclamar eventos pendientes');
  }

  while (!isStopping()) {
    try {
      const result = await blockingRedis.xreadgroup(
        'GROUP',
        GROUP,
        config.consumerName,
        'COUNT',
        config.streamBatchSize,
        'BLOCK',
        config.streamBlockMs,
        'STREAMS',
        STREAM,
        '>',
      );

      if (!result) continue;
      const messages = result[0][1];
      for (const message of messages) {
        if (isStopping()) break;
        await processMessage(message, logger);
      }
    } catch (error) {
      if (isStopping()) break;
      logger.error({ err: error }, 'Error al leer el stream de clics');
      await delay(1000);
    }
  }
}

export async function startConsumer(logger) {
  try {
    await workerRedis.xgroup('CREATE', STREAM, GROUP, '0', 'MKSTREAM');
  } catch (error) {
    if (error.message !== 'BUSYGROUP Consumer Group name already exists') throw error;
  }

  let stopping = false;
  const task = consume(logger, () => stopping);

  return async function stopConsumer() {
    if (stopping) return;
    stopping = true;
    blockingRedis.disconnect();
    await task;
  };
}
