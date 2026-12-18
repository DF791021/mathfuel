import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createLabServer} from '../server.mjs';
const input={examples:[{stride:2,hops:2,landing:4},{stride:2,hops:3,landing:6}],challenge:{stride:3,hops:3},select:'all'};
async function withServer(env,fn){
 const server=createLabServer(env).listen(0,'127.0.0.1');await once(server,'listening');
 try{await fn('http://127.0.0.1:'+server.address().port)}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
}
const preview={VERCEL_ENV:'preview'};
const predict=(base,body=input,headers={})=>fetch(base+'/api/guest-sql/predict',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
test('preview real HTTP delivers working SQL, no cache or Set-Cookie',()=>withServer(preview,async base=>{
 const r=await predict(base);assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null);assert.match(r.headers.get('cache-control'),/no-store/);
 const out=await r.json();assert.equal(out.candidates[0].prediction,9);assert.equal(out.database.rows.length,2);
}));
test('production off prevents both UI and API even if full MathCool flag enabled',()=>withServer({VERCEL_ENV:'production',MATHCOOL_RELEASE:'1'},async base=>{
 for(const path of ['/','/sql-lab/','/sql-lab/app.js','/api/guest-sql/predict'])assert.equal((await fetch(base+path)).status,404);
 assert.equal((await predict(base)).status,404);
}));
test('production explicit isolated flag enables only guest SQL',()=>withServer({VERCEL_ENV:'production',MATHCOOL_GUEST_SQL_RELEASE:'1'},async base=>{
 assert.equal((await fetch(base+'/sql-lab/')).status,200);assert.equal((await predict(base)).status,200);
 for(const path of ['/login','/signup','/forgot-password','/reset-password','/dashboard','/parent','/practice','/missions','/shop','/workshop','/api/trpc/auth.me','/api/trpc/auth.register','/api/trpc/parent.getChildren','/api/oauth','/api/google','/api/stripe/webhook','/api/consent','/api/mathcool/predict/2x2-4/3x3/all']){
  for(const method of ['GET','POST'])assert.equal((await fetch(base+path,{method})).status,404,path);
 }
}));
test('strict HTTP boundary rejects invalid shapes, injection, wrong method and encoding',()=>withServer(preview,async base=>{
 assert.equal((await predict(base,{...input,select:'DROP TABLE runs'})).status,400);
 assert.equal((await predict(base,{...input,email:'example@example.test'})).status,400);
 assert.equal((await predict(base,{...input,examples:[input.examples[0],input.examples[0]]})).status,400);
 assert.equal((await fetch(base+'/api/guest-sql/predict')).status,405);
 assert.equal((await fetch(base+'/api/guest-sql/predict',{method:'POST',body:'plain'})).status,415);
 assert.equal((await predict(base,input,{'content-encoding':'gzip'})).status,415);
 assert.equal((await predict(base,input,{'sec-fetch-site':'cross-site'})).status,403);
 assert.equal((await fetch(base+'/api/guest-sql/predict?student=example',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})).status,400);
 assert.equal((await fetch(base+'/api/guest-sql/predict',{method:'POST',headers:{'content-type':'application/json'},body:'{' })).status,400);
}));
test('oversized body fail closed, including chunked HTTP',()=>withServer(preview,async base=>{
 assert.equal((await predict(base,{...input,extra:'x'.repeat(2000)})).status,413);
 const body=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('x'.repeat(1000)));c.enqueue(new TextEncoder().encode('x'.repeat(1000)));c.close()}});
 assert.equal((await fetch(base+'/api/guest-sql/predict',{method:'POST',duplex:'half',headers:{'content-type':'application/json'},body})).status,413);
}));
test('UI serves only same-origin local resources, CSP blocks third-party, no profile forms',()=>withServer(preview,async base=>{
 const r=await fetch(base+'/sql-lab/');const html=await r.text();
 assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/default-src 'none'/);assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/);assert.equal(r.headers.get('set-cookie'),null);
 assert.doesNotMatch(html,/https?:\/\/|<form|type="(?:email|password)"|<textarea/i);
 const js=await (await fetch(base+'/sql-lab/app.js')).text();
 assert.match(js,/credentials:previewGateway\?'same-origin':'omit'/);
 const deployment=await(await fetch(base+'/sql-lab/deployment.js')).text();assert.match(deployment,/previewGateway = false/);assert.doesNotMatch(js,/localStorage\.|sessionStorage\.|document\.cookie|https?:\/\//);
 assert.equal((await fetch(base+'/sql-lab/styles.css')).status,200);
}));
