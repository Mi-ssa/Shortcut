import 'dotenv/config';
import { z } from 'zod';

const configSchema = z.object({
  REDIRECT_PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  REDIS_URL: z.string().min(1),
  CLICK_STREAM_KEY: z.string().trim().min(1).default('clicks:stream'),
  CLICK_STREAM_MAXLEN: z.coerce.number().int().positive().max(2_147_483_647).default(100_000),
  TRUST_PROXY: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('warn'),
});

const result = configSchema.safeParse(process.env);

if (!result.success) {
  console.error('Configuración inválida para redirect-service:', result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  port: result.data.REDIRECT_PORT,
  redisUrl: result.data.REDIS_URL,
  clickStreamKey: result.data.CLICK_STREAM_KEY,
  clickStreamMaxLen: result.data.CLICK_STREAM_MAXLEN,
  trustProxy: result.data.TRUST_PROXY,
  logLevel: result.data.LOG_LEVEL,
};
