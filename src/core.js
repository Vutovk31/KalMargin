export const VERSION = '0.4.1';
export const RULES = 'whole-ruble-price-offset-brand-floor-v14-fixed-rub-plus-one';
export const DEFAULT_TARGET = '15';
const SCALE = 1000000n;
const LIMIT = 1000000000000n * SCALE;
export class ValidationError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new ValidationError(code, message); };
// Six decimal places are accepted exactly, never silently rounded.
export function decimal(value) {
  if (typeof value !== 'string' && typeof value !== 'number') fail('NUMBER', 'Пустая или неверная числовая ячейка');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('NUMBER', 'Число должно быть конечным');
  if (String(value).length > 128) fail('LIMIT', 'Слишком длинное числовое значение');
  let text = String(value).trim().replace(/[\s\u00a0\u202f]/g, '').replace(/₽$/, '').replace(',', '.');
  if (typeof value === 'number' && /e/i.test(text)) {
    const [mantissa, exponent] = text.toLowerCase().split('e');
    const sign = mantissa.startsWith('-') ? '-' : '';
    const clean = mantissa.replace('-', '');
    const [whole, fraction = ''] = clean.split('.');
    const digits = whole + fraction;
    const point = whole.length + Number(exponent);
    text = sign + (point <= 0 ? '0.' + '0'.repeat(-point) + digits : point >= digits.length ? digits + '0'.repeat(point - digits.length) : digits.slice(0, point) + '.' + digits.slice(point));
  }
  if (!/^[+-]?\d+(\.\d{1,6})?$/.test(text)) fail('PRECISION', 'Требуется десятичное число, не более 6 знаков после запятой');
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text.replace(/^[+-]/, '').split('.');
  const scaled = (BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, '0'))) * (negative ? -1n : 1n);
  if (scaled > LIMIT || scaled < -LIMIT) fail('LIMIT', 'Число превышает предел 1 000 000 000 000');
  return scaled;
}
export function exact(value, places = 6) {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** BigInt(places);
  const fraction = String(abs % scale).padStart(places, '0').replace(/0+$/, '');
  return (negative ? '-' : '') + String(abs / scale) + (fraction ? '.' + fraction : '');
}
export function targetValue(value) {
  const target = decimal(value);
  if (target < 0n || target > 99990000n || target % 10000n !== 0n) fail('TARGET', 'Маржинальность: от 0 до 99,99%, не более двух знаков');
  return target;
}
export const validPrice = value => Number.isSafeInteger(value) && value >= 1;
// Approved protected brands; Unicode boundaries prevent matching e.g. ATLETIC.
export const PROTECTED_BRANDS=Object.freeze(['GIGANT','INFORCE','KENDO','GRIZZLY','AEG','RYOBI','KEYANG','ATLET','VOLTFACE','ВСЕИНСТРУМЕНТЫ.РУ']);
const brandAliases=Object.freeze({GIGANT:'GIGANT','ГИГАНТ':'GIGANT',INFORCE:'INFORCE','ИНФОРС':'INFORCE',KENDO:'KENDO','КЕНДО':'KENDO',GRIZZLY:'GRIZZLY','ГРИЗЛИ':'GRIZZLY','ГРИЗЗЛИ':'GRIZZLY',AEG:'AEG',RYOBI:'RYOBI','РИОБИ':'RYOBI',KEYANG:'KEYANG',KIANG:'KEYANG','КЕЯНГ':'KEYANG','КИЯНГ':'KEYANG',ATLET:'ATLET','АТЛЕТ':'ATLET',VOLTFACE:'VOLTFACE'});
const brandPattern=/(?:^|[^\p{L}\p{N}])(GIGANT|ГИГАНТ|INFORCE|ИНФОРС|KENDO|КЕНДО|GRIZZLY|ГРИЗЛИ|ГРИЗЗЛИ|AEG|RYOBI|РИОБИ|KEYANG|KIANG|КЕЯНГ|КИЯНГ|ATLET|АТЛЕТ|VOLTFACE)(?=$|[^\p{L}\p{N}])/iu;
// SKU verified against the public KENDO product card (45107).
export function protectedBrand(input){
  const normFlag=v=>String(v??'').normalize('NFKC').trim().toLowerCase().replace(/ё/g,'е');
  const yes=v=>/^(?:да|yes|true|истина|1|[+✓✔]|вмт|vmt|стм|stm)$/u.test(normFlag(v));
  const green=v=>/^(?:зелен(?:ый|ая|ое)?(?: светофор| зона)?|green(?: light)?|🟢|🟩)$/u.test(normFlag(v));
  if(yes(input.vmt))return 'VMT';
  if(yes(input.stm))return 'STM';
  if(yes(input.green)||[input.green,input.trafficLight,input.status,input.vmt,input.stm].some(green))return 'GREEN';
  if([input.brand,input.brandType,input.status,input.trafficLight].some(v=>/^(вмт|vmt|стм|stm|вмт[ /]+стм|vmt[ /]+stm)$/u.test(normFlag(v))))return 'VMT';
  if(String(input.code??'').trim()==='33174768')return 'KENDO';
  if(['19604898','19603848'].includes(String(input.code??'').trim()))return 'GIGANT';
  for(const value of [input.brand,input.name]){
    const match=String(value??'').normalize('NFKC').match(brandPattern);
    if(match)return brandAliases[match[1].toUpperCase()]||'';
  }
  const explicit=String(input.brand??'').normalize('NFKC').toUpperCase().replace(/[\s.\-]+/g,'');
  if(['ВСЕИНСТРУМЕНТЫРУ','ВСЕИНСТРУМЕНТЫ','VSEINSTRUMENTIRU','VSEINSTRUMENTI'].includes(explicit))return 'ВСЕИНСТРУМЕНТЫ.РУ';
  return '';
}
export function effectiveTarget(input, target) {
  const requested = targetValue(target);
  if(input.customerAPlus===true)return requested<5000000n?5000000n:requested;
  const minimum=input.customerAPlus===false?15000000n:0n;
  const floor=protectedBrand(input)?25000000n:minimum;
  return requested<floor?floor:requested;
}
// Infer the price component excluded from margin, from the standard order export.
const present = v => v !== undefined && v !== null && String(v).trim() !== '';
export function priceBasis(input) {
  const price = decimal(input.price), cost = decimal(input.cost);
  const unverifiedShort=input.shortened===true&&!present(input.sourceMargin);
  if (!present(input.originalPrice)) return { offset: 0n, mode: unverifiedShort?'assumed-short':'legacy' };
  const original = decimal(input.originalPrice);
  const hasRub = present(input.discountRub), hasPct = present(input.discountPct);
  const rub = hasRub ? decimal(input.discountRub) : 0n;
  const pct = hasPct ? decimal(input.discountPct) : 0n;
  if (original <= 0n || rub < 0n || pct < 0n || pct >= 100n * SCALE) fail('PRICE_BASIS', 'Некорректная цена без скидки или скидка');
  if(unverifiedShort){
    // An explicitly shortened source without reported margin cannot verify the real price basis.
    // Keep a nonnegative inferred offset where possible; never make the candidate exceed current price.
    const candidate=hasRub?original-rub:hasPct?original*(100n*SCALE-pct)/(100n*SCALE):original;
    if(candidate<=0n)fail('PRICE_BASIS','Сокращённая выгрузка: некорректная база цены');
    return {offset:price-(candidate>price?price:candidate),mode:'assumed-short'};
  }
  if (!hasRub && pct !== 0n) fail('PRICE_BASIS', 'Есть скидка в процентах, но нет скидки в рублях. Невозможно определить базу маржи');
  let net = original - rub;
  const hasMargin = present(input.sourceMargin);
  if (net <= 0n || net > price) {
    // Shortened order exports may contain a line-level discount or inconsistent list price.
    // Never discard the offset unless the source margin independently confirms the current price.
    if (!hasMargin) fail('PRICE_BASIS', 'Цена без надбавки не согласуется с итоговой ценой. Нужна исходная маржа для проверки сокращённой выгрузки');
    const reported=decimal(input.sourceMargin);
    const agrees=n=>{if(n<=0n||n>price)return false;const d=(n-cost)*100n*SCALE-reported*n;return (d<0n?-d:d)<=10000n*n;};
    const qty=decimal(input.qty);
    const candidates=[price];
    if(qty>0n&&rub*SCALE%qty===0n)candidates.push(original-rub*SCALE/qty);
    const verified=[...new Set(candidates.filter(agrees))];
    if(verified.length!==1)fail('PRICE_BASIS','Не удалось однозначно подтвердить базу маржи сокращённой выгрузки. Проверьте цену, закупку и скидку');
    net=verified[0];
    return {offset:price-net,mode:'verified-short'};
  }
  // Source margin is shown to two decimals. Compare with a 0.01 percentage-point tolerance.
  if (hasMargin) {
    const reported = decimal(input.sourceMargin);
    const diff = (net - cost) * 100n * SCALE - reported * net;
    if ((diff < 0n ? -diff : diff) > 10000n * net) fail('PRICE_BASIS', 'Исходная маржа не подтверждает базу цены без надбавки. Нужна проверка цены и скидки');
  }
  if ((rub !== 0n || pct !== 0n || (!hasRub && !hasPct)) && !hasMargin)
    fail('PRICE_BASIS', 'Для неоднозначной или уже применённой скидки нужна колонка «Маржа товара» для проверки базы');
  return { offset: price - net, mode: hasMargin ? 'verified' : 'zero-discount' };
}
export function calculateRow(input, target) {
  const t = effectiveTarget(input, target);
  const price = decimal(input.price), cost = decimal(input.cost), qty = decimal(input.qty);
  if (price <= 0n || cost < 0n || qty <= 0n || qty > 1000000n * SCALE) fail('RANGE', 'Цена и количество должны быть положительными; закупка ≥ 0; количество ≤ 1 000 000');
  const cap = price / SCALE;
  if (cap < 1n) fail('PRICE_BELOW_RUBLE', 'Цена ниже 1 ₽: целая положительная цена без повышения невозможна');
  const { offset, mode } = priceBasis(input);
  const denominator = 100n * SCALE - t;
  // ceil(cost/(1-t/100) + offset); keep all arithmetic exact until final whole ruble.
  const numerator = cost * 100n * SCALE + offset * denominator;
  const divisor = denominator * SCALE;
  const required = (numerator + divisor - 1n) / divisor;
  const positiveNet = offset / SCALE + 1n;
  const minimum = (required < positiveNet ? positiveNet : required) + 1n;
  const final = Number(minimum > cap ? cap : minimum);
  if (!validPrice(final)) fail('PRICE', 'Недопустимая итоговая цена');
  const netFinal = BigInt(final) * SCALE - offset;
  const belowTarget = netFinal <= 0n || BigInt(final) < minimum;
  return { ...input, code: String(input.code), price: exact(price), cost: exact(cost), qty: exact(qty), final,
    priceOffset: exact(offset), basisMode: mode,
    currentMargin: Number(price - offset - cost) / Number(price - offset) * 100,
    finalMargin: netFinal > 0n ? Number(netFinal - cost) / Number(netFinal) * 100 : null,
    effectiveTarget: exact(t), requiredPrice: minimum.toString(), changed: BigInt(final) * SCALE !== price, belowTarget,
    reason: belowTarget ? `Не выгружается: для ${exact(t)}% нужна цена ${minimum} ₽, с учётом +1 ₽, выше исходной ${exact(price)} ₽` : `OK · порог ${exact(t)}% · запас +1 ₽` };
}
export function calculate(records, target, metadata = {}) {
  const t=targetValue(target);
  if(typeof metadata.customerAPlus==='boolean' && t<(metadata.customerAPlus?5000000n:15000000n))fail('TARGET',metadata.customerAPlus?'Минимальная маржа А+ — 5%':'Минимальная маржа обычного клиента — 15%');
  const out = [], errors = [];
  for (const record of records) {
    try { out.push(calculateRow({...record, ...(typeof metadata.customerAPlus==='boolean'?{customerAPlus:metadata.customerAPlus}:{}),shortened:record.shortened===true||/сокращ[её]нн/i.test(String(metadata.file??''))}, target)); }
    catch (error) { errors.push({ sourceRow: record.sourceRow, code: record.code, input: { price: record.price, cost: record.cost, qty: record.qty }, errorCode: error.code || 'CALCULATION', reason: error.message }); }
  }
  let sum = 0n, cost = 0n, before = 0n, offsetTotal = 0n;
  for (const row of out.filter(row => !row.belowTarget)) {
    const q = decimal(row.qty);
    sum += BigInt(row.final) * SCALE * q;
    cost += decimal(row.cost) * q;
    before += decimal(row.price) * q;
    offsetTotal += decimal(row.priceOffset) * q;
  }
  const netSum = sum - offsetTotal;
  const warnings=(metadata.warnings||[]).filter(w=>w.kind!=='ASSUMED_SHORT');
  const assumed=out.filter(row=>row.basisMode==='assumed-short').length;
  if(assumed)warnings.push({kind:'ASSUMED_SHORT',reason:'Сокращённая выгрузка: '+assumed+' строк без исходной маржи. База цены предполагается; фактическая маржа в корпоративной программе не подтверждена. Перед экспортом требуется отдельное подтверждение.'});
  return { ...metadata, warnings, version: VERSION, rules: RULES, time: new Date().toISOString(), target: exact(targetValue(target)), out, errors,
    summary: { sum: exact(sum, 12), cost: exact(cost, 12), profit: exact(netSum - cost, 12), before: exact(before, 12), beforeProfit: exact(before - offsetTotal - cost, 12), margin: netSum ? Number(netSum - cost) / Number(netSum) * 100 : 0, priceOffsetTotal: exact(offsetTotal, 12) } };
}

