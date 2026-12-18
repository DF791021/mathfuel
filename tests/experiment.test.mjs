import test from 'node:test';
import assert from 'node:assert/strict';
import {experiment,validExperiment,queries} from '../lib/experiment.mjs';
import {guestEnabled} from '../lib/policy.mjs';
const first={stride:2,hops:2,landing:4}, second={stride:2,hops:3,landing:6};
const input={examples:[first,second],challenge:{stride:3,hops:3},select:'all'};
test('real SQLite and bound rows; first, all, latest affect predictions exactly like PR #9',()=>{
 const result=experiment(input);
 assert.match(result.database.engine,/^SQLite 3\./);
 assert.deepEqual(result.database.bindings,[[2,2,4],[2,3,6]]);
 assert.deepEqual(result.database.rows,[{id:1,...first},{id:2,...second}]);
 assert.deepEqual(result.candidates,[{rule:'stride × hops',prediction:9}]);
 const f=experiment({...input,select:'first'});
 assert.equal(f.database.select,queries.first);
 assert.deepEqual(f.database.rows,[{id:1,...first}]);
 assert.deepEqual(f.candidates.map(x=>x.prediction),[6,9]);
 const l=experiment({...input,select:'latest'});
 assert.equal(l.database.select,queries.latest);
 assert.deepEqual(l.database.rows,[{id:2,...second}]);
});
test('all 18 possible challenges keep the correct learned rule',()=>{
 for(let stride=1;stride<=3;stride++)for(let hops=1;hops<=6;hops++){
  const r=experiment({...input,challenge:{stride,hops}});
  assert.deepEqual(r.candidates,[{rule:'stride × hops',prediction:stride*hops}]);
 }
});
test('fresh SQL database per experiment, never reuses a previous observation',()=>{
 experiment(input);
 const out=experiment({...input,examples:[first]});
 assert.deepEqual(out.database.rows,[{id:1,...first}]);
 assert.deepEqual(experiment({...input,examples:[first],challenge:{stride:2,hops:2}}).next,{stride:2,hops:3});
});
test('maximum 18 valid configurations returns exactly 18 rows',()=>{
 const examples=[];for(let stride=1;stride<=3;stride++)for(let hops=1;hops<=6;hops++)examples.push({stride,hops,landing:stride*hops});
 const out=experiment({...input,examples});
 assert.equal(out.database.rows.length,18);assert.equal(out.next,null);
});
for(const [name,bad] of Object.entries({
 'free-form SQL':{...input,select:'SELECT * FROM users'},
 'prototype selection':{...input,select:'toString'},
 'identity field':{...input,studentId:12},
 'free text':{...input,examples:[{...first,note:'hello'}]},
 'wrong landing':{...input,examples:[{...first,landing:5}]},
 'duplicate runs':{...input,examples:[first,first]},
 'empty runs':{...input,examples:[]},
 '19 runs':{...input,examples:Array(19).fill(first)},
 'stringified number':{...input,challenge:{stride:'3',hops:3}},
 'fractional number':{...input,challenge:{stride:2.5,hops:3}},
 'invalid stride':{...input,challenge:{stride:4,hops:3}},
 'invalid hop count':{...input,challenge:{stride:2,hops:7}},
 'extra challenge data':{...input,challenge:{stride:2,hops:3,email:'x'}},
 'null input':null,
 'array input':[],
 'unknown selection':{...input,select:'random'}
})){
 test('strictly rejects '+name,()=>{assert.equal(validExperiment(bad),false);assert.throws(()=>experiment(bad),/Invalid experiment/)});
}
test('release gate independent, production closed by default',()=>{
 assert.equal(guestEnabled({}),false);
 assert.equal(guestEnabled({VERCEL_ENV:'preview'}),true);
 assert.equal(guestEnabled({VERCEL_ENV:'preview',MATHCOOL_GUEST_SQL_RELEASE:'0'}),false);
 assert.equal(guestEnabled({VERCEL_ENV:'production',MATHCOOL_RELEASE:'1'}),false);
 assert.equal(guestEnabled({VERCEL_ENV:'production',MATHCOOL_GUEST_SQL_RELEASE:'true'}),false);
 assert.equal(guestEnabled({VERCEL_ENV:'production',MATHCOOL_GUEST_SQL_RELEASE:'1'}),true);
});
