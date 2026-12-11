import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import {
  segmentBPix,
  type Payee,
  type SegmentBPixInput,
} from '#src/modules/financial/adapters/cnab/multipag-segments.ts';

const PAYEE: Payee = {
  name: 'FAVORECIDO DE TESTE',
  documentType: '2',
  document: '11111111111111',
  bankCode: '999',
  agency: '00001',
  agencyDigit: '0',
  accountNumber: '000000000001',
  accountDigit: '0',
};

const input = (over: Partial<SegmentBPixInput> = {}): SegmentBPixInput => ({
  bankCode: '237',
  batchNumber: 1,
  recordNumber: 2,
  payee: PAYEE,
  initiation: '04',
  pixKey: '00000000-0000-4000-8000-000000000000',
  ...over,
});

/** 1-indexado e inclusivo, como o layout fala. */
const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

const build = (over: Partial<SegmentBPixInput> = {}): string => {
  const r = segmentBPix(input(over));
  assert.ok(isOk(r), `segmentBPix deveria montar: ${isOk(r) ? '' : r.error}`);
  return r.value;
};

describe('segmentBPix — o Segmento B com a régua da modalidade Pix (#838)', () => {
  it('tem 240 posições, como todo registro do layout', () => {
    assert.equal(build().length, 240);
  });

  it('escreve o cabeçalho do registro — banco, lote, tipo, sequência e segmento', () => {
    const line = build();
    assert.equal(at(line, 1, 3), '237');
    assert.equal(at(line, 4, 7), '0001');
    assert.equal(at(line, 8, 8), '3', 'tipo de registro: detalhe');
    assert.equal(at(line, 9, 13), '00002');
    assert.equal(at(line, 14, 14), 'B');
  });

  it('grava a forma de iniciação ALINHADA À ESQUERDA — `04 `, nunca `004`', () => {
    assert.equal(at(build(), 15, 17), '04 ');
    assert.equal(at(build({ initiation: '01' }), 15, 17), '01 ');
  });

  it('identifica o favorecido por inscrição, como a modalidade não-Pix', () => {
    const line = build();
    assert.equal(at(line, 18, 18), '2', 'tipo de inscrição (G005)');
    assert.equal(at(line, 19, 32), '11111111111111');
  });

  it('deixa TXID e identificação entre usuários em branco — os dois são opcionais', () => {
    const line = build();
    assert.equal(at(line, 33, 67), ' '.repeat(35), 'TXID');
    assert.equal(at(line, 68, 127), ' '.repeat(60), 'identificação entre usuários');
  });

  it('grava a chave em 128-226, alinhada à esquerda', () => {
    const line = build();
    assert.equal(at(line, 128, 226).trimEnd(), '00000000-0000-4000-8000-000000000000');
    assert.equal(at(line, 128, 226).length, 99);
  });

  it('zera a UG centralizadora e grava o ISPB do PSP', () => {
    const line = build();
    assert.equal(at(line, 227, 232), '000000', 'UG SIAPE (P012)');
    assert.equal(at(line, 233, 240), '00000000', 'ISPB do PSP (P015)');
  });

  it('NÃO escreve agência, conta nem endereço do favorecido — é a CA2 da issue', () => {
    const line = build();
    const body = at(line, 33, 232);
    assert.equal(body.includes('999'), false, 'banco do favorecido não pertence a este registro');
    assert.equal(body.includes('000000000001'), false, 'conta não pertence a este registro');
  });

  it('grava a chave sem mudar a caixa nem transliterar', () => {
    const line = build({ pixKey: '1a2b3c4d-0000-4000-8000-00000000abcd' });
    assert.equal(at(line, 128, 226).trimEnd(), '1a2b3c4d-0000-4000-8000-00000000abcd');
  });

  it('recusa chave com caractere fora do ASCII imprimível, em vez de substituir em silêncio', () => {
    for (const bad of ['joão@exemplo.com', 'a\tb']) {
      const r = segmentBPix(input({ pixKey: bad }));
      assert.equal(isOk(r) ? null : r.error, 'pix-key-unrepresentable', JSON.stringify(bad));
    }
  });

  it('recusa chave que não cabe no campo, em vez de truncar', () => {
    const r = segmentBPix(input({ pixKey: 'K'.repeat(100) }));
    assert.equal(isOk(r), false);
    assert.equal(isOk(r) ? null : r.error, 'pix-key-unrepresentable');
  });

  it('aceita a chave que ocupa o campo inteiro — o limite é 99, não 98', () => {
    const line = build({ pixKey: 'K'.repeat(99) });
    assert.equal(at(line, 128, 226), 'K'.repeat(99));
  });

  it('recusa chave vazia ou só com espaços', () => {
    for (const bad of ['', '   ']) {
      const r = segmentBPix(input({ pixKey: bad }));
      assert.equal(isOk(r), false, `deveria recusar ${JSON.stringify(bad)}`);
      assert.equal(isOk(r) ? null : r.error, 'pix-key-unrepresentable');
    }
  });

  it('recusa forma de iniciação malformada — coerência interna do emissor', () => {
    for (const bad of ['', '4', '004', 'aa', ' 4']) {
      const r = segmentBPix(input({ initiation: bad }));
      assert.equal(isOk(r), false, `deveria recusar ${JSON.stringify(bad)}`);
      assert.equal(isOk(r) ? null : r.error, 'numeric-field-invalid');
    }
  });
});
