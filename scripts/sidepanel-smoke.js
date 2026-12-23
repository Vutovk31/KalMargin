import {chromium} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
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
if(name==='manage'){await page.locator('#km').locator('#sample').click();await page.locator('#km').locator('.compact-expand').first().click();await page.locator('#km').locator('[data-price]').first().waitFor();}
assert(await page.evaluate(()=>document.documentElement.scrollWidth<=globalThis.innerWidth+1),'overflow '+width+' '+name);
}
await lite.check();assert(await page.locator('#nav-manage').isHidden());
console.log('PASS viewport',width,'height',await page.locator('#calculator').evaluate(e=>e.getBoundingClientRect().height));
}
assert.deepEqual(errors,[]);
}finally{await ctx?.close();rmSync(dir,{recursive:true,force:true})}
