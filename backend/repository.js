import pg from 'pg';
import { readFileSync } from 'node:fs';

// All HTTP handlers use this asynchronous contract, regardless of the storage engine.
export function sqliteRepository(db) {
 const decode=row=>row?JSON.parse(row.data):null;
 return {
  kind:'sqlite',
  async health(){db.prepare('SELECT COUNT(*) AS count FROM restaurants').get();},
  async listRestaurants(){return db.prepare('SELECT data FROM restaurants ORDER BY id').all().map(decode);},
  async getRestaurant(id){return decode(db.prepare('SELECT data FROM restaurants WHERE id=?').get(id));},
  async listMenu(id){return db.prepare('SELECT data FROM menu_items WHERE restaurant_id=? ORDER BY id').all(id).map(decode);},
  async getMenuItem(id){return decode(db.prepare('SELECT data FROM menu_items WHERE id=?').get(id));},
  async addMenuItem(item){const id=db.prepare('SELECT COALESCE(MAX(id),0)+1 AS next FROM menu_items').get().next;const result={...item,id};db.prepare('INSERT INTO menu_items VALUES (?,?,?)').run(id,item.restaurantId,JSON.stringify(result));return result;},
  async updateMenuItem(item){db.prepare('UPDATE menu_items SET data=? WHERE id=?').run(JSON.stringify(item),item.id);return item;},
  async createOrder(order,session){db.prepare('INSERT INTO orders VALUES (?,?,?,?)').run(order.id,session,order.createdAt,JSON.stringify(order));return order;},
  async listOrders(session){return (session?db.prepare('SELECT data FROM orders WHERE session=? ORDER BY created_at DESC').all(session):db.prepare('SELECT data FROM orders ORDER BY created_at DESC').all()).map(decode);},
  async getOrder(id){return decode(db.prepare('SELECT data FROM orders WHERE id=?').get(id));},
  async updateOrder(order){db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(order),order.id);return order;},
  async close(){db.close();}
 };
}

export function postgresPool() {
 if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required for PostgreSQL.');
 const sslMode=process.env.DATABASE_SSL||'disable';
 if(!['disable','verify-full'].includes(sslMode))throw Error('DATABASE_SSL must be disable or verify-full.');
 return new pg.Pool({connectionString:process.env.DATABASE_URL,max:Number(process.env.DB_POOL_MAX||5),connectionTimeoutMillis:5000,idleTimeoutMillis:30000,statement_timeout:10000,ssl:sslMode==='verify-full'?{rejectUnauthorized:true,...(process.env.DATABASE_CA_FILE?{ca:readFileSync(process.env.DATABASE_CA_FILE,'utf8')}:{})}:false});
}

export function postgresRepository(pool) {
 const one=async(sql,args)=>{const {rows}=await pool.query(sql,args);return rows[0]?.data||null;};
 const all=async(sql,args)=>{const {rows}=await pool.query(sql,args);return rows.map(r=>r.data);};
 return {
  kind:'postgres',
  // A successful TCP connection alone does not mean the application schema is ready.
  async health(){const result=await pool.query('SELECT version FROM schema_migrations WHERE version=1');if(!result.rowCount)throw Error('Schema migration 1 has not run.');},
  listRestaurants:()=>all('SELECT data FROM restaurants ORDER BY id'),
  getRestaurant:id=>one('SELECT data FROM restaurants WHERE id=$1',[id]),
  listMenu:id=>all('SELECT data FROM menu_documents WHERE restaurant_id=$1 ORDER BY id',[id]),
  getMenuItem:id=>one('SELECT data FROM menu_documents WHERE id=$1',[id]),
  async addMenuItem(item){
   // Allocate with a PostgreSQL sequence rather than MAX(id)+1 under concurrent requests.
   const {rows}=await pool.query("INSERT INTO menu_items (restaurant_id,data) VALUES ($1,$2) RETURNING id",[item.restaurantId,item]);
   // The row's canonical id is read from its relational column by the query below.
   return {...item,id:rows[0].id};
  },
  async updateMenuItem(item){await pool.query('UPDATE menu_items SET data=$1 WHERE id=$2',[item,item.id]);return item;},
  async createOrder(order,session){await pool.query('INSERT INTO orders (id,session,created_at,data) VALUES ($1,$2,$3,$4)',[order.id,session,order.createdAt,order]);return order;},
  listOrders:session=>session?all('SELECT data FROM orders WHERE session=$1 ORDER BY created_at DESC',[session]):all('SELECT data FROM orders ORDER BY created_at DESC'),
  getOrder:id=>one('SELECT data FROM orders WHERE id=$1',[id]),
  async updateOrder(order){await pool.query('UPDATE orders SET data=$1 WHERE id=$2',[order,order.id]);return order;},
  close:()=>pool.end()
 };
}

export async function connectRepository() {
 if((process.env.DATABASE_PROVIDER||'sqlite')==='postgres')return postgresRepository(postgresPool());
 if(process.env.DATABASE_PROVIDER&&process.env.DATABASE_PROVIDER!=='sqlite')throw Error('Unknown DATABASE_PROVIDER.');
 const {openDatabase}=await import('./db.js');return sqliteRepository(openDatabase());
}
