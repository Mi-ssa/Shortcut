import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const migrationPath = fileURLToPath(new URL('./migrations/001_init.sql', import.meta.url));

try {
  const migration = await readFile(migrationPath, 'utf8');
  await pool.query(migration);
  console.info('Migración de auth-service aplicada.');
} catch (error) {
  console.error('No se pudo aplicar la migración de auth-service:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
