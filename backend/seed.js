import { pathToFileURL } from 'node:url';
import { postgresPool } from './repository.js';
import { restaurants,menu } from '../database/catalog.js';
export async function seed(pool){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(20261230)');const existing=await client.query('SELECT COUNT(*)::int AS count FROM restaurants');
  if(!existing.rows[0].count){for(const {items:_items,...r} of restaurants)await client.query('INSERT INTO restaurants (id,data) VALUES ($1,$2)',[r.id,r]);for(const m of menu)await client.query('INSERT INTO menu_items (id,restaurant_id,data) VALUES ($1,$2,$3)',[m.id,m.restaurantId,m]);}
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const pool=postgresPool();try{await seed(pool);console.log('Demo catalogue seeded if empty; existing data was preserved.');}finally{await pool.end();}}
