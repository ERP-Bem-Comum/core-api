import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { type Result, ok } from '#src/shared/index.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import {
  create as createCedente,
  close as closeCedente,
} from '#src/modules/financial/domain/cedente/cedente-account.ts';
import { checkCedenteConvenio } from '#src/modules/financial/domain/cedente/remittance-eligibility.ts';
import { editCedenteAccount } from '#src/modules/financial/application/use-cases/edit-cedente-account.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';

const buildAccount = (convenio = '9999999') => {
  const r = createCedente({
    id: CedenteAccountId.generate(),
    bankCode: '237',
    agency: '1234',
    accountNumber: '567890',
    accountDigit: '1',
    convenio,
    document: '12345678000190',
  });
  if (!r.ok) throw new Error('setup: cedente');
  return r.value;
};

const deps = (account: unknown, hasHistory: boolean) => ({
  cedenteStore: {
    findById: (): Promise<Result<unknown, never>> => Promise.resolve(ok(account)),
    findByNaturalKey: (): Promise<Result<null, never>> => Promise.resolve(ok(null)),
    save: (): Promise<Result<void, never>> => Promise.resolve(ok(undefined)),
  },
  accountHistory: {
    hasActivity: (): Promise<Result<boolean, never>> => Promise.resolve(ok(hasHistory)),
  },
});

describe('financial/application/edit-cedente-account (019) — W0 RED', () => {
  it('CA-US3: sem histórico → edita dados bancários (agência)', async () => {
    const account = buildAccount();
    const r = await editCedenteAccount(deps(account, false) as never)({
      id: String(account.id),
      agency: '4321',
      nickname: 'Conta renomeada',
    });
    assert.equal(r.ok, true);
  });

  it('CA-US3/FR-008: com histórico, alterar dados bancários → cedente-account-bank-data-locked', async () => {
    const account = buildAccount();
    const r = await editCedenteAccount(deps(account, true) as never)({
      id: String(account.id),
      agency: '4321',
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-bank-data-locked');
  });

  it('CA-US3/FR-008: com histórico, alterar só apelido/bankName → ok', async () => {
    const account = buildAccount();
    const r = await editCedenteAccount(deps(account, true) as never)({
      id: String(account.id),
      nickname: 'Apelido novo',
      bankName: 'Banco X',
    });
    assert.equal(r.ok, true);
  });
});

describe('edit-cedente-account — o convênio preenche, mas não troca (#722/#879)', () => {
  const editConvenio = async (account: ReturnType<typeof buildAccount>, convenio: string) =>
    editCedenteAccount(deps(account, false) as never)({ id: String(account.id), convenio });

  it('recusa trocar um convênio VÁLIDO — ele viaja no nome de toda remessa transmitida', () => {
    const account = buildAccount('123456');
    return editConvenio(account, '654321').then((r) => {
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.error, 'cedente-convenio-already-set');
    });
  });

  it('aceita reenviar o MESMO convênio válido — não é troca', async () => {
    const account = buildAccount('123456');
    const r = await editConvenio(account, '123456');
    assert.equal(r.ok, true);
  });

  it('aceita corrigir o placeholder que o ETL gravava — é a #879', async () => {
    const account = buildAccount('LEGADO');
    const r = await editConvenio(account, '123456');
    assert.equal(r.ok, true, 'conta migrada tem de ter via de correção pela tela');
  });

  it('aceita preencher o convênio VAZIO — o caminho que a #722 abriu', async () => {
    const account = buildAccount('');
    const r = await editConvenio(account, '123456');
    assert.equal(r.ok, true);
  });

  it('aceita corrigir convênio LONGO demais — o operador confere com o banco', async () => {
    const account = buildAccount('9999999');
    const r = await editConvenio(account, '999999');
    assert.equal(r.ok, true);
  });

  it('aceita a correção exatamente quando a remessa recusaria a conta pelo convênio', async () => {
    for (const convenio of ['', 'LEGADO', '9999999', 'ABC123']) {
      const account = buildAccount(convenio);
      const readiness = checkCedenteConvenio({ convenio });
      const r = await editConvenio(account, '123456');

      assert.equal(
        r.ok,
        !readiness.ok,
        `convênio ${JSON.stringify(convenio)}: a edição e a remessa discordam`,
      );
    }
  });
});

describe('edit-cedente-account — o saldo de abertura (#995)', () => {
  const editBalance = async (
    account: unknown,
    patch: Readonly<{ openingBalanceCents?: number; openingBalanceDate?: string }>,
    hasHistory = false,
  ) =>
    editCedenteAccount(deps(account, hasHistory) as never)({
      id: String((account as { id: unknown }).id),
      ...patch,
    });

  it('corrige o saldo congelado do legado — o caminho que evitava a duplicata', async () => {
    const r = await editBalance(buildAccount('123456'), {
      openingBalanceCents: 250_000,
      openingBalanceDate: '2026-09-01',
    });

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.openingBalanceCents, 250_000);
      assert.equal(r.value.openingBalanceDate, '2026-09-01');
    }
  });

  it('conta COM histórico recusa a edição do saldo — ele é a base do que já foi conciliado', async () => {
    const r = await editBalance(
      buildAccount('123456'),
      { openingBalanceCents: 1, openingBalanceDate: '2026-09-01' },
      true,
    );

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-bank-data-locked');
  });

  it('FR-006: mandar só os centavos numa conta sem saldo é recusado', async () => {
    const r = await editBalance(buildAccount('123456'), { openingBalanceCents: 100 });

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'opening-balance-requires-date');
  });

  it('FR-006: numa conta que já tem o par, corrigir só um dos dois é aceito', async () => {
    const withBalance = {
      ...buildAccount('123456'),
      openingBalanceCents: 100,
      openingBalanceDate: '2026-01-01',
    };
    const r = await editBalance(withBalance, { openingBalanceCents: 999 });

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.openingBalanceCents, 999);
      assert.equal(r.value.openingBalanceDate, '2026-01-01', 'a data se perdeu na edição');
    }
  });
});

