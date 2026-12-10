import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/core.js';
import { orderMetrics, compareScenarios, batchState, historyOverview, workspaceTarget, scenarioPresets } from '../src/workspace.js';
test('whole order scenarios preserve excluded prices and do not mutate active state',()=>{
 const input=[{code:'a',qty:2,price:200,cost:100},{code:'b',qty:1,price:100,cost:90},{code:'c',qty:1,price:200,cost:100,brand:'GIGANT'}];
 const s=calculate(input,'15'), original=JSON.stringify(s), rows=compareScenarios(s,['15','16','20']);
 assert.equal(rows[0].before,'700');assert.equal(rows[0].after,'464');assert.equal(rows[0].discount,'236');assert.equal(rows[0].excluded,1);
 assert.equal(rows[1].after,'468');assert.equal(rows[2].after,'478');
 assert.equal(JSON.stringify(s),original);assert.deepEqual(orderMetrics(s),Object.fromEntries(Object.entries(rows[0]).filter(([k])=>k!=='target')));
 assert.throws(()=>compareScenarios(s,['15','15']),/2 до 5/);
});
test('batch errors isolated and multi-sheet files rejected',()=>{
 assert.throws(()=>batchState({sheets:['a','b']},'15','test'),/Несколько листов/);
 assert.throws(()=>batchState({records:[{code:'a',qty:1,price:0,cost:1}]},'15','bad'),/Ошибок/);
 assert.equal(batchState({records:[{code:'a',qty:1,price:100,cost:50}],sheet:'Order'},'15','ok').out[0].final,60);
});

test('history overview is explicitly calculation-based, repeats not deduplicated',()=>{
 const e={order:'demo',count:3,eligible:2,summary:{before:'100.01',sum:'80'}};
 const r=historyOverview([e,e]);assert.equal(r.calculations,2);assert.equal(r.identifiedOrders,1);assert.equal(r.discount,'40.02');assert.equal(r.eligible,4);
});

test('workspace minimum 15 percent and five-point presets',()=>{
 assert.throws(()=>workspaceTarget('14.99'),/15%/);
 assert.equal(workspaceTarget('15'),15000000n);
 assert.deepEqual(scenarioPresets('15'),['15','20','25']);
 assert.deepEqual(scenarioPresets('5',true),['5','10','15']);
 const state=calculate([{code:'a',qty:1,price:100,cost:50},{code:'b',qty:1,price:100,cost:50,brand:'INFORCE'}],'10');
 assert.equal(state.out[0].effectiveTarget,'10');assert.equal(state.out[1].effectiveTarget,'20');
 assert.throws(()=>compareScenarios(state,['14.99','15']),/15%/);
 assert.throws(()=>batchState({records:[{code:'a',qty:1,price:100,cost:50}]},'14.99','bad'),/15%/);
});