/** Distribute a total order discount in whole-ruble unit prices, without exceeding the budget. */
export function calculateAdditionalDiscount(records, target, amount, metadata = {}) {
  if (targetValue(target) < (metadata.customerAPlus===true?5000000n:metadata.customerAPlus===false?15000000n:10000000n)) fail('TARGET', metadata.customerAPlus===true?'Минимальная маржа А+ — 5%':metadata.customerAPlus===false?'Минимальная маржа — 15%':'Минимальная маржа — 10%');
  const requested = decimal(amount);
  if (requested < 0n || requested % 10000n !== 0n) fail('DISCOUNT', 'Введите скидку от 0 ₽ с точностью до копейки');
  const state = calculate(records, target, metadata);
  const budget = requested * SCALE;
  const groups = new Map();
  for (const row of state.out) {
    if (!groups.has(row.code)) groups.set(row.code, []);
    groups.get(row.code).push(row);
  }
  const plans = [];
  for (const rows of groups.values()) {
    const original = decimal(rows[0].price);
    const qty = rows.reduce((sum, row) => sum + decimal(row.qty), 0n);
    const min = rows.reduce((m, row) => BigInt(row.requiredPrice) > m ? BigInt(row.requiredPrice) : m, 1n);
    const top = (original - 1n) / SCALE;
    const conflict = rows.some(row => decimal(row.price) !== original);
    const capacity = conflict || rows.some(row => row.belowTarget) || min > top ? 0n : (original - min * SCALE) * qty;
    plans.push({ rows, original, qty, min, top, capacity, used: 0n, final: null, conflict });
  }
  const available = plans.reduce((sum, plan) => sum + plan.capacity, 0n);
  let remaining = budget;
  function allocate(plan, allowance) {
    if (!plan.capacity || allowance <= plan.used) return;
    const lowerPrice = plan.original - allowance / plan.qty;
    const rounded = lowerPrice <= 0n ? 0n : (lowerPrice + SCALE - 1n) / SCALE;
    const final = rounded > plan.min ? rounded : plan.min;
    if (final > plan.top) return;
    const used = (plan.original - final * SCALE) * plan.qty;
    if (used <= plan.used || used - plan.used > remaining) return;
    remaining -= used - plan.used;
    plan.used = used;
    plan.final = Number(final);
  }
  if (available) {
    const share = budget < available ? budget : available;
    for (const plan of plans) allocate(plan, plan.capacity * share / available);
    for (const plan of plans) allocate(plan, plan.used + remaining);
  }
  let sum = 0n, cost = 0n, before = 0n, offsetTotal = 0n;
  for (const plan of plans) {
    for (const row of plan.rows) {
      if (plan.final === null) {
        row.discountUnchanged = true;
        row.changed = false;
        row.belowTarget = true;
        row.reason = plan.conflict ? 'Без изменения: повторный код с разными исходными ценами' : plan.capacity ? 'Без изменения: недостаточно бюджета для шага цены' : 'Без изменения: нет безопасного запаса скидки';
        continue;
      }
      delete row.discountUnchanged;
      const q = decimal(row.qty), offset = decimal(row.priceOffset);
      row.final = plan.final;
      row.belowTarget = false;
      row.changed = true;
      const net = BigInt(row.final) * SCALE - offset;
      row.finalMargin = Number(net - decimal(row.cost)) / Number(net) * 100;
      row.reason = 'OK · дополнительная скидка · порог ' + row.effectiveTarget + '% · запас +1 ₽';
      sum += BigInt(row.final) * SCALE * q;
      cost += decimal(row.cost) * q;
      before += decimal(row.price) * q;
      offsetTotal += offset * q;
    }
  }
  const netSum = sum - offsetTotal;
  const applied = budget - remaining;
  return { ...state, discountRequest: exact(requested),
    discountSummary: { requested: exact(budget,12), applied: exact(applied,12), remaining: exact(remaining,12), capacity: exact(available,12), available: exact(available-applied,12) },
    summary: { sum: exact(sum,12), cost: exact(cost,12), profit: exact(netSum-cost,12), before: exact(before,12), beforeProfit: exact(before-offsetTotal-cost,12), margin: netSum ? Number(netSum-cost)/Number(netSum)*100 : 0, priceOffsetTotal: exact(offsetTotal,12) }
  };
}

