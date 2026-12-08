import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { eq, like } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.drizzle.ts';
import {
  finCedenteAccounts,
  finConvenioNsa,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import {
  create,
  close,
  softDelete,
} from '#src/modules/financial/domain/cedente/cedente-account.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';
import {
  CONTRACT_AGENCY,
  CONTRACT_CONVENIO_PREFIX,
  cedenteAccountStoreContract,
} from './cedente-account-store.contract.ts';

/**
 * Agência PRÓPRIA deste arquivo — o recorte que permite limpar na entrada sem tocar os irmãos, do
 * mesmo jeito que o contrato usa a `CONTRACT_AGENCY` para o espaço de chave dele.
 */
const OWN_AGENCY = '4321';

const OWN_CONVENIO_PREFIX = '92';

let naturalKeySeq = 0;
const buildAccount = (over: Readonly<{ nextNsa?: number; convenio?: string }> = {}) => {
  naturalKeySeq += 1;
  const r = create({
    id: CedenteAccountId.generate(),
    bankCode: '237',
    agency: OWN_AGENCY,
    accountNumber: `9900${String(naturalKeySeq).padStart(2, '0')}`,
    accountDigit: '7',
    convenio: over.convenio ?? `${OWN_CONVENIO_PREFIX}${String(naturalKeySeq).padStart(4, '0')}`,
    document: '12345678000190',
    ...(over.nextNsa !== undefined ? { nextNsa: over.nextNsa } : {}),
  });
  if (!r.ok) throw new Error(`test setup: cedente (${r.error})`);
  return r.value;
};

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write('[financial:nsa-allocation] MYSQL_INTEGRATION não definido — pulando.\n');
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('Alocação de NSA — Drizzle + MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 8 });
      if (!r.ok) throw new Error(`[financial:nsa-allocation] Falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    beforeEach(async () => {
      await handle.db.delete(finCedenteAccounts).where(eq(finCedenteAccounts.agency, OWN_AGENCY));
      await handle.db
        .delete(finConvenioNsa)
        .where(like(finConvenioNsa.convenio, `${OWN_CONVENIO_PREFIX}%`));
    });

    after(async () => {
      await handle?.close();
    });

    cedenteAccountStoreContract('Drizzle + MySQL', () => ({
      store: createDrizzleCedenteAccountStore(handle),
      reset: async () => {
        await handle.db
          .delete(finCedenteAccounts)
          .where(eq(finCedenteAccounts.agency, CONTRACT_AGENCY));
        await handle.db
          .delete(finConvenioNsa)
          .where(like(finConvenioNsa.convenio, `${CONTRACT_CONVENIO_PREFIX}%`));
      },
    }));

    it('DEZ alocações concorrentes produzem dez números DISTINTOS', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const account = buildAccount();
      assert.equal((await store.create(account)).ok, true);

      const results = await Promise.all(
        Array.from({ length: 10 }, async () => store.allocateNsa(account.id)),
      );

      const allocated = results.map((r) => {
        assert.ok(r.ok, `alocação falhou: ${r.ok ? '' : r.error}`);
        return r.value as number;
      });

      const distinct = new Set(allocated);
      assert.equal(distinct.size, 10, `NSA repetido entre concorrentes: ${allocated.join(',')}`);
      assert.deepEqual(
        [...allocated].sort((a, b) => a - b),
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      );

      const next = await store.allocateNsa(account.id);
      assert.ok(next.ok);
      assert.equal(next.value, 11);
    });

    it('CA3: alocações concorrentes de contas DIFERENTES do mesmo convênio não repetem número', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const convenio = `${OWN_CONVENIO_PREFIX}7788`;

      const accounts = Array.from({ length: 6 }, () => buildAccount({ convenio }));
      const creationDeadlocks = await countDeadlocksDuring(handle.db, async () => {
        const created = await Promise.all(accounts.map(async (account) => store.create(account)));
        assert.deepEqual(
          created.map((r) => (r.ok ? 'ok' : r.error)),
          accounts.map(() => 'ok'),
        );
      });
      assert.equal(creationDeadlocks, 0, 'a preparação das seis contas registrou deadlock');

      const results = await Promise.all(
        accounts.map(async (account) => store.allocateNsa(account.id)),
      );

      const allocated = results.map((r) => {
        assert.ok(r.ok, `alocação falhou: ${r.ok ? '' : r.error}`);
        return r.value as number;
      });

      assert.equal(
        new Set(allocated).size,
        accounts.length,
        `contas irmãs receberam o MESMO NSA: ${allocated.join(',')} — é o defeito da #943, e o banco lê retransmissão`,
      );
      assert.deepEqual(
        [...allocated].sort((a, b) => a - b),
        [1, 2, 3, 4, 5, 6],
        'a sequência do convênio tem de ser contínua entre as contas',
      );
    });

    it('CA2: contas de convênios distintos alocam em paralelo sem se gastar', async () => {
      const store = createDrizzleCedenteAccountStore(handle);

      const accounts = await Promise.all(
        Array.from({ length: 4 }, async (_unused, i) => {
          const account = buildAccount({ convenio: `${OWN_CONVENIO_PREFIX}66${String(i)}0` });
          assert.equal((await store.create(account)).ok, true);
          return account;
        }),
      );

      const results = await Promise.all(
        accounts.map(async (account) => store.allocateNsa(account.id)),
      );

      for (const r of results) {
        assert.ok(r.ok);
        assert.equal(r.value, 1, 'a série de um contrato consumiu a de outro');
      }
    });

    it('create de conta NOVA com chave natural já existente é recusado e não toca a linha nem o contador existentes', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const naturalKey = {
        bankCode: '237',
        agency: OWN_AGENCY,
        accountNumber: '880011',
        accountDigit: '9',
        convenio: `${OWN_CONVENIO_PREFIX}0011`,
        document: '12345678000190',
      };

      const first = create({ id: CedenteAccountId.generate(), ...naturalKey });
      assert.ok(first.ok);
      assert.equal((await store.create(first.value)).ok, true);

      for (let i = 0; i < 3; i += 1) {
        assert.equal((await store.allocateNsa(first.value.id)).ok, true);
      }

      const second = create({ id: CedenteAccountId.generate(), ...naturalKey, nickname: 'B' });
      assert.ok(second.ok);
      const createdSecond = await store.create(second.value);
      assert.deepEqual(createdSecond, { ok: false, error: 'cedente-account-duplicate' });

      const foundB = await store.findById(second.value.id);
      assert.ok(foundB.ok);
      assert.equal(foundB.value, null);

      const foundA = await store.findById(first.value.id);
      assert.ok(foundA.ok && foundA.value !== null);
      assert.equal(foundA.value.nickname, undefined, 'a recusa reescreveu a linha existente');

      const next = await store.allocateNsa(first.value.id);
      assert.ok(next.ok);
      assert.equal(next.value, 4, 'a recriação da conta zerou a sequência do convênio');
    });

    it('duas criações CONCORRENTES da mesma chave natural: uma grava, a outra recebe cedente-account-duplicate', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const naturalKey = {
        bankCode: '237',
        agency: OWN_AGENCY,
        accountNumber: '880022',
        accountDigit: '9',
        convenio: `${OWN_CONVENIO_PREFIX}0022`,
        document: '12345678000190',
      };
      const twins = [0, 1].map(() => {
        const r = create({ id: CedenteAccountId.generate(), ...naturalKey });
        assert.ok(r.ok);
        return r.value;
      });

      let results: Awaited<ReturnType<typeof store.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        results = await Promise.all(twins.map(async (account) => store.create(account)));
      });

      assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
      assert.deepEqual(
        results.filter((r) => !r.ok).map((r) => (r.ok ? null : r.error)),
        ['cedente-account-duplicate'],
      );
      assert.equal(deadlocks, 0, 'a recusa da gêmea passou por deadlock');
      const rows = await handle.db
        .select({ id: finCedenteAccounts.id })
        .from(finCedenteAccounts)
        .where(eq(finCedenteAccounts.accountNumber, naturalKey.accountNumber));
      assert.equal(rows.length, 1);
    });

    it('criações concorrentes de contas DISTINTAS gravam todas', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const accounts = Array.from({ length: 8 }, () => buildAccount());

      let results: Awaited<ReturnType<typeof store.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        results = await Promise.all(accounts.map(async (account) => store.create(account)));
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        accounts.map(() => 'ok'),
      );
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s) na criação`);
    });

    it('save grava type_label e o discriminador de chave natural no UPDATE — soft delete libera a chave', async () => {
      const store = createDrizzleCedenteAccountStore(handle);
      const account = buildAccount();
      assert.ok((await store.create(account)).ok);

      assert.ok((await store.save({ ...account, typeLabel: 'Rótulo editado' })).ok);
      const labeled = await store.findById(account.id);
      assert.ok(labeled.ok && labeled.value !== null);
      assert.equal(labeled.value.typeLabel, 'Rótulo editado');

      const closed = close(labeled.value);
      assert.ok(closed.ok);
      assert.ok((await store.save(closed.value)).ok);
      const deleted = softDelete(closed.value);
      assert.ok(deleted.ok);
      const savedDeleted = await store.save(deleted.value);
      assert.ok(savedDeleted.ok, JSON.stringify(savedDeleted));

      const rows = await handle.db
        .select({ status: finCedenteAccounts.status, slot: finCedenteAccounts.naturalKeySlot })
        .from(finCedenteAccounts)
        .where(eq(finCedenteAccounts.id, account.id));
      assert.deepEqual(rows, [{ status: 'Deleted', slot: account.id }]);

      const recreated = create({ ...account, id: CedenteAccountId.generate() });
      assert.ok(recreated.ok);
      assert.ok((await store.create(recreated.value)).ok);
    });
  });
}
