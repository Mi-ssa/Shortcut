import 'dotenv/config';
import { hostname } from 'node:os';
import { z } from 'zod';

const configSchema = z.object({
  ANALYTICS_PORT: z.coerce.number().int().min(1).max(65535).default(3004),
  ANALYTICS_DB_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  CONSUMER_NAME: z.string().default(hostname()).transform((value) => value.trim() || hostname()),
  STREAM_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
  STREAM_BLOCK_MS: z.coerce.number().int().min(1).max(60_000).default(1000),
  LINK_META_TTL_SECONDS: z.coerce.number().int().min(1).max(2_147_483_647).default(300),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('warn'),
});

const result = configSchema.safeParse(process.env);

if (!result.success) {
  console.error('Configuración inválida para analytics-service:', result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  port: result.data.ANALYTICS_PORT,
  analyticsDbUrl: result.data.ANALYTICS_DB_URL,
  redisUrl: result.data.REDIS_URL,
  jwtSecret: result.data.JWT_SECRET,
  consumerName: result.data.CONSUMER_NAME,
  streamBatchSize: result.data.STREAM_BATCH_SIZE,
  streamBlockMs: result.data.STREAM_BLOCK_MS,
  linkMetaTtlSeconds: result.data.LINK_META_TTL_SECONDS,
  logLevel: result.data.LOG_LEVEL,
};
