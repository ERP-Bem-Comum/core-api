import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  inscriptionType,
  isCnabEmittableInscription,
  normalizeInscription,
} from '#src/modules/financial/domain/payout/inscription.ts';

describe('normalizeInscription — a máscara sai, as letras ficam', () => {
  it('remove pontuação de CPF e CNPJ', () => {
    assert.equal(normalizeInscription('123.456.789-09'), '12345678909');
    assert.equal(normalizeInscription('12.345.678/0001-99'), '12345678000199');
  });

  it('PRESERVA as letras do CNPJ alfanumérico — não é máscara, é conteúdo', () => {
    assert.equal(normalizeInscription('12ABC34501DE35'), '12ABC34501DE35');
    assert.equal(normalizeInscription('12.ABC.345/01DE-35'), '12ABC34501DE35');
  });

  it('normaliza para maiúsculas, como a RFB define', () => {
    assert.equal(normalizeInscription('12abc34501de35'), '12ABC34501DE35');
  });
});

describe('inscriptionType — G005, e por que ele mede em vez de afirmar', () => {
  it('11 posições é pessoa física', () => {
    assert.equal(inscriptionType('12345678909'), '1');
  });

  it('14 posições é pessoa jurídica', () => {
    assert.equal(inscriptionType('12345678000199'), '2');
  });

  it('mede sobre a inscrição NORMALIZADA — máscara não reclassifica ninguém', () => {
    assert.equal(inscriptionType('123.456.789-09'), '1');
    assert.equal(inscriptionType('12.345.678/0001-99'), '2');
  });

  it('CNPJ alfanumérico continua sendo pessoa jurídica', () => {
    assert.equal(inscriptionType('12ABC34501DE35'), '2');
  });

  it('não opina sobre emissibilidade: comprimento é a única pergunta que ele responde', () => {
    assert.equal(inscriptionType(''), '2');
    assert.equal(inscriptionType('---'), '2');
  });
});

describe('isCnabEmittableInscription — cabe num campo `Num` sem virar OUTRA inscrição?', () => {
  it('inscrição numérica cabe, com ou sem máscara', () => {
    assert.equal(isCnabEmittableInscription('12345678000199'), true);
    assert.equal(isCnabEmittableInscription('12.345.678/0001-99'), true);
    assert.equal(isCnabEmittableInscription('12345678909'), true);
  });

  it('inscrição alfanumérica NÃO cabe — remover as letras produziria outra inscrição', () => {
    assert.equal(isCnabEmittableInscription('12ABC34501DE35'), false);
  });

  it('vazio não cabe, e só-pontuação também é vazio', () => {
    for (const empty of ['', '   ', '---', './-']) {
      assert.equal(isCnabEmittableInscription(empty), false, JSON.stringify(empty));
    }
  });
});
