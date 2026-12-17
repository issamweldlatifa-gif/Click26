import test from 'node:test';import assert from 'node:assert/strict';import {readiness} from './readiness.mjs';
const s={stage:'pack',approved:true,state:'ONLINE',free:1};
const check=(stations,stages=['pack'],status='PARTIALLY_ACTIVE')=>readiness({stations,status},stages);
test('partial storage only',()=>{const a=['receive','inspect','store'];const list=a.map(stage=>({...s,stage}));assert.equal(check(list,a),'READY');assert.equal(check(list,['pack','dispatch']),'BLOCKED')});
for(const [name,list,want] of [['fallback',[{...s,state:'DOWN'},s],'READY'],['outage',[{...s,state:'DOWN'}],'BLOCKED'],['busy',[{...s,free:0}],'WAIT'],['unapproved',[{...s,approved:false}],'BLOCKED']])test(name,()=>assert.equal(check(list),want));
test('site overrides',()=>assert.equal(check([s],['pack'],'SUSPENDED'),'BLOCKED'));
test('no policy',()=>assert.equal(check([s],[]),'BLOCKED'));
