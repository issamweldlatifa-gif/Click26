import test from 'node:test';import assert from 'node:assert/strict';import {compare} from './manifest.mjs';
test('transfer and return',()=>assert.deepEqual(compare(['T','R'],['R','T']).matched,['T','R']));
test('same total wrong IDs',()=>assert.deepEqual(compare(['T','R'],['T','X']),{matched:['T'],absent:['R'],unexpected:['X'],duplicate:[]}));
test('duplicate on either side held',()=>assert.deepEqual(compare(['T','R','R'],['T','T','R']).duplicate,['T','R']));
test('manifest alone cannot create expected',()=>assert.deepEqual(compare([],['X']).matched,[]));
test('missing reference',()=>assert.throws(()=>compare(['A'],[' '])));
