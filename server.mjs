// Loopback test/acceptance adapter. Vercel uses the identical exported API handler.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {handler} from './api/guest-sql/predict.js';
import {guestEnabled} from './lib/policy.mjs';

const files={
  '/sql-lab/':['index.html','text/html; charset=utf-8'],
  '/sql-lab/app.js':['app.js','text/javascript; charset=utf-8'],
  '/sql-lab/styles.css':['styles.css','text/css; charset=utf-8'],
  '/sql-lab/deployment.js':['deployment.js','text/javascript; charset=utf-8']
};
export const csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
export function createLabServer(env=process.env){
 const api=handler(env);
 return createServer(async(req,res)=>{
   res.setHeader('Cache-Control','private, no-store');
   res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Referrer-Policy','no-referrer');
   res.setHeader('Content-Security-Policy',csp);
   res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
   res.setHeader('X-Frame-Options','DENY');
   if(!guestEnabled(env)){res.writeHead(404).end('Not found');return}
   if(req.url?.split('?')[0]==='/api/guest-sql/predict'){await api(req,res);return}
   if(req.method==='GET'&&(req.url==='/'||req.url==='/sql-lab')){res.writeHead(302,{Location:'/sql-lab/'}).end();return}
   if(req.method!=='GET'||!Object.hasOwn(files,req.url)){res.writeHead(404).end('Not found');return}
   const [filename,type]=files[req.url];
   try{res.setHeader('Content-Type',type);res.end(await readFile(new URL('./public/sql-lab/'+filename,import.meta.url)))}
   catch{res.writeHead(503).end('Lab unavailable')}
 });
}
if(process.argv[1] && new URL('file://'+process.argv[1]).href===import.meta.url){
 const port=Number(process.env.PORT||3300);
 createLabServer().listen(port,'127.0.0.1',()=>console.log('Guest SQL Lab ready on loopback port '+port));
}
