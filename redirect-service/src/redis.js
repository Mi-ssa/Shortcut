import Redis from 'ioredis';
import { config } from './config.js';

export const redis = new Redis(config.redisUrl, {
  enableAutoPipelining: true,
  maxRetriesPerRequest: 1,
  retryStrategy: (attempt) => Math.min(attempt * 100, 3_000),
});

redis.on('error', (error) => {
  console.error('Error de conexión con Redis:', error.message);
});
