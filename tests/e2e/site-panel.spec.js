import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
test('website compact popup and flat extension download',async({page})=>{
 await page.goto('/');
 const popupPromise=page.waitForEvent('popup');
 await page.locator('#open-compact').click();
 const popup=await popupPromise;
 await popup.waitForLoadState();
 await expect(popup).toHaveURL(/compact\.html$/);
 await popup.setViewportSize({width:400,height:850});
 await expect(popup.locator('.compact-policy').first()).toBeVisible();
 for(const section of ['single','mass','discount','sku','history','manage']){
 await popup.locator('#nav-'+section).click();
 expect(await popup.evaluate(()=>document.documentElement.scrollWidth<=globalThis.innerWidth+1)).toBeTruthy();
 }
 await expect(popup.locator('#km').locator('#manage-drop')).toHaveCSS('background-image',/linear-gradient/);
 await popup.locator('#display-mode').check();
 await expect(popup.locator('#nav-manage')).toBeHidden();
 const pending=page.waitForEvent('download');
 await page.getByRole('link',{name:'Скачать расширение'}).click();
 const file=await pending;
 expect(file.suggestedFilename()).toBe('KalMargin-SidePanel.zip');
 const entries=execFileSync('unzip',['-Z1',await file.path()],{encoding:'utf8'}).split('\n');
 expect(entries).toContain('manifest.json');
 expect(entries.filter(x=>x.endsWith('.zip'))).toEqual([]);
});
