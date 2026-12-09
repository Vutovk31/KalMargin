import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrderMoney} from '../src/import.js';
import {calculate,assertExport} from '../src/core.js';
test('fixed RUB normalization exactly once; quantity and percent untouched',()=>{
 const raw={records:[{code:'x',price:1200,cost:784.55,qty:5,discountPct:0},{code:'19604898',price:100,cost:58.75,qty:2}]};
 const normalized=normalizeOrderMoney(raw);
 assert.equal(normalized.records[0].price,'1200');assert.equal(normalized.records[0].cost,'784.55');assert.equal(normalized.records[0].qty,5);assert.equal(normalized.records[0].discountPct,0);
 assert.throws(()=>normalizeOrderMoney(normalized));
 assert.throws(()=>normalizeOrderMoney(raw,'kopeck'),/только в рублях/);
 const out=calculate(normalized.records,'15');assertExport(out);
 assert.deepEqual(out.out.map(r=>r.final),[924,75]);assert.ok(out.out[0].finalMargin>=15);assert.equal(out.out[1].effectiveTarget,'20');
});
