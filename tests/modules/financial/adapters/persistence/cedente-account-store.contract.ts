import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import type { CedenteAccountStore } from '#src/modules/financial/application/ports/cedente-account-store.ts';
import type { CedenteAccount } from '#src/modules/financial/domain/cedente/types.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import {
  create,
  close,
  softDelete,
} from '#src/modules/financial/domain/cedente/cedente-account.ts';

export const CONTRACT_AGENCY = '9001';

export const CONTRACT_CONVENIO_PREFIX = '91';

let naturalKeySeq = 0;

const buildAccount = (
  over: Readonly<{ nextNsa?: number; convenio?: string }> = {},
): CedenteAccount => {
  naturalKeySeq += 1;
  const r = create({
    id: CedenteAccountId.generate(),
    bankCode: '237',
    agency: CONTRACT_AGENCY,
    accountNumber: `7700${String(naturalKeySeq).padStart(2, '0')}`,
    accountDigit: '4',
    convenio:
      over.convenio ?? `${CONTRACT_CONVENIO_PREFIX}${String(naturalKeySeq).padStart(4, '0')}`,
    document: '12345678000190',
    nickname: 'Conta do contrato',
    ...(over.nextNsa !== undefined ? { nextNsa: over.nextNsa } : {}),
  });
  if (!r.ok) throw new Error(`test setup: cedente (${r.error})`);
  return r.value;
};

export type CedenteAccountStoreSetup = Readonly<{
  store: CedenteAccountStore;
  reset: () => Promise<void>;
}>;

