import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeStandalone } from './standalone.js';
const expected = readFileSync('vendor/SHA256SUMS', 'utf8').trim().split(/\s+/)[0];
const actual = createHash('sha256').update(readFileSync('vendor/xlsx-0.18.5.min.js')).digest('hex');
if (expected !== actual) throw new Error('Vendor integrity check failed');
const version=JSON.parse(readFileSync('version.json','utf8')).version;
const html = readFileSync('index.html', 'utf8');
if(!html.includes('версия '+version)||!html.includes('v'+version)||!html.includes('src/app.js?v='+version))throw Error('Canonical version mismatch');
if (/https?:\/\//.test(html)) throw new Error('Unexpected external HTML dependency');
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist');
for (const file of ['index.html', 'src', 'vendor']) cpSync(file, 'dist/' + file, { recursive: true });
writeStandalone(html,readFileSync('vendor/xlsx-0.18.5.min.js','utf8'));
if(!readFileSync('KalMargin.html').equals(readFileSync('dist/KalMargin.html')))throw new Error('Published standalone HTML differs from generated build');
execFileSync(process.execPath,['scripts/build-extension.js','--web'],{stdio:'inherit'});
execFileSync('zip',['-qr','../dist/KalMargin-SidePanel.zip','.'],{cwd:'dist-extension'});
const links='<section class="local-version" aria-label="Компактный режим"><strong>Компактный режим</strong><a id="open-compact" class="btn ghost" href="./compact.html" target="_blank" rel="noopener">Открыть боковую панель</a><a class="btn ghost" href="./KalMargin-SidePanel.zip" download>Скачать расширение</a></section>';
const site=readFileSync('dist/index.html','utf8');
writeFileSync('dist/index.html',site.replace('</head>','<link rel="icon" href="icons/icon-32.png"></head>').replace('</aside>',links+'</aside>').replace('</body>','<script src="site-panel.js"></script></body>'));
writeFileSync('dist/site-panel.js', "document.getElementById('open-compact').addEventListener('click',event=>{event.preventDefault();window.open('./compact.html','_blank','popup,width=400,height=850,noopener');});");
for(const path of ['dist/index.html','dist/compact.html','dist/KalMargin.html','dist-extension/index.html']){
 const output=readFileSync(path,'utf8');
 if(!output.includes('v'+version)||/версия 0\.4\.3|v0\.4\.3|v0\.5\.1/.test(output))throw Error('Version mismatch: '+path);
}
console.log('Version consistency PASS: '+version);
console.log('Static build complete; local dependency SHA-256 verified.');
