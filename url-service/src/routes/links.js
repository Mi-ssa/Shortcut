import { pool } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { enforceRateLimit } from '../rateLimit.js';
import { redis } from '../redis.js';
import {
  createLinkSchema,
  paginationSchema,
  updateLinkSchema,
} from '../schemas.js';
import { generateShortCode } from '../shortcode.js';

const linkColumns = `
  id,
  code,
  long_url AS "longUrl",
  campaign,
  active,
  expires_at AS "expiresAt",
  created_at AS "createdAt"
`;

function redisKey(code) {
  return `url:${code}`;
}

async function restoreRedisMapping(link) {
  const key = redisKey(link.code);

  if (!link.active) {
    await redis.del(key);
    return;
  }

  if (link.expires_at) {
    const remainingMs = new Date(link.expires_at).getTime() - Date.now();
    if (remainingMs <= 0) {
      await redis.del(key);
      return;
    }
    await redis.set(key, link.long_url, 'PX', remainingMs);
    return;
  }

  await redis.set(key, link.long_url);
}

async function rollbackTransaction(client, request) {
  try {
    await client.query('ROLLBACK');
  } catch (error) {
    request.log.error({ err: error }, 'No se pudo revertir la transacción');
  }
}

export default async function linkRoutes(app) {
  app.post('/', { preHandler: app.authenticate }, async (request, reply) => {
    const input = createLinkSchema.parse(request.body);
    const user = request.user;

    const ttlSeconds = user.plan === 'free'
      ? input.ttlSeconds ?? config.defaultTtlSeconds
      : input.ttlSeconds;

    if (user.plan === 'free' && ttlSeconds > config.defaultTtlSeconds) {
      throw new HttpError(
        400,
        'invalid_ttl',
        'El TTL del plan free no puede superar el máximo configurado.',
      );
    }

    await enforceRateLimit(redis, user.sub, user.plan, config);

    const code = await generateShortCode(redis);
    const expiresAt = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null;
    const key = redisKey(code);
    const client = await pool.connect();
    let redisWriteAttempted = false;

    try {
      await client.query('BEGIN');
      const result = await client.query(
        `INSERT INTO links (code, long_url, user_id, campaign, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING code, long_url, campaign, expires_at`,
        [code, input.url, user.sub, input.campaign ?? null, expiresAt],
      );
      const link = result.rows[0];

      redisWriteAttempted = true;
      if (ttlSeconds) {
        await redis.set(key, link.long_url, 'EX', ttlSeconds);
      } else {
        await redis.set(key, link.long_url);
      }

      await client.query('COMMIT');

      return reply.code(201).send({
        code: link.code,
        shortUrl: `${config.baseUrl}/${link.code}`,
        longUrl: link.long_url,
        campaign: link.campaign,
        expiresAt: link.expires_at,
      });
    } catch (error) {
      if (redisWriteAttempted) {
        try {
          await redis.del(key);
        } catch (cleanupError) {
          request.log.error({ err: cleanupError, code }, 'No se pudo limpiar el mapeo Redis');
        }
      }
      await rollbackTransaction(client, request);
      throw error;
    } finally {
      client.release();
    }
  });

  app.get('/', { preHandler: app.authenticate }, async (request) => {
    const { limit, offset } = paginationSchema.parse(request.query);
    const { rows } = await pool.query(
      `SELECT ${linkColumns}
       FROM links
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [request.user.sub, limit, offset],
    );
    return { links: rows, limit, offset };
  });

  app.get('/:code', { preHandler: app.authenticate }, async (request, reply) => {
    const { rows } = await pool.query(
      `SELECT ${linkColumns}
       FROM links
       WHERE code = $1 AND user_id = $2`,
      [request.params.code, request.user.sub],
    );

    if (!rows[0]) {
      return reply.code(404).send({
        error: 'not_found',
        message: 'Enlace no encontrado.',
      });
    }

    return rows[0];
  });

  app.patch('/:code', { preHandler: app.authenticate }, async (request, reply) => {
    const { active } = updateLinkSchema.parse(request.body);
    const client = await pool.connect();
    let previousLink;
    let redisWriteAttempted = false;

    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `SELECT code, long_url, active, expires_at
         FROM links
         WHERE code = $1 AND user_id = $2
         FOR UPDATE`,
        [request.params.code, request.user.sub],
      );

      previousLink = rows[0];
      if (!previousLink) {
        await client.query('ROLLBACK');
        return reply.code(404).send({
          error: 'not_found',
          message: 'Enlace no encontrado.',
        });
      }

      if (
        active
        && previousLink.expires_at
        && new Date(previousLink.expires_at).getTime() <= Date.now()
      ) {
        throw new HttpError(409, 'link_expired', 'No se puede reactivar un enlace expirado.');
      }

      const { rows: updatedRows } = await client.query(
        `UPDATE links
         SET active = $1
         WHERE code = $2 AND user_id = $3
         RETURNING ${linkColumns}`,
        [active, request.params.code, request.user.sub],
      );

      redisWriteAttempted = true;
      if (!active) {
        await redis.del(redisKey(previousLink.code));
      } else {
        const updatedLink = {
          ...previousLink,
          active: true,
          expires_at: updatedRows[0].expiresAt,
        };
        const key = redisKey(updatedLink.code);
        if (updatedLink.expires_at) {
          const remainingMs = new Date(updatedLink.expires_at).getTime() - Date.now();
          if (remainingMs <= 0) {
            throw new HttpError(409, 'link_expired', 'No se puede reactivar un enlace expirado.');
          }
          await redis.set(key, updatedLink.long_url, 'PX', remainingMs);
        } else {
          await redis.set(key, updatedLink.long_url);
        }
      }

      await client.query('COMMIT');
      return updatedRows[0];
    } catch (error) {
      if (redisWriteAttempted && previousLink) {
        try {
          await restoreRedisMapping(previousLink);
        } catch (cleanupError) {
          request.log.error(
            { err: cleanupError, code: previousLink.code },
            'No se pudo restaurar el mapeo Redis',
          );
        }
      }
      await rollbackTransaction(client, request);
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete('/:code', { preHandler: app.authenticate }, async (request, reply) => {
    const client = await pool.connect();
    let deletedLink;
    let redisWriteAttempted = false;

    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `DELETE FROM links
         WHERE code = $1 AND user_id = $2
         RETURNING code, long_url, active, expires_at`,
        [request.params.code, request.user.sub],
      );
      deletedLink = rows[0];

      if (!deletedLink) {
        await client.query('ROLLBACK');
        return reply.code(404).send({
          error: 'not_found',
          message: 'Enlace no encontrado.',
        });
      }

      redisWriteAttempted = true;
      await redis.del(redisKey(deletedLink.code));
      await client.query('COMMIT');
      return reply.code(204).send();
    } catch (error) {
      if (redisWriteAttempted && deletedLink) {
        try {
          await restoreRedisMapping(deletedLink);
        } catch (cleanupError) {
          request.log.error(
            { err: cleanupError, code: deletedLink.code },
            'No se pudo restaurar el mapeo Redis',
          );
        }
      }
      await rollbackTransaction(client, request);
      throw error;
    } finally {
      client.release();
    }
  });
}
