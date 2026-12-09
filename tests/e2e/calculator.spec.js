import { kopeckWorkbook, fixtureKopecks } from './kopeck-fixtures.js';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { XLSX } from '../../scripts/xlsx.js';
async function upload(page, name = 'synthetic-order.xlsx') {
  await page.locator('#file').setInputFiles(await fixtureKopecks('fixtures/' + name));
  await page.locator('#calc').click();
}
async function download(page, selector) {
  const pending = page.waitForEvent('download');
  await page.locator(selector).click();
  return readFile(await (await pending).path());
}
for (const ext of ['xlsx', 'xls']) test(`offline ${ext} import, typed XLSX, CSV and clipboard integer prices`, async ({ page, context }) => {
  const exceptions = [];
  page.on('pageerror', e => exceptions.push(e.message));
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
  await expect(page.locator('#target')).toHaveValue('15');
  const auto = page.waitForEvent('download');
  await upload(page, 'synthetic-order.' + ext);
  const autoBytes = await readFile(await (await auto).path());
  expect(XLSX.read(autoBytes, { type: 'buffer' }).Sheets['Результат'].B2.v).toBe(583);
  await expect(page.locator('#tbody tr')).toHaveCount(4);
  await expect(page.locator('#tbody tr').first().locator('td').nth(3)).toHaveText('583');
  await expect(page.locator('#warnings')).toContainText('Исключено по порогу: 2');
  await expect(page.locator('#accept-risk')).toBeHidden();
  await page.locator('#auto-download').uncheck();
  const bytes = await download(page, '#download');
  const wb = XLSX.read(bytes, { type: 'buffer' });
  const expected = [583, 1];
  for (let i = 0; i < expected.length; i++) {
    const cell = wb.Sheets['Результат']['B' + (i + 2)];
    expect(cell.t).toBe('n'); expect(cell.v).toBe(expected[i]); expect(Number.isSafeInteger(cell.v)).toBe(true);
  }
  expect(wb.Sheets['Результат'].A2.f).toBeUndefined();
  const csv = (await download(page, '#csv')).toString('utf8');
  for (const [i, line] of csv.split('\r\n').slice(1).entries()) expect(line.split(';')[1]).toBe('"' + expected[i] + '"');
  await page.locator('#copy').click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  for (const [i, line] of clipboard.split('\n').slice(1).entries()) expect(line.split('\t')[1]).toBe(String(expected[i]));
  expect(clipboard).not.toContain('SUM'); expect(clipboard).not.toContain('loss');
  await page.locator('#search').fill('00123');
  await expect(page.locator('#tbody tr')).toHaveCount(1);
  await page.locator('#search').fill(''); await page.locator('#only-risk').check();
  await expect(page.locator('#tbody tr')).toHaveCount(2);
  await page.locator('#diagnostics-details summary').click();
  const report = JSON.parse((await download(page, '#report')).toString());
  expect(report.rows).toBeUndefined(); expect(report.file).toBeUndefined(); expect(report.processed).toBe(4);
  await page.locator('#commercial').check();
  const commercial = JSON.parse((await download(page, '#report')).toString());
  expect(commercial.rows[0].cost).toBe('495.123456');
  expect(exceptions).toEqual([]);
});
test('manual target retained on file selection; reset restores 15; template reimports', async ({ page }) => {
  await page.goto('/');
  await page.locator('#target').fill('20');
  await upload(page);
  await expect(page.locator('#target')).toHaveValue('20');
  await expect(page.locator('#tbody tr').first().locator('td').nth(3)).toHaveText('619');
  await page.locator('#reset').click();
  await expect(page.locator('#target')).toHaveValue('15');
  await expect(page.locator('#calc')).toBeDisabled();
  await expect(page.locator('#results')).toBeHidden();
  const template = await download(page, '#template');
  await page.locator('#file').setInputFiles({ name: 'template.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: template });
  await page.locator('#calc').click();
  await expect(page.locator('#tbody tr')).toHaveCount(1);
  await expect(page.locator('#tbody tr td').nth(3)).toHaveText('583');
});
test('invalid import and changed target invalidate previous exports; diagnostics without commercial data', async ({ page }) => {
  await page.goto('/'); await upload(page);
  await expect(page.locator('#results')).toBeVisible();
  await page.locator('#target').fill('99.999');
  await expect(page.locator('#results')).toBeHidden();
  await page.locator('#calc').click();
  await expect(page.locator('#error')).toContainText('Маржинальность');
  await page.locator('#target').fill('15');
  await upload(page, 'synthetic-invalid.xlsx');
  await expect(page.locator('#error')).toContainText('Ошибок: 2');
  await expect(page.locator('#results')).toBeHidden();
  await page.locator('#diagnostics-details summary').click();
  const report = JSON.parse((await download(page, '#report')).toString());
  expect(report.rejected).toBe(2); expect(report.errors[0].code).toBe('PRICE_BELOW_RUBLE');
  expect(report).not.toHaveProperty('rows');
  await page.locator('#file').setInputFiles({ name: 'bad.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not excel') });
  await page.locator('#calc').click(); await expect(page.locator('#error')).toContainText('Не найдены колонки');
});
test('multiple sheets are explicit and formula cached values refused', async ({ page }) => {
  await page.goto('/'); await upload(page, 'synthetic-multiple.xlsx');
  await expect(page.locator('#sheet-field')).toBeVisible();
  await expect(page.locator('#results')).toBeHidden();
  await page.locator('#sheet').selectOption('Другой');
  await page.locator('#calc').click(); await expect(page.locator('#tbody')).toContainText('other');
  await upload(page, 'synthetic-formula.xlsx');
  await expect(page.locator('#error')).toContainText('FORMULA');
  await expect(page.locator('#results')).toBeHidden();
});
test('local module failure is recoverable', async ({ page }) => {
  let blocked = true;
  await page.route('**/vendor/xlsx-0.18.5.min.js', r => blocked ? r.abort() : r.continue());
  await page.goto('/'); await expect(page.locator('#retry')).toBeVisible();
  blocked = false; await page.locator('#retry').click();
  await expect(page.locator('#status')).toContainText('готов');
  await upload(page); await expect(page.locator('#results')).toBeVisible();
});
test('malicious-looking SKU and sheet name are rendered only as text', async ({ page }) => {
  const code = '<svg onload=alert(1)>';
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'], [code, 1, 100, 50]]), '<img src=x onerror=alert(1)>');
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'safe.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  await page.locator('#calc').click();
  await expect(page.locator('#tbody')).toContainText(code);
  await expect(page.locator('#results svg, #results img')).toHaveCount(0);
});
test('stalled worker times out and allows a retry', async ({ page }) => {
  await page.clock.install();
  await page.route('**/src/import-worker.js*', r => r.fulfill({ contentType: 'application/javascript', body: 'self.onmessage = () => {};' }));
  await page.goto('/');
  const workerRequest = page.waitForRequest(request => request.url().includes('/src/import-worker.js'));
  await upload(page);
  await workerRequest;
  await expect(page.locator('#calc-progress')).toHaveText('Обработка Excel…');
  await page.clock.fastForward(15001);
  await expect(page.locator('#error')).toContainText('Превышено время');
  await expect(page.locator('#calc')).toBeEnabled();
  await page.unroute('**/src/import-worker.js*');
  await page.locator('#calc').click();
  await expect(page.locator('#results')).toBeVisible();
});
test('10,000-row workbook has bounded table rendering and full integer export', async ({ page }) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'], ...Array.from({ length: 10000 }, (_, i) => ['sku-' + i, 1.5, 650.55, 495.123456])]), 'Large');
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'large.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  const started = Date.now();
  await page.locator('#calc').click();
  await expect(page.locator('#results')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#tbody tr')).toHaveCount(500);
  const bytes = await download(page, '#download');
  const out = XLSX.read(bytes, { type: 'buffer' }).Sheets['Результат'];
  expect(out['!ref']).toBe('A1:C10001');
  for (let r = 2; r <= 10001; r++) expect(out['B' + r].v).toBe(583);
  console.log('10,000-row import, render, export and read-back ms:', Date.now() - started);
});
test('brand-specific floors and exclusions appear in table, XLSX and totals', async ({ page }) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара', 'Название товара'],
    ['below-floor', 1, 1818, 1601.34, 'Other tool'],
    ['brand-floor', 1, 1467, 1045, 'Gigant tool'],
    ['inforce-floor', 1, 1253, 556.87, 'Inforce tool']
  ]), 'Order');
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'brand-rules.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  await page.locator('#calc').click();
  await expect(page.locator('#tbody tr')).toHaveCount(3);
  await expect(page.locator('#tbody tr').nth(1).locator('td').nth(3)).toHaveText('1307');
  await expect(page.locator('#tbody tr').nth(1).locator('td').nth(6)).toHaveText('20%');
  await expect(page.locator('#visible-count')).toContainText('В экспорт: 2; исключено по порогу: 1');
  await expect(page.locator('#sum')).toHaveText('2004 ₽');
  await expect(page.locator('#accept-risk')).toBeHidden();
  const output = XLSX.read(await download(page, '#download'), { type: 'buffer' });
  expect(output.Sheets['Результат']['!ref']).toBe('A1:C3');
  expect(output.Sheets['Результат'].A2.v).toBe('brand-floor');
  expect(output.Sheets['Результат'].B2.v).toBe(1307);
  expect(output.Sheets['Результат'].B3.v).toBe(697);
  await page.locator('#target').fill('99.99');
  await page.locator('#calc').click();
  await expect(page.locator('#download')).toBeDisabled();
  await expect(page.locator('#csv')).toBeDisabled();
  await expect(page.locator('#copy')).toBeDisabled();
  await expect(page.locator('#sum')).toHaveText('0 ₽');
});

