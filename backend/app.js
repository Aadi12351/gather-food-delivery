import express from 'express';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {Registry,Histogram,Counter,collectDefaultMetrics} from '@prometheus-io/client';
import {sqliteRepository} from './repository.js';

function invalid(message){return Object.assign(Error(message),{status:400});}
export function createApp(database){
 const db=database.prepare?sqliteRepository(database):database;
 const app=express();
 const registry=new Registry();collectDefaultMetrics({register:registry,prefix:'gather_'});
 const duration=new Histogram({name:'gather_http_request_duration_seconds',help:'HTTP request duration in seconds',labelNames:['method','route','status'],buckets:[.01,.05,.1,.25,.5,1,2,5],registers:[registry]});
 const requests=new Counter({name:'gather_http_requests_total',help:'Completed HTTP requests',labelNames:['method','route','status'],registers:[registry]});
 app.disable('x-powered-by');
 app.use((req,res,next)=>{
  const start=process.hrtime.bigint(),requestId=randomUUID();res.set({'X-Content-Type-Options':'nosniff','X-Request-Id':requestId});
  if(req.path.startsWith('/api'))res.set('Cache-Control','no-store');
  res.on('finish',()=>{if(req.path==='/metrics')return;const labels={method:req.method,route:req.route?.path||'unmatched',status:String(res.statusCode)};const elapsed=Number(process.hrtime.bigint()-start)/1e9;requests.inc(labels);duration.observe(labels,elapsed);if(process.env.LOG_REQUESTS==='true')console.log(JSON.stringify({level:'info',event:'http_request',requestId,method:req.method,route:labels.route,status:res.statusCode,durationMs:Math.round(elapsed*1000)}));});next();
 });
 app.use(express.json({limit:'32kb'}));
 const session=(req,res,next)=>{const token=req.get('X-Session-Id');if(!token||!/^[a-zA-Z0-9-]{32,80}$/.test(token))return res.status(401).json({error:'A valid session is required.'});req.session=token;next();};
 const admin=(req,res,next)=>{const expected=process.env.ADMIN_TOKEN,actual=req.get('Authorization')?.replace(/^Bearer /,'');if(!expected)return res.status(503).json({error:'Set ADMIN_TOKEN on the server to enable restaurant management.'});if(!actual||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return res.status(401).json({error:'Incorrect management key.'});next();};
 app.get('/api/live',(_req,res)=>res.json({status:'alive'}));
 const ready=async(_req,res)=>{try{await db.health();res.json({status:'ok',database:db.kind,environment:process.env.APP_ENV||'local'});}catch{res.status(503).json({status:'not_ready'});}};
 app.get('/api/ready',ready);app.get('/api/health',ready);
 app.get('/metrics',async(_req,res)=>res.type(registry.contentType).send(await registry.metrics()));
 app.get('/api/restaurants',async(_req,res)=>res.json(await db.listRestaurants()));
 app.get('/api/restaurants/:id/menu',async(req,res)=>{if(!/^\d+$/.test(req.params.id))return res.status(404).json({error:'Restaurant not found.'});const restaurant=await db.getRestaurant(Number(req.params.id));if(!restaurant)return res.status(404).json({error:'Restaurant not found.'});res.json({restaurant,items:await db.listMenu(restaurant.id)});});

 async function quote(body){
  if(!body||!Array.isArray(body.items)||!body.items.length||body.items.length>50)throw invalid('Add between 1 and 50 dishes to your bag.');
  const seen=new Set(),items=[];let restaurantId;
  for(const entry of body.items){const {id,quantity}=entry||{};if(!Number.isInteger(id)||!Number.isInteger(quantity)||quantity<1||quantity>20||seen.has(id))throw invalid('Invalid dish or quantity.');seen.add(id);const item=await db.getMenuItem(id);if(!item)throw invalid('A dish is no longer available.');restaurantId??=item.restaurantId;if(restaurantId!==item.restaurantId)throw invalid('Please order from one restaurant at a time.');items.push({...item,quantity});}
  if(body.code!==undefined&&typeof body.code!=='string')throw invalid('Invalid promo code.');
  const restaurant=await db.getRestaurant(restaurantId),subtotal=items.reduce((sum,item)=>sum+item.price*item.quantity,0),code=(body.code||'').trim().toUpperCase();
  if(code&&code!=='GATHER20')throw invalid('That promo code is not valid. Try GATHER20.');
  const discount=code?Math.min(Math.round(subtotal*.2),120):0,delivery=subtotal>=499?0:restaurant.delivery,tax=Math.round((subtotal-discount)*.05);
  return {items,restaurant,subtotal,discount,delivery,tax,total:subtotal-discount+delivery+tax,code};
 }
 app.post('/api/quote',async(req,res)=>res.json(await quote(req.body)));
 app.post('/api/orders',session,async(req,res)=>{
  const {name,phone,address,notes=''}=req.body||{};
  if(typeof name!=='string'||name.trim().length<2||name.length>80)throw invalid('Enter your full name.');
  if(typeof phone!=='string'||!/^\+?[\d\s-]{10,16}$/.test(phone))throw invalid('Enter a valid phone number.');
  if(typeof address!=='string'||address.trim().length<10||address.length>500)throw invalid('Enter a complete delivery address.');
  if(typeof notes!=='string'||notes.length>500)throw invalid('Keep delivery notes under 500 characters.');
  const order={...await quote(req.body),id:`GT-${randomUUID().toUpperCase()}`,createdAt:new Date().toISOString(),customer:{name:name.trim(),phone,address:address.trim(),notes},payment:'Cash on delivery',status:'Confirmed'};
  res.status(201).json(await db.createOrder(order,req.session));
 });
 app.get('/api/orders',session,async(req,res)=>res.json(await db.listOrders(req.session)));
 app.get('/api/admin/orders',admin,async(_req,res)=>res.json(await db.listOrders()));
 app.patch('/api/admin/orders/:id',admin,async(req,res)=>{if(!['Confirmed','Preparing','Out for delivery','Delivered','Cancelled'].includes(req.body?.status))throw invalid('Invalid order status.');const order=await db.getOrder(req.params.id);if(!order)return res.status(404).json({error:'Order not found.'});res.json(await db.updateOrder({...order,status:req.body.status}));});
 app.post('/api/admin/menu',admin,async(req,res)=>{const {restaurantId,name,description,price,veg}=req.body||{};if(!Number.isInteger(restaurantId))throw invalid('Choose a valid kitchen.');const restaurant=await db.getRestaurant(restaurantId);if(!restaurant)return res.status(404).json({error:'Kitchen not found.'});if(typeof name!=='string'||name.trim().length<3||name.length>100||typeof description!=='string'||description.trim().length<10||description.length>500||!Number.isInteger(price)||price<1||price>10000||typeof veg!=='boolean')throw invalid('Enter a dish name, description, dietary preference and a whole rupee price between 1 and 10000.');res.status(201).json(await db.addMenuItem({restaurantId,name:name.trim(),description:description.trim(),price,veg,image:restaurant.image,popular:false}));});
 app.patch('/api/admin/menu/:id',admin,async(req,res)=>{if(!/^\d+$/.test(req.params.id))return res.status(404).json({error:'Dish not found.'});const item=await db.getMenuItem(Number(req.params.id));if(!item)return res.status(404).json({error:'Dish not found.'});const {price}=req.body||{};if(!Number.isInteger(price)||price<1||price>10000)throw invalid('Price must be a whole rupee amount between 1 and 10000.');res.json(await db.updateMenuItem({...item,price}));});
 app.use('/api',(_req,res)=>res.status(404).json({error:'API route not found.'}));
 const dist=fileURLToPath(new URL('../frontend/dist/',import.meta.url));
 if(existsSync(dist)){app.use(express.static(dist));app.get('/{*path}',(_req,res)=>res.sendFile(`${dist}/index.html`));}
 app.use((error,_req,res,_next)=>{const status=error.status>=400&&error.status<500?error.status:500;if(status===500)console.error(JSON.stringify({level:'error',event:'request_failed',type:error.name}));res.status(status).json({error:status===500?'Something went wrong. Please try again.':error.type==='entity.parse.failed'?'Invalid request body.':error.message});});
 return app;
}
