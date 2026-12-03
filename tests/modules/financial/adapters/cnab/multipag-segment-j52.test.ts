import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { segmentJ52 } from '#src/modules/financial/adapters/cnab/multipag-segments.ts';

const SACADO = {
  documentType: '2' as const,
  document: '12345678000199',
  name: 'ASSOCIACAO BEM COMUM',
};

const CEDENTE = {
  documentType: '2' as const,
  document: '98765432000111',
  name: 'FORNECEDOR EXEMPLO LTDA',
};

const BASE = {
  bankCode: '237',
  batchNumber: 3,
  recordNumber: 2,
  payer: SACADO,
  beneficiary: CEDENTE,
};

const line = (r: ReturnType<typeof segmentJ52>): string => {
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

const at = (s: string, from: number, to: number): string => s.slice(from - 1, to);

describe('Multipag — Segmento J-52 (identificação do sacado e do cedente)', () => {
  const record = line(segmentJ52(BASE));

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('identifica-se como detalhe do lote, com o sequencial e a letra J', () => {
    assert.equal(at(record, 1, 3), '237');
    assert.equal(at(record, 4, 7), '0003');
    assert.equal(at(record, 8, 8), '3');
    assert.equal(at(record, 9, 13), '00002');
    assert.equal(at(record, 14, 14), 'J');
  });

  it('declara-se registro opcional 52 no G067 (018-019)', () => {
    assert.equal(at(record, 18, 19), '52');
  });

  it('não repete a instrução do Segmento J: 015 é branco e 016-017 é o C004 zerado', () => {
    assert.equal(at(record, 15, 15), ' ');
    assert.equal(at(record, 16, 17), '00');
  });

  it('grava o SACADO — quem paga — em 020-075', () => {
    assert.equal(at(record, 20, 20), '2');
    assert.equal(at(record, 21, 35), '012345678000199');
    assert.equal(at(record, 36, 75), 'ASSOCIACAO BEM COMUM'.padEnd(40, ' '));
  });

  it('grava o CEDENTE — quem emitiu o título e recebe — em 076-131', () => {
    assert.equal(at(record, 76, 76), '2');
    assert.equal(at(record, 77, 91), '098765432000111');
    assert.equal(at(record, 92, 131), 'FORNECEDOR EXEMPLO LTDA'.padEnd(40, ' '));
  });

  it('emite o SACADOR AVALISTA ausente ZERADO no Num e BRANCO no Alfa', () => {
    assert.equal(at(record, 132, 132), '0', 'tipo de inscrição é Num — zero, não branco');
    assert.equal(at(record, 133, 147), '0'.repeat(15), 'inscrição é Num — zeros, não brancos');
    assert.equal(at(record, 148, 187), ' '.repeat(40), 'nome é Alfa — brancos, não zeros');
  });

  it('fecha com 53 posições de CNAB em branco', () => {
    assert.equal(at(record, 188, 240), ' '.repeat(53));
  });

  it('tem as fronteiras de classe de caractere onde o layout manda', () => {
    assert.equal(at(record, 131, 133), ' 00', 'fim do Alfa do cedente → início do Num do sacador');
    assert.equal(at(record, 147, 148), '0 ', 'fim do Num do sacador → início do Alfa do nome');
  });

  it('preenche o nome mais longo que o campo truncando, como o layout prevê', () => {
    const long = line(segmentJ52({ ...BASE, beneficiary: { ...CEDENTE, name: 'X'.repeat(60) } }));

    assert.equal(at(long, 92, 131), 'X'.repeat(40));
    assert.equal(long.length, 240);
    assert.equal(at(long, 132, 147), '0'.repeat(16));
  });
});

describe('Multipag — Segmento J-52 recusa registro que não identifica as partes', () => {
  const errorOf = (r: ReturnType<typeof segmentJ52>): string => {
    assert.ok(isErr(r), 'esperava erro, veio ok');
    return r.error;
  };

  it('recusa o cedente sem nome, em vez de emitir 40 brancos', () => {
    const r = segmentJ52({ ...BASE, beneficiary: { ...CEDENTE, name: '' } });
    assert.equal(errorOf(r), 'billet-party-unidentified');
  });

  it('recusa o sacado sem nome', () => {
    const r = segmentJ52({ ...BASE, payer: { ...SACADO, name: '' } });
    assert.equal(errorOf(r), 'billet-party-unidentified');
  });

  it('recusa nome que é só espaço em branco', () => {
    const r = segmentJ52({ ...BASE, beneficiary: { ...CEDENTE, name: '     ' } });
    assert.equal(errorOf(r), 'billet-party-unidentified');
  });

  it('recusa nome cujos caracteres não sobrevivem à normalização para ASCII', () => {
    const r = segmentJ52({ ...BASE, beneficiary: { ...CEDENTE, name: '€€€' } });
    assert.equal(errorOf(r), 'billet-party-unidentified');
  });

  it('deixa a inscrição vazia falhar como campo numérico, sem duplicar a checagem', () => {
    const r = segmentJ52({ ...BASE, beneficiary: { ...CEDENTE, document: '' } });
    assert.equal(errorOf(r), 'numeric-field-invalid');
  });

  it('aceita o registro cujas duas partes se identificam', () => {
    const r = segmentJ52(BASE);
    assert.ok(isOk(r));
  });
});
