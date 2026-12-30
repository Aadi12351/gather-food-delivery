import {connectRepository} from './repository.js';
import {createApp} from './app.js';
const db=await connectRepository();
const port=Number(process.env.PORT||5001),host=process.env.HOST||'127.0.0.1';
const server=createApp(db).listen(port,host,()=>console.log(JSON.stringify({event:'server_started',host,port,database:db.kind})));
let stopping=false;
async function shutdown(){
 if(stopping)return;stopping=true;
 const timer=setTimeout(()=>process.exit(1),25000);timer.unref();
 server.close(async()=>{try{await db.close();clearTimeout(timer);process.exit(0);}catch{process.exit(1);}});
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
