import { ValidationError, decimal, exact } from './core.js?v=0.4.1';
export const LIMITS = { bytes: 5 * 1024 * 1024, rows: 10000, columns: 100, sheets: 20, milliseconds: 15000 };
const aliases = { code: ['кодтовара', 'код', 'артикул'], qty: ['колво', 'количество', 'количествотовара'], price: ['ценасоскидкой', 'ценапродажи', 'ценаитог'], cost: ['закупочнаяценатовара', 'ценазакупки', 'закупочнаяцена', 'себестоимость'] };
const norm = value => String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[\s._–—()%№-]+/g, '');
const empty = value => value === '' || value === null || value === undefined;
export function locate(rows) {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const map = {}, duplicates = [];
    (rows[r] || []).forEach((value, c) => {
      for (const [name, list] of Object.entries(aliases)) if (list.includes(norm(value))) {
        if (map[name] !== undefined) duplicates.push(name);
        map[name] = c;
      }
    });
    if (Object.keys(map).length === 4) {
      if (duplicates.length) throw new ValidationError('DUPLICATE_HEADER', 'Неоднозначные обязательные колонки: ' + duplicates.join(', '));
      const optional = { status: ['статустовара'], lineTotal: ['сумма', 'суммастроки'], vmt: ['вмт', 'vmt', 'брендвмт', 'признаквмт','вмт/стм','vmt/stm'], stm:['стм','stm','брендстм','признакстм','собственнаяторговаямарка'], brandType:['типбренда','типторговоймарки'], green:['зеленыйсветофор','признакзеленогосветофора','greenlight'], trafficLight:['светофор','светофортовара','цветсветофора','статуссветофора','trafficlight'], name: ['названиетовара', 'наименованиетовара', 'наименование', 'название'], brand: ['бренд', 'брендтовара', 'торговаямарка', 'производитель'], originalPrice: ['ценабезскидки'], discountRub: ['скидкаруб'], discountPct: ['скидка'], sourceMargin: ['маржатовара'] };
      for (const [key, names] of Object.entries(optional)) {
        const matches = (rows[r] || []).map((value, c) => names.includes(norm(value)) && (key !== 'discountPct' || String(value).includes('%')) ? c : -1).filter(c => c >= 0);
        if (matches.length > 1) throw new ValidationError('DUPLICATE_HEADER', 'Неоднозначная колонка: ' + key);
        if (matches.length) map[key] = matches[0];
      }
      return { row: r, map };
    }
  }
  return null;
}
export function readWorkbook(XLSX, buffer, selectedSheet) {
  if (buffer.byteLength > LIMITS.bytes) throw new ValidationError('FILE_SIZE', 'Максимальный размер файла — 5 МБ');
  const wb = XLSX.read(buffer, { type: 'array', cellFormula: true, cellHTML: false, cellStyles: true, sheetRows: LIMITS.rows + 26 });
  if (wb.SheetNames.length > LIMITS.sheets) throw new ValidationError('SHEET_LIMIT', 'Допускается не более 20 листов');
  const candidates = [];
  for (const name of wb.SheetNames) {
    const sh = wb.Sheets[name];
    const range = XLSX.utils.decode_range(sh['!fullref'] || sh['!ref'] || 'A1');
    if (range.e.r >= LIMITS.rows + 25 || range.e.c >= LIMITS.columns) throw new ValidationError('TABLE_LIMIT', 'Лист превышает предел 10 000 строк данных / 100 колонок');
    const rows = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '', range: { s: { r: 0, c: 0 }, e: range.e } });
    const position = locate(rows);
    if (position) candidates.push({ name, sh, rows, position });
  }
  if (!candidates.length) throw new ValidationError('HEADERS', 'Не найдены колонки: Код товара, Кол-во, Цена со скидкой, Закупочная цена товара (первые 25 строк)');
  const names = candidates.map(x => x.name);
  if (candidates.length > 1 && !selectedSheet) return { sheets: names };
  const chosen = selectedSheet ? candidates.find(x => x.name === selectedSheet) : candidates[0];
  if (!chosen) throw new ValidationError('SHEET', 'Выбранный лист не найден');
  const { name, sh, rows, position } = chosen;
  if (rows.length - position.row - 1 > LIMITS.rows) throw new ValidationError('ROW_LIMIT', 'Максимум 10 000 строк данных');
  for (const c of Object.values(position.map)) if (sh[XLSX.utils.encode_cell({ r: position.row, c })]?.f) throw new ValidationError('FORMULA_HEADER', 'Формулы в заголовках не поддерживаются');
  const records = [], errors = [], warnings = [], seen = new Set();
  const rejected = (record, errorCode, reason) => ({ sourceRow: record.sourceRow, code: record.code, input: { price: record.price, cost: record.cost, qty: record.qty }, errorCode, reason });
  for (let r = position.row + 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.every(empty)) continue;
    const record = { sourceRow: r + 1 };
    let formula = false;
    for (const [key, c] of Object.entries(position.map)) {
      const cell = sh[XLSX.utils.encode_cell({ r, c })];
      formula ||= !!cell?.f;
      record[key] = row[c];
      if ((key==='trafficLight'||key==='green') && empty(row[c])) {
        const rgb=cell?.s?.fgColor?.rgb?.slice(-6);
        if(rgb && /^[a-f0-9]{6}$/i.test(rgb)){
          const [red,g,blue]=rgb.match(/../g).map(x=>parseInt(x,16));
          if(g>=85 && g-red>=20 && g-blue>=20)record[key]='green';
        }
      }
      if (key === 'code' && cell?.t === 'n') record[key] = XLSX.utils.format_cell(cell);
    }
    record.code = String(record.code ?? '').trim();
    if (formula) { errors.push(rejected(record, 'FORMULA', 'Формула в обязательной колонке: замените проверенным значением')); continue; }
    if (/^(итого|всего|total)$/i.test(record.code) && empty(record.qty)) { warnings.push({ sourceRow: r + 1, reason: 'Итоговая строка исключена' }); continue; }
    if (/^удален(?:а|о|ы)?$/i.test(String(record.status ?? '').trim().replace(/ё/g, 'е'))) continue;
    if (record.code.length > 256) { errors.push(rejected(record, 'SKU_LENGTH', 'Код товара длиннее 256 символов')); continue; }
    if (!record.code) { errors.push(rejected(record, 'SKU', 'В непустой строке отсутствует код товара')); continue; }
    if (seen.has(record.code)) warnings.push({ sourceRow: r + 1, reason: 'Повторный код товара: ' + record.code });
    seen.add(record.code);
    records.push(record);
  }
  return { records, errors, warnings, sheet: name, sheets: names };
}

