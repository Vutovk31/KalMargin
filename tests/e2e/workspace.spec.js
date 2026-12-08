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
 await expect(page.locator('#scenario-body tr')).toHaveCount(5);expect((await read()).equals(before)).toBe(true);
 await page.locator('#scenario-targets').fill('15 16 17 20');await page.locator('#scenario-run').click();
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

test('classic design and five percent lower bound in calculator and scenarios',async({page})=>{
 await page.goto('/');await expect(page.locator('header h1')).toContainText('Калькулятор маржинальности');
 await expect(page.locator('#target')).toHaveAttribute('min','5');
 await page.locator('#auto-download').uncheck();await page.locator('#file').setInputFiles('fixtures/synthetic-order.xlsx');
 await page.locator('#target').fill('4.99');await page.locator('#calc').click();await expect(page.locator('#error')).toContainText('5%');await expect(page.locator('#download')).toBeDisabled();
 await page.locator('#target').fill('5');await page.locator('#calc').click();await expect(page.locator('#results')).toBeVisible();
 await page.locator('#scenario-details summary').click();await page.locator('#scenario-presets').click();await expect(page.locator('#scenario-body tr')).toHaveCount(3);
 await page.locator('#scenario-targets').fill('4.99 10');await page.locator('#scenario-run').click();await expect(page.locator('#scenario-status')).toContainText('5%');
});
