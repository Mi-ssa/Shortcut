import 'dotenv/config';
import { z } from 'zod';

const positiveInt = z.coerce.number().int().positive().max(2_147_483_647);

const configSchema = z.object({
  URL_PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  URLS_DB_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  DEFAULT_TTL_SECONDS: positiveInt.default(2_592_000),
  RATE_LIMIT_FREE: positiveInt.default(5),
  RATE_LIMIT_PREMIUM: positiveInt.default(20),
  RATE_LIMIT_WINDOW_SECONDS: positiveInt.default(60),
  BASE_URL: z.string().url().refine((value) => {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, 'BASE_URL debe ser una URL HTTP o HTTPS válida.'),
});

const result = configSchema.safeParse(process.env);

if (!result.success) {
  console.error('Configuración inválida para url-service:', result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  urlPort: result.data.URL_PORT,
  urlsDbUrl: result.data.URLS_DB_URL,
  redisUrl: result.data.REDIS_URL,
  jwtSecret: result.data.JWT_SECRET,
  defaultTtlSeconds: result.data.DEFAULT_TTL_SECONDS,
  rateLimitFree: result.data.RATE_LIMIT_FREE,
  rateLimitPremium: result.data.RATE_LIMIT_PREMIUM,
  rateLimitWindowSeconds: result.data.RATE_LIMIT_WINDOW_SECONDS,
  baseUrl: result.data.BASE_URL.replace(/\/+$/, ''),
};
