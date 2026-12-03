import Redis from 'ioredis';
import { config } from './config.js';

function createRedisClient(name) {
  const client = new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    retryStrategy: (attempt) => Math.min(attempt * 100, 3_000),
  });

  client.on('error', (error) => {
    console.error(`Error de conexión Redis (${name}):`, error.message);
  });

  return client;
}

export const redis = createRedisClient('api');
export const workerRedis = createRedisClient('consumer');
export const blockingRedis = createRedisClient('consumer-blocking');

export async function closeRedisConnections() {
  await Promise.all(
    [redis, workerRedis, blockingRedis].map((client) => (
      client.status === 'end' ? Promise.resolve() : client.quit()
    )),
  );
}
