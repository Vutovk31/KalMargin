import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, calculateAdditionalDiscount, calculateSkuDiscount, parseSkuRequest } from '../src/core.js';
import { batchState } from '../src/workspace.js';
import { makeEntry, restoreEntry } from '../src/history.js';
const regular={customerAPlus:false};
for(const marker of [{brand:'GIGANT'},{vmt:'да'},{stm:true},{trafficLight:'Зелёный'},{green:'1'}]){
  test('25% protection '+JSON.stringify(marker),()=>{
    const records=[{code:'12345',price:1000,qty:1,cost:600,...marker}];
    const state=calculate(records,15,regular);
    assert.equal(state.out[0].final,801);
    assert.equal(restoreEntry(makeEntry(state)).out[0].final,801);
    assert.equal(batchState({records},'15','test.xlsx').out[0].final,801);
    assert.equal(calculateAdditionalDiscount(records,15,250,regular).out[0].final,801);
    assert.equal(calculateSkuDiscount(records,15,parseSkuRequest('12345 760'),regular).out[0].belowTarget,true);
    assert.equal(calculate(records,5,{customerAPlus:true}).out[0].final,633);
    assert.equal(calculate(records,30,regular).out[0].effectiveTarget,'30');
    assert.equal(calculate([{...records[0],price:790}],15,regular).out[0].belowTarget,true);
  });
}
