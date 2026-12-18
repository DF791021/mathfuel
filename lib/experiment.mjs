// Adapted from the reviewed PR #9 roverLab.ts and shared/roverLab.ts,
// 0bc0f738c973cd71539473224e5aec7deb855241. No MySQL/account dependencies.
import { DatabaseSync } from 'node:sqlite';

export const queries = Object.freeze({
  all: 'SELECT * FROM runs ORDER BY id;',
  first: 'SELECT * FROM runs ORDER BY id LIMIT 1;',
  latest: 'SELECT * FROM runs ORDER BY id DESC LIMIT 1;'
});
const rules = [
  { rule: 'stride + hops', run: x => x.stride + x.hops },
  { rule: 'stride × hops', run: x => x.stride * x.hops },
  { rule: 'stride alone', run: x => x.stride },
  { rule: 'hops alone', run: x => x.hops }
];
const exact = (obj, keys) => obj !== null && typeof obj === 'object' &&
  !Array.isArray(obj) && Object.keys(obj).length === keys.length &&
  keys.every(key => Object.hasOwn(obj, key));
const integer = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
const dimensions = x => integer(x.stride,1,3) && integer(x.hops,1,6);

export function validExperiment(x) {
  return exact(x,['examples','challenge','select']) &&
    Array.isArray(x.examples) && x.examples.length >= 1 && x.examples.length <= 18 &&
    x.examples.every(e => exact(e,['stride','hops','landing']) && dimensions(e) &&
      integer(e.landing,1,18) && e.landing === e.stride * e.hops) &&
    new Set(x.examples.map(e=>e.stride*10+e.hops)).size === x.examples.length &&
    exact(x.challenge,['stride','hops']) && dimensions(x.challenge) &&
    typeof x.select === 'string' && Object.hasOwn(queries,x.select);
}

function learn(rows, challenge) {
  const fits = rules.filter(r => rows.every(row => r.run(row) === row.landing));
  let next = null, best = -Infinity;
  for(let stride=1;stride<=3;stride++) for(let hops=1;hops<=6;hops++){
    if(rows.some(r=>r.stride===stride && r.hops===hops)) continue;
    const guesses=fits.map(r=>r.run({stride,hops}));
    const pairs=guesses.reduce((n,g,i)=>n+guesses.slice(i+1).filter(v=>v!==g).length,0);
    const distance=Math.abs(stride-challenge.stride)+Math.abs(hops-challenge.hops);
    const score=pairs*100-distance*10+(hops>challenge.hops?2:0)+(stride>challenge.stride?1:0);
    if(score>best){best=score;next={stride,hops}}
  }
  return { candidates:fits.map(r=>({rule:r.rule,prediction:r.run(challenge)})),next };
}

export function experiment(input) {
  if (!validExperiment(input)) throw new TypeError('Invalid experiment');
  const {examples,challenge,select} = input;
  const db = new DatabaseSync(':memory:');
  try {
    const create='CREATE TABLE runs (id INTEGER PRIMARY KEY, stride INTEGER, hops INTEGER, landing INTEGER);';
    const insert='INSERT INTO runs (stride, hops, landing) VALUES (?, ?, ?);';
    db.exec(create);
    const statement=db.prepare(insert);
    const bindings=examples.map(e=>[e.stride,e.hops,e.landing]);
    for(const values of bindings) statement.run(...values);
    const rows=db.prepare(queries[select]).all().map(row=>({...row}));
    return {
      database:{engine:'SQLite '+db.prepare('SELECT sqlite_version() AS version').get().version,
        create,insert,bindings,select:queries[select],rows},
      model:'MathCool · rule learner v1',
      ...learn(rows,challenge)
    };
  } finally { db.close(); }
}
