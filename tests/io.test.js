import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { XLSX } from '../scripts/xlsx.js';
import { calculate } from '../src/core.js';
import { readWorkbook, locate, LIMITS } from '../src/import.js';
import { csv, clipboard, resultBook, fullOrderBook, fullOrderData, diagnostics, safeText } from '../src/export.js';
const input = name => readFileSync(new URL('../fixtures/' + name, import.meta.url));
for (const ext of ['xls', 'xlsx']) test('real binary synthetic ' + ext + ' import/export values and types', () => {
  const imported = readWorkbook(XLSX, input('synthetic-order.' + ext));
  assert.equal(imported.records.length, 4); assert.equal(imported.records[0].code, '00123');
  const state = calculate(imported.records, '15', imported);
  assert.equal(state.errors.length, 0);
  const wb = XLSX.read(XLSX.write(resultBook(XLSX, state), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  for (let r = 2; r <= 2; r++) { const cell = wb.Sheets['Результат']['B' + r]; assert.equal(cell.t, 'n'); assert.ok(Number.isSafeInteger(cell.v) && cell.v >= 1); assert.equal(cell.v, state.out.filter(x => !x.belowTarget)[r - 2].final); }
  assert.equal(wb.Sheets['Результат'].A2.t, 's'); assert.equal(wb.Sheets['Результат'].A2.f, undefined);
  assert.ok(!csv(state).includes('SUM')); assert.ok(!clipboard(state, XLSX).includes('loss'));
  for (const line of clipboard(state, XLSX).split('\n').slice(1)) assert.match(line.split('\t')[1], /^[1-9]\d*$/);
  const privateReport = diagnostics(state);
  assert.ok(!privateReport.includes('495.123456')); assert.ok(!privateReport.includes('00123'));
  assert.match(diagnostics(state, { commercial: true }), /495.123456/);
});
test('multiple sheets require explicit selection and formulas are rejected', () => {
  const data = input('synthetic-multiple.xlsx');
  assert.equal(readWorkbook(XLSX, data).sheets.length, 2);
  assert.equal(readWorkbook(XLSX, data, 'Другой').records[0].code, 'other');
  assert.throws(() => readWorkbook(XLSX, data, 'missing'));
  assert.equal(readWorkbook(XLSX, input('synthetic-formula.xlsx')).errors[0].errorCode, 'FORMULA');
});
test('limits and duplicate headers', () => {
  assert.throws(() => readWorkbook(XLSX, { byteLength: LIMITS.bytes + 1 }), /5 МБ/);
  assert.throws(() => locate([['Код', 'Кол-во', 'Цена со скидкой', 'Закупочная цена', 'Цена продажи']]), /Неоднозначные/);
});
test('all output channels enforce integer prices and no stale computation', () => {
  const s = calculate([{ code: 'x', price: '10.99', cost: '8', qty: '1' }], '15');
  for (const bad of [0, 0.5, 11, NaN, Infinity]) {
    s.out[0].final = bad;
    for (const fn of [csv, x => clipboard(x, XLSX), x => resultBook(XLSX, x), x => diagnostics(x, { commercial: true })]) assert.throws(() => fn(s));
  }
  for (const value of ['=cmd', ' +cmd', '\t-cmd', '@cmd', '\n=cmd']) assert.ok(safeText(value).includes("'"));
});
test('absolute source coordinates, leading zeros, duplicate SKU, totals and missing code', () => {
  const sh = XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'],
    [123, 1, 100, 50], ['00123', 2, 200, 100], ['Итого', '', 500, ''], ['', 1, 5, 2]
  ], { origin: 'B5' });
  sh.B6.z = '00000';
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, sh, '<img src=x onerror=alert(1)>');
  const parsed = readWorkbook(XLSX, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(parsed.records[0].sourceRow, 6); assert.equal(parsed.records[0].code, '00123');
  assert.equal(parsed.warnings.length, 2); assert.equal(parsed.errors[0].sourceRow, 9);
});
test('range, sheet and data-row limits are enforced before conversion', () => {
  for (const ref of ['A1:C20000', 'A1:XFD2']) {
    const wb = XLSX.utils.book_new();
    const sh = { A1: { t: 's', v: 'x' }, '!ref': ref };
    XLSX.utils.book_append_sheet(wb, sh, 'Sheet');
    assert.throws(() => readWorkbook(XLSX, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), /предел/);
  }
  const wb = XLSX.utils.book_new();
  for (let n = 0; n < 21; n++) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), 'S' + n);
  assert.throws(() => readWorkbook(XLSX, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), /20 листов/);
});
test('rejected inputs are included only in commercial diagnostics', () => {
  const state = calculate([{ code: 'private-sku', sourceRow: 42, price: '0.99', qty: '1.125', cost: '0.123456' }], '15');
  const redacted = diagnostics(state);
  assert.ok(!redacted.includes('private-sku')); assert.ok(!redacted.includes('0.123456'));
  const full = JSON.parse(diagnostics(state, { commercial: true }));
  assert.equal(full.errors[0].input.cost, '0.123456'); assert.equal(full.errors[0].sku, 'private-sku');
});
test('brand names survive workbook import; all export channels exclude below-floor rows', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара', 'Название товара', 'Бренд'],
    ['ordinary', 1, '1818.00', '1601.34', 'Other tool', ''],
    ['protected', 1, '1467.00', '1045.00', 'Gigant tool', ''],
    ['explicit', 1, '1253.00', '556.87', 'Tool', 'inforce'],
    ['below', 1, '100', '80.000001', 'INFORCE tool', ''],
    ['=safe', 1, '100', '50', 'Other', '']
  ]), 'Order');
  const imported = readWorkbook(XLSX, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  const state = calculate(imported.records, '15');
  assert.equal(state.errors.length, 0);
  const output = XLSX.read(XLSX.write(resultBook(XLSX, state), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(output.Sheets['Результат'], { header: 1 });
  assert.deepEqual(Array.from(rows.slice(1), r => Array.from(r).slice(0, 2)), [['protected', 1395], ['explicit', 744], ['=safe', 60]]);
  assert.match(csv(state), /'=safe/);
  for (const text of [csv(state), clipboard(state, XLSX)]) { assert.ok(!text.includes('ordinary')); assert.ok(!text.includes('below')); }
  for (const row of rows.slice(1)) { assert.ok(Number.isInteger(row[1])); assert.ok(row[2] >= (row[0] === '=safe' ? 0.15 : 0.25)); }
  const empty = calculate([{ code: 'none', qty: 1, price: 100, cost: 90 }], '15');
  for (const fn of [csv, x => clipboard(x, XLSX), x => resultBook(XLSX, x)]) assert.throws(() => fn(empty), /Нет товаров/);
  assert.equal(empty.summary.sum, '0');
});

test('standard workbook restores three columns and summary; numeric integer prices survive readback', () => {
  const s = calculate([{ code: '00123', qty: 1, price: 12000, cost: 4554.688, brand: 'GIGANT' }], '15');
  const wb = XLSX.read(XLSX.write(resultBook(XLSX, s), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  assert.deepEqual(Array.from(wb.SheetNames), ['Результат', 'Сводка']);
  assert.equal(wb.Sheets['Результат']['!ref'], 'A1:C2');
  assert.equal(wb.Sheets['Результат'].B2.v, 6074);
  assert.equal(wb.Sheets['Результат'].B2.t, 'n');
  assert.equal(wb.Sheets['Результат'].A2.v, '00123');
});

test('standard order columns are imported; adjusted whole price survives actual XLSX readback', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара', 'Название товара', 'Цена без скидки', 'Скидка руб', 'Скидка %', 'Маржа товара'],
    ['001', 2, '1006.00', '400.12', 'Inforce tool', '1000.00', '0.00', '0.00', '59.99'],
    ['002', 1, '906.00', '400.12', 'Inforce tool', '1000.00', '100.00', '10.00', '55.54']
  ]), 'Order');
  const imported = readWorkbook(XLSX, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  const s = calculate(imported.records, '15');
  assert.equal(s.errors.length, 0); assert.equal(s.out[1].priceOffset, '6');
  const output = XLSX.read(XLSX.write(resultBook(XLSX, s), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  assert.equal(output.Sheets['Результат'].B2.v, 541); assert.equal(output.Sheets['Результат'].B3.v, 541);
  assert.equal(output.Sheets['Результат'].B2.t, 'n');
});

test('legacy XLSX export schema stays fixed even when internal summary gains fields', () => {
  const s = calculate([{ code: '001', qty: 1, price: 1006, cost: 400.12, brand: 'INFORCE', originalPrice: 1000, discountRub: 0, discountPct: 0, sourceMargin: 59.99 }], '15');
  assert.equal(s.errors.length, 0);
  assert.equal(s.summary.priceOffsetTotal, '6');
  const output = XLSX.read(XLSX.write(resultBook(XLSX, s), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  assert.deepEqual(Array.from(output.SheetNames), ['Результат', 'Сводка']);
  assert.equal(output.Sheets['Результат']['!ref'], 'A1:C2');
  assert.equal(output.Sheets['Результат'].B2.v, 541);
  assert.equal(output.Sheets['Сводка']['!ref'], 'A1:B8');
  assert.deepEqual(Array.from(XLSX.utils.sheet_to_json(output.Sheets['Сводка'], { header: 1 }), r => r[0]), ['Показатель', 'Цель, %', 'sum', 'cost', 'profit', 'before', 'beforeProfit', 'margin']);
});

test('full order recovery cannot bypass threshold or buffer', () => {
  const state=calculate([{code:'a',qty:2,price:200,cost:100},{code:'b',qty:1,price:100,cost:90}],'16');
  assert.equal(resultBook(XLSX,state).Sheets['Результат'].B2.v,121);
  assert.throws(()=>fullOrderBook(XLSX,state),/Полная выгрузка заблокирована/);
  assert.throws(()=>fullOrderData(state),/Полная выгрузка заблокирована/);
});

test('protected excluded rows are blocked even in manual full-order export',()=>{
 const s=calculate([{code:'k',qty:1,price:111,cost:94,brand:'KENDO'},{code:'ordinary',qty:1,price:200,cost:100}],'15');
 assert.throws(()=>fullOrderData(s),/Полная выгрузка заблокирована/);
 assert.equal(resultBook(XLSX,s).Sheets['Результат'].A2.v,'ordinary');
});

test('clipboard mirrors the formatted Excel result sheet, including headers and exclusions', () => {
  const s = calculate([
    {code: '00123', qty: 1, price: 12000, cost: 4554.688, brand: 'GIGANT'},
    {code: 'loss', qty: 1, price: 100, cost: 95},
    {code: '456', qty: 2, price: 500, cost: 200}
  ], '15');
  const wb = XLSX.read(XLSX.write(resultBook(XLSX, s), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Результат'], {header: 1, raw: false});
  const actual = clipboard(s, XLSX).split('\n').map(r => r.split('\t'));
  assert.deepEqual(actual, Array.from(rows, (row, i) => Array.from(row, (v, j) => i > 0 && j === 2 ? String(v).replace('.', ',') : String(v))));
  assert.deepEqual(actual[0], ['Код товара', 'Цена итог', 'Маржа итог (%)']);
  assert.equal(actual[1][0], '00123');
  assert.match(actual[1][2], /^\d+,\d{2}%$/);
  assert.equal(actual.length, 3);
});
