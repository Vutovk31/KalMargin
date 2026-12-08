import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/core.js';
import { orderMetrics, compareScenarios, batchState, historyOverview, workspaceTarget, scenarioPresets } from '../src/workspace.js';
test('whole order scenarios preserve excluded prices and do not mutate active state',()=>{
 const input=[{code:'a',qty:2,price:200,cost:100},{code:'b',qty:1,price:100,cost:90},{code:'c',qty:1,price:200,cost:100,brand:'GIGANT'}];
 const s=calculate(input,'15'), original=JSON.stringify(s), rows=compareScenarios(s,['15','16','20']);
 assert.equal(rows[0].before,'700');assert.equal(rows[0].after,'461');assert.equal(rows[0].discount,'239');assert.equal(rows[0].excluded,1);
 assert.equal(rows[1].after,'465');assert.equal(rows[2].after,'475');
 assert.equal(JSON.stringify(s),original);assert.deepEqual(orderMetrics(s),Object.fromEntries(Object.entries(rows[0]).filter(([k])=>k!=='target')));
 assert.throws(()=>compareScenarios(s,['15','15']),/2 до 5/);
});
test('batch errors isolated and multi-sheet files rejected',()=>{
 assert.throws(()=>batchState({sheets:['a','b']},'15','test'),/Несколько листов/);
 assert.throws(()=>batchState({records:[{code:'a',qty:1,price:0,cost:1}]},'15','bad'),/Ошибок/);
 assert.equal(batchState({records:[{code:'a',qty:1,price:100,cost:50}],sheet:'Order'},'15','ok').out[0].final,59);
});

test('history overview is explicitly calculation-based, repeats not deduplicated',()=>{
 const e={order:'demo',count:3,eligible:2,summary:{before:'100.01',sum:'80'}};
 const r=historyOverview([e,e]);assert.equal(r.calculations,2);assert.equal(r.identifiedOrders,1);assert.equal(r.discount,'40.02');assert.equal(r.eligible,4);
});

test('workspace minimum 5 percent and five-point presets',()=>{
 assert.throws(()=>workspaceTarget('4.99'),/5%/);
 assert.equal(workspaceTarget('5'),5000000n);
 assert.deepEqual(scenarioPresets('15'),['5','10','15','20','25']);
 assert.deepEqual(scenarioPresets('5'),['5','10','15']);
 const state=calculate([{code:'a',qty:1,price:100,cost:50},{code:'b',qty:1,price:100,cost:50,brand:'INFORCE'}],'5');
 assert.equal(state.out[0].effectiveTarget,'5');assert.equal(state.out[1].effectiveTarget,'20');
 assert.throws(()=>compareScenarios(state,['4.99','10']),/5%/);
 assert.throws(()=>batchState({records:[{code:'a',qty:1,price:100,cost:50}]},'4.99','bad'),/5%/);
});
