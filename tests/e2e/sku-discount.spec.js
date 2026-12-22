import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {XLSX} from '../../scripts/xlsx.js';
for(const url of ['/','/KalMargin.html'])test('SKU price, quantity discount and blue Lite switch '+url,async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await page.goto(url);
 await page.locator('#auto-download').uncheck();await page.locator('#nav-sku').click();
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара'],['001',3,200,100],['002',2,100,80]]),'Order');
 await page.locator('#file').setInputFiles({name:'sku.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}))});
 await page.locator('#sku-input').fill('001\t150\n002\t90\n999\t50');
 await page.locator('#calc').click();await expect(page.locator('#discount-report')).toContainText('1 из 3');await expect(page.locator('#discount-report')).toContainText('не найден');
 const pending=page.waitForEvent('download');await page.locator('#download').click();const result=XLSX.read(await readFile(await(await pending).path()),{type:'buffer'});
 expect(result.Sheets['Результат'].B2.v).toBe(150);expect(result.Sheets['Результат']['!ref']).toBe('A1:C2');expect(result.SheetNames).toContain('Проверка скидок');
 await page.locator('#sku-input-mode').selectOption('total');await page.locator('#sku-input').fill('001 100');await page.locator('#calc').click();await expect(page.locator('#discount-report')).toContainText('99 ₽');
 await page.locator('#view-single #copy').click();await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('001\t167\t');
 await page.locator('#display-mode').check();await expect(page.locator('#nav-sku')).toBeHidden();await expect(page.locator('#sku-field')).toBeHidden();await expect(page.locator('#results')).toBeHidden();await expect(page.locator('#nav-single')).toHaveAttribute('aria-pressed','true');
});