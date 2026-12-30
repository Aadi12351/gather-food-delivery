// Signature-validating gateway. No Jenkins API token is required or exposed.
const http=require('node:http');
const {createHmac,timingSafeEqual}=require('node:crypto');
const {WEBHOOK_SECRET,GITHUB_REPOSITORY,JENKINS_WEBHOOK_URL}=process.env;
if(!WEBHOOK_SECRET||!GITHUB_REPOSITORY||!JENKINS_WEBHOOK_URL)throw Error('Webhook configuration is required.');
http.createServer(async(req,res)=>{
 if(req.method!=='POST'||req.url!=='/'){res.writeHead(404);res.end();return;}
 try{
  let length=0;const chunks=[];
  for await(const chunk of req){length+=chunk.length;if(length>1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}
  const body=Buffer.concat(chunks),expected=Buffer.from('sha256='+createHmac('sha256',WEBHOOK_SECRET).update(body).digest('hex'));
  const signature=Buffer.from(String(req.headers['x-hub-signature-256']||''));
  if(signature.length!==expected.length||!timingSafeEqual(signature,expected)){res.writeHead(401);res.end('Invalid signature');return;}
  const event=req.headers['x-github-event'];
  if(event==='ping'){res.writeHead(200);res.end('pong');return;}
  const payload=JSON.parse(body.toString('utf8'));
  if(event!=='push'||payload.repository?.full_name!==GITHUB_REPOSITORY||payload.ref!=='refs/heads/main'||payload.deleted){res.writeHead(202);res.end('Event ignored');return;}
  const response=await fetch(JENKINS_WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json','X-GitHub-Event':'push','X-GitHub-Delivery':String(req.headers['x-github-delivery']||''),'X-Hub-Signature-256':signature.toString()},body,signal:AbortSignal.timeout(10000)});
  res.writeHead(response.ok?200:502);res.end(response.ok?'Accepted':'Jenkins rejected delivery');
 }catch{res.writeHead(502);res.end('Webhook processing failed');}
}).listen(9080,'0.0.0.0');
