import { calculate, assertExport, decimal, exact, targetValue } from './core.js?v=0.4.2';
const S=1000000n;
export const MIN_WORKSPACE_TARGET='15';
// UI policy only; stable calculation primitives remain unchanged.
export function workspaceTarget(value,customerAPlus=false){
  const t=targetValue(value);
  if(t<targetValue(customerAPlus?'5':MIN_WORKSPACE_TARGET))throw new Error(customerAPlus?'Клиент А+: минимальная маржинальность — 5% для всех товаров.':'Минимальная целевая маржинальность — 15%. Для ВМТ, СТМ и зелёного светофора — не ниже 25%.');
  return t;
}
export function scenarioPresets(target,customerAPlus=false){
  const t=workspaceTarget(target,customerAPlus), step=5000000n, max=99990000n;
  const min=targetValue(customerAPlus?'5':MIN_WORKSPACE_TARGET);
  const values=[t-2n*step,t-step,t,t+step,t+2n*step].filter(x=>x>=min&&x<=max);
  if(!values.includes(min)&&t<min+step)values.unshift(min);
  return [...new Set(values)].map(v=>exact(v));
}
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
  if(state.discountRequest!==undefined||state.skuRequest!==undefined)throw new Error('Сравнение целевой маржи доступно в обычном режиме расчёта.');
  const unique=[...new Set(targets.map(t=>exact(workspaceTarget(t,state.customerAPlus===true))))];
  if(unique.length<2||unique.length>5) throw new Error('Укажите от 2 до 5 разных целей.');
  return unique.map(target=>{
    const next=calculate(state.out,target,{file:state.file,sheet:state.sheet,warnings:state.warnings||[],customerAPlus:state.customerAPlus});
    return {target,...orderMetrics(next)};
  });
}
export function batchState(imported,target,file,customerAPlus=false) {
  workspaceTarget(target,customerAPlus);
  if(!imported.records) throw new Error('Несколько листов: обработайте файл отдельно в калькуляторе.');
  const state=calculate(imported.records,target,{file,sheet:imported.sheet,warnings:[...(imported.warnings||[])],customerAPlus});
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
