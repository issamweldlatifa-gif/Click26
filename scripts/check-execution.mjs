import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>readFileSync(p,'utf8');
export function check(source,table){
 const ids=[...source.matchAll(/^## (D\d+(?:\.\d+)*)\b/gm)].map(m=>m[1]);
 const rows=table.split('\n').filter(s=>s.startsWith('|D')).map(s=>s.split('|').slice(1,-1));
 assert(ids.length>0); assert.deepEqual(rows.map(r=>r[0]).sort(),ids.sort(),'AR-02 coverage');
 assert.equal(rows.filter(r=>r[1]==='NEXT').length,1,'one next action');
 for(const [id,state,action,code,test] of rows){
  assert(['NEXT','READY','BLOCKED','DOC','PARTIAL'].includes(state)&&action.trim().length>=12,id);
  if(state==='PARTIAL')assert(code!==test&&code.endsWith('.mjs')&&test.endsWith('.test.mjs')&&[code,test].every(p=>existsSync(p)&&read(p).trim()),id+' evidence');
 }
 return rows;
}
const source=read('docs/architecture/AR-02.md'),table=read('docs/Execution.md');
const rows=check(source,table);
assert.throws(()=>check(source+'\n## D999 · missing',table),/coverage/);
assert.throws(()=>check(source,table.replace('|D01|BLOCKED|','|D01|PARTIAL|')),/evidence/);
for(const [id,state,action] of rows) console.log(id,state,action);
