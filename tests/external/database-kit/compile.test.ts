import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { Column, Command, Filter, Query, Table, View } from '#external/database-kit/index.ts';
import { dialect } from '#external/database-kit/adapters/bun-mysql/dialect.ts';
import { translateError } from '#external/database-kit/adapters/bun-mysql/translate-error.ts';
import { account, accountRow, insertAccount, updateBalance } from './_support.ts';

const invoice = Table.define('kit_invoice', {
  id: Column.uuid().primaryKey(),
  status: Column.oneOf(['Open', 'Paid'], { length: 8 }),
  supplierRef: Column.uuid().nullable(),
  netValue: Column.cents().nullable(),
  dueDate: Column.date().nullable(),
  version: Column.integer(),
});

const invoices = View.ofTable(invoice, 'id');

const compileFilter = (filter: Filter.Filter) => Filter.compile(filter, invoices.columns, dialect);

const compilePage = (query: Query.Query<typeof invoice.columns>, number = 1, size = 10) =>
  query.page({ number, size }).compile(dialect);

describe('database-kit: filtros e consultas', () => {
  it('filtro undefined some, inclusive dentro de grupos', () => {
    const filter = Filter.all(
      Filter.equals('status', undefined),
      Filter.any(Filter.contains('status', undefined)),
    );
    assert.deepEqual(compileFilter(filter), { ok: true, value: null });
  });

  it('E e OU aninhados mantêm os parênteses e a ordem dos parâmetros', () => {
    const filter = Filter.any(
      Filter.equals('version', 1),
      Filter.all(Filter.equals('version', 2), Filter.isNull('dueDate')),
    );
    assert.deepEqual(compileFilter(filter), {
      ok: true,
      value: {
        text: '(`version` = ? OR (`version` = ? AND `due_date` IS NULL))',
        params: [1, 2],
      },
    });
  });

  it('lista vazia não acha nada', () => {
    assert.deepEqual(compileFilter(Filter.oneOf('status', [])), {
      ok: true,
      value: { text: 'FALSE', params: [] },
    });
  });

  it('valor que o banco aceitaria calado é recusado antes de sair', () => {
    for (const value of [Number.NaN, 10.5, 2 ** 53, '10', null, {}])
      assert.equal(compileFilter(Filter.atLeast('netValue', value)).ok, false, typeof value);
    for (const value of [new Date('x'), '2026-01-01'])
      assert.equal(compileFilter(Filter.atLeast('dueDate', value)).ok, false, String(value));
    assert.equal(compileFilter(Filter.equals('id', 0)).ok, false);
  });

  it('nome de coluna vindo de fora não chega ao SQL', () => {
    for (const name of ['id` OR 1=1 -- ', 'constructor', '__proto__', 'supplier_ref']) {
      assert.equal(compileFilter(Filter.equals(name, 'x')).ok, false, name);
      assert.equal(compileFilter(Filter.isNull(name)).ok, false, name);
      assert.equal(compilePage(Query.from(invoices).orderBy(name as never)).ok, false, name);
    }
  });

  it('direção de ordenação desconhecida é recusada', () => {
    for (const direction of ['asc; DROP TABLE x', 'toString'])
      assert.equal(
        compilePage(Query.from(invoices).orderBy('id', direction as never)).ok,
        false,
        direction,
      );
  });

  it('página inválida é recusada', () => {
    const invalidPages = [
      [0, 10],
      [1, 0],
      [1.5, 10],
      [1, Number.NaN],
      [2 ** 52, 100],
    ] as const;
    for (const [number, size] of invalidPages)
      assert.equal(compilePage(Query.from(invoices), number, size).ok, false);
  });

  it('cada passo devolve uma consulta nova', () => {
    const base = Query.from(invoices);
    const before = compilePage(base);
    base.where(Filter.equals('status', 'Open')).orderBy('netValue');
    assert.deepEqual(compilePage(base), before);
  });

  it('a chave da consulta desempata a ordenação', () => {
    const page = compilePage(Query.from(invoices).orderBy('netValue', 'desc'));
    assert.ok(page.ok);
    assert.match(page.value.rows.text, /ORDER BY `net_value` DESC, `id` ASC/);
  });

  it('centavos lidos como texto viram número, e o que não cabe é erro', () => {
    const cents = Column.cents();
    assert.deepEqual(cents.decode('5000000000'), { ok: true, value: 5_000_000_000 });
    assert.deepEqual(cents.decode(7), { ok: true, value: 7 });
    for (const raw of ['9007199254740993', '1.5', null])
      assert.equal(cents.decode(raw).ok, false, String(raw));
    assert.deepEqual(cents.nullable().decode(null), { ok: true, value: null });
  });
});