describe('edit-cedente-account — o convênio na conta encerrada (#995 B8.1)', () => {
  const editConvenio = async (account: unknown, convenio: string) =>
    editCedenteAccount(deps(account, false) as never)({
      id: String((account as { id: unknown }).id),
      convenio,
    });

  const closedAccount = (convenio: string) => {
    const closed = closeCedente(buildAccount(convenio));
    if (!closed.ok) throw new Error('setup: close');
    return closed.value;
  };

  it('conta ENCERRADA aceita trocar um convênio válido — a trava do #722 não a alcança', async () => {
    const account = closedAccount('123456');
    const r = await editConvenio(account, '654321');

    assert.equal(r.ok, true, 'conta encerrada não tem remessa nova a nomear');
    if (r.ok) assert.equal(r.value.convenio, '654321');
  });

  it('conta ATIVA com convênio válido continua recusando a troca', async () => {
    const account = buildAccount('123456');
    const r = await editConvenio(account, '654321');

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-convenio-already-set');
  });

  it('B8.2: limpar o convênio da conta encerrada desativa a numeração dela', async () => {
    const account = closedAccount('123456');
    const r = await editConvenio(account, '');

    assert.equal(r.ok, true, 'a borda ou o use case ainda barram limpar o campo');
    if (r.ok) {
      assert.equal(r.value.convenio, '');
      const readiness = checkCedenteConvenio(r.value);
      assert.equal(readiness.ok, false);
      if (!readiness.ok) assert.equal(readiness.error, 'cedente-convenio-missing');
    }
  });

  it('B8.2: conta ATIVA não pode ser desativada pela limpeza do convênio', async () => {
    const account = buildAccount('123456');
    const r = await editConvenio(account, '');

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-convenio-already-set');
  });

  it('encerrada não vira passe livre: dado bancário segue travado por histórico', async () => {
    const account = closedAccount('123456');
    const r = await editCedenteAccount(deps(account, true) as never)({
      id: String(account.id),
      agency: '4321',
    });

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-bank-data-locked');
  });
});

