import {cpSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
const out='dist-extension';
rmSync(out,{recursive:true,force:true});mkdirSync(out);
for(const p of ['src','vendor'])cpSync(p,out+'/'+p,{recursive:true});
for(const p of ['manifest.json','background.js','panel.css'])cpSync('extension/'+p,out+'/'+p);
let html=readFileSync('index.html','utf8').replace('</head>','<link rel="stylesheet" href="panel.css"></head>').replaceAll('v0.4.3','v0.5.0').replaceAll('версия 0.4.3','версия 0.5.0');
html=html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,'');
writeFileSync(out+'/index.html',html);
