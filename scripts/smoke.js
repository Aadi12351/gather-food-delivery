import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base=(process.env.API_URL||'http://127.0.0.1:5001').replace(/\/$/,'');
const session=randomUUID();
async function call(path,{method='GET',body,token=session}={}){const response=await fetch(`${base}/api${path}`,{method,headers:{'Content-Type':'application/json','X-Session-Id':token},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});return {status:response.status,data:await response.json()};}
assert.equal((await call('/live')).status,200);assert.equal((await call('/ready')).status,200);
const restaurants=await call('/restaurants');assert.equal(restaurants.status,200);assert.ok(restaurants.data.length);
const menu=await call(`/restaurants/${restaurants.data[0].id}/menu`);assert.ok(menu.data.items.length);
const items=[{id:menu.data.items[0].id,quantity:1}],quote=await call('/quote',{method:'POST',body:{items,code:'GATHER20'}});assert.equal(quote.status,200);assert.ok(quote.data.total>0);
assert.equal((await call('/admin/orders')).status,401);
if(process.env.SMOKE_CREATE_ORDER==='true'){
 const order=await call('/orders',{method:'POST',body:{items,name:'CI Sample Customer',phone:'9999999999',address:'CI demonstration address, sample data only'}});assert.equal(order.status,201);
 assert.ok((await call('/orders')).data.some(o=>o.id===order.data.id));assert.equal((await call('/orders',{token:randomUUID()})).data.length,0);
}
console.log('PASS: readiness, catalogue, menu, server quote, protected admin and requested guest-order checks.');