export function parseSkuRequest(text, mode='price') {
  if (!['price','total'].includes(mode)||typeof text!=='string'||text.length>1000000) fail('SKU_INPUT','Некорректный список скидок');
  const items=[], seen=new Set();
  for (const [i,line] of text.split(/\r?\n/).entries()) {
    const clean=line.trim(); if(!clean)continue;
    if(i===0&&/^(код товара|артикул|код)(?:\t|;)/i.test(clean))continue;
    const m=clean.match(/^([^\s;]+)[\t ;]+(\d+(?:[.,]\d{1,2})?)$/);
    if(!m||m[1].length>256)fail('SKU_INPUT','Строка '+(i+1)+': нужны код товара и цена/сумма в рублях');
    const value=decimal(m[2]);
    if(value<=0n||seen.has(m[1]))fail('SKU_INPUT','Строка '+(i+1)+': значение должно быть положительным, код — уникальным');
    seen.add(m[1]);items.push({code:m[1],value:exact(value)});
    if(items.length>10000)fail('SKU_INPUT','Максимум 10 000 кодов');
  }
  if(!items.length)fail('SKU_INPUT','Вставьте список кодов и значений');
  return {mode,items};
}
export function calculateSkuDiscount(records,target,request,metadata={}) {
  if(!request||!Array.isArray(request.items)||!['price','total'].includes(request.mode))fail('SKU_INPUT','Некорректный запрос скидки');
  const canonical=parseSkuRequest(request.items.map(x=>x.code+'\t'+x.value).join('\n'),request.mode);
  if(JSON.stringify(canonical)!==JSON.stringify(request))fail('SKU_INPUT','Некорректный формат запроса скидки');
  const state=calculate(records,target,metadata), groups=new Map(), wanted=new Map(canonical.items.map(x=>[x.code,x.value])), items=[];
  for(const r of state.out){if(!groups.has(r.code))groups.set(r.code,[]);groups.get(r.code).push(r);}
  let sum=0n,cost=0n,before=0n,offsetTotal=0n;
  for(const [code,rows] of groups){
    const value=wanted.get(code), original=decimal(rows[0].price), qty=rows.reduce((s,r)=>s+decimal(r.qty),0n);
    const min=rows.reduce((s,r)=>BigInt(r.requiredPrice)>s?BigInt(r.requiredPrice):s,1n);
    let final=null, reason='Не запрошено', rounded=false;
    if(value!==undefined){
      const v=decimal(value), numerator=request.mode==='price'?v:original*qty-v*SCALE, divisor=request.mode==='price'?SCALE:qty*SCALE;
      const proposed=numerator<=0n?0n:(numerator+divisor-1n)/divisor;
      if(rows.some(r=>decimal(r.price)!==original))reason='Разные исходные цены у одного кода';
      else if(rows.some(r=>r.belowTarget)||proposed<min)reason='Недопустимая маржа; минимальная цена '+min+' ₽';
      else if(proposed*SCALE>=original)reason='Нет снижения цены или запрошено повышение';
      else {final=Number(proposed);rounded=request.mode==='price'?proposed*SCALE!==v:(original-proposed*SCALE)*qty!==v*SCALE;reason='OK · поартикулярная скидка'+(rounded?' · округлено вверх до рубля':'');}
      items.push({code,requested:value,qty:exact(qty),minimum:min.toString(),final,status:final===null?'rejected':rounded?'rounded':'applied',reason,applied:final===null?'0':exact((original-BigInt(final)*SCALE)*qty,12)});
    }
    for(const row of rows){
      if(final===null){row.discountUnchanged=true;row.changed=false;row.belowTarget=true;row.reason=reason;continue;}
      delete row.discountUnchanged;
      row.final=final;row.changed=true;row.belowTarget=false;row.reason=reason;
      const q=decimal(row.qty),offset=decimal(row.priceOffset),net=BigInt(final)*SCALE-offset;
      row.finalMargin=Number(net-decimal(row.cost))/Number(net)*100;
      sum+=BigInt(final)*SCALE*q;cost+=decimal(row.cost)*q;before+=decimal(row.price)*q;offsetTotal+=offset*q;
    }
  }
  for(const item of canonical.items)if(!groups.has(item.code))items.push({code:item.code,requested:item.value,qty:'0',minimum:null,final:null,status:'missing',reason:'Код не найден в заказе',applied:'0'});
  const netSum=sum-offsetTotal;
  return {...state,skuRequest:canonical,skuSummary:{items,applied:exact(before-sum,12),complete:items.every(x=>x.status==='applied')},
    summary:{sum:exact(sum,12),cost:exact(cost,12),profit:exact(netSum-cost,12),before:exact(before,12),beforeProfit:exact(before-offsetTotal-cost,12),margin:netSum?Number(netSum-cost)/Number(netSum)*100:0,priceOffsetTotal:exact(offsetTotal,12)}};
}
export function assertPriceRows(rows, target) {
  for (const row of rows) {
    if (!validPrice(row.final) || BigInt(row.final) * SCALE > decimal(row.price)) fail('EXPORT_PRICE', 'Экспорт заблокирован: цена должна быть целой, положительной и не выше исходной');
    const verified = calculateRow(row, target);
    if (verified.final !== row.final || verified.finalMargin !== row.finalMargin || verified.belowTarget !== row.belowTarget || verified.effectiveTarget !== row.effectiveTarget || verified.requiredPrice !== row.requiredPrice || verified.priceOffset !== row.priceOffset || verified.basisMode !== row.basisMode) fail('EXPORT_STALE', 'Экспорт заблокирован: результат не соответствует исходным данным');
  }
  return rows;
}
export function assertExport(state) {
  if (!state || state.errors?.length || !state.out?.length) fail('EXPORT_BLOCKED', 'Экспорт заблокирован: исправьте ошибки и выполните расчёт заново');
  if(typeof state.customerAPlus==='boolean' && (targetValue(state.target)<(state.customerAPlus?5000000n:15000000n)||state.out.some(row=>row.customerAPlus!==state.customerAPlus)))fail('EXPORT_STALE','Экспорт заблокирован: категория клиента или маржа не соответствует расчёту');
  if(state.skuRequest!==undefined){
    const v=calculateSkuDiscount(state.out,state.target,state.skuRequest,{file:state.file,customerAPlus:state.customerAPlus});
    const keys=['final','finalMargin','belowTarget','changed','discountUnchanged','effectiveTarget','requiredPrice','priceOffset','basisMode'];
    if(v.errors.length||v.out.length!==state.out.length||state.out.some((row,i)=>keys.some(k=>row[k]!==v.out[i][k]))||JSON.stringify(v.summary)!==JSON.stringify(state.summary)||JSON.stringify(v.skuSummary)!==JSON.stringify(state.skuSummary))fail('EXPORT_STALE','Экспорт заблокирован: поартикулярная скидка не соответствует исходным данным');
  } else if (state.discountRequest !== undefined) {
    const verified = calculateAdditionalDiscount(state.out, state.target, state.discountRequest, { file: state.file, customerAPlus:state.customerAPlus });
    const keys = ['final','finalMargin','belowTarget','changed','discountUnchanged','effectiveTarget','requiredPrice','priceOffset','basisMode'];
    if (verified.errors.length || verified.out.length !== state.out.length || state.out.some((row,i)=>keys.some(key=>row[key]!==verified.out[i][key])) ||
        JSON.stringify(verified.discountSummary)!==JSON.stringify(state.discountSummary) || JSON.stringify(verified.summary)!==JSON.stringify(state.summary)) fail('EXPORT_STALE','Экспорт заблокирован: дополнительная скидка не соответствует исходным данным');
  } else assertPriceRows(state.out, state.target);
  return state;
}

export function exportableRows(state) {
  assertExport(state);
  const rows = state.out.filter(row => !row.belowTarget);
  if (!rows.length) fail('EXPORT_EMPTY', 'Нет товаров с маржой не ниже установленного порога');
  return rows;
}
