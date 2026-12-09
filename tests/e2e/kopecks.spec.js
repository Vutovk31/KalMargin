import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { XLSX } from '../../scripts/xlsx.js';
for(const offline of [false,true])test('explicit kopeck contract: '+(offline?'offline file':'online')+' single + batch, typed export',async({page,context})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 if(offline)await context.setOffline(true);
 await page.goto(offline?pathToFileURL(process.cwd()+'/dist/KalMargin.html').href:'/');
 await expect(page.locator('#money-unit,#batch-money-unit')).toHaveCount(2);
 await expect(page.locator('header h1')).toContainText('0.3.15');
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
 ['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Название товара'],
 ['ordinary',5,120000,78455,'Other'],['19604898',5,10000,5875,'GIGANT'],['loss',1,10000,9000,'Other']
 ]),'Order');
 const buffer=Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
 const file={name:'order.xlsx',mimeType:'application/octet-stream',buffer};
 const read=async(selector)=>{const pending=page.waitForEvent('download');await page.locator(selector).click();return XLSX.read(await readFile(await(await pending).path()),{type:'buffer'}).Sheets['Результат'];};
 await page.locator('#auto-download').uncheck();await page.locator('#money-unit').selectOption('kopeck');
 await page.locator('#file').setInputFiles(file);await page.locator('#calc').click();
 await expect(page.locator('#results')).toBeVisible();
 const single=await read('#download');
 expect(single.B2.v).toBe(924);expect(single.B2.t).toBe('n');expect(single.C2.v).toBeGreaterThanOrEqual(.15);expect(single.B3.v).toBe(75);expect(single.C3.v).toBeGreaterThanOrEqual(.2);expect(single['!ref']).toBe('A1:C3');
 await page.locator('#nav-mass').click();await page.locator('#batch-money-unit').selectOption('kopeck');await page.locator('#batch-files').setInputFiles(file);await page.locator('#batch-run').click();
 await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 1');
 const batch=await read('#batch-list button:text-is("Excel")');expect(batch.B2.v).toBe(single.B2.v);expect(batch.B3.v).toBe(single.B3.v);expect(batch['!ref']).toBe(single['!ref']);expect(errors).toEqual([]);
});
