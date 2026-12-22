import { calculateRow, protectedBrand, calculate, calculateAdditionalDiscount, calculateSkuDiscount, parseSkuRequest, exportableRows, DEFAULT_TARGET, VERSION, RULES } from './core.js?v=0.4.2';
import { LIMITS, readWorkbook, normalizeOrderMoney } from './import.js?v=0.4.2';
import { csv, clipboard, resultBook, fullOrderBook, fullOrderData, diagnostics } from './export.js?v=0.4.2';
import { makeEntry, restoreEntry, listHistory, saveHistory, removeHistory, clearHistory, discountAmount } from './history.js?v=0.4.2';
import { orderMetrics, compareScenarios, batchState, needsReview, historyOverview, workspaceTarget, scenarioPresets } from './workspace.js?v=0.4.2';
import { exportFilename } from './naming.js?v=0.4.2';
const $ = id => document.getElementById(id);
const EXPORT_SEQUENCE_KEY='kalmargin.export-sequence.v1';
let exportSequence=0;
function nextExportNumber(){
  try{
    const saved=Number(localStorage.getItem(EXPORT_SEQUENCE_KEY)||0);
    if(!Number.isSafeInteger(saved)||saved<0||saved>=Number.MAX_SAFE_INTEGER-1)throw new Error('invalid counter');
    exportSequence=Math.max(exportSequence,saved)+1;
    localStorage.setItem(EXPORT_SEQUENCE_KEY,String(exportSequence));
    return exportSequence;
  }catch{ return String(Date.now())+String(++exportSequence).padStart(3,'0'); }
}
function outputName(snapshot,kind='standard'){return exportFilename(snapshot.file,{kind,nextNumber:nextExportNumber});}
let selected = null, state = null, worker = null, generation = 0, pendingReject = null, busy = false, autoDownloaded = false;
const SETTINGS_KEY = 'kalmargin.export-preferences.v1';
const TARGET_KEY = 'kalmargin.target.v1';
const HISTORY_KEY = 'kalmargin.history-enabled.v1';
let historyEpoch = 0, batchBusy = false, batchGeneration = 0, batchItems = [];
const views=['single','mass','discount','sku','history','manage'];
let activeView='single';
let lightMode=false;
const DISPLAY_KEY='kalmargin.display-mode.v1';
function setDisplayMode(mode,persist=true){
  if(busy||batchBusy||worker){$('display-mode').checked=lightMode;return;}
  lightMode=mode==='light';
  document.body.classList.toggle('light-mode',lightMode);
  $('display-mode').checked=lightMode;
  $('display-mode-note').textContent=lightMode?'Lite включён · только разовая скидка':'Lite выключен · полный функционал';
  if(persist){try{localStorage.setItem(DISPLAY_KEY,lightMode?'light':'normal');}catch{/* session only */}}
  if(lightMode){
    ++historyEpoch;
    $('quick-tip').hidden=true;
    empty('history-list');$('history-overview').textContent='';empty('batch-list');empty('scenario-body');
    if(activeView!=='single')showView('single');
  }else{
    if(batchItems.length)renderBatch();
    if(persist&&historyEnabled())void refreshHistory();
  }
  if(state&&!state.errors?.length&&state.out.length)render();
}
function loadDisplayMode(){
  let saved='normal';try{saved=localStorage.getItem(DISPLAY_KEY)||'normal';}catch{/* default */}
  setDisplayMode(saved,false);
}
$('display-mode').addEventListener('change',()=>setDisplayMode($('display-mode').checked?'light':'normal'));
function syncCustomerPolicy(batch=false){
  const check=$(batch?'batch-aplus':'customer-aplus'), target=$(batch?'batch-target':'target');
  target.min=check.checked?'5':'15';
  if(Number(target.value)<Number(target.min))target.value=target.min;
  $(batch?'batch-policy':'customer-policy').textContent=check.checked?'А+: минимум 5% для всех товаров, включая ВМТ.':'Обычный клиент: минимум 15%, ВМТ, СТМ и зелёный светофор — 25%.';
}
function setDiscountMode(on){
  const changed=$('discount-mode').checked!==on;
  $('discount-mode').checked=on;
  $('discount-field').hidden=!on;
  $('target-label').textContent=on?'Минимальная маржинальность (%)':'Маржинальность, до которой снизить цену (%)';
  if(changed)invalidate();
}
function showView(view){
  if(!views.includes(view)||(lightMode&&view!=='single'))return;
  const shared=['single','discount','sku'].includes(view);
  if(shared){
    const wasSku=!$('sku-field').hidden,nextSku=view==='sku';
    setDiscountMode(view==='discount');
    $('sku-field').hidden=!nextSku;
    if(nextSku)$('target-label').textContent='Минимальная маржинальность (%)';
    if(wasSku!==nextSku)invalidate();
  }
  if(view===activeView)return;
  for(const id of views){
    const active=id===view, button=$('nav-'+id);
    button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));
  }
  for(const id of ['single','mass','history','manage']){
    const active=id==='single'?shared:id===view, panel=$('view-'+id);
    panel.hidden=!active;panel.classList.toggle('view-enter',active);
  }
  if(shared)$('view-single').setAttribute('aria-labelledby','nav-'+view);
  activeView=view;
  if(view==='history'){$('history-details').open=true;void refreshHistory();}
  window.scrollTo({top:0,behavior:'instant'});
}
for(const id of views)$('nav-'+id).addEventListener('click',()=>showView(id));
function historyEnabled() {
  if(lightMode)return false;
  try { return $('history-enabled').checked && localStorage.getItem(HISTORY_KEY) === 'yes'; }
  catch { return false; }
}
function rememberTarget() {
  try { workspaceTarget($('target').value,$('customer-aplus').checked); localStorage.setItem(TARGET_KEY, $('target').value); } catch { /* invalid value or unavailable storage */ }
}
function loadTarget() {
  try { const saved = localStorage.getItem(TARGET_KEY); if (saved !== null) { workspaceTarget(saved); $('target').value = saved; } } catch { /* use default */ }
}
function historyMessage(message) { $('history-status').textContent = message; }
function historyFailed(error) { historyMessage('История недоступна: ' + (error?.message || 'ошибка локального хранилища') + '. Расчёт и Excel работают независимо.'); }
function renderHistory(entries) {
  empty('history-list');
  const overview=historyOverview(entries);
  $('history-overview').textContent=overview.calculations?'Расчётов: '+overview.calculations+' · уникальных известных заказов: '+overview.identifiedOrders+' · строк в экспорт: '+overview.eligible+'/'+overview.rows+' · скидки по расчётам: '+money(overview.discount)+' ('+pct(overview.discountPercent)+'). Повторные расчёты включены; это не продажи.':'';
  for (const entry of entries) {
    const item = document.createElement('div'); item.className = 'history-item';
    const info = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = entry.order || 'Расчёт без номера заказа';
    const desc = document.createElement('p'); desc.textContent = new Date(entry.created).toLocaleString('ru-RU') + ' · ' + entry.eligible + '/' + entry.count + ' поз. · цель ' + entry.target + '% · ' + money(entry.summary.sum) + ' · скидка ' + money(entry.summary.discount);
    info.append(title, desc);
    const actions = document.createElement('div'); actions.className = 'actions';
    const restore = document.createElement('button'); restore.type = 'button'; restore.className = 'btn ghost'; restore.textContent = 'Восстановить';
    restore.addEventListener('click', () => { try { if (!historyEnabled()) return; restoreCalculation(entry); } catch (e) { historyFailed(e); } });
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn ghost'; remove.textContent = 'Удалить';
    remove.addEventListener('click', async () => { try { await removeHistory(entry.id); await refreshHistory(); } catch(e) { historyFailed(e); } });
    actions.append(restore, remove); item.append(info, actions); $('history-list').append(item);
  }
  $('history-clear').disabled = !entries.length;
  historyMessage(entries.length ? 'Локальных записей: ' + entries.length + ' из 20.' : 'Сохранённых расчётов нет.');
}
async function refreshHistory() {
  if(lightMode)return;
  const epoch = ++historyEpoch;
  if (!historyEnabled()) { empty('history-list'); $('history-overview').textContent=''; $('history-clear').disabled = true; historyMessage('История выключена.'); return; }
  try { const entries = await listHistory(); if (epoch === historyEpoch && historyEnabled()) renderHistory(entries); }
  catch(e) { if (epoch === historyEpoch) historyFailed(e); }
}
async function recordHistory(snapshot) {
  if (!historyEnabled()) return;
  try { const entry = makeEntry(snapshot); await saveHistory(entry, historyEnabled); await refreshHistory(); }
  catch(e) { historyFailed(e); }
}
function restoreCalculation(entry) {
  if(busy||batchBusy)throw new Error('Завершите текущую обработку перед восстановлением расчёта.');
  const restored = restoreEntry(entry);
  workspaceTarget(restored.target,restored.customerAPlus===true);
  choose(null); $('file').value = ''; $('search').value = ''; $('only-risk').checked = false;
  const restoredView=restored.skuRequest?'sku':restored.discountRequest!==undefined?'discount':'single';
  showView(restoredView); $('discount-amount').value=restored.discountRequest??'';
  if(restored.skuRequest){$('sku-input-mode').value=restored.skuRequest.mode;$('sku-input').value=restored.skuRequest.items.map(x=>x.code+'\t'+x.value).join('\n');}
  $('customer-aplus').checked=restored.customerAPlus===true;syncCustomerPolicy();
  $('target').value = restored.target; rememberTarget();
  $('filename').textContent = 'История: ' + (entry.order || 'расчёт без номера');
  state = restored; autoDownloaded = true;
  render(); progress('Расчёт восстановлен из истории. Excel доступен для ручного скачивания.');
  update();
}
async function setHistoryEnabled() {
  const on = $('history-enabled').checked;
  try {
    localStorage.setItem(HISTORY_KEY, on ? 'yes' : 'no');
    if (!on) { ++historyEpoch; empty('history-list'); $('history-overview').textContent=''; $('history-clear').disabled = true; await clearHistory(); }
    await refreshHistory();
  } catch(e) { if (on) { $('history-enabled').checked = false; try { localStorage.setItem(HISTORY_KEY,'no'); } catch { /* unavailable */ } } historyFailed(e); }
}
function startHistory() {
  try { $('history-enabled').checked = localStorage.getItem(HISTORY_KEY) === 'yes'; } catch { /* off */ }
  if (historyEnabled()) void refreshHistory();
  else {
    // Clear residual records after an interrupted opt-out, without opening a database for first-time users.
    try { if (localStorage.getItem(HISTORY_KEY) === 'no') void clearHistory().catch(historyFailed); } catch { /* unavailable */ }
  }
}
function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (typeof saved?.autoDownload === 'boolean') $('auto-download').checked = saved.autoDownload;
    if (typeof saved?.autoApprove === 'boolean') $('auto-approve').checked = saved.autoApprove;
    if(typeof saved?.batchAutoDownload==='boolean')$('batch-auto-download').checked=saved.batchAutoDownload;
    if(typeof saved?.batchAutoApprove==='boolean')$('batch-auto-approve').checked=saved.batchAutoApprove;
  } catch { $('settings-hint').textContent = 'Локальные настройки недоступны. Переключатели действуют до обновления страницы.'; }
}
function savePreferences() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ autoDownload: $('auto-download').checked, autoApprove: $('auto-approve').checked, batchAutoDownload:$('batch-auto-download').checked,batchAutoApprove:$('batch-auto-approve').checked }));
    $('settings-hint').textContent = 'Настройки сохранены в этом браузере. Ошибки по-прежнему блокируют экспорт.';
  } catch { $('settings-hint').textContent = 'Не удалось сохранить настройки. Переключатели действуют до обновления страницы.'; }
}
const assumedBasis=s=>(s?.warnings||[]).some(w=>w.kind==='ASSUMED_SHORT');
const approved = () => $('accept-risk').checked || ($('auto-approve').checked&&!assumedBasis(state));
const pct = v => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(v) + '%';
// Exact totals are strings; avoid rounding away fractional quantities or purchase costs.
const money = value => String(value).replace('.', ',') + ' ₽';
const empty = id => $(id).replaceChildren();
function progress(message) { $('calc-progress').textContent = message; }
function error(message) { $('error').textContent = message; $('error').classList.remove('hidden'); progress('Не удалось выполнить операцию: ' + message.split('\n')[0]); }
function clearError() { $('error').classList.add('hidden'); }
function update() { $('display-mode').disabled=busy||batchBusy||!!worker; $('calc').disabled = !selected || !window.XLSX || !!worker || busy || batchBusy; $('batch-run').disabled = batchBusy || busy || !window.XLSX || !$('batch-files').files.length; $('batch-files').disabled=batchBusy; $('batch-target').disabled=batchBusy; $('batch-aplus').disabled=batchBusy; }
function invalidate() {
  if (batchBusy) { batchGeneration++; batchBusy = false; for(const item of batchItems)if(item.status==='Обработка…')item.status='Отменено'; renderBatch(); $('batch-status').textContent = 'Пакетная обработка остановлена изменением основного расчёта.'; }
  empty('scenario-body'); $('scenario-status').textContent = 'Выполните расчёт заказа.';
  generation++;
  autoDownloaded = false;
  busy = false;
  worker?.terminate(); worker = null;
  pendingReject?.(new Error('Операция отменена')); pendingReject = null;
  state = null; $('bottom-export-status').textContent=''; $('results').classList.add('hidden'); $('row-errors').classList.add('hidden'); $('accept-risk').checked = false;
  $('calc').textContent = $('discount-mode').checked||!$('sku-field').hidden?'Рассчитать скидку':'Рассчитать маржинальность';
  $('discount-report').hidden=true;
  $('risk-control').classList.add('hidden');
  for (const id of ['download', 'csv', 'copy', 'download-bottom', 'copy-bottom']) $(id).disabled = true;
  $('export-note').textContent = 'Загрузите файл и выполните расчёт.';
  $('export-note').classList.remove('no-export'); $('show-excluded').classList.add('hidden'); $('full-order').classList.add('hidden'); $('full-order-note').classList.add('hidden');
  progress(selected ? 'Файл готов к расчёту.' : 'Выберите Excel-файл.');
  update();
}
function ready() {
  const ok = !!window.XLSX;
  $('dot').className = 'dot ' + (ok ? 'ready' : 'error');
  $('status').textContent = ok ? 'Локальный модуль Excel готов. Файлы не отправляются на сервер.' : 'Модуль Excel недоступен. Повторите загрузку.';
  $('retry').classList.toggle('hidden', ok); update();
}
function choose(file) {
  if(file && (selected || state)){ $('customer-aplus').checked=false;syncCustomerPolicy(); }
  invalidate(); clearError(); selected = null;
  empty('sheet'); $('sheet-field').classList.add('hidden');
  $('filename').textContent = 'Файл не выбран';
  if (!file) { progress('Выберите Excel-файл.'); update(); return; }
  if (!/\.(xls|xlsx)$/i.test(file.name)) error('Нужен файл .xls или .xlsx');
  else if (file.size > LIMITS.bytes) error('Максимальный размер файла — 5 МБ');
  else { selected = file; $('filename').textContent = file.name; progress('Файл готов к расчёту.'); }
  update();
}
const COMPAT_BYTES = 1024 * 1024;
function readFileBuffer(file) {
  return new Promise((resolve, reject) => {
    let reader;
    let settled = false;
    const timeout = setTimeout(() => {
      finish(null, new Error('Не удалось прочитать файл за 15 секунд. Выберите его повторно.'));
      if (reader?.readyState === 1) reader.abort();
    }, LIMITS.milliseconds);
    function finish(value, failure) {
      if (settled) return;
      settled = true; clearTimeout(timeout);
      if (failure) reject(failure); else resolve(value);
    }
    try {
      if (typeof file.arrayBuffer === 'function') {
        file.arrayBuffer().then(value => finish(value), failure => finish(null, failure));
      } else {
        reader = new window.FileReader();
        reader.onload = () => finish(reader.result);
        reader.onerror = () => finish(null, new Error('Не удалось прочитать файл с диска.'));
        reader.onabort = () => finish(null, new Error('Чтение файла отменено.'));
        reader.readAsArrayBuffer(file);
      }
    } catch (failure) { finish(null, failure); }
  });
}
function workerFailure(message) {
  return Object.assign(new Error(message), { code: 'WORKER_UNAVAILABLE' });
}
function parseWorker(buffer, sheet) {
  return new Promise((resolve, reject) => {
    let active;
    try {
      active = new Worker(new URL('./import-worker.js?v=0.4.2', import.meta.url));
    } catch { reject(workerFailure('Фоновый обработчик Excel недоступен.')); return; }
    worker = active;
    let settled = false;
    const timeout = setTimeout(() => finish(null, new Error('Превышено время обработки (15 секунд). Уменьшите файл.')), LIMITS.milliseconds);
    function finish(result, failure) {
      if (settled) return;
      settled = true; clearTimeout(timeout); active.terminate();
      if (worker === active) { worker = null; pendingReject = null; }
      if (failure) reject(failure); else resolve(result);
    }
    pendingReject = failure => finish(null, failure);
    active.onmessage = ({ data }) => {
      if (data?.error) finish(null, Object.assign(new Error(data.error.message), { code: data.error.code }));
      else if (data?.result) finish(data.result);
      else finish(null, workerFailure('Фоновый обработчик вернул некорректный ответ.'));
    };
    active.onerror = () => finish(null, workerFailure('Не удалось запустить фоновый обработчик Excel.'));
    active.onmessageerror = () => finish(null, workerFailure('Не удалось получить ответ фонового обработчика Excel.'));
    // Keep an intact buffer only for small files eligible for compatibility mode.
    const payload = buffer.byteLength <= COMPAT_BYTES ? buffer.slice(0) : buffer;
    try { active.postMessage({ buffer: payload, sheet }, [payload]); }
    catch { finish(null, workerFailure('Не удалось передать файл фоновому обработчику Excel.')); }
    update();
  });
}
async function parse(buffer, sheet, id) {
  const allowFallback = buffer.byteLength <= COMPAT_BYTES;
  try { return await parseWorker(buffer, sheet); }
  catch (failure) {
    if (failure.code !== 'WORKER_UNAVAILABLE' || id !== generation) throw failure;
    if (!allowFallback) throw new Error('Фоновый обработчик Excel заблокирован. Резервный режим поддерживает файлы до 1 МБ; уменьшите файл или используйте другой разрешённый браузер.');
    progress('Режим совместимости: чтение Excel без фонового обработчика.');
    await new Promise(resolve => setTimeout(resolve, 0));
    if (id !== generation) throw new Error('Операция отменена');
    const result = readWorkbook(window.XLSX, buffer, sheet);
    return { ...result, compatibilityMode: true };
  }
}
async function run() {
  if (!selected || worker || busy || batchBusy) return;
  const file = selected;
  invalidate(); clearError();
  const id = generation;
  busy = true;
  $('calc').disabled = true; $('calc').textContent = 'Обработка…';
  let stage = 'Целевая маржинальность';
  try {
    // Validate target before allocating workbook memory.
    workspaceTarget($('target').value,$('customer-aplus').checked);
    stage = 'Чтение файла';
    progress('Чтение файла…');
    const buffer = await readFileBuffer(file);
    if (id !== generation) return;
    stage = 'Импорт Excel';
    progress('Обработка Excel…');
    const imported = normalizeOrderMoney(await parse(buffer, $('sheet').value, id));
    if (id !== generation) return;
    if (!imported.records) {
      empty('sheet');
      const placeholder = new Option('Выберите лист…', '');
      $('sheet').add(placeholder);
      imported.sheets.forEach(name => $('sheet').add(new Option(name, name)));
      $('sheet-field').classList.remove('hidden');
      error('Найдено несколько подходящих листов. Выберите нужный и повторите расчёт.');
      return;
    }
    stage = 'Расчёт';
    const meta={ file: file.name, sheet: imported.sheet, warnings: imported.warnings, customerAPlus:$('customer-aplus').checked };
    state = !$('sku-field').hidden ? calculateSkuDiscount(imported.records,$('target').value,parseSkuRequest($('sku-input').value,$('sku-input-mode').value),meta) : $('discount-mode').checked ? calculateAdditionalDiscount(imported.records,$('target').value,$('discount-amount').value,meta) : calculate(imported.records,$('target').value,meta);
    state.errors.push(...imported.errors);
    if (!state.out.length && !state.errors.length) state.errors.push({ errorCode: 'EMPTY', reason: 'Нет строк с товарами' });
    if (state.errors.length) {
      renderErrors();
      error('Экспорт заблокирован. Ошибок: ' + state.errors.length + '. ' + state.errors.slice(0, 30).map(x => `Строка ${x.sourceRow ?? '—'} [${x.errorCode}]: ${x.reason}`).join('\n') + (state.errors.length > 30 ? '\nПолный список — в диагностике.' : ''));
      return;
    }
    stage = 'Проверка и отображение результата';
    render();
    progress('Расчёт завершён. Позиций: ' + state.out.length + (imported.compatibilityMode ? ' · режим совместимости.' : '.'));
    maybeAutoDownload();
    void recordHistory(state);
  } catch (e) {
    if (id !== generation) return;
    const reason = stage + ': ' + (e.message || 'Неизвестная ошибка расчёта.');
    state = { version: VERSION, rules: RULES, time: new Date().toISOString(), file: file.name, errors: [{ errorCode: e.code || 'IMPORT', reason }], out: [] };
    renderErrors();
    error(reason);
  } finally { if (id === generation) { busy = false; $('calc').textContent = $('discount-mode').checked||!$('sku-field').hidden?'Рассчитать скидку':'Рассчитать маржинальность'; update(); } }
}
function renderErrors() {
  empty('error-list');
  const query = $('error-search').value.toLocaleLowerCase('ru-RU');
  const errors = (state?.errors || []).filter(x => [x.sourceRow, x.code, x.errorCode, x.reason].join(' ').toLocaleLowerCase('ru-RU').includes(query));
  for (const item of errors.slice(0, 100)) {
    const li = document.createElement('li');
    li.textContent = `Строка ${item.sourceRow ?? '—'} [${item.errorCode}]: ${item.reason}`;
    $('error-list').append(li);
  }
  $('error-count').textContent = `Найдено ${errors.length}; показано ${Math.min(errors.length, 100)}. Полный список доступен в диагностике.`;
  $('row-errors').classList.remove('hidden');
}
function rowValues(x){return [x.code,x.price,x.priceOffset,x.discountUnchanged?x.price:x.belowTarget?'— (нужно '+x.requiredPrice+' ₽)':String(x.final),pct(x.currentMargin),x.discountUnchanged?pct(x.currentMargin):x.belowTarget?'—':pct(x.finalMargin),x.effectiveTarget+'%',x.reason];}
function renderTable() {
  empty('tbody');
  const search = $('search').value.toLocaleLowerCase('ru-RU');
  const rows = state.out.filter(x => x.code.toLocaleLowerCase('ru-RU').includes(search) && (!$('only-risk').checked || x.belowTarget));
  // Keep DOM work bounded; exports always include the entire validated result.
  const previewLimit=lightMode?50:500;
  for (const x of rows.slice(0, previewLimit)) {
    const tr = document.createElement('tr');
    if (x.belowTarget) tr.className = 'risk';
    for (const value of rowValues(x)) {
      const td = document.createElement('td'); td.textContent = value; tr.append(td);
    }
    $('tbody').append(tr);
  }
  $('visible-count').textContent = `Найдено ${rows.length}; показано ${Math.min(rows.length, previewLimit)}. В экспорт: ${state.out.filter(x => !x.belowTarget).length}; не выгружается: ${state.out.filter(x => x.belowTarget).length}.`;
}
function render() {
  const s = state.summary;
  const discount=state.discountSummary;
  $('scenario-details').hidden=!!discount||!!state.skuSummary||lightMode;
  $('discount-report').hidden=!discount&&!state.skuSummary;
  if(discount) $('discount-report').textContent='Запрошено: '+money(discount.requested)+' · применено: '+money(discount.applied)+' · не распределено: '+money(discount.remaining)+' · доступный запас после расчёта: '+money(discount.available)+'. Цены без изменения не выгружаются.';
  if(state.skuSummary){
    const items=state.skuSummary.items,ok=items.filter(x=>x.final!==null).length;
    $('discount-report').textContent='Поартикулярная скидка: '+ok+' из '+items.length+' кодов; всего '+money(state.skuSummary.applied)+'. '+items.filter(x=>x.status!=='applied').slice(0,30).map(x=>x.code+': '+x.reason).join('; ')+(items.filter(x=>x.status!=='applied').length>30?' … остальные — в листе «Проверка скидок».':'')+(state.skuSummary.complete?'':' Автовыгрузка отключена; проверьте и скачайте вручную.');
  }
  if(!lightMode){
  const whole=orderMetrics(state);
  $('whole-before').textContent=money(whole.before); $('whole-after').textContent=money(whole.after); $('whole-discount').textContent=money(whole.discount); $('whole-margin').textContent=whole.margin===null?'—':pct(whole.margin); $('whole-discount-pct').textContent=pct(whole.discountPercent);
  }
  $('sum').textContent = money(s.sum); $('cost').textContent = money(s.cost);
  $('profit').textContent = money(s.profit); $('margin').textContent = pct(s.margin);
  $('discount-total').textContent = money(discountAmount(s.before, s.sum));
  $('comparison').textContent = `До: сумма ${money(s.before)}, прибыль ${money(s.beforeProfit)}. После: сумма ${money(s.sum)}, прибыль ${money(s.profit)}. Исключаемая из базы маржи разница цен: ${money(s.priceOffsetTotal)}.`;
  empty('pills');
  for (const label of ['Позиций: ' + state.out.length, 'Клиент: '+(state.customerAPlus?'А+':'обычный'), 'Целевая маржа: ' + state.target + '%', 'Поправка цены: ' + money(s.priceOffsetTotal), 'База маржи: ' + state.out.filter(x => x.basisMode !== 'legacy').length + '/' + state.out.length + ' строк с данными', 'Лист: ' + state.sheet]) {
    const span = document.createElement('span'); span.className = 'pill'; span.textContent = label; $('pills').append(span);
  }
  const risky = state.out.filter(x => x.belowTarget).length;
  const warnings = state.warnings || [];
  $('warnings').textContent = `${discount?'Без изменения / исключено':'Исключено по порогу'}: ${risky}. Эти позиции не попадут в экспорт. ${state.customerAPlus?'Клиент А+: минимум 5% для всех товаров.':'Без А+: обычные товары — 15%, ВМТ, СТМ и зелёный светофор — 25%.'} Повышение цены запрещено. ` + warnings.slice(0, 30).map(x => `${x.sourceRow?'Строка '+x.sourceRow+': ':''}${x.reason}`).join('; ') + (warnings.length > 30 ? ' Остальные предупреждения — в диагностике.' : '');
  $('warnings').classList.toggle('hidden', !risky && !warnings.length);
  syncExport();
  renderTable(); $('results').classList.remove('hidden');
  $('bottom-export-status').textContent=''; empty('scenario-body'); if(!lightMode)$('scenario-targets').value=scenarioPresets(state.target,state.customerAPlus===true).join(' '); $('scenario-status').textContent='Готово к сравнению. Исходный расчёт не изменится.';
}
function runScenarios() {
  empty('scenario-body');
  try {
    if (!state || state.errors?.length) throw new Error('Сначала рассчитайте заказ.');
    const targets = $('scenario-targets').value.split(/[;\s]+/).filter(Boolean).map(t=>t.replace(',','.'));
    const rows = compareScenarios(state,targets);
    const baseline=orderMetrics(state);
    for(const r of rows){
      const tr=document.createElement('tr');
      if(r.target===state.target)tr.className='active-scenario';
      const diff=discountAmount(baseline.after,r.after);
      const delta=diff==='0'?'0 ₽':diff.startsWith('-')?'+'+money(diff.slice(1)):'−'+money(diff);
      for(const v of [r.target+'%'+(r.target===state.target?' · текущая':''),money(r.after),delta,money(r.discount),money(r.profit),r.margin===null?'—':pct(r.margin),r.eligible+'/'+r.count]){
        const td=document.createElement('td');td.textContent=v;tr.append(td);
      }
      const td=document.createElement('td'),button=document.createElement('button');
      button.className='btn ghost';button.type='button';button.textContent='Применить';
      button.addEventListener('click',()=>{
        try {
          if(!state||state.errors?.length) return;
          const next=calculate(state.out,r.target,{file:state.file,sheet:state.sheet,warnings:state.warnings||[],customerAPlus:state.customerAPlus});
          if(next.errors.length) throw new Error('Ошибка сценария');
          state=next;$('target').value=r.target;rememberTarget();$('accept-risk').checked=false;
          autoDownloaded=true;render();progress('Сценарий '+r.target+'% применён. Скачайте Excel вручную.');void recordHistory(state);
        }catch(e){error(e.message);}
      });
      td.append(button);tr.append(td);$('scenario-body').append(tr);
    }
    $('scenario-status').textContent='Сравнение всего заказа: исключённые товары остаются по исходной цене. Применение сценария не запускает автоскачивание.';
  }catch(e){$('scenario-status').textContent=e.message;}
}
function batchNode(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
function batchButton(text,fn,cls='btn ghost'){const el=batchNode('button',text,cls);el.type='button';el.addEventListener('click',fn);return el;}
function batchTable(headers){const wrap=batchNode('div',undefined,'tablewrap');const table=batchNode('table'),head=batchNode('thead'),tr=batchNode('tr'),body=batchNode('tbody');for(const h of headers)tr.append(batchNode('th',h));head.append(tr);table.append(head,body);wrap.append(table);return {wrap,body};}
function batchRow(body,values,risk=false){const tr=batchNode('tr');if(risk)tr.className='risk';for(const v of values)tr.append(batchNode('td',v));body.append(tr);return tr;}
function batchAllowed(item){return !!item.state&&!item.state.errors?.length&&item.state.out.some(r=>!r.belowTarget)&&(!needsReview(item.state)||item.approved===true||(assumedBasis(item.state)?$('batch-short-approve').checked:$('batch-auto-approve').checked));}
function batchGlobalSync(){
 const ready=batchItems.filter(batchAllowed);
 $('batch-download').disabled=batchBusy||!ready.length;$('batch-copy').disabled=batchBusy||!ready.length;
 $('batch-short-control').classList.toggle('hidden',!batchItems.some(i=>assumedBasis(i.state)));
}
function batchDownload(item){
 if(!batchAllowed(item))throw new Error('Нет разрешённых строк или не подтверждены предупреждения');
 window.XLSX.writeFile(resultBook(window.XLSX,item.state),outputName(item.state));
 item.downloaded=true;
}
function batchExportAll(automatic=false){
 let sent=0,failed=0;
 for(const item of batchItems.filter(batchAllowed)){
  if(automatic&&item.downloaded)continue;
  try{batchDownload(item);sent++;}catch(e){failed++;item.exportError=e.message;}
 }
 if(sent||failed)$('batch-export-status').textContent='Запрошено скачивание: '+sent+' Excel. '+(failed?'Ошибок: '+failed+'. ':'')+'Неподтверждённые/ошибочные заказы не выгружены. При блокировке браузером скачайте каждый файл отдельно.';
}
async function writeClipboard(text){
 if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);return;}catch{/* local browser fallback */}}
 const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();
 try{if(!document.execCommand('copy'))throw new Error('Браузер запретил копирование. Используйте Excel.');}finally{area.remove();}
}
function batchDetails(item){
 const details=batchNode('details',undefined,'batch-result');details.open=item.open!==false;details.addEventListener('toggle',()=>{item.open=details.open;});
 const title=batchNode('summary',item.name+' · '+item.status);details.append(title);
 const s=item.state,m=orderMetrics(s),summary=batchNode('div',undefined,'summary'),metrics=batchNode('div',undefined,'metrics');
 summary.append(batchNode('h3','Итоговые показатели экспортируемых позиций'));
 for(const [label,value] of [['Сумма заказа',money(s.summary.sum)],['Себестоимость',money(s.summary.cost)],['Прибыль',money(s.summary.profit)],['Маржинальность',pct(s.summary.margin)]]){const metric=batchNode('div',undefined,'metric');metric.append(batchNode('small',label),batchNode('strong',value));metrics.append(metric);}summary.append(metrics);
 const whole=batchNode('div',undefined,'whole-card');whole.append(batchNode('strong','Весь заказ'),batchNode('p','До: '+money(m.before)+' · После: '+money(m.after)+' · Скидка: '+money(m.discount)+' · Маржа: '+(m.margin===null?'—':pct(m.margin))));
 const notice=batchNode('div','Исключено по порогу: '+m.excluded+'. '+(s.customerAPlus?'А+: минимум 5% для всех товаров.':'Без А+: обычные товары — 15%, ВМТ, СТМ и зелёный светофор — 25%.')+' Повышение цены запрещено. '+(s.warnings||[]).map(w=>w.reason).slice(0,30).join('; '),'notice');
 const controls=batchNode('div',undefined,'actions'),search=batchNode('input'),risk=batchNode('input'),riskLabel=batchNode('label',' Только исключённые позиции');search.type='search';search.placeholder='Поиск по коду товара';risk.type='checkbox';riskLabel.prepend(risk);controls.append(search,riskLabel);
 const count=batchNode('p');const table=batchTable(['Код товара','Цена до','Поправка цены, ₽','Цена итог / требуемая','Маржа до (%)','Маржа итог (%)','Порог маржи','Статус']);
 function rows(){table.body.replaceChildren();const filtered=s.out.filter(x=>x.code.toLowerCase().includes(search.value.toLowerCase())&&(!risk.checked||x.belowTarget));for(const x of filtered.slice(0,500))batchRow(table.body,rowValues(x),x.belowTarget);count.textContent='Найдено '+filtered.length+'; показано '+Math.min(500,filtered.length)+'. В экспорт: '+m.eligible+'.';}
 search.addEventListener('input',rows);risk.addEventListener('change',rows);rows();
 const actions=batchNode('div',undefined,'actions bottom-export'),status=batchNode('p','', 'muted'),review=needsReview(s),check=batchNode('input');check.type='checkbox';check.checked=item.approved===true;
 const approval=batchNode('label',assumedBasis(s)?' Подтверждаю допущение базы цены (маржа не проверена)':' Подтвердить предупреждения');approval.prepend(check);
 const perform=fn=>()=>{try{if(!batchAllowed(item))throw new Error('Подтвердите предупреждения или проверьте наличие строк');fn();}catch(e){status.textContent=e.message;}};
 const download=batchButton('Excel',perform(()=>{batchDownload(item);status.textContent='Запрошено скачивание Excel.';}),'btn cyan');
 const copy=batchButton('Копировать как Excel',perform(()=>{void writeClipboard(clipboard(s,window.XLSX)).then(()=>{status.textContent='Результат скопирован.';}).catch(e=>{status.textContent=e.message;});}));
 const csvButton=batchButton('Скачать CSV',perform(()=>save(csv(s),'text/csv;charset=utf-8',outputName(s,'csv'))));
 const full=batchButton('Все строки',perform(()=>window.XLSX.writeFile(fullOrderBook(window.XLSX,s),outputName(s,'full'))));
 let allowFull=false;if(m.excluded){try{fullOrderData(s);allowFull=true;}catch(e){full.title=e.message;}}
 function sync(){item.approved=check.checked;const blocked=!batchAllowed(item);for(const button of [download,copy,csvButton])button.disabled=blocked;full.disabled=!allowFull||blocked;batchGlobalSync();}
 check.addEventListener('change',()=>{sync();if(!batchBusy&&$('batch-auto-download').checked)batchExportAll(true);});sync();if(review)actions.append(approval);actions.append(download,copy,csvButton);if(m.excluded)actions.append(full);
 const scenario=batchNode('details'),scenarioTitle=batchNode('summary','Сравнение сценариев маржинальности'),targets=batchNode('input'),scenarioStatus=batchNode('p'),st=batchTable(['Цель','Заказ','Разница с текущей ценой','Скидка','Прибыль','Маржа','В экспорт','Действие']);
 targets.type='text';targets.value=scenarioPresets(s.target,s.customerAPlus===true).join(' ');const compare=batchButton('Сравнить',()=>{try{st.body.replaceChildren();for(const r of compareScenarios(s,targets.value.split(/[;\s]+/).filter(Boolean).map(t=>t.replace(',','.')))){const diff=discountAmount(m.after,r.after);const delta=diff==='0'?'0 ₽':diff.startsWith('-')?'+'+money(diff.slice(1)):'−'+money(diff);const tr=batchRow(st.body,[r.target+'%',money(r.after),delta,money(r.discount),money(r.profit),r.margin===null?'—':pct(r.margin),r.eligible+'/'+r.count]);const td=batchNode('td');td.append(batchButton('Применить',()=>{try{const next=calculate(s.out,r.target,{file:s.file,sheet:s.sheet,warnings:s.warnings||[],customerAPlus:s.customerAPlus});assertBatch(next);item.state=next;item.approved=false;item.downloaded=false;item.status='Готово · цель '+next.target+'%';renderBatch();}catch(e){scenarioStatus.textContent=e.message;}}));tr.append(td);}scenarioStatus.textContent='Сравнение не меняет исходный расчёт.';}catch(e){scenarioStatus.textContent=e.message;}});
 scenario.append(scenarioTitle,targets,compare,scenarioStatus,st.wrap);
 details.append(notice,controls,count,table.wrap,summary,whole,scenario,actions,status);return details;
}
function assertBatch(s){if(s.errors.length)throw new Error('Ошибка расчёта: '+s.errors[0].reason);orderMetrics(s);}
function renderBatch(){
 empty('batch-list');
 if(lightMode)return;
 for(const item of batchItems){
  const row=batchNode('div',undefined,'history-item');
  if(item.state){row.append(batchDetails(item));}else{const info=batchNode('div');info.append(batchNode('strong',item.name),batchNode('p',item.status));row.append(info);}
  $('batch-list').append(row);
 }
 batchGlobalSync();
}
async function runBatch(){
  if(batchBusy||busy||worker||!window.XLSX)return;
  const files=Array.from($('batch-files').files);
  if(!files.length||files.length>10){$('batch-status').textContent='Выберите от 1 до 10 файлов.';return;}
  if(files.reduce((sum,f)=>sum+f.size,0)>20*1024*1024){$('batch-status').textContent='Общий размер пакета не более 20 МБ.';return;}
  const target=$('batch-target').value, customerAPlus=$('batch-aplus').checked;
  try{workspaceTarget(target,customerAPlus);}catch(e){$('batch-status').textContent=e.message;return;}
  const id=++batchGeneration, gen=generation;
  batchBusy=true;batchItems=[];$('batch-short-approve').checked=false;$('batch-export-status').textContent='';renderBatch();update();
  $('batch-status').textContent='Обработка '+files.length+' файлов…';
  try{
    for(const file of files){
      if(id!==batchGeneration||gen!==generation)return;
      const item={name:file.name,status:'Обработка…'};batchItems.push(item);renderBatch();
      try{
        if(!/\.(xls|xlsx)$/i.test(file.name)||file.size>LIMITS.bytes)throw new Error('Допустим XLS/XLSX до 5 МБ.');
        const buffer=await readFileBuffer(file);
        if(id!==batchGeneration||gen!==generation)return;
        const imported=normalizeOrderMoney(await parse(buffer,'',gen));
        if(id!==batchGeneration||gen!==generation)return;
        item.state=batchState(imported,target,file.name,customerAPlus);
        const m=orderMetrics(item.state);
        item.status='Готово · '+m.eligible+'/'+m.count+' поз. · заказ '+money(m.after)+' · скидка '+money(m.discount)+(needsReview(item.state)?' · есть предупреждения':'');
        if(historyEnabled())void recordHistory(item.state);
      }catch(e){if(id!==batchGeneration||gen!==generation)return;item.status='Ошибка: '+e.message;}
      renderBatch();
    }
    $('batch-status').textContent='Готово: '+batchItems.filter(i=>i.state).length+' из '+files.length+'. Каждый заказ скачивается отдельно.';
  }finally{if(id===batchGeneration){batchBusy=false;update();batchGlobalSync();if($('batch-auto-download').checked)batchExportAll(true);}}
}
function authorize() {
  if (!state || state.errors?.length) throw new Error('Выполните корректный расчёт');
  exportableRows(state);
  if (requiresReview() && !approved()) throw new Error('Подтвердите предупреждения исходного файла');
}
function requiresReview() {
  return (state?.warnings || []).some(x => x.reason !== 'Итоговая строка исключена');
}
function canExport() {
  return !!state && !state.errors?.length && state.out.some(x => !x.belowTarget) && (!requiresReview() || approved());
}
function syncExport() {
  $('risk-control').classList.toggle('hidden', !requiresReview() || ($('auto-approve').checked&&!assumedBasis(state)));
  $('risk-label').textContent=assumedBasis(state)?'Подтверждаю расчёт с предполагаемой базой цены без исходной маржи (фактическая маржа не проверена)':'Подтверждаю предупреждения только для текущего расчёта';
  const eligible = state?.out.filter(x => !x.belowTarget).length || 0;
  for (const id of ['download', 'csv', 'copy', 'download-bottom', 'copy-bottom']) $(id).disabled = !canExport();
  $('show-excluded').classList.toggle('hidden', !state?.out.some(x => x.belowTarget));
  const partial = !state?.discountSummary && !state?.skuSummary && !!state?.out.some(x => !x.belowTarget) && !!state?.out.some(x => x.belowTarget);
  $('full-order').classList.toggle('hidden', !partial);
  $('full-order-note').classList.toggle('hidden', !partial);
  $('full-order').disabled = true;
  if (partial) {
    try {
      fullOrderData(state);
      $('full-order').disabled = requiresReview() && !approved();
      $('full-order-note').textContent = 'Если рабочая программа не принимает неполную выгрузку, можно скачать все строки в прежнем формате. Все цены должны удовлетворять обязательному порогу и запасу +1 ₽.';
    } catch (e) { $('full-order-note').textContent = e.message; }
  }
  $('export-note').classList.toggle('no-export', !eligible);
  if((state?.discountSummary||state?.skuSummary) && !eligible){$('export-note').textContent='Нет изменённых цен: проверьте сумму скидки, доступный запас и целорублёвый шаг.';return;}
  $('export-note').textContent = !eligible ? 'В экспорт: 0 из ' + (state?.out.length || 0) + '. Для достижения выбранной маржи каждой позиции нужна целая цена выше исходной. Повышение запрещено. Проверьте исключённые позиции или уменьшите цель в пределах правил категории клиента.' : requiresReview() && !approved() ? 'Проверьте предупреждения (например, повторные коды). Экспорт: ' + eligible + ' позиций после подтверждения.' : 'К экспорту: ' + eligible + ' из ' + state.out.length + ' позиций. Исключено: ' + (state.out.length - eligible) + '. Цены округлены вверх до целого рубля.' + (requiresReview() && $('auto-approve').checked ? ' Предупреждения подтверждены автоматически.' : '');
}
function maybeAutoDownload() {
  if (!$('auto-download').checked || autoDownloaded || !canExport() || (state?.discountSummary && state.discountSummary.remaining!=='0') || (state?.skuSummary&&!state.skuSummary.complete)) return;
  try { downloadResult(); autoDownloaded = true; }
  catch (e) { $('export-note').textContent = 'Автоскачивание не удалось: ' + e.message + '. Используйте кнопку Excel.'; }
}
function downloadResult() {
  authorize();
  const book=resultBook(window.XLSX,state);
  window.XLSX.writeFile(book,outputName(state));
  $('export-note').textContent = 'Запрошено скачивание Excel: ' + state.out.filter(x => !x.belowTarget).length + ' позиций. Исключено: ' + state.out.filter(x => x.belowTarget).length + (requiresReview() && $('auto-approve').checked ? '. Предупреждения подтверждены автоматически' : '') + '. Если файл не появился, нажмите Excel.';
}
function save(data, type, name) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function action(fn) { return async () => { clearError(); try { await fn(); } catch (e) { error(e.message); } }; }
$('scenario-run').addEventListener('click',runScenarios);
$('scenario-presets').addEventListener('click',()=>{try{$('scenario-targets').value=scenarioPresets(state?.target||$('target').value,$('customer-aplus').checked).join(' ');runScenarios();}catch(e){$('scenario-status').textContent=e.message;}});
$('batch-files').addEventListener('change',()=>{if(!batchBusy){batchItems=[];$('batch-short-approve').checked=false;$('batch-export-status').textContent='';renderBatch();update();}});
$('batch-download').addEventListener('click',()=>batchExportAll());
$('batch-copy').addEventListener('click',async()=>{try{const items=batchItems.filter(batchAllowed);if(!items.length)return;await writeClipboard(items.map(i=>'Заказ: '+i.name+'\n'+clipboard(i.state,window.XLSX)).join('\n\n'));$('batch-export-status').textContent='Скопировано заказов: '+items.length+'. Для импорта одного заказа используйте его собственную кнопку.';}catch(e){$('batch-export-status').textContent=e.message;}});
for(const id of ['batch-auto-download','batch-auto-approve','batch-short-approve'])$(id).addEventListener('change',()=>{if(id!=='batch-short-approve')savePreferences();renderBatch();if(!batchBusy&&$('batch-auto-download').checked)batchExportAll(true);});
$('batch-run').addEventListener('click',()=>{void runBatch();});
$('batch-clear').addEventListener('click',()=>{
  if(batchBusy){batchGeneration++;batchBusy=false;worker?.terminate();worker=null;pendingReject?.(new Error('Пакет отменён'));pendingReject=null;}
  batchItems=[];$('batch-files').value='';$('batch-short-approve').checked=false;$('batch-export-status').textContent='';renderBatch();$('batch-status').textContent='Очередь очищена.';update();
});
$('file').addEventListener('change', e => choose(e.target.files[0]));
$('calc').addEventListener('click', run);
$('target').addEventListener('input', () => { invalidate(); rememberTarget(); });
$('customer-aplus').addEventListener('change',()=>{syncCustomerPolicy();invalidate();});
$('batch-aplus').addEventListener('change',()=>{syncCustomerPolicy(true);batchItems=[];$('batch-export-status').textContent='Категория клиента изменена. Выполните новый расчёт.';renderBatch();update();});
$('discount-amount').addEventListener('input',invalidate);
$('sku-input').addEventListener('input',invalidate);
$('sku-input-mode').addEventListener('change',invalidate);
$('sheet').addEventListener('change', invalidate);
$('error-search').addEventListener('input', renderErrors);
$('search').addEventListener('input', () => state && renderTable());
$('only-risk').addEventListener('change', () => state && renderTable());
$('download').addEventListener('click', action(downloadResult));
$('download-bottom').addEventListener('click', action(() => { $('bottom-export-status').textContent=''; try { downloadResult(); $('bottom-export-status').textContent=$('export-note').textContent; } catch(e){ $('bottom-export-status').textContent='Не удалось скачать: '+e.message; throw e; } }));
$('full-order').addEventListener('click', action(() => {
  authorize();
  const book=fullOrderBook(window.XLSX,state);
  window.XLSX.writeFile(book,outputName(state,'full'));
  $('export-note').textContent = 'Запрошено скачивание всех ' + state.out.length + ' строк. Исключённые товары сохранены по исходной цене без изменения.';
}));
$('show-excluded').addEventListener('click', () => { if (state && !state.errors?.length) { $('search').value = ''; $('only-risk').checked = true; renderTable(); $('results').scrollIntoView({ block: 'start' }); } });
$('accept-risk').addEventListener('change', () => { if (state && !state.errors?.length) { syncExport(); maybeAutoDownload(); } });
for (const id of ['auto-download', 'auto-approve']) $(id).addEventListener('change', () => {
  savePreferences();
  if (state && !state.errors?.length) { syncExport(); maybeAutoDownload(); }
});
$('csv').addEventListener('click', action(() => { authorize(); save(csv(state), 'text/csv;charset=utf-8', outputName(state,'csv')); }));
async function copyResult(){ authorize(); await writeClipboard(clipboard(state,window.XLSX)); $('export-note').textContent='Результат скопирован: лист «Результат» Excel, код товара, цена и итоговая маржа.'; $('bottom-export-status').textContent=$('export-note').textContent; }
$('copy').addEventListener('click',action(copyResult));
$('copy-bottom').addEventListener('click',action(async()=>{ $('bottom-export-status').textContent=''; try{await copyResult();}catch(e){$('bottom-export-status').textContent='Не удалось скопировать: '+e.message;throw e;} }));
$('report').addEventListener('click', action(() => save(diagnostics(state, { commercial: $('commercial').checked, filename: $('include-file').checked }), 'application/json', 'KalMargin_diagnostics.json')));
$('template').addEventListener('click', action(() => {
  const wb = window.XLSX.utils.book_new();
  const sh = window.XLSX.utils.aoa_to_sheet([['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'], ['00123', 4, 650, 495]]);
  window.XLSX.utils.book_append_sheet(wb, sh, 'Товарная часть заказа');
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([['Целевая маржинальность по умолчанию, %'], [15]]), 'Инструкция');
  window.XLSX.writeFile(wb, 'KalMargin_template.xlsx');
}));
$('history-enabled').addEventListener('change', () => { void setHistoryEnabled(); });
$('history-clear').addEventListener('click', async () => {
  if (!historyEnabled() || !window.confirm('Удалить всю локальную историю расчётов?')) return;
  try { await clearHistory(); await refreshHistory(); } catch(e) { historyFailed(e); }
});
window.addEventListener('storage', e => { if (e.key === HISTORY_KEY || e.key === null) { try { $('history-enabled').checked = localStorage.getItem(HISTORY_KEY) === 'yes'; } catch { $('history-enabled').checked = false; } void refreshHistory(); } });
window.addEventListener('focus', () => { if (historyEnabled()) void refreshHistory(); });
$('reset').addEventListener('click', () => {
  $('customer-aplus').checked=false;syncCustomerPolicy();$('discount-amount').value='';$('sku-input').value='';
  choose(null); $('target').value = DEFAULT_TARGET; rememberTarget(); $('file').value = ''; $('search').value = ''; $('error-search').value = '';
  $('only-risk').checked = false; $('commercial').checked = false; $('include-file').checked = false;
});
$('retry').addEventListener('click', () => {
  const script = document.createElement('script'); script.src = 'vendor/xlsx-0.18.5.min.js';
  script.onload = ready; script.onerror = ready; document.head.append(script);
});
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) $('drop').addEventListener(type, e => {
  e.preventDefault(); $('drop').classList.toggle('over', type === 'dragenter' || type === 'dragover');
  if (type === 'drop') choose(e.dataTransfer.files[0]);
});
const TIP_KEY='kalmargin.quick-export-tip.v1';
function showQuickTip(){
  if(lightMode)return;
  // A useful hint, not a forced configuration change. Show once per browser storage.
  try{if(localStorage.getItem(TIP_KEY)==='seen')return;localStorage.setItem(TIP_KEY,'seen');}catch{/* show once per page if storage unavailable */}
  $('quick-tip').hidden=false;
}
$('tip-close').addEventListener('click',()=>{$('quick-tip').hidden=true;});
$('tip-focus').addEventListener('click',()=>{
  const toggle=$('auto-download').checked?$('auto-approve'):$('auto-download');
  const label=toggle.closest('label');toggle.focus();label?.classList.add('tip-highlight');
  setTimeout(()=>label?.classList.remove('tip-highlight'),1800);
  $('quick-tip').hidden=true;
});
loadPreferences();
loadDisplayMode();
showQuickTip();
$('customer-aplus').checked=false;$('batch-aplus').checked=false;
loadTarget();
$('batch-target').value=$('target').value;syncCustomerPolicy();syncCustomerPolicy(true);
ready();
startHistory();