test('duplicate SKU requires confirmation before automatic export; new target clears output', async ({ page }) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'],
    ['dup', 1, 100, 50], ['dup', 2, 100, 50]
  ]), 'Order');
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'dup.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  await page.locator('#calc').click();
  await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#accept-risk')).toBeVisible();
  await expect(page.locator('#download')).toBeDisabled();
  const pending = page.waitForEvent('download');
  await page.locator('#accept-risk').check();
  const output = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(output.Sheets['Результат'].B2.v).toBe(59);
  expect(output.Sheets['Результат'].B3.v).toBe(59);
  await page.locator('#target').fill('20');
  await expect(page.locator('#download')).toBeDisabled();
  await expect(page.locator('#copy')).toBeDisabled();
  await expect(page.locator('#results')).toBeHidden();
});

test('persistent export preferences survive reload/reset; disabling approval restores one-time confirmation', async ({ page }) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара'],
    ['dup', 1, 100, 50], ['dup', 2, 100, 50]
  ]), 'Order');
  const file = { name: 'dup.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) };
  await page.goto('/');
  await expect(page.locator('#auto-download')).toBeChecked();
  await expect(page.locator('#auto-approve')).not.toBeChecked();
  await page.locator('#auto-approve').check();
  await page.reload();
  await expect(page.locator('#auto-approve')).toBeChecked();
  await page.locator('#file').setInputFiles(file);
  const pending = page.waitForEvent('download');
  await page.locator('#calc').click();
  const result = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(result.Sheets['Результат'].B2.v).toBe(59);
  await expect(page.locator('#accept-risk')).toBeHidden();
  await page.locator('#reset').click();
  await expect(page.locator('#auto-approve')).toBeChecked();
  await page.locator('#auto-download').uncheck();
  await page.locator('#auto-approve').uncheck();
  await page.reload();
  await expect(page.locator('#auto-download')).not.toBeChecked();
  await expect(page.locator('#auto-approve')).not.toBeChecked();
  await page.locator('#file').setInputFiles(file);
  await page.locator('#calc').click();
  await expect(page.locator('#accept-risk')).toBeVisible();
  await expect(page.locator('#download')).toBeDisabled();
  await page.locator('#accept-risk').check();
  await expect(page.locator('#download')).toBeEnabled();
  await download(page, '#download');
  await page.locator('#auto-approve').check();
  await upload(page, 'synthetic-invalid.xlsx');
  await expect(page.locator('#error')).toContainText('Ошибок: 2');
  await expect(page.locator('#download')).toBeDisabled();
  await expect(page.locator('#copy')).toBeDisabled();
});

