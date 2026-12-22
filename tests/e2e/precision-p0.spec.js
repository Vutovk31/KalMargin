import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { XLSX } from '../../scripts/xlsx.js';
for (const entry of ['/', '/KalMargin.html']) {
  test('P0 numeric tails, automatic Excel and clipboard — '+entry, async ({page,context})=>{
    await context.grantPermissions(['clipboard-read','clipboard-write']);
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
      ['Код товара','Кол-во','Цена со скидкой','Закупочная цена товара','Цена без скидки','Скидка руб','Скидка %','Маржа товара'],
      ['SYNTH-P0',1.0000000000000002,150.00000000001,100.00000000001,150,0,0,33.33333333333333]
    ]),'Test');
    const file={name:'synthetic-precision.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}))};
    await page.goto(entry);
    await page.locator('#auto-download').check();
    await page.locator('#auto-approve').check();
    await page.locator('#file').setInputFiles(file);
    const pending=page.waitForEvent('download');
    await page.locator('#calc').click();
    const result=XLSX.read(await readFile(await (await pending).path()),{type:'buffer'}).Sheets['Результат'];
    expect(result.A2.v).toBe('SYNTH-P0');
    expect(result.B2.v).toBe(119);
    await expect(page.locator('#view-single #copy')).toBeEnabled();
    await page.locator('#view-single #copy').click();
    await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('SYNTH-P0\t119\t');
  });
}
