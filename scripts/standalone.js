import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const order=['core','naming','import','export','history','workspace','app'];
const read=name=>readFileSync('src/'+name+'.js','utf8');
function wrap(name,source){
 const names=[...source.matchAll(/^export (?:const|function|class) (\w+)/gm)].map(m=>m[1]);
 let js=source.replace(/^import \{([^}]+)\} from '\.\/([^.'?]+)\.js[^']*';/gm,(_,names,mod)=>'const {'+names+'}=M['+JSON.stringify(mod)+'];').replace(/^export /gm,'');
 if(name==='app'){
  const original=/active = new Worker\(new URL\('\.\/import-worker\.js\?v=[^']+', import\.meta\.url\)\);/;
  if(!original.test(js))throw new Error('Worker entry not found');
  js=js.replace(original,'active = new Worker(standaloneWorkerURL());');
 }
 if(/^\s*(import|export)\s/m.test(js)||js.includes('import.meta'))throw new Error('Unbundled module '+name);
 return 'M['+JSON.stringify(name)+']=(()=>{\n'+js+'\nreturn {'+names.join(',')+'};\n})();';
}
export function writeStandalone(html,vendor){
 const worker=vendor+'\nconst M={};\n'+wrap('core',read('core'))+'\n'+wrap('import',read('import'))+'\nself.onmessage=({data})=>{try{self.postMessage({result:M.import.readWorkbook(self.XLSX,data.buffer,data.sheet)});}catch(e){self.postMessage({error:{message:e.message,code:e.code}});}};';
 const b64=s=>Buffer.from(s,'utf8').toString('base64');
 const source='(()=>{"use strict"; const M={}; let workerURL; function standaloneWorkerURL(){if(!workerURL){const raw=window.atob('+JSON.stringify(b64(worker))+');const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));workerURL=URL.createObjectURL(new Blob([bytes],{type:"text/javascript"}));}return workerURL;}\n'+order.map(n=>wrap(n,read(n))).join('\n')+'\nconst link=document.getElementById("download-local-html");link.href=window.location.href;link.download="KalMargin.html";\n})();';
 // Validate raw JS; raw library code never enters the HTML parser.
 new Function(worker);new Function(source);
 const pattern=/<script src="vendor\/xlsx-0\.18\.5\.min\.js"><\/script>\s*<script type="module" src="src\/app\.js[^"]*"><\/script>/;
 if(!pattern.test(html))throw new Error('HTML script anchors not found');
 const library='<script src="data:application/javascript;base64,'+b64(vendor)+'"></script>';
 const inline='<script>\n'+source.replace(/<\/script/gi,'<\\/script')+'\n</script>';
 const hash=createHash('sha256').update(inline.slice('<script>'.length,-'</script>'.length),'utf8').digest('base64');
 const policy="default-src 'none'; script-src data: 'sha256-"+hash+"'; style-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'";
 const csp=/<meta http-equiv="Content-Security-Policy" content="[^"]*">/;
 if(!csp.test(html))throw new Error('CSP anchor not found');
 const output=html.replace(csp,()=>'<meta http-equiv="Content-Security-Policy" content="'+policy+'">').replace(pattern,()=>library+'\n'+inline);
 writeFileSync('dist/KalMargin.html',output,'utf8');
}