test('legacy saved reserve and price-only settings are ignored; fifty exact-threshold rows export', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('kalmargin.export-preferences.v1', JSON.stringify({ reserve: '0.5', priceOnly: true, autoApprove: true, autoDownload: true }));
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара', 'Название товара'],
    ...Array.from({ length: 50 }, (_, i) => ['sku-' + i, 1, 100, i % 2 ? 80 : 85, i % 2 ? 'GIGANT' : 'Other'])
  ]), 'Order');
  await page.goto('/');
  await expect(page.locator('#reserve')).toHaveCount(0);
  await expect(page.locator('#price-only')).toHaveCount(0);
  await expect(page.locator('#auto-approve')).toBeChecked();
  await page.locator('#file').setInputFiles({ name: 'boundary.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  const pending = page.waitForEvent('download');
  await page.locator('#calc').click();
  const output = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(Array.from(output.SheetNames)).toEqual(['Результат', 'Сводка']);
  expect(output.Sheets['Результат']['!ref']).toBe('A1:C51');
  for (let r = 2; r <= 51; r++) expect(output.Sheets['Результат']['B' + r].v).toBe(100);
  await expect(page.locator('#download')).toBeEnabled();
  await page.locator('#target').fill('25');
  await page.locator('#calc').click();
  await expect(page.locator('#export-note')).toContainText('В экспорт: 0 из 50');
  await expect(page.locator('#show-excluded')).toBeVisible();
  await page.locator('#show-excluded').click();
  await expect(page.locator('#only-risk')).toBeChecked();
  await expect(page.locator('#download')).toBeDisabled();
});
test('compatibility mode processes a small Excel file when Worker creation is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class { constructor() { throw new Error('Worker blocked by policy'); } };
  });
  await page.goto('/');
  const pending = page.waitForEvent('download');
  await upload(page);
  const output = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(output.Sheets['Результат'].B2.t).toBe('n');
  expect(Number.isSafeInteger(output.Sheets['Результат'].B2.v)).toBe(true);
  await expect(page.locator('#calc-progress')).toContainText('режим совместимости');
  await expect(page.locator('#calc')).toBeEnabled();
});
test('FileReader fallback supports file selection when arrayBuffer is unavailable', async ({ page }) => {
  await page.addInitScript(() => { window.File.prototype.arrayBuffer = undefined; });
  await page.goto('/');
  await page.locator('#auto-download').uncheck();
  await upload(page);
  await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#tbody tr').first().locator('td').nth(3)).toHaveText('583');
  await expect(page.locator('#calc')).toBeEnabled();
});

