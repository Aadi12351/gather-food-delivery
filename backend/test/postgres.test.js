import {test} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {migrate} from '../migrate.js';
import {seed} from '../seed.js';
import {postgresRepository} from '../repository.js';
import {createApp} from '../app.js';
test('PostgreSQL migration, seeding, generated dish IDs and persisted orders',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 // TEST_DATABASE_URL must name a disposable database, never an existing environment.
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
 let server;
 try{
  const tables=await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
  assert.equal(tables.rowCount,0,'Refusing to run integration fixture against a non-empty database.');
  await migrate(pool);await migrate(pool);await seed(pool);await seed(pool);
  const db=postgresRepository(pool);await db.health();assert.equal((await db.listRestaurants()).length,8);
  const restaurant=await db.getRestaurant(1);
  const dishes=await Promise.all([1,2].map(i=>db.addMenuItem({restaurantId:1,name:`Sample soup ${i}`,description:'Integration fixture',price:199,veg:true,image:restaurant.image,popular:false})));
  assert.notEqual(dishes[0].id,dishes[1].id);assert.equal((await db.getMenuItem(dishes[0].id)).id,dishes[0].id);
  server=createApp(db).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`,session='cccccccc-cccc-cccc-cccc-cccccccccccc';
  const response=await fetch(`${base}/api/orders`,{method:'POST',headers:{'Content-Type':'application/json','X-Session-Id':session},body:JSON.stringify({items:[{id:dishes[0].id,quantity:2}],name:'Sample Customer',phone:'9999999999',address:'Integration sample address only'})});
  assert.equal(response.status,201);const order=await response.json();assert.equal(order.subtotal,398);assert.equal((await db.getOrder(order.id)).id,order.id);assert.equal((await db.listOrders(session)).length,1);assert.equal((await db.listOrders('different-session')).length,0);
  const ready=await fetch(`${base}/api/ready`);assert.equal(ready.status,200);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();}
});
