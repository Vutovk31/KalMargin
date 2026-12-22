import { extractOrderNumber } from './naming.js?v=0.4.1';
import { calculate, calculateAdditionalDiscount, calculateSkuDiscount, assertExport, protectedBrand, exact, RULES, VERSION } from './core.js?v=0.4.1';
export const HISTORY_LIMIT = 20;
export const HISTORY_TTL = 7 * 24 * 60 * 60 * 1000;
export const HISTORY_BYTES = 2 * 1024 * 1024;
const DB = 'kalmargin-history-v1';
const STORE = 'history';
const KEY = 'entries';
const bytes = value => JSON.stringify(value).length * 2;
const fields = ['code', 'sourceRow', 'price', 'cost', 'qty', 'originalPrice', 'discountRub', 'discountPct', 'sourceMargin', 'shortened', 'vmt'];
export function makeEntry(state, now = Date.now()) {
  assertExport(state);
  const records = state.out.map(row => {
    const input = Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
    const brand=protectedBrand(row); if(brand==='GREEN')input.green=true;
    else if(brand==='STM')input.stm=true;
    else if(brand==='VMT')input.vmt=true;
    else if(brand)input.brand=brand;
    return input;
  });
  const order = extractOrderNumber(state.file);
  const entry = { id: globalThis.crypto?.randomUUID?.() || String(now) + '-' + Math.random().toString(36).slice(2), created: now, version: VERSION, rules: RULES, order,
    target: state.target, ...(typeof state.customerAPlus==='boolean'?{customerAPlus:state.customerAPlus}:{}), ...(state.discountRequest!==undefined?{discountRequest:state.discountRequest}:{}), ...(state.skuRequest?{skuRequest:state.skuRequest}:{}), records,
    summary: { sum: state.summary.sum, before: state.summary.before, margin: state.summary.margin, discount: exact(decimalSum(state.summary.before) - decimalSum(state.summary.sum), 12) },
    count: state.out.length, eligible: state.out.filter(r => !r.belowTarget).length };
  if (bytes(entry) > HISTORY_BYTES) throw new Error('Расчёт слишком большой для истории (лимит 2 МБ). Excel доступен как обычно.');
  return entry;
}
function decimalSum(value) {
  const text = String(value);
  if (!/^\d+(\.\d{1,12})?$/.test(text)) throw new Error('Некорректная сумма');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 1000000000000n + BigInt(fraction.padEnd(12, '0'));
}
export function discountAmount(before, after) { return exact(decimalSum(before) - decimalSum(after), 12); }
export function prune(entries, now = Date.now()) {
  const kept = [];
  let used = 2;
  for (const entry of (Array.isArray(entries) ? entries : []).filter(x => x && typeof x.id === 'string' && Number.isFinite(x.created) && x.created <= now && now - x.created < HISTORY_TTL).sort((a,b) => b.created-a.created)) {
    if (kept.length >= HISTORY_LIMIT) break;
    const size = bytes(entry) + 2;
    if (used + size > HISTORY_BYTES) continue;
    used += size; kept.push(entry);
  }
  return kept;
}
export function restoreEntry(entry, now = Date.now()) {
  if (!entry || entry.rules !== RULES || !Array.isArray(entry.records) || !entry.records.length || entry.records.length > 10000 || !prune([entry], now).length) throw new Error('Запись устарела или несовместима. Загрузите исходную товарную часть.');
  // Recalculate and revalidate; never trust stored output prices or summary values.
  const meta={ file: entry.order || 'Восстановленный расчёт', sheet: 'История', warnings: [], customerAPlus:entry.customerAPlus };
  const state = entry.skuRequest?calculateSkuDiscount(entry.records,entry.target,entry.skuRequest,meta):entry.discountRequest!==undefined?calculateAdditionalDiscount(entry.records,entry.target,entry.discountRequest,meta):calculate(entry.records,entry.target,meta);
  const seen = new Set();
  for (const row of state.out) {
    if (seen.has(row.code)) state.warnings.push({ sourceRow: row.sourceRow, reason: 'Повторный код товара: ' + row.code });
    seen.add(row.code);
  }
  assertExport(state);
  if (state.out.length !== entry.count || state.out.filter(r => !r.belowTarget).length !== entry.eligible || state.summary.sum !== entry.summary?.sum || state.summary.before !== entry.summary?.before || state.summary.margin !== entry.summary?.margin) throw new Error('Результат изменился при пересчёте. Загрузите исходный Excel заново для проверки действующих порогов.');
  return state;
}
function openDB() {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Хранилище заблокировано другой вкладкой.'));
  });
}
async function transaction(change) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
      let result, failure;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(failure || tx.error);
      tx.onabort = () => reject(failure || tx.error || new Error('Операция отменена'));
      const req = store.get(KEY);
      req.onsuccess = () => {
        try { result = prune(change(prune(req.result))); store.put(result, KEY); }
        catch (e) { failure = e; tx.abort(); }
      };
    });
  } finally { db.close(); }
}
export const listHistory = () => transaction(entries => entries);
export const saveHistory = (entry, allowed) => transaction(entries => allowed() ? [entry, ...entries.filter(x => x.id !== entry.id)] : entries);
export const removeHistory = id => transaction(entries => entries.filter(x => x.id !== id));
export const clearHistory = () => transaction(() => []);