export const cedenteAccountStoreContract = (
  label: string,
  make: () => CedenteAccountStoreSetup | Promise<CedenteAccountStoreSetup>,
): void => {
  describe(`CedenteAccountStore (contrato) — ${label}`, () => {
    let store: CedenteAccountStore;

    beforeEach(async () => {
      const built = await make();
      store = built.store;
      await built.reset();
    });

    const seed = async (
      over: Readonly<{ nextNsa?: number; convenio?: string }> = {},
      status: 'Active' | 'Closed' = 'Active',
    ) => {
      const built = buildAccount(over);
      const account = status === 'Closed' ? close(built) : { ok: true as const, value: built };
      assert.ok(isOk(account));
      assert.ok(isOk(await store.create(account.value)));

      const found = await store.findById(account.value.id);
      assert.ok(isOk(found) && found.value !== null);
      return found.value;
    };

    it('create insere a conta nova e findById devolve o snapshot, inclusive o NSA inicial', async () => {
      const account = buildAccount({ nextNsa: 4 });
      assert.ok(isOk(await store.create(account)));

      const found = await store.findById(account.id);
      assert.ok(isOk(found) && found.value !== null);
      assert.equal(found.value.id, account.id);
      assert.equal(found.value.agency, CONTRACT_AGENCY);
      assert.equal(found.value.status, 'Active');
      assert.equal(found.value.nextNsa, 4);
    });

    it('create recusa conta nova com a chave natural de outra conta viva, sem alterar a existente', async () => {
      const existing = await seed();

      const twin = create({ ...existing, id: CedenteAccountId.generate(), nickname: 'gêmea' });
      assert.ok(isOk(twin));
      assert.deepEqual(await store.create(twin.value), {
        ok: false,
        error: 'cedente-account-duplicate',
      });

      const foundTwin = await store.findById(twin.value.id);
      assert.ok(isOk(foundTwin));
      assert.equal(foundTwin.value, null);
      const foundExisting = await store.findById(existing.id);
      assert.ok(isOk(foundExisting));
      assert.deepEqual(foundExisting.value, existing);
    });

    it('create recusa id já gravado e não altera a conta existente', async () => {
      const existing = await seed();

      const sameId = await store.create({
        ...existing,
        accountNumber: '779999',
        nickname: 'mesmo id',
      });
      assert.deepEqual(sameId, { ok: false, error: 'cedente-account-duplicate' });

      const found = await store.findById(existing.id);
      assert.ok(isOk(found));
      assert.deepEqual(found.value, existing);
    });

    it('save em id que nunca foi criado devolve not-found e não grava a conta', async () => {
      const account = buildAccount();

      assert.deepEqual(await store.save(account), {
        ok: false,
        error: 'cedente-account-not-found',
      });

      const found = await store.findById(account.id);
      assert.ok(isOk(found));
      assert.equal(found.value, null);
    });

    it('#995: findByNaturalKey acha a conta escrita de outro jeito — comparação CANÔNICA', async () => {
      const account = buildAccount({ convenio: `${CONTRACT_CONVENIO_PREFIX}7001` });
      assert.ok(isOk(await store.create(account)));

      const found = await store.findByNaturalKey({
        bankCode: String(Number(account.bankCode)),
        agency: account.agency,
        accountNumber: `00${account.accountNumber}`,
        accountDigit: account.accountDigit,
      });

      assert.ok(isOk(found));
      assert.notEqual(found.value, null, 'a duplicata escrita de outro jeito não foi encontrada');
      if (found.value !== null) assert.equal(found.value.id, account.id);
    });

    it('#995: findByNaturalKey NÃO acha conta de outra agência', async () => {
      const account = buildAccount({ convenio: `${CONTRACT_CONVENIO_PREFIX}7002` });
      assert.ok(isOk(await store.create(account)));

      const found = await store.findByNaturalKey({
        bankCode: account.bankCode,
        agency: '8888',
        accountNumber: account.accountNumber,
        accountDigit: account.accountDigit,
      });

      assert.ok(isOk(found));
      assert.equal(found.value, null);
    });

    it('save em id existente atualiza os campos editáveis', async () => {
      const account = await seed();

      const closed = close({ ...account, nickname: 'apelido novo' });
      assert.ok(isOk(closed));
      assert.ok(isOk(await store.save(closed.value)));

      const found = await store.findById(account.id);
      assert.ok(isOk(found) && found.value !== null);
      assert.equal(found.value.status, 'Closed');
      assert.equal(found.value.nickname, 'apelido novo');
    });

    it('save em id existente preserva TODOS os campos, não só os que alguém lembrou de listar', async () => {
      const account = await seed();

      const edited: CedenteAccount = {
        ...account,
        agencyDigit: '7',
        nickname: 'apelido novo',
        bankName: 'BANCO NOVO',
        convenio: '123456',
        typeLabel: 'Rótulo novo',
      };
      assert.ok(isOk(await store.save(edited)));

      const found = await store.findById(account.id);
      assert.ok(isOk(found) && found.value !== null);
      assert.deepEqual(found.value, edited, 'algum campo do agregado não sobreviveu ao UPDATE');
    });

    it('save recusa levar a conta A para a chave natural da conta B viva, sem alterar nenhuma das duas', async () => {
      const a = await seed();
      const b = await seed();

      const moved = await store.save({
        ...a,
        accountNumber: b.accountNumber,
        nickname: 'A editada',
      });
      assert.deepEqual(moved, { ok: false, error: 'cedente-account-duplicate' });

      const foundA = await store.findById(a.id);
      const foundB = await store.findById(b.id);
      assert.ok(isOk(foundA) && isOk(foundB));
      assert.deepEqual(foundA.value, a);
      assert.deepEqual(foundB.value, b);
    });

    it('save de conta excluída libera a chave natural para um cadastro novo', async () => {
      const closedAccount = await seed({}, 'Closed');
      const deleted = softDelete(closedAccount);
      assert.ok(isOk(deleted));
      assert.ok(isOk(await store.save(deleted.value)));

      const found = await store.findById(closedAccount.id);
      assert.ok(isOk(found) && found.value !== null);
      assert.equal(found.value.status, 'Deleted');

      const recreated = create({ ...closedAccount, id: CedenteAccountId.generate() });
      assert.ok(isOk(recreated));
      assert.ok(isOk(await store.create(recreated.value)));
    });

    it('save com snapshot obsoleto não alcança a sequência (o lost update ficou impossível)', async () => {
      const staleSnapshot = await seed();

      const allocated = await store.allocateNsa(staleSnapshot.id);
      assert.ok(isOk(allocated));
      assert.equal(allocated.value, 1, 'convênio novo começa no mínimo da faixa');

      assert.ok(isOk(await store.save({ ...staleSnapshot, nickname: 'apelido novo' })));

      const found = await store.findById(staleSnapshot.id);
      assert.ok(isOk(found) && found.value !== null);
      assert.equal(found.value.nickname, 'apelido novo', 'a edição normal foi persistida');

      const next = await store.allocateNsa(staleSnapshot.id);
      assert.ok(isOk(next));
      assert.equal(next.value, 2, 'um `save` reposicionou a sequência do convênio');
    });

    it('save não move a sequência nem quando o snapshot traz um NSA deliberadamente diferente', async () => {
      const account = await seed();

      assert.ok(isOk(await store.save({ ...account, nextNsa: 40 })));
      assert.ok(isOk(await store.save({ ...account, nextNsa: 2 })));

      const persisted = await store.findById(account.id);
      assert.ok(isOk(persisted) && persisted.value !== null);
      assert.equal(persisted.value.nextNsa, account.nextNsa, 'o UPDATE do save gravou next_nsa');

      const next = await store.allocateNsa(account.id);
      assert.ok(isOk(next));
      assert.equal(next.value, 1, 'um `save` moveu a sequência do convênio');
    });

    it('allocateNsa devolve o número corrente e avança a sequência persistida', async () => {
      const account = await seed();

      const first = await store.allocateNsa(account.id);
      assert.ok(isOk(first));
      assert.equal(first.value, 1);

      const second = await store.allocateNsa(account.id);
      assert.ok(isOk(second));
      assert.equal(second.value, 2, 'a sequência não avançou entre as duas alocações');
    });

    it('allocateNsa em chamadas sucessivas nunca repete o número', async () => {
      const account = await seed();
      const allocated: number[] = [];

      for (let i = 0; i < 5; i += 1) {
        const r = await store.allocateNsa(account.id);
        assert.ok(isOk(r));
        allocated.push(r.value);
      }

      assert.deepEqual(allocated, [1, 2, 3, 4, 5]);
      assert.equal(new Set(allocated).size, 5);
    });

    it('allocateNsa em conta inexistente devolve not-found, não zero', async () => {
      const r = await store.allocateNsa(CedenteAccountId.generate());
      assert.ok(isErr(r));
      assert.equal(r.error, 'cedente-account-not-found');
    });

    it('CA1: contas do MESMO convênio compartilham a sequência — números distintos e crescentes', async () => {
      const convenio = '918002';
      const first = await seed({ convenio });
      const second = await seed({ convenio });

      const a = await store.allocateNsa(first.id);
      const b = await store.allocateNsa(second.id);
      assert.ok(isOk(a) && isOk(b));

      assert.equal(a.value, 1);
      assert.equal(b.value, 2, 'a conta irmã reemitiu o número — é o defeito da #943');
      assert.notEqual(a.value, b.value, 'NSA repetido sob o mesmo contrato é retransmissão');
    });

    it('CA2: convênios distintos mantêm sequências independentes', async () => {
      const here = await seed({ convenio: '918003' });
      const there = await seed({ convenio: '918004' });

      const a = await store.allocateNsa(here.id);
      const b = await store.allocateNsa(there.id);
      assert.ok(isOk(a) && isOk(b));

      assert.equal(a.value, 1);
      assert.equal(b.value, 1, 'o primeiro número de um contrato gastou o do outro');
    });

    it('allocateNsa em conta encerrada não aloca e não queima número do convênio', async () => {
      const convenio = '918001';
      const closed = await seed({ convenio }, 'Closed');
      const active = await seed({ convenio });

      const r = await store.allocateNsa(closed.id);
      assert.ok(isErr(r));
      assert.equal(r.error, 'cedente-account-not-active');

      const next = await store.allocateNsa(active.id);
      assert.ok(isOk(next));
      assert.equal(next.value, 1, 'a conta encerrada queimou um número do convênio');
    });
  });
};