describe('database-kit: comandos', () => {
  it('update só toca as colunas listadas', () => {
    const input = { id: 1, balance: 5, note: 'x', role: 'admin' };
    assert.deepEqual(updateBalance.compile(input, dialect), {
      ok: true,
      value: { text: 'UPDATE `kit_account` SET `balance` = ? WHERE `id` = ?', params: [5, 1] },
    });
  });

  it('valor ausente, nulo ou fracionado é recusado', () => {
    const invalidInputs = [
      { id: null, balance: 1 },
      { balance: 1 },
      { id: 1 },
      { id: 1, balance: null },
      { id: 1, balance: 1.5 },
    ];
    for (const input of invalidInputs)
      assert.equal(updateBalance.compile(input as never, dialect).ok, false, JSON.stringify(input));
    assert.equal(insertAccount.compile({ id: 1, balance: 1 } as never, dialect).ok, false);
  });

  it('insertMany com lista vazia não gera comando, e acima do limite de parâmetros é recusado', () => {
    const many = Command.insertMany(account);
    assert.deepEqual(many.compile([], dialect), { ok: true, value: null });
    const tooMany = Array.from({ length: 21_846 }, (_, index) => accountRow(index));
    assert.equal(many.compile(tooMany, dialect).ok, false);
  });

  it('upsert insere todas as colunas e atualiza só as listadas', () => {
    const upsert = Command.upsert(account, { by: ['id'], update: ['balance'] });
    assert.deepEqual(upsert.compile(accountRow(1, 9), dialect), {
      ok: true,
      value: {
        text:
          'INSERT INTO `kit_account` (`id`, `balance`, `note`) VALUES (?, ?, ?) AS new_row ' +
          'ON DUPLICATE KEY UPDATE `balance` = new_row.`balance`',
        params: [1, 9, null],
      },
    });
  });
});

describe('database-kit: tradução dos erros do MySQL', () => {
  const raw = (errno: number, message: string) => Object.assign(new Error(message), { errno });

  it('chave repetida informa a chave, e não o valor', () => {
    const error = translateError(raw(1062, "Duplicate entry 'segredo' for key 'kit_account.uq'"));
    assert.deepEqual(error, { tag: 'duplicate-key', key: 'kit_account.uq' });
  });

  it('erro sem tradução troca o texto entre aspas por ***', () => {
    const error = translateError(raw(1292, "Incorrect datetime value: 'segredo' for column 'x'"));
    assert.equal(error.tag, 'unexpected');
    assert.doesNotMatch(JSON.stringify(error), /segredo/);
  });

  it('falta de vaga, servidor desligando e falha ao conectar são unavailable', () => {
    for (const errno of [1040, 1053, 1203, 1226])
      assert.deepEqual(translateError(raw(errno, 'x')), { tag: 'unavailable', code: `${errno}` });
    for (const suffix of ['REFUSED', 'FAILED', 'TIMEOUT']) {
      const code = `ERR_MYSQL_CONNECTION_${suffix}`;
      const error = translateError(Object.assign(new Error('x'), { code }));
      assert.deepEqual(error, { tag: 'unavailable', code });
    }
  });

  it('o que não é Error também é traduzido', () => {
    assert.deepEqual(translateError('caiu'), {
      tag: 'unexpected',
      code: 'unknown',
      detail: 'caiu',
    });
  });
});
