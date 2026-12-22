import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/core.js';
import { makeEntry, restoreEntry, prune, HISTORY_TTL, HISTORY_LIMIT, HISTORY_BYTES, discountAmount } from '../src/history.js';
const inputs = [{code:'001',qty:'2',price:'1006',cost:'400.12',name:'Inforce sample',originalPrice:'1000',discountRub:'0',discountPct:'0',sourceMargin:'59.99'}, {code:'001',qty:'1',price:'1006',cost:'400.12',brand:'INFORCE',originalPrice:'1000',discountRub:'0',discountPct:'0',sourceMargin:'59.99'}];
test('minimized history restores equivalent results and duplicate warnings', () => {
  const s = calculate(inputs,'15',{file:'Товарная_часть_заказа_2612-123456-12345.xlsx'});
  const e = makeEntry(s);
  assert.equal(e.order,'2612-123456-12345');
  assert.ok(!JSON.stringify(e).includes('Inforce sample'));
  assert.equal(e.records[0].brand,'INFORCE');
  const restored=restoreEntry(e);
  assert.deepEqual(restored.out.map(r=>r.final), s.out.map(r=>r.final));
  assert.deepEqual(restored.summary,s.summary);
  assert.equal(restored.warnings.length,1);
  assert.equal(e.summary.discount,'1395');
  assert.throws(()=>restoreEntry({...e,rules:'old'}),/устарела/);
  assert.throws(()=>restoreEntry({...e,summary:{...e.summary,sum:'0'}}),/Результат изменился при пересчёте/);
});
test('history bounded by age, count and approximate payload size', () => {
  const now=Date.now();
  const entries=Array.from({length:30},(_,i)=>({id:String(i),created:now-i}));
  assert.equal(prune(entries,now).length,HISTORY_LIMIT);
  assert.equal(prune([{id:'expired',created:now-HISTORY_TTL}],now).length,0);
  assert.equal(prune([{id:'huge',created:now,data:'x'.repeat(HISTORY_BYTES)}],now).length,0);
  assert.equal(discountAmount('100.123456789012','90.123456789011'),'10.000000000001');
});

test('new protected brands survive history restore and old rules are rejected',()=>{
 const e=makeEntry(calculate([{code:'x',qty:1,price:200,cost:100,name:'KENDO tool'}],'15'));
 assert.equal(e.records[0].brand,'KENDO');assert.equal(restoreEntry(e).out[0].effectiveTarget,'25');
 assert.throws(()=>restoreEntry({...e,rules:'whole-ruble-price-offset-v6'}),/устарела/);
});