/* Batch drop zone: same UI as the single-order upload. */
(()=>{
  const input=document.getElementById('batch-files');
  const zone=document.getElementById('batch-drop');
  const name=document.getElementById('batch-filename');
  if(!input||!zone||!name)return;
  const status=document.getElementById('batch-status');
  function sync(){
    const files=Array.from(input.files||[]);
    name.textContent=files.length===0?'Файлы не выбраны':files.length===1?files[0].name:'Выбрано файлов: '+files.length;
    name.title=files.map(f=>f.name).join('\n');
  }
  input.addEventListener('change',()=>{
    sync();
    if(!input.disabled&&status)status.textContent=input.files.length?'Выбрано файлов: '+input.files.length+'. Нажмите «Рассчитать пакет».':'Выберите файлы.';
  });
  document.getElementById('batch-clear').addEventListener('click',sync);
  for(const type of ['dragenter','dragover','dragleave','drop']){
    zone.addEventListener(type,e=>{
      e.preventDefault();
      if(type==='dragleave'&&e.relatedTarget&&zone.contains(e.relatedTarget))return;
      const isFile=Array.from(e.dataTransfer?.types||[]).includes('Files');
      const active=!input.disabled&&isFile&&(type==='dragenter'||type==='dragover');
      zone.classList.toggle('over',active);
      if(type==='dragover'&&e.dataTransfer)e.dataTransfer.dropEffect=active?'copy':'none';
      if(type!=='drop'||input.disabled||!e.dataTransfer?.files.length)return;
      try{
        input.files=e.dataTransfer.files;
        input.dispatchEvent(new window.Event('change',{bubbles:true}));
      }catch{
        if(status)status.textContent='Не удалось перенести файлы. Выберите их нажатием на поле загрузки.';
      }
    });
  }
  sync();
})();


