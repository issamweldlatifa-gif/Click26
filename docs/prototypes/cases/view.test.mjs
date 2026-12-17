import test from 'node:test';
import assert from 'node:assert/strict';
import {sellerView} from './view.mjs';
const a={seller:'A',canRead:true},f={seller:'A',id:452,status:'waiting_seller',messages:[{visibility:'seller',text:'19/20'},{visibility:'internal',text:'private'},{text:'unknown'}]};
for (const via of ['center','operation','notification']) {
 test(via+' single public thread',()=>assert.deepEqual(sellerView(a,f,via),{id:452,status:'waiting_seller',needsAction:true,messages:['19/20']}));
 test(via+' scope',()=>{for(const user of [{...a,seller:'B'},{...a,canRead:false}])assert.equal(sellerView(user,f,via),null)});
}
test('closed',()=>assert.equal(sellerView(a,{...f,status:'closed'},'center').needsAction,false));
