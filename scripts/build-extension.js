import {icons} from './icons.js';
import {cpSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
const out='dist-extension';
rmSync(out,{recursive:true,force:true});mkdirSync(out);icons(out);
for(const p of ['src','vendor'])cpSync(p,out+'/'+p,{recursive:true});
for(const p of ['manifest.json','background.js','panel.css','compact.js'])cpSync('extension/'+p,out+'/'+p);
let html=readFileSync('index.html','utf8').replace('</head>','<link rel="stylesheet" href="panel.css"></head>');
html=html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,'').replace('Калькулятор маржинальности <span class="version">','<span class="compact-heading">Калькулятор маржинальности</span> <span class="version">');
const version=JSON.parse(readFileSync('version.json','utf8')).version;
if(JSON.parse(readFileSync(out+'/manifest.json','utf8')).version!==version||!html.includes('версия '+version))throw Error('Version mismatch');
html=html.replace('версия '+version,'v'+version).replace('<span class="compact-heading">Калькулятор маржинальности</span>','<img class="compact-brand" src="icons/icon-32.png" alt="VKm"><span class="compact-heading">KalMargin</span>').replace('</head>','<link rel="icon" href="icons/icon-32.png"></head>');
const labels={single:'Раз. скидка',mass:'Мас. скидка',discount:'Доп. скидка',sku:'Арт. скидка',history:'История',manage:'Упр. скидкой'};
html=html.replace(/(<button[^>]*id="nav-([^"]+)"[^>]*>)([\s\S]*?)(<span>)([^<]+)(<\/span><\/button>)/g,(all,start,id,icon,span,label,end)=>labels[id]?start.replace(' aria-controls=', ' title="'+label+'" aria-label="'+label+'" aria-controls=')+icon+span+labels[id]+end:all);
const a=html.indexOf('<template id="kmtemplate">'),b=html.indexOf('</style>',a);
if(a<0||b<0)throw Error('Missing management template');
html=html.slice(0,b)+"main{padding:0!important}.box,.stats{margin-top:6px;border-radius:10px}.pad,.actions{padding:8px!important}header{margin-bottom:5px;gap:4px}h2{font-size:13px}button,input,select{font-size:11px;padding:5px 6px}button{white-space:normal}.drop{padding:5px;margin-bottom:5px}.drop .sub{display:none}.stats{grid-template-columns:repeat(3,minmax(0,1fr))!important}.stats div{padding:6px!important}.stats b{font-size:14px!important}.stats div:nth-child(4){grid-column:1/-1;display:flex;gap:6px;align-items:center}.stats div:nth-child(4) b{margin:0}.fields{gap:5px;margin:5px 0}.fields label{font-size:10px}.fields input{font-size:12px;margin-top:2px}.row,.actions{gap:4px}.note{padding:6px;font-size:11px;margin-top:5px}.scroll{max-height:none;overflow:visible}table,tbody{display:block;width:100%}thead{display:none}tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:6px;border-bottom:1px solid var(--km-line)}td{display:block;text-align:left!important;white-space:normal;padding:3px!important;border:0;min-width:0;overflow-wrap:anywhere}td:first-child{grid-column:1/-1;max-width:none}td:not(:first-child)::before{content:attr(data-label);display:block;font-size:10px;color:var(--muted)}td input{width:100%}td button{width:100%}tr.compact-collapsed td:nth-child(n+2){display:none}td .compact-expand{width:auto;margin-left:6px}.end{font-size:10px;margin:5px}.row input[type=search]{width:100%}"+html.slice(b);
html=html.replace('</body>','<script type="module" src="compact.js?v='+version+'"></script></body>');
writeFileSync(out+'/index.html',html);
if(process.argv.includes('--web')){for(const p of ['panel.css','compact.js','icons'])cpSync(out+'/'+p,'dist/'+p,{recursive:true});writeFileSync('dist/compact.html',html.replace('</head>',`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self'; object-src 'none'; base-uri 'none'"></head>`));}