// Normalize only imported numeric cells; the exact calculation parser remains strict.
const numericLabels = { price: 'Цена со скидкой', cost: 'Закупочная цена товара', qty: 'Кол-во', originalPrice: 'Цена без скидки', discountRub: 'Скидка руб', discountPct: 'Скидка %', sourceMargin: 'Маржа товара', lineTotal: 'Сумма' };
function importedDecimal(value, key) {
  const retain = ['qty', 'discountPct', 'sourceMargin'].includes(key);
  try { const raw = decimal(value); return retain ? value : exact(raw); } catch (error) {
    if (error.code !== 'PRECISION' || typeof value !== 'number' || !Number.isFinite(value)) throw error;
    const fixed = value.toFixed(6), delta = Math.abs(value - Number(fixed));
    // Absolute cap prevents loss of genuine extra precision at high magnitudes.
    const tolerance = Math.min(1e-8, Math.max(1e-9, 2 * Number.EPSILON * Math.abs(value)));
    // Reported source margin is a reference percentage, checked within 0.01 percentage points.
    if (delta <= tolerance || key === 'sourceMargin') return exact(decimal(fixed));
    throw error;
  }
}

// Standard order exports already contain RUB, including decimal kopecks.
// Never infer a money scale from magnitude or apply an implicit /100.
export function normalizeOrderMoney(imported, sourceUnit = 'rub') {
  if (!imported.records) return imported;
  if (imported.moneyUnit === 'rub') throw new ValidationError('MONEY_UNIT', 'Повторное преобразование денежных колонок запрещено');
  if (sourceUnit !== 'rub') throw new ValidationError('MONEY_UNIT', 'Штатная выгрузка принимается только в рублях');
  const errors = [...(imported.errors || [])], records = [];
  for (const record of imported.records) {
    const row = {...record};
    try {
      for (const key of Object.keys(numericLabels)) {
        const required = ['price', 'cost', 'qty'].includes(key);
        if (!required && (row[key] === undefined || row[key] === null || String(row[key]).trim() === '')) continue;
        try {
          row[key] = importedDecimal(row[key], key);
        } catch (error) {
          throw new ValidationError(error.code || 'NUMBER', 'Колонка «' + numericLabels[key] + '»: ' + error.message);
        }
      }
      if (row.lineTotal !== undefined && row.lineTotal !== null && String(row.lineTotal).trim() !== '') {
        const total=decimal(row.lineTotal), price=decimal(row.price), qty=decimal(row.qty);
        const delta=price*qty-total*1000000n;
        if ((delta<0n?-delta:delta)>10000000000n) throw new ValidationError('LINE_TOTAL','Цена × количество не совпадает с исходной суммой строки (допуск 0,01 ₽)');
      }
      records.push(row);
    } catch (e) {
      errors.push({sourceRow: record.sourceRow, code: record.code, input: {price: record.price, cost: record.cost, qty: record.qty}, errorCode: e.code || 'MONEY_UNIT', reason: e.message});
    }
  }
  return {...imported, records, errors, moneyUnit: 'rub'};
}
