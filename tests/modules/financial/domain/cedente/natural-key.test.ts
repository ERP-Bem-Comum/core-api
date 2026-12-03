import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  canonicalNaturalKey,
  isSameCedenteAccount,
} from '#src/modules/financial/domain/cedente/natural-key.ts';

/**
 * A CHAVE NATURAL CANÔNICA (#995, bloco A).
 *
 * O defeito: a duplicata comparava as quatro colunas como string CRUA. A mesma conta bancária,
 * escrita de outro jeito, entrava de novo — e entrou, em produção, em 06/09.
 */
const legacy = {
  bankCode: '7',
  agency: '1234-1',
  accountNumber: '0012345',
  accountDigit: '3',
};

const typedOnScreen = {
  bankCode: '007',
  agency: '1234',
  accountNumber: '12345',
  accountDigit: '3',
};

describe('canonicalNaturalKey — a forma que faz duas escritas coincidirem', () => {
  it('CA2: a conta do legado e a digitada na tela são a MESMA conta', () => {
    assert.equal(
      canonicalNaturalKey(legacy),
      canonicalNaturalKey(typedOnScreen),
      'as duas escritas continuam sendo contas diferentes para o sistema',
    );
    assert.ok(isSameCedenteAccount(legacy, typedOnScreen));
  });

  it('banco: zeros à esquerda são acrescentados até 3 posições', () => {
    const base = { agency: '1234', accountNumber: '5', accountDigit: '0' };
    const key = (bankCode: string) => canonicalNaturalKey({ ...base, bankCode });

    assert.equal(key('7'), key('007'));
    assert.equal(key('1'), key('001'));
    assert.equal(key('237'), key('237'));
  });

  it('banco: excesso de zeros à esquerda também colapsa — a forma é IDEMPOTENTE', () => {
    const base = { agency: '1234', accountNumber: '5', accountDigit: '0' };
    const key = (bankCode: string) => canonicalNaturalKey({ ...base, bankCode });

    assert.equal(key('0237'), key('237'));
    assert.equal(key('00007'), key('007'));
  });

  it('agência: o DV é DESCARTADO e os zeros à esquerda somem', () => {
    const base = { bankCode: '237', accountNumber: '5', accountDigit: '0' };
    const key = (agency: string) => canonicalNaturalKey({ ...base, agency });

    assert.equal(key('1234-1'), key('1234'), 'o DV foi concatenado ao número da agência');
    assert.equal(key('1234/5'), key('1234'), 'o DV foi concatenado ao número da agência');
    assert.equal(key('0288'), key('288'));
  });

  it('agência sem separador é o número INTEIRO — nada é descartado por adivinhação', () => {
    const base = { bankCode: '237', accountNumber: '5', accountDigit: '0' };
    const key = (agency: string) => canonicalNaturalKey({ ...base, agency });

    assert.notEqual(key('12345'), key('1234'));
  });

  it('conta: zeros à esquerda somem', () => {
    const base = { bankCode: '237', agency: '1234', accountDigit: '0' };
    const key = (accountNumber: string) => canonicalNaturalKey({ ...base, accountNumber });

    assert.equal(key('0012345'), key('12345'));
    assert.equal(key('000001'), key('1'));
  });

  it('conta: DV embutido é separado, e recuperado quando a coluna do dígito está vazia', () => {
    const legacyEmbedded = {
      bankCode: '237',
      agency: '1234',
      accountNumber: '0088123-3',
      accountDigit: '',
    };
    const typed = {
      bankCode: '237',
      agency: '1234',
      accountNumber: '88123',
      accountDigit: '3',
    };

    assert.ok(
      isSameCedenteAccount(legacyEmbedded, typed),
      'o DV embutido na conta foi concatenado ao número',
    );
  });

  it('conta: a coluna do dígito, quando preenchida, vence o embutido', () => {
    const base = { bankCode: '237', agency: '1234', accountNumber: '88123-3' };

    assert.notEqual(
      canonicalNaturalKey({ ...base, accountDigit: '9' }),
      canonicalNaturalKey({ ...base, accountDigit: '3' }),
    );
  });

  it('um valor inteiro de zeros continua sendo um valor, não vazio', () => {
    const base = { bankCode: '237', agency: '1234', accountDigit: '0' };

    assert.notEqual(
      canonicalNaturalKey({ ...base, accountNumber: '000' }),
      canonicalNaturalKey({ ...base, accountNumber: '' }),
    );
    assert.equal(
      canonicalNaturalKey({ ...base, accountNumber: '000' }),
      canonicalNaturalKey({ ...base, accountNumber: '0' }),
    );
  });

  it('dígito: caixa e espaço em volta não fazem diferença', () => {
    const base = { bankCode: '237', agency: '1234', accountNumber: '5' };
    const key = (accountDigit: string) => canonicalNaturalKey({ ...base, accountDigit });

    assert.equal(key('p'), key('P'));
    assert.equal(key(' 3 '), key('3'));
  });

  it('contas realmente diferentes NÃO colapsam', () => {
    const base = { bankCode: '237', agency: '1234', accountNumber: '5678', accountDigit: '9' };

    for (const other of [
      { ...base, bankCode: '341' },
      { ...base, agency: '4321' },
      { ...base, accountNumber: '8765' },
      { ...base, accountDigit: '0' },
    ]) {
      assert.ok(
        !isSameCedenteAccount(base, other),
        `colapsou contas diferentes: ${JSON.stringify(other)}`,
      );
    }
  });

  it('a junção não é ambígua entre partes vizinhas', () => {
    assert.notEqual(
      canonicalNaturalKey({
        bankCode: '237',
        agency: '12',
        accountNumber: '345',
        accountDigit: '6',
      }),
      canonicalNaturalKey({
        bankCode: '237',
        agency: '123',
        accountNumber: '45',
        accountDigit: '6',
      }),
    );
  });
});
