import test from 'node:test';import assert from 'node:assert/strict';import {plan,recover} from './notify.mjs';
for(const key of ['required','action','deadlineRisk'])test(key,()=>assert.deepEqual(plan({mode:'digest',[key]:true}),['now']));
test('returns',()=>assert.deepEqual(plan({mode:'actions',returnUpdateAfterDeposit:true}),['email','sms']));
for(const [mode,out] of [['batch','batch'],['digest','digest'],['actions','inbox'],['each','now']])test(mode,()=>assert.deepEqual(plan({mode}),[out]));
for(const [x,out] of [[{unknownPayment:true},'reconcile'],[{sent:true},'no-retry'],[{remaining:0},'escalate'],[{},'retry-channel-only']])test(out,()=>assert.equal(recover({safe:true,remaining:1,...x}),out));
