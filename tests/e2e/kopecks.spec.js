import {readFileSync as readVersionFile} from 'node:fs';
const releaseVersion=JSON.parse(readVersionFile(new URL('../../version.json',import.meta.url),'utf8')).version;
import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { XLSX } from '../../scripts/xlsx.js';
for(const offline of [false,true])test('fixed RUB contract: '+(offline?'offline file':'online')+' single + batch, typed export',async({page,context})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 if(offline)await context.setOffline(true);
 await page.goto(offline?pathToFileURL(process.cwd()+'/dist/KalMargin.html').href:'/');
 await expect(page.locator('#money-unit,#batch-money-unit')).toHaveCount(0);
 await expect(page.locator('header h1')).toContainText(releaseVersion);
 const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
 ['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Название товара'],
 ['ordinary',5,1200,784.55,'Other'],['19604898',5,100,58.75,'GIGANT'],['loss',1,100,90,'Other']
 ]),'Order');
 const buffer=Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
 const file={name:'order.xlsx',mimeType:'application/octet-stream',buffer};
 const read=async(selector)=>{const pending=page.waitForEvent('download');await page.locator(selector).click();return XLSX.read(await readFile(await(await pending).path()),{type:'buffer'}).Sheets['Результат'];};
 await page.locator('#auto-download').uncheck();
 await page.locator('#file').setInputFiles(file);await page.locator('#calc').click();
 await expect(page.locator('#results')).toBeVisible();
 const single=await read('#download');
 expect(single.B2.v).toBe(924);expect(single.B2.t).toBe('n');expect(single.C2.v).toBeGreaterThanOrEqual(.15);expect(single.B3.v).toBe(80);expect(single.C3.v).toBeGreaterThanOrEqual(.25);expect(single['!ref']).toBe('A1:C3');
 await page.locator('#nav-mass').click();await page.locator('#batch-files').setInputFiles(file);await page.locator('#batch-run').click();
 await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 1');
 const batch=await read('#batch-list button:text-is("Excel")');expect(batch.B2.v).toBe(single.B2.v);expect(batch.B3.v).toBe(single.B3.v);expect(batch['!ref']).toBe(single['!ref']);expect(errors).toEqual([]);
});
