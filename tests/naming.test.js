import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOrderNumber, exportFilename } from '../src/naming.js';
test('order number parsing and export names',()=>{
 const source='Товарная_часть_заказа_2612-131601-22316 (1).xlsx';
 assert.equal(extractOrderNumber(source),'2612-131601-22316');
 assert.equal(extractOrderNumber('12612-131601-22316.xlsx'),'');
 assert.equal(extractOrderNumber('2612-131601-22316_2612-103091-61507.xlsx'),'');
 assert.equal(exportFilename(source,{nextNumber:()=>{throw Error('not needed');}}),'KalMargin_2612-131601-22316.xlsx');
 assert.equal(exportFilename(source,{kind:'full'}),'KalMargin_2612-131601-22316_все_строки.xlsx');
 assert.equal(exportFilename(source,{kind:'csv'}),'KalMargin_2612-131601-22316.csv');
 assert.equal(exportFilename('unknown.xlsx',{nextNumber:()=>1}),'KalMargin_Заявка_0001.xlsx');
});
