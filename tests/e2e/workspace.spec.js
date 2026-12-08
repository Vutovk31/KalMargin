import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {XLSX} from '../../scripts/xlsx.js';
test('scenario preview leaves original export intact and apply is manual',async({page})=>{
 await page.goto('/');await page.locator('#auto-download').uncheck();
 await page.locator('#file').setInputFiles('fixtures/synthetic-order.xlsx');await page.locator('#calc').click();
 await expect(page.locator('#results')).toBeVisible();
 const read=async()=>{const p=page.waitForEvent('download');await page.locator('#download').click();return readFile(await(await p).path());};
 const before=await read();
 await page.locator('#scenario-details summary').click();await page.locator('#scenario-run').click();
 await expect(page.locator('#scenario-body tr')).toHaveCount(4);expect((await read()).equals(before)).toBe(true);
 await page.locator('#scenario-body tr').nth(1).getByRole('button',{name:'Применить'}).click();
 await expect(page.locator('#target')).toHaveValue('16');
 const wb=XLSX.read(await read(),{type:'buffer'});expect(wb.Sheets['Сводка'].B2.v).toBe('16');
});
test('batch processes files separately, keeps good file when bad one fails',async({page})=>{
 await page.goto('/');
 await page.locator('#batch-files').setInputFiles(['fixtures/synthetic-order.xlsx','fixtures/synthetic-invalid.xlsx']);
 await page.locator('#batch-run').click();
 await expect(page.locator('#batch-status')).toContainText('Готово: 1 из 2');
 await expect(page.locator('#batch-list .history-item')).toHaveCount(2);
 const pending=page.waitForEvent('download');await page.locator('#batch-list').getByRole('button',{name:'Excel',exact:true}).click();
 const wb=XLSX.read(await readFile(await(await pending).path()),{type:'buffer'});
 expect(wb.Sheets['Сводка']['!ref']).toBe('A1:B8');
 await page.locator('#batch-clear').click();await expect(page.locator('#batch-list .history-item')).toHaveCount(0);
});
