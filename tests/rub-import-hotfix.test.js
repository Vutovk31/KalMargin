import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrderMoney,readWorkbook} from '../src/import.js';
import {calculate} from '../src/core.js';

test('standard RUB export preserves price magnitude and decimal kopecks',()=>{
 const input={records:[{code:'SYNTH-1',qty:'6',price:'15000.00',cost:'12000.50',originalPrice:'17000.00',discountRub:'2000.00',sourceMargin:'20.00'}],errors:[],warnings:[]};
 const normalized=normalizeOrderMoney(input);
 assert.equal(normalized.records[0].price,'15000');
 assert.equal(normalized.records[0].cost,'12000.5');
 const result=calculate(normalized.records,'15');
 assert.equal(result.errors.length,0);
 assert.equal(result.out[0].final,14120);
 assert.equal(result.summary.sum,'84720');
 assert.throws(()=>normalizeOrderMoney(normalized),/Повторное/);
});
test('non-RUB scale is rejected; large RUB amounts are not divided',()=>{
 const raw={records:[{price:'1500000',cost:'1200050',qty:'6'}]};
 assert.throws(()=>normalizeOrderMoney(raw,'kopeck'),/только в рублях/);
 const r=normalizeOrderMoney(raw);
 assert.equal(r.records[0].price,'1500000');
 assert.equal(r.records[0].cost,'1200050');
});
test('deleted order lines are not imported',()=>{
 const rows=[['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Статус товара'],['A',1,100,50,'Добавление товара в заказ'],['B',1,100,50,'Удален'],['C',1,100,50,'Удалён']];
 const x={read:()=>({SheetNames:['Sheet1'],Sheets:{Sheet1:{'!ref':'A1:E4'}}}),utils:{decode_range:()=>({e:{r:3,c:4}}),sheet_to_json:()=>rows,encode_cell:({r,c})=>r+':'+c}};
 const r=readWorkbook(x,new ArrayBuffer(0));
 assert.deepEqual(r.records.map(x=>x.code),['A']);
});
