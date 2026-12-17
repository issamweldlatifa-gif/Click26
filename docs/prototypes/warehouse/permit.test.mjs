import test from 'node:test';import assert from 'node:assert/strict';import {plan,mayScan} from './permit.mjs';
const ids=Array.from({length:100},(_,i)=>`M${i}`),x={expected:ids,listed:[...ids.slice(0,98),'X','Y'],approved:true,cleared:true,separable:true,partialProof:true,site:'T',trip:'A',revision:'1',station:'R',assigned:true,deviceAuthorized:true};
const p=plan(x);
test('only 98 eligible',()=>{assert.equal(p.allowed.length,98);assert.ok(mayScan(p,x,'M0'));for(const id of ['X','Y','M98','M99'])assert.equal(mayScan(p,x,id),false)});
for(const k of ['approved','cleared','separable','partialProof'])test(k,()=>assert.equal(plan({...x,[k]:false}),null));
for(const k of ['site','trip','revision','station','assigned','deviceAuthorized'])test(k,()=>assert.equal(mayScan(p,{...x,[k]:false},'M0'),false));
