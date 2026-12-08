import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  alpha,
  num,
  cents,
  dateDDMMYYYY,
  timeHHMMSS,
  digits,
} from '#src/modules/financial/adapters/cnab/positional.ts';

const unwrap = (r: ReturnType<typeof num>): string => {
  assert.ok(isOk(r), 'esperava ok');
  return r.value;
};

describe('CNAB positional — numérico alinha à direita com zeros', () => {
  it('preenche com zeros à esquerda até o tamanho', () => {
    assert.equal(unwrap(num(237, 3)), '237');
    assert.equal(unwrap(num(1, 4)), '0001');
    assert.equal(unwrap(num(0, 6)), '000000');
  });

  it('aceita string de dígitos e preserva zeros significativos', () => {
    assert.equal(unwrap(num('00123', 8)), '00000123');
  });

  it('recusa valor que não cabe no campo, em vez de truncar', () => {
    const r = num(1234, 3);
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });

  it('recusa valor não inteiro ou não numérico', () => {
    assert.ok(isErr(num(12.5, 5)));
    assert.ok(isErr(num('12a', 5)));
    assert.ok(isErr(num(-1, 5)));
  });
});

describe('CNAB positional — alfanumérico alinha à esquerda com brancos', () => {
  it('preenche com brancos à direita até o tamanho', () => {
    assert.equal(alpha('BEM COMUM', 12), 'BEM COMUM   ');
    assert.equal(alpha('', 3), '   ');
  });

  it('trunca no tamanho do campo — o layout corta nome longo por desenho', () => {
    assert.equal(alpha('NOME MUITO LONGO', 4), 'NOME');
  });

  it('normaliza para maiúsculas sem acento, que é o que o banco aceita', () => {
    assert.equal(alpha('Associação', 10), 'ASSOCIACAO');
    assert.equal(alpha('José Ç', 8), 'JOSE C  ');
  });
});

describe('CNAB positional — não-ASCII que o NFD não decompõe (#862)', () => {
  const NON_ASCII = /[^\x20-\x7E]/;

  it('CA1 — nada fora do ASCII imprimível sobrevive, e o campo mantém o tamanho', () => {
    const samples = [
      'JOSE DA SILVA',
      'ACOUGUE Nº 12',
      'RUA 1º DE MAIO',
      'CAFE – EXPRESSO',
      'PADARIA — CENTRO',
      'MERCEARIA ½ HORA',
      '“ASPAS” E ‘APOSTROFO’',
      'TEMPERATURA 30° C',
      'CUSTA 10 € HOJE',
      'SEGUE → ADIANTE',
    ];

    for (const sample of samples) {
      const field = alpha(sample, 30);
      assert.equal(field.length, 30, `tamanho errado em ${JSON.stringify(sample)}`);
      assert.equal(
        field.search(NON_ASCII),
        -1,
        `sobrou não-ASCII em ${JSON.stringify(sample)} → ${JSON.stringify(field)}`,
      );
    }
  });

  it('CA2 — o que tem transliteração óbvia sai legível, não apagado', () => {
    assert.equal(alpha('RUA 1º DE MAIO', 14), 'RUA 1O DE MAIO');
    assert.equal(alpha('ACOUGUE Nº 12', 13), 'ACOUGUE NO 12');
    assert.equal(alpha('1ª TRAVESSA', 11), '1A TRAVESSA');
    assert.equal(alpha('CAFE – EXPRESSO', 15), 'CAFE - EXPRESSO');
    assert.equal(alpha('PADARIA — CENTRO', 16), 'PADARIA - CENTRO');
    assert.equal(alpha('MERCEARIA ½ HORA', 18), 'MERCEARIA 1/2 HORA');
    assert.equal(alpha('“BEM” ‘COMUM’', 13), '"BEM" \'COMUM\'');
    assert.equal(alpha('LATICINIOS BRÜHL', 16), 'LATICINIOS BRUHL');
  });

  it('CA3 — ASCII imprimível atravessa idêntico, com a caixa que já era regra', () => {
    const printable = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) =>
      String.fromCodePoint(0x20 + i),
    ).join('');

    assert.equal(alpha(printable, printable.length), printable.toUpperCase());
    assert.equal(alpha('BEM COMUM 123 - LTDA.', 21), 'BEM COMUM 123 - LTDA.');
  });

  it('CA5 — sem transliteração óbvia, vira o preenchedor declarado', () => {
    assert.equal(alpha('CUSTA 10 € HOJE', 15), 'CUSTA 10   HOJE');
    assert.equal(alpha('SEGUE → ADIANTE', 15), 'SEGUE   ADIANTE');
  });

  it('espaço invisível vira branco — a regressão que ninguém veria na revisão', () => {
    const nbsp = String.fromCodePoint(0x00a0);
    assert.equal(alpha(`RUA${nbsp}DAS FLORES`, 14), 'RUA DAS FLORES');
  });

  it('controle vira branco, em vez de partir o registro em duas linhas', () => {
    assert.equal(alpha('LINHA1\nLINHA2', 13), 'LINHA1 LINHA2');
    assert.equal(alpha('COL1\tCOL2', 9), 'COL1 COL2');
  });

  it('caractere fora do BMP vira UM preenchedor, não dois', () => {
    assert.equal(alpha('LOJA 🎉 FESTAS', 13), 'LOJA   FESTAS');
  });
});

describe('CNAB positional — campo mascarado vira dígito', () => {
  it('tira a pontuação de documento, agência, conta e CEP', () => {
    assert.equal(unwrap(digits('12.345.678/0001-99', 14)), '12345678000199');
    assert.equal(unwrap(digits('123.456.789-00', 11)), '12345678900');
    assert.equal(unwrap(digits('60000-000', 8)), '60000000');
  });

  it('normalizar não é engolir: vazio e estouro continuam erro', () => {
    assert.ok(isErr(digits('///', 5)));
    assert.ok(isErr(digits('12.345.678/0001-99', 5)));
  });
});

describe('CNAB positional — conversores de domínio', () => {
  it('valor em centavos vira numérico sem separador', () => {
    assert.equal(unwrap(cents(123456, 18)), '000000000000123456');
    assert.equal(unwrap(cents(0, 8)), '00000000');
  });

  it('data vira DDMMAAAA', () => {
    assert.equal(unwrap(dateDDMMYYYY(new Date(Date.UTC(2026, 7, 10)))), '10082026');
  });

  it('hora vira HHMMSS', () => {
    assert.equal(unwrap(timeHHMMSS(new Date(Date.UTC(2026, 7, 10, 14, 5, 9)))), '140509');
  });
});
