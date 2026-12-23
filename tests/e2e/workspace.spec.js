import {readFileSync as readVersionFile} from 'node:fs';
const releaseVersion=JSON.parse(readVersionFile(new URL('../../version.json',import.meta.url),'utf8')).version;
import { rubWorkbook, fixtureRub } from './kopeck-fixtures.js';
import {pathToFileURL} from 'node:url';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {XLSX} from '../../scripts/xlsx.js';
test('scenario preview leaves original export intact and apply is manual',async({page})=>{
 await page.goto('/');await page.locator('#auto-download').uncheck();
 await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));await page.locator('#calc').click();
 await expect(page.locator('#results')).toBeVisible();
 const read=async()=>{const p=page.waitForEvent('download');await page.locator('#download').click();return readFile(await(await p).path());};
 const before=await read();
 await page.locator('#scenario-details summary').click();await page.locator('#scenario-run').click();
 await expect(page.locator('#scenario-body tr')).toHaveCount(3);expect((await read()).equals(before)).toBe(true);
 await page.locator('#scenario-targets').fill('15 16 17 20');await page.locator('#scenario-run').click();
 await page.locator('#scenario-body tr').nth(1).getByRole('button',{name:'Применить'}).click();
 await expect(page.locator('#target')).toHaveValue('16');
 const wb=XLSX.read(await read(),{type:'buffer'});expect(wb.Sheets['Сводка'].B2.v).toBe('16');
});
test('batch processes files separately, keeps good file when bad one fails',async({page})=>{
 await page.goto('/');
 await page.locator('#nav-mass').click();
 await page.locator('#batch-files').setInputFiles(await Promise.all(['fixtures/synthetic-order.xlsx','fixtures/synthetic-invalid.xlsx'].map(fixtureRub)));
 await page.locator('#batch-run').click();
 await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 2');
 await expect(page.locator('#batch-list .history-item')).toHaveCount(2);
 const pending=page.waitForEvent('download');await page.locator('#batch-list').getByRole('button',{name:'Excel',exact:true}).click();
 const wb=XLSX.read(await readFile(await(await pending).path()),{type:'buffer'});
 expect(wb.Sheets['Сводка']['!ref']).toBe('A1:B8');
 await page.locator('#batch-clear').click();await expect(page.locator('#batch-list .history-item')).toHaveCount(0);
});

test('classic design and fifteen percent lower bound in calculator and scenarios',async({page})=>{
 await page.goto('/');await expect(page.locator('header h1')).toContainText('Калькулятор маржинальности');
 await expect(page.locator('#target')).toHaveAttribute('min','15');
 await page.locator('#auto-download').uncheck();await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));
 await page.locator('#target').fill('14.99');await page.locator('#calc').click();await expect(page.locator('#view-single #error')).toContainText('15%');await expect(page.locator('#download')).toBeDisabled();
 await page.locator('#target').fill('15');await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();
 await page.locator('#scenario-details summary').click();await page.locator('#scenario-presets').click();await expect(page.locator('#scenario-body tr')).toHaveCount(3);
 await page.locator('#scenario-targets').fill('14.99 15');await page.locator('#scenario-run').click();await expect(page.locator('#scenario-status')).toContainText('15%');
});

test('bottom Excel and clipboard mirror top exports and disable together',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');await page.locator('#auto-download').uncheck();
 expect(await page.evaluate(()=>window.getComputedStyle(document.body,'::before').animationName)).toBe('none');
 await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();
 const read=async(id)=>{const p=page.waitForEvent('download');await page.locator(id).click();return readFile(await(await p).path());};
 expect((await read('#download-bottom')).equals(await read('#download'))).toBe(true);
 await page.locator('#view-single #copy').click();const top=await page.evaluate(()=>navigator.clipboard.readText());await page.locator('#copy-bottom').click();
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(top);await expect(page.locator('#bottom-export-status')).toContainText('скопирован');
 await page.locator('#target').fill('14.99');await expect(page.locator('#download-bottom')).toBeDisabled();await expect(page.locator('#copy-bottom')).toBeDisabled();
});

