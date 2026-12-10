import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  agencyHasEmbeddedCheckDigit,
  bradescoAccountCheckDigits,
  verifyAccountCheckDigit,
  verifyAgencyCheckDigit,
} from '#src/modules/financial/domain/payout/account-check-digit.ts';

describe('bradescoAccountCheckDigits — o exemplo literal do manual', () => {
  it('reproduz o exemplo da p. 30: 9999 → 6', () => {
    assert.deepEqual(bradescoAccountCheckDigits('9999'), ['6']);
  });

  it('é invariante a zeros à esquerda — o padding de `decomposePayeeAccount` não muda o dígito', () => {
    assert.deepEqual(bradescoAccountCheckDigits('0009999'), ['6']);
    assert.deepEqual(bradescoAccountCheckDigits('000000009999'), ['6']);
  });

  it('resto 0 devolve dígito 0 — a primeira metade da Nota do manual', () => {
    assert.deepEqual(bradescoAccountCheckDigits('1000013'), ['0']);
  });

  it('resto 1 admite DOIS dígitos, 0 e P — a segunda metade da Nota', () => {
    assert.deepEqual(bradescoAccountCheckDigits('1000005'), ['0', 'P']);
  });
});

describe('verifyAccountCheckDigit — o veredito de três estados', () => {
  const BRADESCO = '237';

  it('confirma o dígito correto', () => {
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '9999', '6'), { status: 'match' });
  });

  it('aceita as DUAS respostas certas quando o resto é 1', () => {
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '1000005', '0'), { status: 'match' });
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '1000005', 'P'), { status: 'match' });
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '1000005', 'p'), { status: 'match' });
  });

  it('recusa o dígito errado e DIZ qual seria o certo', () => {
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '9999', '0'), {
      status: 'mismatch',
      expected: ['6'],
    });
  });

  it('é o defeito da #734 que este veredito pega: DV da agência colado no campo da conta', () => {
    const verdict = verifyAccountCheckDigit(BRADESCO, '9999', '0');
    assert.equal(verdict.status, 'mismatch');
  });

  it('não afirma nada sobre banco cujo algoritmo não está no acervo', () => {
    assert.deepEqual(verifyAccountCheckDigit('001', '9999', '0'), {
      status: 'not-verifiable',
      reason: 'unsupported-bank',
    });
    assert.deepEqual(verifyAccountCheckDigit('260', '9999', '6'), {
      status: 'not-verifiable',
      reason: 'unsupported-bank',
    });
  });

  it('distingue "não sei calcular" de "o dado está quebrado"', () => {
    assert.deepEqual(verifyAccountCheckDigit(BRADESCO, '12A45', '6'), {
      status: 'not-verifiable',
      reason: 'account-not-numeric',
    });
  });
});

describe('agência — o cálculo do manual vale para os dois campos (regressão 08/09/2026)', () => {
  const BRADESCO = '237';

  it('verifyAgencyCheckDigit reproduz o exemplo LITERAL da agência, p. 30: 9999 → 6', () => {
    assert.deepEqual(verifyAgencyCheckDigit(BRADESCO, '9999', '6'), { status: 'match' });
    assert.deepEqual(verifyAgencyCheckDigit(BRADESCO, '9999', '0'), {
      status: 'mismatch',
      expected: ['6'],
    });
  });

  it('não afirma nada sobre a agência de banco fora do acervo', () => {
    assert.deepEqual(verifyAgencyCheckDigit('104', '9999', '9'), {
      status: 'not-verifiable',
      reason: 'unsupported-bank',
    });
  });

  it('PROVA o DV embutido quando a aritmética fecha — este é o defeito medido', () => {
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '12343'), true);
  });

  it('NÃO acusa agência de cinco dígitos cujo último não é o DV dos anteriores', () => {
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '12345'), false);
  });

  it('não acusa campo que não ocupa a largura inteira', () => {
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '1234'), false);
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '0920'), false);

    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '1236'), false);
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '1007'), false);
  });

  it('não acusa fora do 237 — a aritmética é do Bradesco', () => {
    assert.equal(agencyHasEmbeddedCheckDigit('104', '12343'), false);
    assert.equal(agencyHasEmbeddedCheckDigit('001', '12343'), false);
  });

  it('não acusa campo não-numérico — quem recusa a forma é readAgency, antes daqui', () => {
    assert.equal(agencyHasEmbeddedCheckDigit(BRADESCO, '12A43'), false);
  });
});
