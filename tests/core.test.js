import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { decimal, exact, calculateRow, calculate, calculateAdditionalDiscount, assertExport, DEFAULT_TARGET, targetValue } from '../src/core.js';
const row = (price = '650.55', cost = '495.123456', qty = '1.5') => ({ code: '001', sourceRow: 2, price, cost, qty });
test('default 15%; exact fractional cost, quantity and summaries', () => {
  assert.equal(DEFAULT_TARGET, '15');
  const s = calculate([row()], DEFAULT_TARGET);
  assert.equal(s.out[0].final, 584);
  assert.equal(s.out[0].cost, '495.123456');
  assert.equal(s.summary.sum, '876');
  assert.equal(s.summary.cost, '742.685184');
  assert.equal(s.summary.profit, '133.314816');
  assertExport(s);
});
test('whole-ruble boundaries, zero cost, equality, negative margin and extremes', () => {
  for (const [price, cost, target, final, risk] of [
    ['1.999999', '2', '0', 1, true], ['1', '0', '99.99', 1, true],
    ['650.55', '495', '15', 584, false], ['100', '85', '15', 100, true],
    ['80.99', '100', '15', 80, true], ['100', '85.000001', '15', 100, true],
    ['1000000000000', '100000000', '99.99', 1000000000000, true],
    ['100', '0.000001', '0', 2, false]
  ]) {
    const result = calculateRow(row(price, cost), target);
    assert.equal(result.final, final); assert.equal(result.belowTarget, risk);
  }
  assert.throws(() => calculateRow(row('0.999999', '0'), '15'), /ниже 1/);
});
test('blank, ambiguous and excessive precision numbers rejected, locale numbers accepted', () => {
  for (const bad of ['', ' ', null, undefined, NaN, Infinity, true, '1.2.3', '0x10', '1e2', '1,234,56', '1.0000001', '1000000000001']) assert.throws(() => decimal(bad));
  assert.equal(exact(decimal('1\u202f234,567890 ₽')), '1234.56789');
  assert.equal(exact(decimal(1e-6)), '0.000001');
  assert.throws(() => decimal(1e-7));
  for (const bad of ['100', '-1', '15.001', '', '99.999']) assert.throws(() => targetValue(bad));
  for (const values of [row('-1'), row('1', '-1'), row('1', '0', '0'), row('1', '0', '1000001')]) assert.throws(() => calculateRow(values, '15'));
});
test('property: exact no-increase, positive integer, feasibility, minimality and margin', () => {
  fc.assert(fc.property(fc.integer({ min: 1000000, max: 2000000000 }), fc.integer({ min: 0, max: 2000000000 }), fc.integer({ min: 0, max: 9999 }), (p, c, basis) => {
    const price = exact(BigInt(p)), cost = exact(BigInt(c));
    const result = calculateRow(row(price, cost), String(basis / 100));
    const denominator = 100000000n - BigInt(basis) * 10000n;
    assert.ok(Number.isSafeInteger(result.final) && result.final >= 1);
    assert.ok(BigInt(result.final) * 1000000n <= BigInt(p));
    const cap = BigInt(Math.floor(p / 1000000));
    const feasible = cap >= 2n && (cap - 1n) * denominator >= BigInt(c) * 100n;
    assert.equal(result.belowTarget, !feasible);
    if (feasible) {
      assert.ok(BigInt(result.final - 1) * denominator >= BigInt(c) * 100n);
      if (result.final > 2) assert.ok(BigInt(result.final - 2) * denominator < BigInt(c) * 100n);
    }
    assert.ok(Math.abs(result.finalMargin - (result.final - c / 1e6) / result.final * 100) < 1e-8);
  }), { numRuns: 10000, seed: 20261030 });
});
test('partial invalid results block exports; corrupted prices cannot escape', () => {
  const s = calculate([row(), row('0.99', '0')], '15');
  assert.equal(s.errors.length, 1); assert.throws(() => assertExport(s));
  for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 651, 582, 583, 585]) {
    const state = calculate([row()], '15'); state.out[0].final = bad;
    assert.throws(() => assertExport(state));
  }
});

