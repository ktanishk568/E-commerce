import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { closePool, PostgresDatabase } from '../src/db/pool.js';

async function main() {
  const db = new PostgresDatabase();
  await db.ensureSchema();
  console.log('Database schema is up to date.');
  await closePool();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exitCode = 1;
});
