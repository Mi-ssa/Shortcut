import { buildApp } from './app.js';
import { config } from './config.js';

const app = buildApp();
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Cerrando redirect-service');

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
  await app.listen({ host: '0.0.0.0', port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'No se pudo iniciar redirect-service');
  await app.close();
  process.exitCode = 1;
}