test('brand floors, higher user targets, whole rubles and export eligibility', () => {
  for (const input of [{ brand: 'gigant' }, { name: 'Inforce Инструмент' }, { brand: 'other', name: 'GIGANT Лом' }]) {
    for (const target of ['0', '15', '20', '25']) {
      const r = calculateRow({ ...row('1467.99', '1045', '1'), ...input }, target);
      assert.equal(r.effectiveTarget, target === '25' ? '25' : '20');
      assert.equal(r.final, target === '25' ? 1395 : 1308);
      assert.equal(r.belowTarget, false);
    }
  }
  assert.equal(calculateRow({ ...row(), name: 'GIGANTIC tool' }, '15').effectiveTarget, '15');
  const s = calculate([{ ...row('1818', '1601.34', '1'), code: 'ordinary' }, { ...row('1467', '1045', '1'), name: 'Gigant Лом' }], '15');
  assert.equal(s.out[0].belowTarget, true);
  assert.equal(s.summary.sum, '1308'); assert.equal(s.summary.cost, '1045');
  assert.equal(s.summary.before, '1467');
  const boundary = calculateRow({ ...row('100', '80.000001', '1'), brand: 'INFORCE' }, '15');
  assert.equal(boundary.belowTarget, true); // Do not use rounded display percentages.
});

test('ceil + 1: VMT boundary and no price increase', () => {
  for (const [cost, final] of [['1709.336', 2138], ['4554.688', 5695], ['8000', 10001]]) {
    const r = calculateRow({ ...row('12000', cost, '1'), name: 'Gigant tool' }, '15');
    assert.equal(r.effectiveTarget, '20'); assert.equal(r.final, final); assert.equal(r.belowTarget, false);
  }
  const exactFloor = calculateRow({ ...row('10000', '8000', '1'), brand: 'INFORCE' }, '15');
  assert.equal(exactFloor.final, 10000); assert.equal(exactFloor.belowTarget, true);
  const conflict = calculateRow(row('100.9', '85.5', '1'), '15');
  assert.equal(conflict.requiredPrice, '102'); assert.equal(conflict.belowTarget, true);
});

test('price basis adjustment is added before rounding, not as an arbitrary buffer', () => {
  const input = { ...row('1006', '400.12', '1'), originalPrice: '1000', discountRub: '0', discountPct: '0', sourceMargin: '59.99', brand: 'INFORCE' };
  const r = calculateRow(input, '15');
  assert.equal(r.priceOffset, '6'); assert.equal(r.final, 508);
  assert.ok(r.finalMargin >= 20); assert.equal(r.basisMode, 'verified');
  const s = calculate([input], '15');
  assert.equal(s.summary.priceOffsetTotal, '6'); assert.equal(s.summary.profit, '101.88');
  assertExport(s);
  const discounted = calculateRow({ ...input, price: '906', discountRub: '100', discountPct: '10', sourceMargin: '55.54' }, '15');
  assert.equal(discounted.priceOffset, '6'); assert.equal(discounted.final, 508);
  assert.throws(() => calculateRow({ ...input, sourceMargin: '10' }, '15'), /не подтверждает/);
  assert.throws(() => calculateRow({ ...input, discountRub: '100', sourceMargin: '' }, '15'), /нужна колонка/);
  const excluded = calculateRow({ ...input, price: '505', originalPrice: '499', sourceMargin: '19.82' }, '15');
  assert.equal(excluded.belowTarget, true);
});

test('expanded protected brand list and exact price floors',()=>{
 for(const brand of ['GIGANT','INFORCE','Kendo','Grizzly','AEG','Ryobi','KEYANG','Kiang','КЕЯНГ','ATLET','Атлет','VOLTFACE','ВсеИнструменты.ру','VseInstrumenti.ru']){
  const r=calculateRow({code:'test',qty:1,price:200,cost:93.42,brand},'15');assert.equal(r.effectiveTarget,'20',brand);assert.equal(r.final,118,brand);assert.ok(r.finalMargin>=20,brand);assert.equal(calculateRow({...r,brand},'25').effectiveTarget,'25');
 }
 const k=calculateRow({code:'33174768',qty:30,price:111.18,cost:93.42},'15');assert.equal(k.effectiveTarget,'20');assert.equal(k.requiredPrice,'118');assert.equal(k.belowTarget,true);
 assert.equal(calculateRow({code:'other',qty:1,price:200,cost:93.42,name:'ATLETIC tool'},'15').effectiveTarget,'15');
 const offset=calculateRow({code:'k',qty:1,price:150.18,cost:93.42,brand:'KENDO',originalPrice:150,discountRub:0,discountPct:0},'15');assert.equal(offset.final,118);assert.ok(offset.finalMargin>=20);
});

