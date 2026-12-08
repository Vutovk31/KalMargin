import { calculate, assertExport, decimal, exact, targetValue } from './core.js?v=0.3.0';
const S=1000000n;
export function orderMetrics(state) {
  assertExport(state);
  let before=0n, after=0n, cost=0n, offset=0n, eligible=0;
  for(const r of state.out){
    const q=decimal(r.qty), original=decimal(r.price);
    before+=original*q;
    after+=(r.belowTarget?original:BigInt(r.final)*S)*q;
    cost+=decimal(r.cost)*q;
    offset+=decimal(r.priceOffset)*q;
    if(!r.belowTarget) eligible++;
  }
  const net=after-offset;
  return {count:state.out.length,eligible,excluded:state.out.length-eligible,before:exact(before,12),after:exact(after,12),discount:exact(before-after,12),profit:exact(net-cost,12),margin:net>0n?Number(net-cost)/Number(net)*100:null,discountPercent:before>0n?Number(before-after)/Number(before)*100:0};
}
export function compareScenarios(state, targets) {
  assertExport(state);
  const unique=[...new Set(targets.map(t=>exact(targetValue(t))))];
  if(unique.length<2||unique.length>5) throw new Error('Укажите от 2 до 5 разных целей.');
  return unique.map(target=>{
    const next=calculate(state.out,target,{file:state.file,sheet:state.sheet,warnings:state.warnings||[]});
    return {target,...orderMetrics(next)};
  });
}
export function batchState(imported,target,file) {
  if(!imported.records) throw new Error('Несколько листов: обработайте файл отдельно в калькуляторе.');
  const state=calculate(imported.records,target,{file,sheet:imported.sheet,warnings:imported.warnings||[]});
  state.errors.push(...(imported.errors||[]));
  if(!state.out.length&&!state.errors.length) state.errors.push({errorCode:'EMPTY',reason:'Нет строк с товарами'});
  if(state.errors.length) throw new Error('Ошибок: '+state.errors.length+'. '+state.errors[0].reason);
  return state;
}
export const needsReview=state=>(state.warnings||[]).some(w=>w.reason!=='Итоговая строка исключена');

// Aggregates saved calculations, not sales: repeat calculations remain distinct.
export function historyOverview(entries){
  const amount=v=>{const t=String(v);if(!/^\d+(\.\d{1,12})?$/.test(t))throw new Error('Некорректная сумма истории');const [w,f='']=t.split('.');return BigInt(w)*1000000000000n+BigInt(f.padEnd(12,'0'));};
  let before=0n,after=0n,count=0,eligible=0;
  const orders=new Set();
  for(const e of entries){
    before+=amount(e.summary.before);after+=amount(e.summary.sum);count+=e.count;eligible+=e.eligible;
    if(e.order)orders.add(e.order);
  }
  return {calculations:entries.length,identifiedOrders:orders.size,rows:count,eligible,discount:exact(before-after,12),discountPercent:before>0n?Number(before-after)/Number(before)*100:0};
}
