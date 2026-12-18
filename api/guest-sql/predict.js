import { experiment, validExperiment } from '../../lib/experiment.mjs';
import { guestEnabled } from '../../lib/policy.mjs';

export const MAX_BYTES=1536; // Enough for all 18 unique configurations, no unbounded requests.
function send(res,status,data){
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.end(JSON.stringify(data));
}
async function read(req){
  const length=req.headers['content-length'];
  if(length!==undefined && (!/^\d+$/.test(length)||Number(length)>MAX_BYTES)) throw new RangeError();
  let size=0, chunks=[];
  // Retain only bounded bytes. Continue draining a too-large request rather than
  // holding unbounded memory; the hosting platform must also limit request sizes.
  let oversized=false;
  for await (const chunk of req) {
    const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    size+=bytes.length;
    if(size>MAX_BYTES){oversized=true;chunks=[];continue}
    if(!oversized) chunks.push(bytes);
  }
  if(oversized) throw new RangeError();
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function handler(env=process.env){
  return async function(req,res){
    if(!guestEnabled(env)){send(res,404,{error:'Lab not enabled'});return}
    if(req.method!=='POST'){res.setHeader('Allow','POST');send(res,405,{error:'POST required'});return}
    if((req.url||'').includes('?')){send(res,400,{error:'Unexpected query parameters'});return}
    if((req.headers['content-type']||'').split(';')[0].trim().toLowerCase()!=='application/json'){send(res,415,{error:'JSON required'});return}
    if(req.headers['content-encoding'] && req.headers['content-encoding']!=='identity'){send(res,415,{error:'Unsupported encoding'});return}
    // Browsers cannot request cross-origin experiments. No client credentials are needed.
    if(req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin'){send(res,403,{error:'Same-origin request required'});return}
    let input;
    try {input=await read(req)} catch(err){
      send(res,err instanceof RangeError?413:400,{error:'Invalid experiment body'});return
    }
    if(!validExperiment(input)){send(res,400,{error:'Invalid rover experiment'});return}
    try {send(res,200,experiment(input))} catch {send(res,503,{error:'Lab unavailable'})}
  }
}
export default handler();
