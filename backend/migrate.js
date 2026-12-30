import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { postgresPool } from './repository.js';
export async function migrate(pool){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(20261230)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const existing=await client.query('SELECT version FROM schema_migrations WHERE version=1');
  if(!existing.rowCount){await client.query(readFileSync(new URL('../database/postgres/001-initial.sql',import.meta.url),'utf8'));await client.query('INSERT INTO schema_migrations (version) VALUES (1)');}
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const pool=postgresPool();try{await migrate(pool);console.log('Database migrations complete.');}finally{await pool.end();}}
