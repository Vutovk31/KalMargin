import {chromium} from 'playwright';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {XLSX} from './xlsx.js';
import {fixtureRub} from '../tests/e2e/kopeck-fixtures.js';
const dir=mkdtempSync(join(tmpdir(),'km-panel-'));
const ext=resolve('dist-extension');
let ctx;
try{
ctx=await chromium.launchPersistentContext(dir,{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext]});
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
const id=new URL(sw.url()).host;
const page=await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
for(const width of [320,380,400,420,480]){
await page.setViewportSize({width,height:850});
await page.goto('chrome-extension://'+id+'/index.html');
await page.locator('.compact-policy').first().waitFor();
const lite=page.locator('#display-mode');if(await lite.isChecked())await lite.uncheck();
for(const name of ['single','mass','discount','sku','history','manage']){
await page.locator('#nav-'+name).click();
if(name==='manage'){await page.locator('#km').locator('#sample').click();const groups=page.locator('#km').getByLabel('Группа товаров');await groups.selectOption('25');await groups.selectOption('all');await page.locator('#km').locator('.compact-expand').first().click();await page.locator('#km').locator('[data-price]').first().waitFor();}
assert(await page.evaluate(()=>document.documentElement.scrollWidth<=globalThis.innerWidth+1),'overflow '+width+' '+name);
}
await lite.check();assert(await page.locator('#nav-manage').isHidden());
console.log('PASS viewport',width,'height',await page.locator('#calculator').evaluate(e=>e.getBoundingClientRect().height));
}
await page.setViewportSize({width:400,height:850});
await page.goto('chrome-extension://'+id+'/index.html');
const lite=page.locator('#display-mode');if(await lite.isChecked())await lite.uncheck();
await page.locator('#nav-single').click();
await page.locator('#auto-download').uncheck();
const worker=page.waitForEvent('worker',w=>w.url().includes('import-worker.js'));
await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));
await page.locator('#calc').click();
await worker;
await expect(page.locator('#results')).toBeVisible();
const pending=page.waitForEvent('download');
await page.locator('#download').click();
const download=await pending;
const wb=XLSX.read(readFileSync(await download.path()),{type:'buffer'});
assert(wb.Sheets['Результат']);
await page.locator('#view-single #copy').click();
await expect(page.locator('#export-note')).toContainText('скопирован');
const copied=await page.evaluate(()=>navigator.clipboard.readText());
assert(copied.includes('\t'));
console.log('PASS MV3 Worker import export clipboard');
assert.deepEqual(errors,[]);
}finally{await ctx?.close();rmSync(dir,{recursive:true,force:true})}