// Interactive order discount workspace, isolated from the classic forms.
;(()=>{
const host=document.getElementById('km'),root=host.attachShadow({mode:'open'});root.innerHTML=document.getElementById('kmtemplate').innerHTML;
const $=id=>root.getElementById(id),fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2}),money=n=>fmt(n)+' ₽',round=n=>Math.round(n*100)/100,esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),C={calculateRow,protectedBrand},XLSX=window.XLSX;
const demo=[['10003142','Перфоратор SDS-plus',4,12500,8250],['10004651','Набор ключей Gigant',8,3950,2450],['10005108','Кабель ВВГнг 3×2,5',100,125,110],['10006329','Дрель аккумуляторная',5,13900,9680],['10007953','Диск отрезной Inforce',100,85,47],['10008024','Ящик для инструмента',6,2150,1540],['10009410','Удлинитель 30 м',3,5100,3550]].map(([code,name,qty,price,cost])=>({code,name,qty,price,cost}));
let data=[],file='',warnings=[],locks={},mode='rub',value=0,last=[],rows=[],total=0,base=0,limit=0,buffer,valid=false,seq=0;
const sum=f=>rows.reduce((s,r)=>s+f(r),0),fixed=r=>Object.hasOwn(locks,r.i),discount=r=>(r.p-r.next)*r.q;
function error(msg=''){$('error').hidden=!msg;$('error').textContent=msg}
function snapshot(){return JSON.stringify([locks,mode,value,...['floor','brand','delivery'].map(k=>$(k).value)])}
let current;
function remember(){if(current&&current!==snapshot()){last.push(current);if(last.length>30)last.shift()}current=snapshot();$('undo').disabled=!last.length}
function draw(){
if(!data.length)return;
valid=false;$('save').disabled=$('copy').disabled=true;
try{
for(const k of ['floor','brand','delivery'])if(!$(k).value||!$(k).checkValidity())throw Error('Проверьте пороги маржи и стоимость доставки. Минимум для товаров 15% (А+ 5%), для защищённых товаров 25%.');
const floor=+$('floor').value,brand=Math.max(floor,+$('brand').value),delivery=+$('delivery').value;
rows=data.map((a,i)=>{
let b=C.calculateRow({...a,customerAPlus:$('aplus').checked,shortened:/сокращ[её]нн/i.test(file)},C.protectedBrand(a)&&!$('aplus').checked?brand:floor);
let p=+b.price,q=+b.qty,min=b.belowTarget?p:b.final;
return {...b,i,p,q,min,next:locks[i]??p,cap:(p-min)*q,off:+b.priceOffset}
});
total=sum(r=>r.p*r.q);
let net=total-sum(r=>r.off*r.q),cost=sum(r=>+r.cost*r.q)+delivery;
if(!(net>0)||total>1e12)throw Error('Проверьте базу расчёта или сумму заказа.');
let bad=rows.some(r=>fixed(r)&&r.next<r.min||r.next>r.p),free=rows.filter(r=>!fixed(r)&&r.cap>0);
base=sum(discount);
let pool=free.reduce((s,r)=>s+r.cap,0),orderCap=Math.max(0,net-cost/(1-floor/100));
limit=Math.min(base+pool,orderCap);
let want=mode==='max'?limit:mode==='budget'?Math.max(0,total-value):mode==='pct'?total*value/100:value;
let target=Math.max(0,Math.min(want,limit)-base);
for(let r of free)r.next=Math.max(r.min,Math.min(r.p,Math.ceil(r.p-target*r.cap/pool/r.q-1e-8)));
let left=target-(sum(discount)-base);
for(let r of free){let d=Math.max(0,Math.min(r.next-r.min,Math.floor((left+1e-8)/r.q)));if(!Number.isInteger(r.next))d=Math.max(0,r.next-Math.max(r.min,Math.ceil(r.next-left/r.q-1e-8)));if(d>0){r.next-=d;left-=d*r.q}}
let taken=sum(discount),after=total-taken,income=net-taken-cost,margin=100*income/(net-taken),below=rows.filter(r=>r.belowTarget).length;
for(let r of rows)r.margin=100*(1-r.cost/(r.next-r.off));
let blocked=bad||margin<floor-1e-8||warnings.length>0||rows.some(r=>r.basisMode==='assumed-short');
if(mode==='max'&&!blocked)limit=taken;
let delta=mode==='budget'?after-value:mode==='max'?0:want-taken;
let status=bad?'Фиксированная цена ниже нового порога. Снимите фиксацию или сбросьте скидки.':margin<floor-1e-8?'Маржа заказа ниже порога. Проверьте доставку и фиксированные цены.':warnings.length?'Нужна проверка файла в классическом режиме. '+warnings[0].reason:blocked?'Не подтверждена база цены. Проверьте файл в классическом режиме.':delta>.004?'До цели не хватает '+money(delta)+(want>limit+.004?' из-за лимита скидки.':' из-за округления и количества.') :want<base-.004?'Фиксированные цены уже дают скидку '+money(base)+'.':'Скидка в пределах расчётного лимита.';
if(below)status+=' Без снижения цены из-за порога или запаса в 1 ₽ — '+below+' поз.';
$('status').textContent=status;$('status').className='note '+(blocked?'err':below||delta>.004||want<base-.004?'warn':'');
$('stats').innerHTML=[['К оплате',money(after),'Было '+money(total)],['Скидка',money(taken),fmt(taken/total*100)+'% от заказа'],['Маржа заказа',fmt(margin)+'%',money(income)+' дохода'],['Можно снизить ещё',money(Math.max(0,limit-taken)),'Расчётный минимум '+money(total-limit)]].map(([a,b,c])=>'<div><label>'+a+'</label><b>'+b+'</b><small>'+c+'</small></div>').join('');
$('ds').textContent='Доставка '+money(delivery)+($('aplus').checked?'  ·  А+ от '+fmt(floor):'  ·  Защищённые товары от '+fmt(brand))+'%  ·  Настройки и формула';
$('low').textContent='Зафиксировано '+money(base);$('high').textContent='Лимит '+money(limit);
Object.assign($('slider'),{min:base,max:Math.max(base,limit),value:taken,disabled:limit<=base});
for(let [k,n] of Object.entries({rub:taken,pct:taken/total*100,budget:after}))if(root.activeElement!==$(k))$(k).value=round(mode===k?value:n);
$('count').textContent='Товары · '+rows.length;table();
valid=!blocked&&taken>0;$('save').disabled=$('copy').disabled=!valid;
$('hint').textContent=blocked?'Экспорт заблокирован до проверки':'Изменено '+rows.filter(r=>discount(r)>0).length+' из '+rows.length+' · Введите цену, чтобы закрепить её';
remember()
}catch(e){$('stats').innerHTML='';$('rows').innerHTML='';$('status').textContent=e.message;$('status').className='note err';$('hint').textContent='Проверьте данные';rows=[]}
}
function table(){
const q=$('find').value.trim().toLowerCase(),f=$('filter').selectedIndex;
$('rows').innerHTML=rows.filter(r=>(r.code+' '+(r.name||'')).toLowerCase().includes(q)&&[true,discount(r)>0,!r.cap,fixed(r)][f]).map(r=>`<tr><td>${esc(r.name||r.brand||r.code)}<small>${esc(r.code)} · ${r.effectiveTarget}% мин.</small></td><td>${fmt(r.q)}</td><td>${fmt(r.p)}</td><td>${r.belowTarget?'—':fmt(r.min)}</td><td><input aria-label="Цена строки ${r.i+1}" type="number" data-price="${r.i}" value="${r.next}" min="${r.min}" max="${r.p}" ${!r.cap?'disabled':''}></td><td class="${r.margin<r.effectiveTarget?'warn':'green'}">${fmt(r.margin)}%</td><td>${fmt(discount(r))}</td><td><button class="${fixed(r)?'primary':''}" data-lock="${r.i}">${fixed(r)?'Снять':'Закрепить'}</button></td></tr>`).join('')||'<tr><td>Нет совпадений</td></tr>'
}
function setMode(k,n){mode=k;value=n;draw()}
$('rows').onchange=e=>{let i=e.target.dataset.price,r=rows[i],n=+e.target.value;if(!r)return;if(!e.target.value||n<r.min||n>r.p||(n!==r.p&&!Number.isInteger(n))){e.target.value=r.next;$('hint').textContent='Введите целую цену от '+r.min+' до '+Math.floor(r.p)+' ₽';return}let d=sum(discount)+(r.next-n)*r.q;locks[i]=n;setMode('rub',d)};
$('rows').onclick=e=>{let i=e.target.dataset.lock;if((i===null||i===undefined)||!rows[i])return;let r=rows[i];if(fixed(r))delete locks[i];else locks[i]=r.next;setMode('rub',sum(discount))};
$('find').oninput=$('filter').onchange=table;
for(let k of ['rub','pct','budget','slider'])$(k).oninput=()=>{let el=$(k);if(el.value===''||!el.checkValidity()&&k!=='slider'){valid=false;$('save').disabled=$('copy').disabled=true;$('status').textContent='Проверьте введённое значение.';return}setMode(k==='slider'?'rub':k,+el.value)};
for(let k of ['floor','brand','delivery'])$(k).oninput=draw;
$('pickup').onclick=()=>{$('delivery').value=0;draw()};
$('max').onclick=()=>setMode('max',0);
$('reset').onclick=()=>{locks={};setMode('rub',0)};
$('undo').onclick=()=>{if(!last.length)return;current=last.pop();[locks,mode,value,$('floor').value,$('brand').value,$('delivery').value]=JSON.parse(current);draw()};
$('aplus').onchange=()=>{
 const yes=$('aplus').checked;
 $('floor').min=yes?5:15;$('floor').value=yes?5:15;$('brand').disabled=yes;
 last=[];current=null;locks={};setMode('rub',0)
};
function start(records,name,w=[],amount=0){data=records;file=name;warnings=w;locks={};last=[];current=null;$('filter').selectedIndex=0;$('find').value='';$('delivery').value=0;$('floor').value=15;$('brand').value=25;$('brand').disabled=false;$('aplus').checked=false;$('floor').min=15;$('filename').textContent=file;error();setMode('rub',amount)}
$('sample').onclick=()=>{seq++;$('sheet').hidden=true;start(demo,'Демонстрационный заказ',[],12500)};
function parse(name){
try{let x=normalizeOrderMoney(readWorkbook(XLSX,buffer,name));
if(!x.records){$('sheet').hidden=false;$('sheet').replaceChildren(new Option('Выберите лист',''),...x.sheets.map(s=>new Option(s,s)));return}
if(x.errors.length||!x.records.length)throw Error(x.errors[0]?.reason||'Нет товаров');
$('sheet').hidden=true;start(x.records,file,x.warnings.filter(w=>w.reason!=='Итоговая строка исключена'))
}catch(e){error(e.message)}}
async function load(f){if(!f)return;let id=++seq;$('sheet').hidden=true;error();data=[];rows=[];$('hint').textContent='';$('undo').disabled=true;locks={};last=[];current=null;$('stats').innerHTML=$('rows').innerHTML='';$('filename').textContent=file=f.name;$('status').textContent='Выберите корректный файл или лист';$('count').textContent='Товары';valid=false;$('save').disabled=$('copy').disabled=true;
try{if(f.size>5242880)throw Error('Файл должен быть меньше 5 МБ');let b=await f.arrayBuffer();if(seq!==id)return;buffer=b;parse()}catch(e){error(e.message)}}
$('sheet').onchange=()=>{if($('sheet').value)parse($('sheet').value)};
$('open').onclick=()=>$('upload').click();$('upload').onchange=e=>{load(e.target.files[0]);e.target.value=''};
host.ondragover=e=>e.preventDefault();host.ondrop=e=>{e.preventDefault();e.stopPropagation();load(e.dataTransfer.files[0])};
const result=()=>rows.filter(r=>discount(r)>0).map(r=>[String(r.code).replace(/^[=+@-]/,"'$&").replace(/[\r\n\t]/g,' '),r.next]);
$('copy').onclick=async()=>{if(!valid)return;let s=result().map(x=>x.join('\t')).join('\n');try{await navigator.clipboard.writeText(s);$('hint').textContent='Скопировано строк · '+result().length}catch{window.prompt('Скопируйте строки',s)}};
$('save').onclick=()=>{if(!valid)return;let b=XLSX.utils.book_new(),sh=XLSX.utils.aoa_to_sheet([['Код товара','Цена итог','Маржа итог (%)'],...rows.filter(r=>discount(r)>0).map(r=>[r.code,r.next,r.margin/100])]);sh['!cols']=[{wch:22},{wch:18},{wch:20}];for(let k in sh)if(/^C\d+$/.test(k)&&k!=='C1')sh[k].z='0.00%';XLSX.utils.book_append_sheet(b,sh,'Скидки');XLSX.writeFile(b,'KalMargin_'+(data===demo?'DEMO':'result')+'.xlsx')};
$('sample').click()
})();
