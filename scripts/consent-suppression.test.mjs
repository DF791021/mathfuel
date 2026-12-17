import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {MysqlIndependentSuppressionFence,recordCoreWithdrawal,suppressionKeyCheck} from "../server/_core/consentSuppression.ts";
import {suppressionClear} from "../server/_core/consentEnrollment.ts";
const subject=randomUUID(), storeId=randomUUID(), guardianRef=randomUUID();
function fixture(){
  const rows=new Set();let identity=storeId, outage=false;
  const key=randomBytes(32), keyCheck=suppressionKeyCheck(storeId,key);
  const pool={execute:async(sql,args)=>{
    if(outage)throw Error("unavailable");
    if(sql.startsWith("SELECT i.storeId"))return [identity===args[1]&&keyCheck===args[2]?[{storeId:identity,n:rows.has(args[0])?1:0}]:[]];
    if(identity!==args[1]||keyCheck!==args[2])return [{affectedRows:0}];
    if(rows.has(args[0]))throw Object.assign(Error("duplicate"),{code:"ER_DUP_ENTRY"});
    rows.add(args[0]);return [{affectedRows:1}];
  }};
  const fence=new MysqlIndependentSuppressionFence(pool,storeId,key);
  const wrongKeyFence=new MysqlIndependentSuppressionFence(pool,storeId,randomBytes(32));
  return {fence,wrongKeyFence,rows,wrong:()=>{identity=randomUUID();},outage:v=>{outage=v;}};
}
test("independent tombstone retains denial even when the primary grants are restored; no raw reference in store",async()=>{
  const f=fixture();
  assert(await suppressionClear(f.fence,subject));
  assert(await f.fence.suppressCore(subject));
  assert(await f.fence.suppressCore(subject));
  assert.equal(f.rows.size,1);
  assert.match([...f.rows][0],/^[a-f0-9]{64}$/);
  assert(![...f.rows][0].includes(subject));
  assert.equal(await f.fence.status(subject),"suppressed");
  assert.equal(await suppressionClear(f.fence,subject),false);
  f.wrong();assert.equal(await f.fence.status(subject),"unavailable");
  assert.equal(await f.fence.suppressCore(subject),false);
});
test("outage fails closed; only owner can withdraw; positive acknowledgement requires both writes",async()=>{
  const f=fixture();let local=0;
  const directory={findGuardian:async id=>id===1?guardianRef:null,ownsChild:async(g,c)=>g===guardianRef&&c===subject};
  const ledger={withdraw:async()=>{local++;return true;}};
  const parent={id:1,userType:"parent",role:"user"};
  assert.equal(await recordCoreWithdrawal({...parent,id:2},subject,directory,ledger,f.fence),"denied");
  assert.equal(local,0);
  f.outage(true);
  assert.equal(await suppressionClear(f.fence,subject),false);
  assert.equal(await recordCoreWithdrawal(parent,subject,directory,ledger,f.fence),"incomplete");
  assert.equal(local,1);
  f.outage(false);
  assert.equal(await recordCoreWithdrawal(parent,subject,directory,ledger,f.fence),"recorded");
  assert.equal(local,2);assert.equal(await f.fence.status(subject),"suppressed");
});

test("wrong key on correct store never returns clear or inserts a tombstone",async()=>{
  const f=fixture();
  assert(await f.fence.suppressCore(subject));
  assert.equal(await f.wrongKeyFence.status(subject),"unavailable");
  assert.equal(await suppressionClear(f.wrongKeyFence,subject),false);
  assert.equal(await f.wrongKeyFence.suppressCore(randomUUID()),false);
  assert.equal(f.rows.size,1);
  assert.equal(await f.fence.status(subject),"suppressed");
});
