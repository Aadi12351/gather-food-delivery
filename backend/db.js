import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { restaurants,menu } from '../database/catalog.js';
const dir=fileURLToPath(new URL('../database/',import.meta.url));
mkdirSync(dir,{recursive:true});
export function openDatabase(path=process.env.DATABASE_PATH || `${dir}/gather.sqlite`){
 const db=new DatabaseSync(path);db.exec(readFileSync(`${dir}/schema.sql`,'utf8'));
 if(!db.prepare('SELECT COUNT(*) AS count FROM restaurants').get().count){
  db.exec('BEGIN');
  try{for(const {items,...r} of restaurants)db.prepare('INSERT INTO restaurants VALUES (?,?)').run(r.id,JSON.stringify(r));for(const m of menu)db.prepare('INSERT INTO menu_items VALUES (?,?,?)').run(m.id,m.restaurantId,JSON.stringify(m));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 }
 return db;
}
