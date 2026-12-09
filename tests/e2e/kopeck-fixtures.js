import { readFile } from 'node:fs/promises';
import { XLSX } from '../../scripts/xlsx.js';
import { decimal, exact } from '../../src/core.js';
const money=new Set(['Цена со скидкой','Закупочная цена товара','Цена без скидки','Скидка руб']);
export function kopeckWorkbook(wb){
 for(const sheet of Object.values(wb.Sheets)){
   const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:''});
   const headers=rows.findIndex(r=>r.includes('Код товара')&&r.includes('Цена со скидкой'));
   if(headers<0)continue;
   const cols=rows[headers].map((v,i)=>money.has(v)?i:-1).filter(i=>i>=0);
   for(let r=headers+1;r<rows.length;r++)for(const c of cols){
     const cell=sheet[XLSX.utils.encode_cell({r,c})];
     if(!cell||cell.v===''||cell.v===null||cell.v===undefined||cell.f)continue;
     cell.v=exact(decimal(cell.v)*100n);cell.t='s';delete cell.w;delete cell.z;
   }
 }
 return wb;
}
export async function fixtureKopecks(name){
 const bytes=await readFile(name);
 const wb=XLSX.read(bytes,{type:'buffer',cellFormula:true});
 const bookType=name.endsWith('.xls')?'biff8':'xlsx';
 return {name:name.split('/').pop(),mimeType:'application/octet-stream',buffer:Buffer.from(XLSX.write(kopeckWorkbook(wb),{type:'buffer',bookType}))};
}
