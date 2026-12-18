import { previewGateway } from './deployment.js';
// Session only: no localStorage, sessionStorage, cookies, user IDs or analytics.
// Numeric experiment evidence is sent to the same-origin isolated endpoint.
const $=id=>document.getElementById(id);
const notes=[];
let doorOpen=false, controller=null, generation=0, guideState=null;
const number=id=>Number($(id).value);
const select=()=>document.querySelector('input[name="query"]:checked').value;
const guideReplies={
 next:["Build a rover. Predict where it will land before you run it.","Change one part of the build and compare the two runs."],
 hint:["Look for two rules that fit the same run.","Pick a run where those rules predict different landings."],
 why:["I can learn a rule from examples. One example can fool me.","A new test can show which rule works. Even a good guess can be wrong."]
};
const guideLabels={next:"What can I try?",hint:"Give me a hint",why:"Why does it work?"};
function text(id,value){$(id).textContent=value}
function row(body, values){
 const tr=document.createElement('tr');
 for(const value of values){const td=document.createElement('td');td.textContent=String(value);tr.append(td)}
 body.append(tr);
}
function renderTrack(landing=0,stride=0){
 const track=$('track');track.replaceChildren();
 for(let i=0;i<=18;i++){const tick=document.createElement('span');tick.className='tick'+(i===landing&&landing?' landing':stride&&i<=landing&&i>0&&i%stride===0?' hop':'');tick.textContent=String(i);track.append(tick)}
}
function renderNotes(){
 text('run-count',notes.length+' / 18 runs');
 $('empty-notes').hidden=notes.length>0;$('notes-table').hidden=notes.length===0;
 $('notes-body').replaceChildren();
 notes.forEach((n,i)=>row($('notes-body'),[i+1,n.stride,n.hops,n.landing]));
 $('door').disabled=notes.length===0;
}
function clearResult(message=''){ $('receipt').hidden=true;text('query-status',message);$('results-body').replaceChildren();$('predictions').replaceChildren()}
function cancel(message=''){generation++;controller?.abort();controller=null;$('query').disabled=false;clearResult(message)}
function setDoor(open){
 doorOpen=open;$('engine-room').hidden=!open;$('door').setAttribute('aria-expanded',String(open));text('door',open?'Close engine room':'Open secret door');
}
function reset(){
 cancel();notes.length=0;setDoor(false);renderNotes();renderTrack();$('stride').value='2';$('hops').value='2';$('guess').value='';$('target-stride').value='3';$('target-hops').value='3';document.querySelector('input[value="all"]').checked=true;$('launch').disabled=true;guideState=null;renderGuide();
 text('feedback','Where will the rover land? Choose your prediction first.');
}
function renderGuide(){
 for(const b of document.querySelectorAll('[data-guide]')){
  const active=guideState?.intent===b.dataset.guide;const finished=active&&guideState.depth===1;
  b.setAttribute('aria-pressed',String(active));b.disabled=finished;
  b.textContent=finished?guideLabels[b.dataset.guide]+' (done)':active?'Tell me more':guideLabels[b.dataset.guide];
 }
 text('guide-message',guideState?guideReplies[guideState.intent][guideState.depth]:'You are the teacher! Show me a run. Then we can test my rule.');
}
async function query(){
 if(!doorOpen||!notes.length)return;
 cancel();const version=generation;const request=new AbortController();controller=request;
 const timer=setTimeout(()=>request.abort(),8000);
 $('query').disabled=true;text('query-status','Running SQL on a fresh temporary database…');
 const input={examples:notes.map(n=>({...n})),challenge:{stride:number('target-stride'),hops:number('target-hops')},select:select()};
 try{
  const response=await fetch('/api/guest-sql/predict',{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(input),signal:request.signal,mode:'same-origin',credentials:previewGateway?'same-origin':'omit',cache:'no-store',referrerPolicy:'no-referrer'});
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error();
  const result=await response.json();
  if(version!==generation)return;
  if(!result?.database||!Array.isArray(result.database.rows)||!Array.isArray(result.candidates))throw new Error();
  text('engine-name',result.database.engine);text('sql',result.database.select);text('create',result.database.create);text('insert',result.database.insert);text('bindings',JSON.stringify(result.database.bindings));
  $('results-body').replaceChildren();result.database.rows.forEach(n=>row($('results-body'),[n.id,n.stride,n.hops,n.landing]));
  $('predictions').replaceChildren();
  for(const candidate of result.candidates){const li=document.createElement('li');li.textContent=candidate.rule+' → predicts '+candidate.prediction;$('predictions').append(li)}
  text('next-test',result.next?'Try '+result.next.hops+' hops of '+result.next.stride+' next to test the rules.':'You have tested every possible rover build in this selection.');
  $('receipt').hidden=false;text('query-status',result.database.rows.length+' row(s) returned. Compare the rules that fit.');
 }catch{
  if(version===generation)clearResult('The lab could not run this query. Please try again.');
 }finally{
  clearTimeout(timer);if(version===generation){controller=null;$('query').disabled=false}
 }
}
for(let i=1;i<=18;i++){const opt=document.createElement('option');opt.value=String(i);opt.textContent=String(i);$('guess').append(opt)}
$('guess').addEventListener('change',()=>{$('launch').disabled=!$('guess').value;renderTrack()});
for(const id of ['stride','hops'])$(id).addEventListener('change',()=>{$('guess').value='';$('launch').disabled=true;renderTrack();text('feedback','Choose a prediction for your new build.')});
$('launch').addEventListener('click',()=>{
 const stride=number('stride'),hops=number('hops'),landing=stride*hops,guess=number('guess');
 if(!guess)return;
 renderTrack(landing,stride);
 if(guess!==landing){text('feedback','Not quite! Your rover landed on '+landing+'. Count the equal hops and try again.');return}
 const duplicate=notes.some(n=>n.stride===stride&&n.hops===hops);
 if(!duplicate){notes.push({stride,hops,landing});cancel('New evidence added. Run SELECT to compare.')}
 renderNotes();text('feedback',duplicate?'Correct! You already recorded this build. Try another.':'Correct! You collected a real observation. Open the secret SQL door.');
});
$('door').addEventListener('click',()=>{setDoor(!doorOpen);if(doorOpen)void query();else cancel()});
$('query').addEventListener('click',query);
for(const id of ['target-stride','target-hops'])$(id).addEventListener('change',()=>cancel('New test selected. Run SELECT.'));
for(const el of document.querySelectorAll('input[name="query"]'))el.addEventListener('change',()=>cancel('New query selected. Run SELECT.'));
$('reset').addEventListener('click',reset);
for(const b of document.querySelectorAll('[data-guide]'))b.addEventListener('click',()=>{const intent=b.dataset.guide;guideState={intent,depth:guideState?.intent===intent?1:0};renderGuide()});
reset();
