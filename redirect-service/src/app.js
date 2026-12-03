import Fastify from 'fastify';
import { config } from './config.js';
import { publishClickEvent } from './clickEvent.js';
import { redis } from './redis.js';

const shortcodePattern = /^[0-9a-zA-Z]{6,16}$/;

export function buildApp() {
  const app = Fastify({
    logger: { level: config.logLevel },
    trustProxy: config.trustProxy,
  });

  app.get('/health', async (request, reply) => {
    try {
      await redis.ping();
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'No se pudo comprobar Redis');
      return reply.code(503).send({ error: 'service_unavailable' });
    }
  });

  app.get('/:code', async (request, reply) => {
    const { code } = request.params;
    if (!shortcodePattern.test(code)) {
      return reply.code(404).send({ error: 'not_found' });
    }

    let longUrl;
    try {
      longUrl = await redis.get(`url:${code}`);
    } catch (error) {
      request.log.error({ err: error }, 'No se pudo resolver el código corto');
      return reply.code(503).send({ error: 'service_unavailable' });
    }

    if (!longUrl) {
      return reply.code(404).send({ error: 'not_found' });
    }

    reply.header('Cache-Control', 'no-store');
    reply.code(302).header('Location', longUrl).send();

    setImmediate(() => {
      publishClickEvent({
        code,
        ip: request.ip,
        userAgent: request.headers['user-agent'],
      }).catch((error) => {
        request.log.error({ err: error, code }, 'No se pudo publicar el evento de clic');
      });
    });

    return reply;
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: 'not_found' });
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Error al procesar la solicitud');
    return reply.code(500).send({ error: 'internal_server_error' });
  });

  app.addHook('onClose', async () => {
    await redis.quit();
  });

  return app;
}