test('shortened price basis uses independently verified margin, not silent fallback',()=>{
 const r=calculateRow({code:'s',qty:2,price:150,cost:90,originalPrice:200,discountRub:0,sourceMargin:40},'15');assert.equal(r.basisMode,'verified-short');assert.equal(r.priceOffset,'0');assert.equal(r.final,107);
 assert.throws(()=>calculateRow({code:'s',qty:2,price:150,cost:90,originalPrice:200,discountRub:0},'15'),/исходная маржа/);
 assert.throws(()=>calculateRow({code:'s',qty:2,price:150,cost:90,originalPrice:200,discountRub:0,sourceMargin:12},'15'),/однозначно/);
});

test('shortened no-margin source is calculated with explicit assumption warning',()=>{
 const input={code:'k',qty:1,price:150,cost:90,originalPrice:200,discountRub:0,brand:'KENDO'};
 const s=calculate([input],'15',{file:'Сокращенная_товарная_часть_заказа_2612-150681-59250.xls'});
 assert.equal(s.errors.length,0);assert.equal(s.out[0].final,114);assert.equal(s.out[0].effectiveTarget,'20');assert.equal(s.out[0].basisMode,'assumed-short');assert.equal(s.warnings[0].kind,'ASSUMED_SHORT');assertExport(s);
 assert.equal(calculate([input],'15',{file:'ordinary.xls'}).errors.length,1);
});

test('fixed ruble discount respects quantity, brand floor, buffer and request',()=>{
 const s=calculateAdditionalDiscount([{code:'a',qty:2,price:200,cost:100},{code:'b',qty:1,price:200,cost:100,brand:'GIGANT'},{code:'c',qty:1,price:110,cost:100}],15,50);
 assert.equal(s.discountSummary.applied,'50');
 assert.equal(s.discountSummary.remaining,'0');
 assert.equal(s.out[2].belowTarget,true);
 assert.ok(s.out[1].final>=126);
 assertExport(s);
 const excessive=calculateAdditionalDiscount(s.out,15,1000);
 assert.equal(excessive.discountSummary.applied,excessive.discountSummary.capacity);
 assert.ok(Number(excessive.discountSummary.remaining)>0);
 assertExport(excessive);
 const damaged=JSON.parse(JSON.stringify(s));damaged.out[0].final++;
 assert.throws(()=>assertExport(damaged),/EXPORT|соответствует/);
});
test('fixed ruble discount leaves zero or unaffordable price steps unchanged',()=>{
 const rows=[{code:'x',qty:3,price:200,cost:100}];
 const s=calculateAdditionalDiscount(rows,15,2);
 assert.equal(s.discountSummary.applied,'0');
 assert.equal(s.discountSummary.remaining,'2');
 assert.equal(s.out[0].discountUnchanged,true);
 assertExport(s);
 assert.throws(()=>calculateAdditionalDiscount(rows,15,-1));
 assert.throws(()=>calculateAdditionalDiscount(rows,15,'0.001'));
});
test('duplicate SKU receives one common price, conflicting source prices stay unchanged',()=>{
 const rows=[{code:'a',qty:1,price:200,cost:100},{code:'a',qty:2,price:200,cost:110},{code:'b',qty:1,price:200,cost:100},{code:'b',qty:1,price:201,cost:100}];
 const s=calculateAdditionalDiscount(rows,15,30);
 assert.equal(s.out[0].final,s.out[1].final);
 assert.equal(s.discountSummary.applied,'30');
 assert.equal(s.out[2].discountUnchanged,true);
 assert.equal(s.out[3].discountUnchanged,true);
 assertExport(s);
});

test('explicit customer category enforces ordinary 15/20 and A+ 5 across all items',()=>{
 const rows=[{code:'a',qty:1,price:200,cost:100},{code:'b',qty:1,price:200,cost:100,brand:'GIGANT'}];
 const regular=calculate(rows,15,{customerAPlus:false});
 assert.equal(regular.out[0].effectiveTarget,'15');assert.equal(regular.out[1].effectiveTarget,'20');assertExport(regular);
 assert.throws(()=>calculate(rows,7,{customerAPlus:false}),/15%/);
 const premium=calculate(rows,5,{customerAPlus:true});
 assert.equal(premium.out[0].effectiveTarget,'5');assert.equal(premium.out[1].effectiveTarget,'5');assert.equal(premium.out[1].final,107);assertExport(premium);
 assert.throws(()=>calculate(rows,'4.99',{customerAPlus:true}),/5%/);
 const fixed=calculateAdditionalDiscount(rows,5,500,{customerAPlus:true});
 assert.equal(fixed.out[1].final,107);assert.equal(fixed.discountSummary.applied,'186');assertExport(fixed);
 assert.throws(()=>assertExport({...fixed,customerAPlus:false}),/категория/);
});
