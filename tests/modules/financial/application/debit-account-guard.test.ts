import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { err, ok } from '#src/shared/primitives/result.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { ensureDebitAccountUsable } from '#src/modules/financial/application/debit-account-guard.ts';
import type { CedenteAccountStore } from '#src/modules/financial/application/ports/cedente-account-store.ts';
import * as CedenteAccount from '#src/modules/financial/domain/cedente/cedente-account.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type { CedenteAccountStatus } from '#src/modules/financial/domain/cedente/types.ts';

const ACCOUNT = '22222222-2222-4222-8222-222222222222';

const storeWith = async (status: CedenteAccountStatus): Promise<CedenteAccountStore> => {
  const store = createInMemoryCedenteAccountStore();
  const id = CedenteAccountId.rehydrate(ACCOUNT);
  if (!id.ok) throw new Error('test setup: account id');
  const account = CedenteAccount.create({
    id: id.value,
    bankCode: '237',
    agency: '0001',
    accountNumber: '111111',
    accountDigit: '1',
    convenio: '000000',
    document: '12345678000190',
    status,
  });
  if (!account.ok) throw new Error(`test setup: account ${account.error}`);
  await store.create(account.value);
  return store;
};

describe('ensureDebitAccountUsable', () => {
  it('lançamento sem conta-débito passa', async () => {
    const store = createInMemoryCedenteAccountStore();

    assert.deepEqual(await ensureDebitAccountUsable(store, null), ok(undefined));
  });

  it('conta ativa passa', async () => {
    assert.deepEqual(
      await ensureDebitAccountUsable(await storeWith('Active'), ACCOUNT),
      ok(undefined),
    );
  });

  it('conta encerrada é recusada', async () => {
    assert.deepEqual(
      await ensureDebitAccountUsable(await storeWith('Closed'), ACCOUNT),
      err('cedente-account-closed'),
    );
  });

  it('conta fora do cadastro ou com referência ilegível não existe', async () => {
    const store = createInMemoryCedenteAccountStore();

    for (const ref of [ACCOUNT, 'conta-ilegivel']) {
      assert.deepEqual(
        await ensureDebitAccountUsable(store, ref),
        err('cedente-account-not-found'),
      );
    }
  });

  it('falha do cadastro sobe como falha, não como conta inexistente', async () => {
    const store: CedenteAccountStore = {
      ...createInMemoryCedenteAccountStore(),
      findById: async () => Promise.resolve(err('cedente-account-store-unavailable')),
    };

    assert.deepEqual(
      await ensureDebitAccountUsable(store, ACCOUNT),
      err('cedente-account-store-unavailable'),
    );
  });
});
