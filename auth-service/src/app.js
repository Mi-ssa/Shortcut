import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { ZodError } from 'zod';
import { config } from './config.js';
import { pool } from './db.js';
import authRoutes from './routes/auth.js';

export function buildApp() {
  const app = Fastify({ logger: true });

  app.register(jwt, {
    secret: config.jwtSecret,
    sign: { expiresIn: config.jwtExpiresIn },
  });

  app.decorate('authenticate', async function authenticate(request, reply) {
    try {
      await request.jwtVerify();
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

    if (error.code === '23505') {
      return reply.code(409).send({
        error: 'conflict',
        message: 'El correo ya está registrado.',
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

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ok' };
    } catch (error) {
      app.log.error({ err: error }, 'No se pudo comprobar PostgreSQL');
      return reply.code(503).send({
        error: 'service_unavailable',
        message: 'Base de datos no disponible.',
      });
    }
  });

  app.register(authRoutes, { prefix: '/auth' });

  app.addHook('onClose', async () => {
    await pool.end();
  });

  return app;
}
