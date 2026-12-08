import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk, isErr } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as NonZeroMoney from '#src/shared/kernel/non-zero-money.ts';

const money = (cents: number): Money.Money => {
  const r = Money.fromCents(cents);
  if (!r.ok) throw new Error(`fixture broken: ${r.error}`);
  return r.value;
};

describe('NonZeroMoney.from — happy path (CA1/CA2)', () => {
  it('retorna ok para cents > 0 (positivo)', () => {
    const m = money(500_000);
    const r = NonZeroMoney.from(m);
    assert.equal(isOk(r), true, 'NonZeroMoney.from deve retornar ok para cents > 0');
    if (!r.ok) return;
    assert.equal(r.value.cents, 500_000, 'cents deve ser preservado no NonZeroMoney');
  });

  it('retorna ok para cents = 1 (valor mínimo válido)', () => {
    const m = money(1);
    const r = NonZeroMoney.from(m);
    assert.equal(isOk(r), true, 'NonZeroMoney.from deve retornar ok para cents = 1');
    if (!r.ok) return;
    assert.equal(r.value.cents, 1);
  });

  it('retorna ok para cents = Number.MAX_SAFE_INTEGER (valor máximo válido de Money)', () => {
    const m = money(Number.MAX_SAFE_INTEGER);
    const r = NonZeroMoney.from(m);
    assert.equal(isOk(r), true, 'NonZeroMoney.from deve retornar ok para MAX_SAFE_INTEGER');
  });
});

describe('NonZeroMoney.from — rejeições (CA2)', () => {
  it("retorna err('money-must-be-non-zero') para cents === 0", () => {
    const m = Money.ZERO;
    const r = NonZeroMoney.from(m);
    assert.equal(isErr(r), true, 'NonZeroMoney.from deve rejeitar Money.ZERO');
    if (r.ok) return;
    assert.equal(r.error, 'money-must-be-non-zero', "erro deve ser 'money-must-be-non-zero'");
  });
});

describe('NonZeroMoney — polimorfismo com Money (CA5)', () => {
  it('NonZeroMoney é compatível com Money em widening — Money.add aceita NonZeroMoney sem cast', () => {
    const nonZeroR = NonZeroMoney.from(money(300_000));
    assert.equal(isOk(nonZeroR), true, 'fixture broken: NonZeroMoney.from deve retornar ok');
    if (!nonZeroR.ok) return;
    const nonZero = nonZeroR.value;
    const other = money(200_000);

    const sum = Money.add(nonZero, other);

    assert.equal(
      sum.ok && sum.value.cents,
      500_000,
      'Money.add(nonZero, money) deve somar os cents',
    );
  });

  it('NonZeroMoney + NonZeroMoney via Money.add produz Money válido', () => {
    const r1 = NonZeroMoney.from(money(100_000));
    const r2 = NonZeroMoney.from(money(250_000));
    assert.equal(isOk(r1), true);
    assert.equal(isOk(r2), true);
    if (!r1.ok || !r2.ok) return;

    const sum = Money.add(r1.value, r2.value);

    assert.equal(sum.ok && sum.value.cents, 350_000);
  });

  it('Money.equals aceita NonZeroMoney sem cast (widening automático)', () => {
    const nonZeroR = NonZeroMoney.from(money(500_000));
    assert.equal(isOk(nonZeroR), true);
    if (!nonZeroR.ok) return;
    const nonZero = nonZeroR.value;
    const other = money(500_000);

    const result = Money.equals(nonZero, other);

    assert.equal(result, true, 'Money.equals deve funcionar com NonZeroMoney via widening');
  });

  it('TS bloqueia atribuição direta Money → NonZeroMoney (widening reverso — CA5 tipo)', () => {
    const m = money(500_000);

    // @ts-expect-error
    const _nzm: NonZeroMoney.NonZeroMoney = m;
    void _nzm;

    assert.ok(
      true,
      'verificação estática: @ts-expect-error garante que atribuição direta é bloqueada em compile time',
    );
  });
});
