import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';

describe('Money — module-as-namespace (Padrão D)', () => {
  it('module is importable via `import * as Money` (Padrão D smoke)', () => {
    const ns: Readonly<Record<string, unknown>> = Money;
    assert.equal(typeof ns.fromCents, 'function');
    assert.equal(typeof ns.add, 'function');
    assert.equal(typeof ns.subtract, 'function');
    assert.equal(typeof ns.equals, 'function');
    assert.equal(typeof ns.greaterThan, 'function');
  });

  it("does NOT expose a nested `Money` namespace-object (DON'T B§7)", () => {
    const ns: Readonly<Record<string, unknown>> = Money;
    assert.equal(ns.Money, undefined);
  });
});

describe('Money — ZERO constant (DO B§10 — identidade fixa via `immutable`)', () => {
  it('exposes ZERO as a constant (not a function)', () => {
    const ns: Readonly<Record<string, unknown>> = Money;
    assert.notEqual(ns.ZERO, undefined);
    assert.notEqual(typeof ns.ZERO, 'function');
  });

  it('ZERO has cents = 0', () => {
    const z = Money.ZERO;
    assert.equal(z.cents, 0);
  });

  it('ZERO is frozen (Object.isFrozen === true)', () => {
    const z = Money.ZERO;
    assert.equal(Object.isFrozen(z), true);
  });

  it("does NOT expose a `zero()` function (DON'T B§10 — identidade como função)", () => {
    const ns: Readonly<Record<string, unknown>> = Money;
    assert.equal(ns.zero, undefined);
  });
});

describe('Money — fromCents construction', () => {
  it('accepts zero', () => {
    const r = Money.fromCents(0);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value.cents, 0);
  });

  it('accepts any positive integer', () => {
    const r = Money.fromCents(15050);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value.cents, 15050);
  });

  it('rejects negative value', () => {
    const r = Money.fromCents(-1);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-negative-value');
  });

  it('rejects non-integer value', () => {
    const r = Money.fromCents(1.5);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-non-integer-value');
  });

  it('rejects NaN', () => {
    const r = Money.fromCents(Number.NaN);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-non-integer-value');
  });

  it('rejects Infinity', () => {
    const r = Money.fromCents(Number.POSITIVE_INFINITY);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-non-integer-value');
  });

  it('accepts Number.MAX_SAFE_INTEGER (inclusive limit)', () => {
    const r = Money.fromCents(Number.MAX_SAFE_INTEGER);
    assert.equal(isOk(r), true);
  });

  it('rejects values above Number.MAX_SAFE_INTEGER (IEEE 754 precision loss)', () => {
    const r = Money.fromCents(Number.MAX_SAFE_INTEGER + 1);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-exceeds-safe-integer');
  });

  it('rejects huge floats like 1e25 (precision already lost)', () => {
    const r = Money.fromCents(1e25);
    assert.equal(isErr(r), true);
    if (!r.ok) {
      assert.equal(
        r.error === 'money-exceeds-safe-integer' || r.error === 'money-non-integer-value',
        true,
      );
    }
  });

  it('returns a frozen object on success (Object.isFrozen === true)', () => {
    const r = Money.fromCents(100);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(Object.isFrozen(r.value), true);
  });

  it('frozen object rejects mutation attempts in strict mode', () => {
    const r = Money.fromCents(100);
    assert.equal(isOk(r), true);
    if (!r.ok) return;
    const m = r.value;
    assert.throws(() => {
      (m as { cents: number }).cents = 999;
    }, TypeError);
  });
});

describe('Money — add', () => {
  const c = (n: number): Money.Money => {
    const r = Money.fromCents(n);
    if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
    return r.value;
  };

  const sum = (a: Money.Money, b: Money.Money): Money.Money => {
    const r = Money.add(a, b);
    if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
    return r.value;
  };

  it('adds values correctly', () => {
    const a = c(100);
    const b = c(50);
    const result = sum(a, b);
    assert.equal(result.cents, 150);
  });

  it('returns a frozen Money object (DO B§10)', () => {
    const a = c(100);
    const b = c(50);
    const result = sum(a, b);
    assert.equal(Object.isFrozen(result), true);
  });

  it('is pure — does not mutate arguments', () => {
    const a = c(100);
    const b = c(50);
    Money.add(a, b);
    assert.equal(a.cents, 100);
    assert.equal(b.cents, 50);
  });

  it('is associative', () => {
    const a = c(13);
    const b = c(27);
    const ccc = c(40);
    const left = sum(sum(a, b), ccc);
    const right = sum(a, sum(b, ccc));
    assert.equal(left.cents, right.cents);
    assert.equal(left.cents, 80);
  });

  it('has ZERO as identity', () => {
    const a = c(742);
    const result = sum(a, Money.ZERO);
    assert.equal(result.cents, a.cents);
  });
});

describe('Money — subtract', () => {
  const c = (n: number): Money.Money => {
    const r = Money.fromCents(n);
    if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
    return r.value;
  };

  it('subtracts when b <= a', () => {
    const a = c(100);
    const b = c(30);
    const r = Money.subtract(a, b);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value.cents, 70);
  });

  it('returns a frozen Money object on success (DO B§10)', () => {
    const a = c(100);
    const b = c(30);
    const r = Money.subtract(a, b);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(Object.isFrozen(r.value), true);
  });

  it('accepts b equal to a (zero result)', () => {
    const a = c(100);
    const b = c(100);
    const r = Money.subtract(a, b);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value.cents, 0);
  });

  it('rejects when b > a', () => {
    const a = c(50);
    const b = c(100);
    const r = Money.subtract(a, b);
    assert.equal(isErr(r), true);
    if (!r.ok) assert.equal(r.error, 'money-negative-result');
  });

  it('subtracting ZERO is identity', () => {
    const a = c(742);
    const r = Money.subtract(a, Money.ZERO);
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value.cents, 742);
  });
});

describe('Money — comparisons', () => {
  const c = (n: number): Money.Money => {
    const r = Money.fromCents(n);
    if (!r.ok) throw new Error(`test fixture broken: ${r.error}`);
    return r.value;
  };

  it('equals returns true for equal values', () => {
    assert.equal(Money.equals(c(100), c(100)), true);
  });

  it('equals returns false for different values', () => {
    assert.equal(Money.equals(c(100), c(101)), false);
  });

  it('greaterThan returns true when a > b', () => {
    assert.equal(Money.greaterThan(c(100), c(50)), true);
  });

  it('greaterThan returns false when a < b', () => {
    assert.equal(Money.greaterThan(c(50), c(100)), false);
  });

  it('greaterThan returns false when a = b', () => {
    assert.equal(Money.greaterThan(c(100), c(100)), false);
  });
});
