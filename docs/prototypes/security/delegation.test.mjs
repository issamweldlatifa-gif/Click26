import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesMandate as match} from './delegation.mjs';
const r={person:'a',site:'S1',action:'readReport'},m={...r,active:true,revokedAt:null,start:10,end:20};
for(const [name,change,req,time,expected] of [
 ['start',{}, {},10,true],['too early',{}, {},9,false],['expired',{}, {},20,false],['revoked after preparation',{revokedAt:12},{},13,false],['other site',{}, {site:'S2'},12,false],['other person',{}, {person:'b'},12,false],['other action',{}, {action:'write'},12,false],['unknown status',{revokedAt:undefined},{},12,false],['invalid clock',{}, {},NaN,false]
])test(name,()=>assert.equal(match({...m,...change},{...r,...req},time),expected));
