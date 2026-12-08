import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { type Result, err, ok } from '#src/shared/index.ts';
import { createCedenteAccount } from '#src/modules/financial/application/use-cases/create-cedente-account.ts';

const baseInput = (over: Record<string, unknown> = {}) => ({
  bankCode: '237',
  bankName: 'Bradesco',
  type: 'corrente',
  agency: '1234',
  accountNumber: '567890',
  accountDigit: '1',
  document: '12345678000190',
  nickname: 'Conta principal',
  ...over,
});

const fakeStore = (opts: { duplicate?: boolean; lostRace?: boolean } = {}) => {
  const created: unknown[] = [];
  const saved: unknown[] = [];
  const store = {
    findByNaturalKey: (): Promise<Result<unknown, never>> =>
      Promise.resolve(ok(opts.duplicate === true ? { id: 'existing' } : null)),
    create: (a: unknown): Promise<Result<void, 'cedente-account-duplicate'>> => {
      if (opts.lostRace === true) return Promise.resolve(err('cedente-account-duplicate'));
      created.push(a);
      return Promise.resolve(ok(undefined));
    },
    save: (a: unknown): Promise<Result<void, never>> => {
      saved.push(a);
      return Promise.resolve(ok(undefined));
    },
    findById: (): Promise<Result<unknown, never>> => Promise.resolve(ok(null)),
    list: (): Promise<Result<readonly unknown[], never>> => Promise.resolve(ok([])),
  };
  return { store, created, saved };
};

describe('financial/application/create-cedente-account (019) — W0 RED', () => {
  it('CA-US1: cria conta válida → ok com id; persiste', async () => {
    const { store, created } = fakeStore();
    const r = await createCedenteAccount({ cedenteStore: store } as never)(baseInput());
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(typeof (r.value as { id: string }).id, 'string');
    assert.equal(created.length, 1);
  });

  it('a conta nova é gravada por create, nunca por save', async () => {
    const { store, created, saved } = fakeStore();
    await createCedenteAccount({ cedenteStore: store } as never)(baseInput());
    assert.equal(created.length, 1);
    assert.equal(saved.length, 0);
  });

  it('CA-US1/FR-016: conta duplicada (mesma chave natural) → cedente-account-duplicate', async () => {
    const { store, created } = fakeStore({ duplicate: true });
    const r = await createCedenteAccount({ cedenteStore: store } as never)(baseInput());
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-duplicate');
    assert.equal(created.length, 0);
  });

  it('a criação que perde a corrida pela chave natural devolve cedente-account-duplicate', async () => {
    const { store } = fakeStore({ lostRace: true });
    const r = await createCedenteAccount({ cedenteStore: store } as never)(baseInput());
    assert.deepEqual(r, { ok: false, error: 'cedente-account-duplicate' });
  });

  it('CA-US1: type inválido → invalid-account-type', async () => {
    const { store } = fakeStore();
    const r = await createCedenteAccount({ cedenteStore: store } as never)(
      baseInput({ type: 'salario' }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'invalid-account-type');
  });

  it('CA-US4: saldo de abertura sem data → opening-balance-requires-date', async () => {
    const { store } = fakeStore();
    const r = await createCedenteAccount({ cedenteStore: store } as never)(
      baseInput({ openingBalanceCents: '150000' }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'opening-balance-requires-date');
  });
});
