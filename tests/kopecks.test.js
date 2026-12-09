import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrderMoney} from '../src/import.js';
import {calculate,assertExport} from '../src/core.js';
test('fixed kopeck normalization exactly once; quantity and percent untouched',()=>{
 const raw={records:[{code:'x',price:120000,cost:78455,qty:5,discountPct:0},{code:'19604898',price:10000,cost:5875,qty:2}]};
 const normalized=normalizeOrderMoney(raw,'kopeck');
 assert.equal(normalized.records[0].price,'1200');assert.equal(normalized.records[0].cost,'784.55');assert.equal(normalized.records[0].qty,5);assert.equal(normalized.records[0].discountPct,0);
 assert.throws(()=>normalizeOrderMoney(normalized));
 const out=calculate(normalized.records,'15');assertExport(out);
 assert.deepEqual(out.out.map(r=>r.final),[924,75]);assert.ok(out.out[0].finalMargin>=15);assert.equal(out.out[1].effectiveTarget,'20');
});
