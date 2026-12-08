import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { decimal, exact, calculateRow, calculate, assertExport, DEFAULT_TARGET, targetValue } from '../src/core.js';
const row = (price = '650.55', cost = '495.123456', qty = '1.5') => ({ code: '001', sourceRow: 2, price, cost, qty });
test('default 15%; exact fractional cost, quantity and summaries', () => {
  assert.equal(DEFAULT_TARGET, '15');
  const s = calculate([row()], DEFAULT_TARGET);
  assert.equal(s.out[0].final, 584);
  assert.equal(s.out[0].cost, '495.123456');
  assert.equal(s.summary.sum, '876');
  assert.equal(s.summary.cost, '742.685184');
  assert.equal(s.summary.profit, '133.314816');
  assertExport(s);
});
test('whole-ruble boundaries, zero cost, equality, negative margin and extremes', () => {
  for (const [price, cost, target, final, risk] of [
    ['1.999999', '2', '0', 1, true], ['1', '0', '99.99', 1, true],
    ['650.55', '495', '15', 584, false], ['100', '85', '15', 100, true],
    ['80.99', '100', '15', 80, true], ['100', '85.000001', '15', 100, true],
    ['1000000000000', '100000000', '99.99', 1000000000000, true],
    ['100', '0.000001', '0', 2, false]
  ]) {
    const result = calculateRow(row(price, cost), target);
    assert.equal(result.final, final); assert.equal(result.belowTarget, risk);
  }
  assert.throws(() => calculateRow(row('0.999999', '0'), '15'), /ниже 1/);
});
test('blank, ambiguous and excessive precision numbers rejected, locale numbers accepted', () => {
  for (const bad of ['', ' ', null, undefined, NaN, Infinity, true, '1.2.3', '0x10', '1e2', '1,234,56', '1.0000001', '1000000000001']) assert.throws(() => decimal(bad));
  assert.equal(exact(decimal('1\u202f234,567890 ₽')), '1234.56789');
  assert.equal(exact(decimal(1e-6)), '0.000001');
  assert.throws(() => decimal(1e-7));
  for (const bad of ['100', '-1', '15.001', '', '99.999']) assert.throws(() => targetValue(bad));
  for (const values of [row('-1'), row('1', '-1'), row('1', '0', '0'), row('1', '0', '1000001')]) assert.throws(() => calculateRow(values, '15'));
});
test('property: exact no-increase, positive integer, feasibility, minimality and margin', () => {
  fc.assert(fc.property(fc.integer({ min: 1000000, max: 2000000000 }), fc.integer({ min: 0, max: 2000000000 }), fc.integer({ min: 0, max: 9999 }), (p, c, basis) => {
    const price = exact(BigInt(p)), cost = exact(BigInt(c));
    const result = calculateRow(row(price, cost), String(basis / 100));
    const denominator = 100000000n - BigInt(basis) * 10000n;
    assert.ok(Number.isSafeInteger(result.final) && result.final >= 1);
    assert.ok(BigInt(result.final) * 1000000n <= BigInt(p));
    const cap = BigInt(Math.floor(p / 1000000));
    const feasible = cap >= 2n && (cap - 1n) * denominator >= BigInt(c) * 100n;
    assert.equal(result.belowTarget, !feasible);
    if (feasible) {
      assert.ok(BigInt(result.final) * denominator >= BigInt(c) * 100n);
      assert.ok(BigInt(result.final - 1) * denominator >= BigInt(c) * 100n);
      if (result.final > 2) assert.ok(BigInt(result.final - 2) * denominator < BigInt(c) * 100n);
    }
    assert.ok(Math.abs(result.finalMargin - (result.final - c / 1e6) / result.final * 100) < 1e-8);
  }), { numRuns: 10000, seed: 20261030 });
});
test('partial invalid results block exports; corrupted prices cannot escape', () => {
  const s = calculate([row(), row('0.99', '0')], '15');
  assert.equal(s.errors.length, 1); assert.throws(() => assertExport(s));
  for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 651, 582, 583]) {
    const state = calculate([row()], '15'); state.out[0].final = bad;
    assert.throws(() => assertExport(state));
  }
});

test('brand floors, higher user targets, whole rubles and export eligibility', () => {
  for (const input of [{ brand: 'gigant' }, { name: 'Inforce Инструмент' }, { brand: 'other', name: 'GIGANT Лом' }]) {
    for (const target of ['0', '15', '20', '25']) {
      const r = calculateRow({ ...row('1467.99', '1045', '1'), ...input }, target);
      assert.equal(r.effectiveTarget, target === '25' ? '25' : '20');
      assert.equal(r.final, target === '25' ? 1395 : 1308);
      assert.equal(r.belowTarget, false);
    }
  }
  assert.equal(calculateRow({ ...row(), name: 'GIGANTIC tool' }, '15').effectiveTarget, '15');
  const s = calculate([{ ...row('1818', '1601.34', '1'), code: 'ordinary' }, { ...row('1467', '1045', '1'), name: 'Gigant Лом' }], '15');
  assert.equal(s.out[0].belowTarget, true);
  assert.equal(s.summary.sum, '1308'); assert.equal(s.summary.cost, '1045');
  assert.equal(s.summary.before, '1467');
  const boundary = calculateRow({ ...row('100', '80.000001', '1'), brand: 'INFORCE' }, '15');
  assert.equal(boundary.belowTarget, true); // Do not use rounded display percentages.
});

test('margin reserve applies above ordinary and protected brand floors and keeps integer +1', () => {
  const r = calculateRow({ ...row('10000', '8000', '1'), name: 'Gigant tool' }, '15', '0.5');
  assert.equal(r.effectiveTarget, '20.5');
  assert.equal(r.final, 10000); assert.equal(r.belowTarget, true);
  const s = calculate([{ ...row('12000', '8000', '1'), name: 'Gigant tool' }, row('12000', '8000', '1')], '15', { reserve: '0.5' });
  assert.equal(s.out[0].final, 10064); assert.equal(s.out[1].final, 9469);
  assert.equal(s.out[0].baseTarget, '20'); assert.equal(s.out[1].effectiveTarget, '15.5');
  assertExport(s); s.reserve = '0'; assert.throws(() => assertExport(s));
  assert.throws(() => calculate([], '15', { reserve: '5.01' }));
});