test('navigation shows one view, preserves active calculation and supports narrow screens',async({page})=>{
 await page.goto('/');await expect(page.locator('#nav-single')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#calculator')).toBeVisible();await expect(page.locator('#batch')).toBeHidden();await expect(page.locator('#view-history')).toBeHidden();
 await page.locator('#auto-download').uncheck();await page.locator('#target').fill('16');await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();
 const total=await page.locator('#sum').textContent();
 await page.locator('#nav-mass').click();await expect(page.locator('#batch')).toBeVisible();await expect(page.locator('#results')).toBeHidden();await expect(page.locator('#nav-mass')).toHaveAttribute('aria-pressed','true');
 await page.locator('#nav-history').click();await expect(page.locator('#history-details')).toHaveJSProperty('open',true);await expect(page.locator('#batch')).toBeHidden();
 await page.locator('#nav-single').click();await expect(page.locator('#target')).toHaveValue('16');await expect(page.locator('#results')).toBeVisible();await expect(page.locator('#sum')).toHaveText(total);await expect(page.locator('#download')).toBeEnabled();
 await page.setViewportSize({width:375,height:812});await expect(page.locator('#nav-history')).toBeVisible();await page.locator('#nav-history').click();await expect(page.locator('#history-enabled')).toBeVisible();
});

test('named orders use their order number for all exports; anonymous exports increment',async({page})=>{
 await page.goto('/');await page.locator('#auto-download').uncheck();
 const buffer=(await fixtureRub('fixtures/synthetic-order.xlsx')).buffer;
 const upload=async(name)=>{await page.locator('#file').setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();};
 const name=async(id)=>{const pending=page.waitForEvent('download');await page.locator(id).click();return (await pending).suggestedFilename();};
 await upload('Товарная_часть_заказа_2612-131601-22316 (1).xlsx');
 expect(await name('#download')).toBe('KalMargin_2612-131601-22316.xlsx');expect(await name('#download-bottom')).toBe('KalMargin_2612-131601-22316.xlsx');expect(await name('#csv')).toBe('KalMargin_2612-131601-22316.csv');
 await upload('unknown.xlsx');expect(await name('#download')).toBe('KalMargin_Заявка_0001.xlsx');expect(await name('#download-bottom')).toBe('KalMargin_Заявка_0002.xlsx');
 await page.locator('#nav-mass').click();await page.locator('#batch-files').setInputFiles({name:'Товарная_часть_заказа_2612-103091-61507.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});await page.locator('#batch-run').click();await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 1');
 const pending=page.waitForEvent('download');await page.locator('#batch-list').getByRole('button',{name:'Excel',exact:true}).click();expect((await pending).suggestedFilename()).toBe('KalMargin_2612-103091-61507.xlsx');
});

test('batch shows independent full results and identical export to single',async({page})=>{
 await page.goto('/');await page.locator('#auto-download').uncheck();const buffer=(await fixtureRub('fixtures/synthetic-order.xlsx')).buffer;const payload=name=>({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
 await page.locator('#file').setInputFiles(payload('order1.xlsx'));await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();const pending=page.waitForEvent('download');await page.locator('#download').click();const single=await readFile(await(await pending).path());
 await page.locator('#nav-mass').click();await page.locator('#batch-files').setInputFiles([payload('order1.xlsx'),payload('order2.xlsx')]);await page.locator('#batch-run').click();await expect(page.locator('#batch-status')).toContainText('Готово: 2 из 2');await expect(page.locator('#batch-list .batch-result')).toHaveCount(2);await expect(page.locator('#batch-list .batch-result .metrics')).toHaveCount(2);const result=page.waitForEvent('download');await page.locator('#batch-list').getByRole('button',{name:'Excel',exact:true}).first().click();expect((await readFile(await(await result).path())).equals(single)).toBe(true);
});

test('standalone HTML processes Excel without external assets',async({page})=>{
 const failures=[];page.on('pageerror',e=>failures.push(e.message));await page.goto('/KalMargin.html');expect(failures).toEqual([]);await expect(page.locator('#view-single #status')).toContainText('модуль Excel готов');await page.locator('#nav-mass').click();await expect(page.locator('#batch')).toBeVisible();await page.locator('#nav-history').click();await expect(page.locator('#history-enabled')).toBeVisible();await page.locator('#nav-single').click();await page.locator('#auto-download').uncheck();await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();await expect(page.locator('#download')).toBeEnabled();expect(failures).toEqual([]);
});

test('online calculator offers standalone HTML download in separate sidebar block',async({page})=>{
 await page.goto('/');const link=page.locator('#download-local-html');await expect(link).toBeVisible();const pending=page.waitForEvent('download');await link.click();const download=await pending;expect(download.suggestedFilename()).toBe('KalMargin.html');const html=await readFile(await download.path(),'utf8');expect(html).toContain('Локальная версия');expect(html).toContain('v'+releaseVersion);expect(html).not.toContain('<script src="vendor/');expect(html).toContain('data:application/javascript;base64,');
});

test('batch auto exports and assumptions need separate approval even with auto approval',async({page})=>{
 await page.goto('/');await page.locator('#nav-mass').click();await page.locator('#batch-auto-download').check();await page.locator('#batch-auto-approve').check();
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Цена без скидки','Скидка руб','Название товара'],['k',1,150,90,200,0,'KENDO']]),'Order');const buffer=Buffer.from(XLSX.write(rubWorkbook(wb),{type:'buffer',bookType:'xls'}));
 await page.locator('#batch-files').setInputFiles({name:'Сокращенная_товарная_часть_заказа_2612-150681-59250.xls',mimeType:'application/octet-stream',buffer});await page.locator('#batch-run').click();await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 1');await expect(page.locator('#batch-download')).toBeDisabled();
 const pending=page.waitForEvent('download');await page.locator('#batch-short-approve').check();expect((await pending).suggestedFilename()).toBe('KalMargin_2612-150681-59250.xlsx');await expect(page.locator('#batch-download')).toBeEnabled();
});

test('downloaded local file works with network offline and navigation',async({page,context})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await context.setOffline(true);await page.goto(pathToFileURL(process.cwd()+'/dist/KalMargin.html').href);expect(errors).toEqual([]);await expect(page.locator('#view-single #status')).toContainText('модуль Excel готов');await page.locator('#nav-mass').click();await expect(page.locator('#batch')).toBeVisible();await page.locator('#batch-files').setInputFiles(await Promise.all(['fixtures/synthetic-order.xlsx','fixtures/synthetic-order.xls'].map(fixtureRub)));await page.locator('#batch-run').click();await expect(page.locator('#batch-status')).toContainText('Готово: 2 из 2');await expect(page.locator('#batch-download')).toBeEnabled();await page.locator('#nav-history').click();await expect(page.locator('#history-enabled')).toBeVisible();await page.locator('#nav-single').click();await page.locator('#auto-download').uncheck();await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();await expect(page.locator('#download')).toBeEnabled();expect(errors).toEqual([]);
});

test('quick export hint shows once, can be dismissed, leaves preferences unchanged',async({page})=>{
 await page.goto('/');await expect(page.locator('#quick-tip')).toBeVisible();const before=await page.locator('#auto-approve').isChecked();await page.locator('#tip-close').click();await expect(page.locator('#quick-tip')).toBeHidden();expect(await page.locator('#auto-approve').isChecked()).toBe(before);await page.reload();await expect(page.locator('#quick-tip')).toBeHidden();
});

test('compact desktop fits primary controls at normal scale without horizontal overflow',async({page})=>{
 await page.setViewportSize({width:1662,height:900});await page.goto('/');
 await page.locator('#tip-close').click();
 const bounds=await page.locator('.shell').boundingBox();expect(bounds.width).toBeGreaterThanOrEqual(1550);
 for(const id of ['#calc','#download','#view-single #copy','#auto-download','#auto-approve']){
   const box=await page.locator(id).boundingBox();expect(box.y+box.height).toBeLessThanOrEqual(900);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.locator('#nav-mass').click();await expect(page.locator('#batch-download')).toBeVisible();
 await page.setViewportSize({width:375,height:812});await expect(page.locator('#nav-single')).toBeVisible();
});

test('A+ and dedicated fixed discount workspace with Excel parity',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await page.goto('/');
 expect(await page.locator('.section-nav button').evaluateAll(nodes=>nodes.map(n=>n.id))).toEqual(['nav-single','nav-mass','nav-discount','nav-sku','nav-history','nav-manage']);
 await page.locator('#nav-discount').click();await expect(page.locator('#discount-field')).toBeVisible();await expect(page.locator('#nav-discount')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#customer-aplus')).not.toBeChecked();await page.locator('#customer-aplus').check();await expect(page.locator('#target')).toHaveAttribute('min','5');
 await page.locator('#auto-download').uncheck();await page.locator('#target').fill('5');await page.locator('#discount-amount').fill('50');
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара'],['123',2,200,100],['456',1,200,100]]),'Order');
 await page.locator('#file').setInputFiles({name:'order.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}))});
 await page.locator('#calc').click();await expect(page.locator('#discount-report')).toContainText('применено: 50');
 const pending=page.waitForEvent('download');await page.locator('#download').click();const result=XLSX.read(await readFile(await(await pending).path()),{type:'buffer'});
 await page.locator('#view-single #copy').click();const copied=await page.evaluate(()=>navigator.clipboard.readText());
 const rows=XLSX.utils.sheet_to_json(result.Sheets['Результат'],{header:1,raw:false});expect(copied.split('\n').map(r=>r.split('\t'))).toEqual(Array.from(rows,(r,i)=>Array.from(r,(v,j)=>i>0&&j===2?String(v).replace('.',','):String(v))));
 await page.locator('#customer-aplus').uncheck();await expect(page.locator('#target')).toHaveValue('15');await expect(page.locator('#download')).toBeDisabled();
 await page.locator('#nav-single').click();await expect(page.locator('#discount-field')).toBeHidden();await expect(page.locator('#download')).toBeDisabled();
});

for (const url of ['/', '/KalMargin.html']) test('manage Full theme, Excel input and drop, A+ floors '+url, async ({page})=>{
 await page.goto(url);
 await page.locator('#nav-manage').click();
 const m=page.locator('#km');
 await expect(m.locator('.manage-upload')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(m.locator('#manage-drop')).toHaveCSS('background-image',/linear-gradient/);
 await expect(m.locator('#open')).toHaveCSS('background-color','rgb(201, 12, 35)');
 await m.locator('#sample').click();
 await expect(m.locator('#filename')).toHaveText('Демонстрационный заказ');
 await m.locator('#aplus').check();
 await expect(m.locator('#floor')).toHaveValue('5');
 await expect(m.locator('#brand')).toBeDisabled();
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Название товара'],['test-1',1,200,100,'Other']]),'Order');
 const buffer=Buffer.from(XLSX.write(rubWorkbook(wb),{type:'buffer',bookType:'xlsx'}));
 await m.locator('#upload').setInputFiles({name:'manage-input.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
 await expect(m.locator('#rows')).toContainText('test-1');
 await expect(m.locator('#floor')).toHaveValue('15');
 const dt=await page.evaluateHandle(bytes=>{const d=new globalThis.DataTransfer();d.items.add(new globalThis.File([new Uint8Array(bytes)],'manage-drop.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));return d;},Array.from(buffer));
 await m.locator('#manage-drop').dispatchEvent('drop',{dataTransfer:dt,bubbles:true,composed:true});
 await expect(m.locator('#filename')).toHaveText('manage-drop.xlsx');
 await expect(m.locator('#rows')).toContainText('test-1');
 await dt.dispose();
});
