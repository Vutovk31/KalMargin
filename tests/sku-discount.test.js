import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateSkuDiscount,parseSkuRequest,assertExport,exportableRows} from '../src/core.js';
import {makeEntry,restoreEntry} from '../src/history.js';
const rows=[{code:'001',price:'200',cost:'100',qty:'3'},{code:'002',price:'100',cost:'80',qty:'2',brand:'GIGANT'},{code:'003',price:'300',cost:'100',qty:'1'}];
const calc=(s,mode='price',r=rows,a=false)=>calculateSkuDiscount(r,a?'5':'15',parseSkuRequest(s,mode),{customerAPlus:a});
test('unit price, unknown code, protected floor and untouched rows',()=>{
 const s=calc('001 150\n002 99\n999 10');
 assert.deepEqual(exportableRows(s).map(r=>[r.code,r.final]),[['001',150]]);
 assert.equal(s.skuSummary.applied,'150');assert.equal(s.skuSummary.complete,false);
 assert.deepEqual(s.skuSummary.items.map(x=>x.status),['applied','rejected','missing']);
 assert.equal(s.out[2].discountUnchanged,true);assertExport(s);
});
test('total discount uses quantity and never exceeds budget; A+ rule',()=>{
 const s=calc('001 100','total');assert.equal(s.out[0].final,167);assert.equal(s.skuSummary.applied,'99');assert.equal(s.skuSummary.items[0].status,'rounded');
 assert.equal(calc('002 90','price',rows,true).out[1].final,90);
 assertExport(s);s.out[0].final=166;assert.throws(()=>assertExport(s));
});
test('duplicate request or conflicting source prices rejected',()=>{
 assert.throws(()=>parseSkuRequest('001 100\n001 120'));
 const s=calc('001 150','price',[rows[0],{...rows[0],price:'201'}]);assert.throws(()=>exportableRows(s));assert.equal(s.skuSummary.items[0].status,'rejected');
});
test('history restores and validates SKU calculation',()=>{
 const s=calc('001 150');const restored=restoreEntry(makeEntry(s));assert.equal(restored.out[0].final,150);assert.deepEqual(restored.skuSummary,s.skuSummary);
});
test('same code across warehouses receives common safe price',()=>{
 const s=calc('001 100','total',[rows[0],{...rows[0],qty:'2',cost:'120'}]);
 assert.deepEqual(exportableRows(s).map(x=>x.final),[180,180]);assert.equal(s.skuSummary.applied,'100');assertExport(s);
});