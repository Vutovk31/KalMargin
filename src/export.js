import { exportableRows, assertPriceRows, assertExport, decimal, exact } from './core.js?v=0.3.19';
// Quoting alone does not prevent spreadsheet formulas. Also neutralize TSV separators.
export function safeText(value) {
  const text = String(value ?? '').replace(/[\t\r\n]/g, ' ');
  return /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
}
const quote = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
export function resultRows(state) {
  const eligible = exportableRows(state);
  return [['Код товара', 'Цена итог', 'Маржа итог (%)'], ...eligible.map(x => [safeText(x.code), x.final, x.finalMargin])];
}
export function csv(state) { return '\uFEFF' + resultRows(state).map(r => r.map(quote).join(';')).join('\r\n'); }
export function clipboard(state, XLSX) {
  // Use the same formatted result sheet as the downloaded Excel workbook.
  const sheet = resultBook(XLSX, state).Sheets['Результат'];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false });
  return rows.map((row, r) => row.map((value, c) =>
    c === 0 ? safeText(value) : r > 0 && c === 2 ? String(value).replace('.', ',') : String(value ?? '')
  ).join('\t')).join('\n');
}
function legacyWorkbook(XLSX, state, eligible) {
  const rows = [['Код товара', 'Цена итог', 'Маржа итог (%)'], ...eligible.map(x => [x.code, x.final, x.finalMargin / 100])];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  for (let r = 1; r < rows.length; r++) {
    sheet[XLSX.utils.encode_cell({ r, c: 0 })].t = 's';
    sheet[XLSX.utils.encode_cell({ r, c: 0 })].z = '@';
    sheet[XLSX.utils.encode_cell({ r, c: 1 })].z = '0';
    sheet[XLSX.utils.encode_cell({ r, c: 2 })].z = '0.00%';
  }
  sheet['!cols'] = [{ wch: 25 }, { wch: 18 }, { wch: 20 }];
  const summary = XLSX.utils.aoa_to_sheet([['Показатель', 'Значение (точное десятичное)'], ['Цель, %', state.target], ...['sum', 'cost', 'profit', 'before', 'beforeProfit', 'margin'].map(key => [key, state.summary[key]])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Результат');
  XLSX.utils.book_append_sheet(wb, summary, 'Сводка');
  return wb;
}
export function resultBook(XLSX, state) {
  const wb=legacyWorkbook(XLSX,state,exportableRows(state));
  if(state.skuSummary){
    const rows=[['Код товара','Запрошено, ₽','Количество','Минимальная цена, ₽','Итоговая цена, ₽','Скидка всего, ₽','Статус'],...state.skuSummary.items.map(x=>[x.code,x.requested,x.qty,x.minimum??'',x.final??'',x.applied,x.reason])];
    const sh=XLSX.utils.aoa_to_sheet(rows);sh['!cols']=[{wch:24},{wch:20},{wch:16},{wch:22},{wch:22},{wch:22},{wch:56}];XLSX.utils.book_append_sheet(wb,sh,'Проверка скидок');
  }
  return wb;
}
// Optional manual recovery: retain the original price of excluded rows, never raise or discount them.
export function fullOrderData(state) {
  assertExport(state);
  if (state.out.some(row => row.belowTarget)) throw new Error('Полная выгрузка заблокирована: есть позиции, не соответствующие обязательному порогу или запасу +1 ₽. Используйте выгрузку допустимых строк.');
  const rows = state.out;
  const scale = 1000000n;
  const prices = new Map();
  for (const row of rows) {
    if (prices.has(row.code) && prices.get(row.code) !== row.final) throw new Error('Полная выгрузка невозможна: одинаковый код имеет разные цены.');
    prices.set(row.code, row.final);
  }
  let sum = 0n, cost = 0n, before = 0n, offset = 0n;
  for (const row of rows) {
    const q = decimal(row.qty);
    sum += BigInt(row.final) * scale * q;
    cost += decimal(row.cost) * q;
    before += decimal(row.price) * q;
    offset += decimal(row.priceOffset ?? '0') * q;
  }
  const net = sum-offset;
  return { rows, summary: { sum: exact(sum,12), cost: exact(cost,12), profit: exact(net-cost,12), before: exact(before,12), beforeProfit: exact(before-offset-cost,12), margin: net ? Number(net-cost)/Number(net)*100 : 0 } };
}
export function fullOrderBook(XLSX, state) {
  const data = fullOrderData(state);
  return legacyWorkbook(XLSX, { target: state.target, summary: data.summary }, data.rows);
}
export function diagnostics(state, { commercial = false, filename = false } = {}) {
  if (!state) throw new Error('Нет отчёта');
  if (commercial && state.out?.length) { if(state.discountRequest!==undefined||state.skuRequest!==undefined) assertExport(state); else assertPriceRows(state.out, state.target); }
  return JSON.stringify({ version: state.version, rules: state.rules, time: state.time, sheet: commercial ? state.sheet : undefined,
    file: filename ? state.file : undefined, target: commercial ? state.target : undefined,
    processed: state.out?.length || 0, rejected: state.errors?.length || 0,
    errors: (state.errors || []).map(x => ({ row: x.sourceRow, code: x.errorCode, sku: commercial ? x.code : undefined, input: commercial ? x.input : undefined, reason: commercial ? x.reason : undefined })),
    warnings: (state.warnings || []).map(x => ({ row: x.sourceRow, reason: commercial ? x.reason : undefined })),
    rows: commercial ? (state.out || []).map(x => ({ ...x })) : undefined,
    skuSummary: commercial ? state.skuSummary : undefined, summary: commercial ? state.summary : undefined }, null, 2);
}
