import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.analyticsDbUrl,
  options: '-c default_transaction_read_only=on',
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (error) => {
  console.error('Error inesperado en el pool de PostgreSQL:', {
    message: error.message,
    code: error.code,
    stack: error.stack,
  });
});
