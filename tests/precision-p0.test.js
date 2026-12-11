import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, calculateAdditionalDiscount, assertExport, decimal } from '../src/core.js';
import { normalizeOrderMoney } from '../src/import.js';
import { batchState } from '../src/workspace.js';
const row = { code: 'SYNTH-P0', sourceRow: 2, price: 200, cost: 100, qty: 1 };
const imported = r => normalizeOrderMoney({records:[r],errors:[],warnings:[],sheet:'Test'});
test('Excel numeric tails normalize before calculation and every export mode', () => {
  const n = imported({...row, price:200.00000000001, cost:100.00000000001, qty:1.0000000000000002, originalPrice:200, discountRub:0, discountPct:0, sourceMargin:50.00000000000001});
  assert.equal(n.errors.length,0);
  assert.equal(n.records[0].price,'200');
  assert.equal(n.records[0].cost,'100');
  assert.equal(n.records[0].qty,'1');
  assert.equal(n.records[0].sourceMargin,'50');
  for (const [a,t,expected] of [[false,'15',119],[true,'5',107]]) {
    const s = calculate(n.records,t,{customerAPlus:a});
    assert.equal(s.errors.length,0);
    assert.equal(s.out[0].final,expected);
    assertExport(s);
  }
  assertExport(batchState(n,'15','synthetic.xlsx',false));
  assertExport(calculateAdditionalDiscount(n.records,'15','10',{customerAPlus:false}));
});
test('true extra precision in financial values and text remains fail-closed with field diagnostics', () => {
  for (const [key,value,label] of [['price',200.1234567,'Цена со скидкой'],['cost','100.0000001','Закупочная цена товара'],['qty',1.1234567,'Кол-во']]) {
    const n=imported({...row,[key]:value});
    assert.equal(n.errors.length,1);
    assert.equal(n.errors[0].sourceRow,2);
    assert.ok(n.errors[0].reason.includes(label));
    assert.equal(n.records.length,0);
  }
  assert.throws(()=>decimal('1.0000001'));
  assert.throws(()=>decimal(1e-7));
});
test('reference margin with real repeating decimals is normalized without relaxing margin verification',()=>{
  const n=imported({...row,price:150,cost:100,originalPrice:150,discountRub:0,discountPct:0,sourceMargin:33.33333333333333});
  assert.equal(n.errors.length,0);
  assert.equal(n.records[0].sourceMargin,'33.333333');
  assertExport(calculate(n.records,'15',{customerAPlus:false}));
  const wrong=imported({...row,price:150,cost:100,originalPrice:150,discountRub:0,discountPct:0,sourceMargin:34.33333333333333});
  assert.equal(calculate(wrong.records,'15',{customerAPlus:false}).errors[0].errorCode,'PRICE_BASIS');
});
test('no silent changes of RUB scale or protected brand floor',()=>{
  const n=imported({...row,price:12000,cost:8000.000000000001,brand:'GIGANT'});
  const s=calculate(n.records,'15',{customerAPlus:false});
  assert.equal(s.out[0].final,10001);
  assert.equal(s.out[0].effectiveTarget,'20');
  assertExport(s);
});
