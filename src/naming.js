// Only a unique order number from the original filename is trusted.
export function extractOrderNumber(filename){
  const matches=[...new Set(String(filename??'').match(/(?<!\d)\d{4}-\d{6}-\d{5}(?!\d)/g)||[])];
  return matches.length===1?matches[0]:'';
}
export function exportFilename(source,{kind='standard',nextNumber}={}){
  const order=extractOrderNumber(source);
  const fallback=()=>{const n=String(nextNumber());if(!/^\d+$/.test(n))throw new Error('Некорректный номер выгрузки');return 'Заявка_'+n.padStart(4,'0');};
  const id=order||fallback();
  const suffix=kind==='full'?'_все_строки':'';
  return 'KalMargin_'+id+suffix+(kind==='csv'?'.csv':'.xlsx');
}
