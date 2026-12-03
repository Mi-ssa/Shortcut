import 'dotenv/config';
import { z } from 'zod';

const configSchema = z.object({
  AUTH_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  AUTH_DB_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().min(1).default('1h'),
});

const result = configSchema.safeParse(process.env);

if (!result.success) {
  console.error('Configuración inválida para auth-service:', result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  authPort: result.data.AUTH_PORT,
  authDbUrl: result.data.AUTH_DB_URL,
  jwtSecret: result.data.JWT_SECRET,
  jwtExpiresIn: result.data.JWT_EXPIRES_IN,
};
