import { buildApp } from './app.js';
import { config } from './config.js';

const app = buildApp();
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Cerrando url-service');

  try {
    await app.close();
  } catch (error) {
    app.log.error({ err: error }, 'Error durante el apagado');
    process.exitCode = 1;
  }
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

try {
  await app.listen({ host: '0.0.0.0', port: config.urlPort });
} catch (error) {
  app.log.error({ err: error }, 'No se pudo iniciar url-service');
  await app.close();
  process.exitCode = 1;
}
