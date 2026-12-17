import test from 'node:test';
import assert from 'node:assert/strict';
import {route} from './ownership.mjs';
const c={owner:'support',tasks:[],relationship:'success'};
test('specialist tasks preserve support owner',()=>{const x=['warehouse','transport'].reduce((s,team)=>route(s,{type:'task',team}),c);assert.equal(x.owner,'support');assert.equal(x.tasks.length,2)});
test('unaccepted handover',()=>assert.equal(route(c,{type:'handover',next:'backup'}).owner,c.owner));
test('accepted handover',()=>assert.equal(route(c,{type:'handover',next:'backup',accepted:true}).owner,'backup'));
test('approval is not payment',()=>assert.equal(route(c,{type:'approve'}).status,'pending_execution'));
