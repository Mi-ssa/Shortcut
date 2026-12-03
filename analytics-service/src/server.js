import { buildApp } from './app.js';
import { config } from './config.js';
import { startConsumer } from './consumer.js';

const app = buildApp();
let stopConsumer;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Cerrando analytics-service');

  try {
    if (stopConsumer) await stopConsumer();
    await app.close();
  } catch (error) {
    app.log.error({ err: error }, 'Error durante el apagado');
    process.exitCode = 1;
  }
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

try {
  stopConsumer = await startConsumer(app.log);
  await app.listen({ host: '0.0.0.0', port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'No se pudo iniciar analytics-service');
  await shutdown('startup failure');
  process.exitCode = 1;
}
