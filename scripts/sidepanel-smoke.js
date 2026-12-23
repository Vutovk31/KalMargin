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
const watchdog=setTimeout(()=>{console.error('MV3 smoke exceeded 180 seconds');process.exit(1)},180000);
try{
ctx=await chromium.launchPersistentContext(dir,{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext]});
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:20000});
const id=new URL(sw.url()).host;
const page=await ctx.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(20000);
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
console.log('MV3 stage: import worker');
const worker=page.waitForEvent('worker',{predicate:w=>w.url().includes('import-worker.js'),timeout:20000});
void worker.catch(()=>{});
await page.locator('#file').setInputFiles(await fixtureRub('fixtures/synthetic-order.xlsx'));
await page.locator('#calc').click();
await worker;
await expect(page.locator('#results')).toBeVisible();
console.log('MV3 stage: export');
const pending=page.waitForEvent('download',{timeout:20000});
void pending.catch(()=>{});
await page.locator('#download').click();
const download=await pending;
const wb=XLSX.read(readFileSync(await download.path()),{type:'buffer'});
assert(wb.Sheets['Результат']);
console.log('MV3 stage: clipboard');
await page.bringToFront();
await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:'chrome-extension://'+id});
console.log('MV3 clipboard: permissions granted');
await page.locator('#view-single #copy').click();
await expect(page.locator('#export-note')).toContainText('скопирован');
console.log('MV3 clipboard: write confirmed');
const copied=await page.evaluate(()=>Promise.race([navigator.clipboard.readText(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Clipboard read timeout')),5000))]));
assert(copied.includes('\t'));
console.log('PASS MV3 Worker import export clipboard');
assert.deepEqual(errors,[]);
}finally{await ctx?.close();rmSync(dir,{recursive:true,force:true});clearTimeout(watchdog)}