describe('edit-cedente-account — o DV da agência (#856)', () => {
  const editAgencyDigit = async (account: unknown, agencyDigit: string, hasHistory = true) =>
    editCedenteAccount(deps(account, hasHistory) as never)({
      id: String((account as { id: unknown }).id),
      agencyDigit,
    });

  it('preenche o DV ausente MESMO com histórico — é o que destrava a conta migrada', async () => {
    const account = buildAccount('123456');
    const r = await editAgencyDigit(account, '5');
    assert.equal(r.ok, true, 'conta em uso tem de poder completar o cadastro');
    if (r.ok) assert.equal(r.value.agencyDigit, '5');
  });

  it('TROCAR um DV já definido, com histórico, cai na trava de dado bancário', async () => {
    const account = { ...buildAccount('123456'), agencyDigit: '5' };
    const r = await editAgencyDigit(account, '7');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-bank-data-locked');
  });

  it('sem histórico, trocar o DV é permitido como qualquer dado bancário', async () => {
    const account = { ...buildAccount('123456'), agencyDigit: '5' };
    const r = await editAgencyDigit(account, '7', false);
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.agencyDigit, '7');
  });

  it('reenviar o MESMO DV não conta como alteração', async () => {
    const account = { ...buildAccount('123456'), agencyDigit: '5' };
    const r = await editAgencyDigit(account, '5');
    assert.equal(r.ok, true);
  });

  it('string vazia é ausência, não valor — não define nem apaga', async () => {
    const account = buildAccount('123456');
    const r = await editAgencyDigit(account, '   ');
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.agencyDigit, undefined);
  });
});

describe('edit-cedente-account — a chave natural na edição', () => {
  const depsWithHolder = (account: unknown, holder: unknown) => {
    const saved: unknown[] = [];
    return {
      saved,
      deps: {
        cedenteStore: {
          findById: (): Promise<Result<unknown, never>> => Promise.resolve(ok(account)),
          findByNaturalKey: (): Promise<Result<unknown, never>> => Promise.resolve(ok(holder)),
          save: (a: unknown): Promise<Result<void, never>> => {
            saved.push(a);
            return Promise.resolve(ok(undefined));
          },
        },
        accountHistory: {
          hasActivity: (): Promise<Result<boolean, never>> => Promise.resolve(ok(false)),
        },
      },
    };
  };

  it('trocar a conta para a chave natural de OUTRA conta viva → cedente-account-duplicate, sem gravar', async () => {
    const account = buildAccount('123456');
    const other = { ...buildAccount('123456'), accountNumber: '111222' };
    const { deps: d, saved } = depsWithHolder(account, other);

    const r = await editCedenteAccount(d as never)({
      id: String(account.id),
      accountNumber: '111222',
    });

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-duplicate');
    assert.equal(saved.length, 0, 'o use case chegou ao save com a chave de outra conta');
  });

  it('reescrever a PRÓPRIA chave de outro jeito não é duplicata — quem a ocupa é a própria conta', async () => {
    const account = buildAccount('123456');
    const { deps: d, saved } = depsWithHolder(account, account);

    const r = await editCedenteAccount(d as never)({
      id: String(account.id),
      accountNumber: '00567890',
    });

    assert.equal(r.ok, true);
    assert.equal(saved.length, 1);
  });

  it('a recusa do store na colisão de chave natural chega ao chamador', async () => {
    const store = createInMemoryCedenteAccountStore();
    const account = buildAccount('123456');
    const other = createCedente({
      id: CedenteAccountId.generate(),
      bankCode: '237',
      agency: '1234',
      accountNumber: '111222',
      accountDigit: '1',
      convenio: '123456',
      document: '12345678000190',
    });
    assert.ok(other.ok);
    assert.equal((await store.create(account)).ok, true);
    assert.equal((await store.create(other.value)).ok, true);
    const racing = {
      ...store,
      findByNaturalKey: (): Promise<Result<null, never>> => Promise.resolve(ok(null)),
    };

    const r = await editCedenteAccount({
      cedenteStore: racing,
      accountHistory: {
        hasActivity: (): Promise<Result<boolean, never>> => Promise.resolve(ok(false)),
      },
    } as never)({ id: String(account.id), accountNumber: '111222' });

    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, 'cedente-account-duplicate');
  });
});
