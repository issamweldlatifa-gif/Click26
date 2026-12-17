import test from 'node:test';
import assert from 'node:assert/strict';
import {intake} from './intake.mjs';
const x={seller:'A',cycle:1,bag:1,expected:20,matched:Array.from({length:19},(_,i)=>i),final:true};
test('count in progress',()=>assert.equal(intake(new Set(),{...x,final:false}).action,'none'));
test('complete',()=>assert.equal(intake(new Set(),{...x,matched:[...x.matched,19]}).action,'none'));
test('duplicate unit and replay',()=>{const s=new Set(),r=intake(s,{...x,matched:[...x.matched,0]});assert.equal(r.missing,1);assert.equal(r.notify,'A');assert.equal(r.team,'warehouse');assert.deepEqual(intake(s,x),{action:'reuse',key:r.key})});
for(const field of ['seller','cycle','bag'])test(field,()=>{const s=new Set();intake(s,x);assert.equal(intake(s,{...x,[field]:2}).action,'open')});
