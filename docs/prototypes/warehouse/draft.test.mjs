import test from 'node:test';import assert from 'node:assert/strict';import {draft} from './draft.mjs';
const src={status:'ACTIVE',staff:['private'],roles:['private'],stores:[{name:'A',units:['private']}],departments:[{name:'D',stations:[{name:'S',device:'private',requiredTypes:['scanner']}]}]};
test('empty ignores source',()=>assert.deepEqual(draft('B','empty',src).departments,[]));
for(const mode of ['template','clone'])test(mode,()=>{const a=draft('B',mode,src),b=draft('C',mode,src);assert.equal(a.status,'DRAFT');assert.equal(JSON.stringify(a).includes('private'),false);assert.notEqual(a.stores[0].id,b.stores[0].id);a.departments[0].stations[0].requiredTypes.push('printer');assert.deepEqual(src.departments[0].stations[0].requiredTypes,['scanner'])});
test('missing source',()=>assert.throws(()=>draft('B','clone')));
