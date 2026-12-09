// The cardio plan: short first week, then 20 minutes, 5 more every two weeks, capped at 30.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../js/rules.js';
import { plan as base } from '../js/plan.js';

const FROM = '2026-12-10';
const plan = { cardioFrom: FROM };
const day = (n) => rules.addDays(FROM, n);

test('the first week is the short one, and so is any day before the plan began', () => {
  assert.equal(rules.cardioMinutes(plan, day(0)), 10);
  assert.equal(rules.cardioMinutes(plan, day(6)), 10);
  assert.equal(rules.cardioMinutes(plan, day(-3)), 10);
  assert.equal(rules.cardioMinutes({}, day(30)), 10); // not begun yet
  assert.ok(rules.firstWeek(plan, day(6)));
  assert.ok(!rules.firstWeek(plan, day(7)));
});

test('then 20 minutes, 5 more every two weeks, and it stops at 30', () => {
  const at = (weeks) => rules.cardioMinutes(plan, day(weeks * 7));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 40].map(at), [20, 20, 25, 25, 30, 30, 30, 30]);
});

test('a Minimum day always gets the short one', () => {
  assert.equal(rules.cardioMinutes(plan, day(60), true), 10);
});

test('planFrom keeps a real start day and drops anything else', () => {
  assert.equal(rules.planFrom(base, { cardioFrom: FROM }).cardioFrom, FROM);
  for (const bad of ['2026-13-40', 'tomorrow', 5, null, {}]) assert.equal(rules.planFrom(base, { cardioFrom: bad }).cardioFrom, undefined);
});

test('totals count real entries only, over the days asked for', () => {
  const days = {
    [day(0)]: { cardio: [{ type: 'Bike', minutes: 20 }, { type: 'Bike', minutes: 'x' }, null] },
    [day(1)]: { cardio: [{ type: 'Treadmill walk', minutes: 15 }] },
    [day(5)]: { cardio: [{ type: 'Bike', minutes: 99 }] },
    [day(2)]: { cardio: 'broken' },
  };
  assert.deepEqual(rules.cardioTotals(days, day(0), day(3)), { sessions: 2, minutes: 35 });
  assert.deepEqual(rules.cardioTotals({}, day(0), day(3)), { sessions: 0, minutes: 0 });
});
