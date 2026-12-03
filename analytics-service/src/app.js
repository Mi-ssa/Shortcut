import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { ZodError, z } from 'zod';
import { config } from './config.js';
import { pool } from './db.js';
import { closeRedisConnections, redis } from './redis.js';
import statsRoutes from './routes/stats.js';

const userClaimsSchema = z.object({ sub: z.string().uuid() });

export function buildApp() {
  const app = Fastify({ logger: { level: config.logLevel } });

  app.register(jwt, { secret: config.jwtSecret });

  app.decorate('authenticate', async function authenticate(request, reply) {
    try {
      await request.jwtVerify();
      const claims = userClaimsSchema.safeParse(request.user);
      if (!claims.success) throw new Error('JWT sin identificador de usuario válido.');
      request.user = claims.data;
    } catch {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'Token inválido o ausente.',
      });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'validation_error',
        message: 'Los datos enviados no son válidos.',
      });
    }

    if (error.code?.startsWith('FST_JWT_')) {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'Token inválido o ausente.',
      });
    }

    if (error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({
        error: error.code ?? 'request_error',
        message: error.message,
      });
    }

    request.log.error({ err: error }, 'Error al procesar la solicitud');
    return reply.code(500).send({
      error: 'internal_server_error',
      message: 'Error interno del servidor.',
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: 'not_found',
      message: 'Ruta no encontrada.',
    });
  });

  app.get('/health', async (request, reply) => {
    try {
      await Promise.all([pool.query('SELECT 1'), redis.ping()]);
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'No se pudo comprobar PostgreSQL y Redis');
      return reply.code(503).send({
        error: 'service_unavailable',
        message: 'PostgreSQL o Redis no están disponibles.',
      });
    }
  });

  app.register(statsRoutes);

  app.addHook('onClose', async () => {
    await Promise.all([pool.end(), closeRedisConnections()]);
  });

  return app;
}