test('order price basis is used automatically and standard export remains intact', async ({ page }) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Код товара', 'Кол-во', 'Цена со скидкой', 'Закупочная цена товара', 'Название товара', 'Цена без скидки', 'Скидка руб', 'Скидка %', 'Маржа товара'],
    ['001', 2, '1006.00', '400.12', 'Inforce tool', '1000.00', '0.00', '0.00', '59.99']
  ]), 'Order');
  await page.goto('/');
  const pending = page.waitForEvent('download');
  await page.locator('#file').setInputFiles({ name: 'basis.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  await page.locator('#calc').click();
  const output = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(output.Sheets['Результат'].B2.v).toBe(507);
  await expect(page.locator('#tbody tr').first().locator('td').nth(2)).toHaveText('6');
  await expect(page.locator('#tbody tr').first().locator('td').nth(3)).toHaveText('507');
});

test('manual full-order retry keeps excluded prices and standard export stays unchanged', async ({ page }) => {
  await page.goto('/');
  await page.locator('#target').fill('16');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара'],['a',2,200,100],['b',1,100,90]]), 'Order');
  await page.locator('#file').setInputFiles({ name: 'partial.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(kopeckWorkbook(wb), { type: 'buffer', bookType: 'xlsx' })) });
  const pending = page.waitForEvent('download');
  await page.locator('#calc').click();
  const normal = XLSX.read(await readFile(await (await pending).path()), { type: 'buffer' });
  expect(normal.Sheets['Результат']['!ref']).toBe('A1:C2');
  const full = XLSX.read(await download(page, '#full-order'), { type: 'buffer' });
  expect(full.Sheets['Результат']['!ref']).toBe('A1:C3');
  expect(full.Sheets['Результат'].B3.v).toBe(100);
  expect(full.Sheets['Сводка']['!ref']).toBe('A1:B8');
  await page.locator('#target').fill('20');
  await expect(page.locator('#full-order')).toBeHidden();
});

test('KENDO and expanded protected brands export whole rubles or are excluded',async({page})=>{
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Название товара'],['33174768',30,111.18,93.42,'KENDO 45107'],['k2',1,200,93.42,'KENDO tool'],['g',1,200,93.42,'Grizzly tool'],['r',1,200,93.42,'RYOBI tool'],['a',1,200,93.42,'AEG tool'],['key',1,200,93.42,'KEYANG tool'],['at',1,200,93.42,'Атлет tool'],['ordinary',1,200,93.42,'Other']]),'Order');
 await page.goto('/');await page.locator('#auto-download').uncheck();await page.locator('#file').setInputFiles({name:'brands.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(XLSX.write(kopeckWorkbook(wb),{type:'buffer',bookType:'xlsx'}))});await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();
 await expect(page.locator('#tbody tr').first().locator('td').nth(6)).toHaveText('20%');await expect(page.locator('#full-order')).toBeDisabled();
 const out=XLSX.read(await download(page,'#download'),{type:'buffer'}).Sheets['Результат'];expect(out['!ref']).toBe('A1:C8');for(let r=2;r<=7;r++){expect(out['B'+r].v).toBe(117);expect(out['C'+r].v).toBeGreaterThanOrEqual(.2);}expect(out.B8.v).toBe(110);
});
