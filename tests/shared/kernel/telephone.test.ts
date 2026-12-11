import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import type { Result } from '#src/shared/primitives/result.ts';
import type { BrandOf } from '#src/shared/primitives/brand.ts';
import type { ValueObjectContract } from '#src/shared/primitives/value-object-contract.ts';
import * as Telephone from '#src/shared/kernel/telephone.ts';
import { INVALID_TELEPHONES } from '#tests/support/invalid-telephones.ts';

/** Celular válido de referência, sem máscara. */
const MOBILE_BARE = '15997133502';

/** O mesmo celular de referência com a máscara `(00)00000-0000`. */
const MOBILE_MASKED = '(15)99713-3502';

/** Fixo válido de referência, sem máscara. */
const FIXED_BARE = '1533334444';

/** Os 67 Códigos Nacionais (DDD) atribuídos pela Anatel, em ordem crescente. */
const NATIONAL_AREA_CODES = [
  ...['11', '12', '13', '14', '15', '16', '17', '18', '19'],
  ...['21', '22', '24', '27', '28'],
  ...['31', '32', '33', '34', '35', '37', '38'],
  ...['41', '42', '43', '44', '45', '46', '47', '48', '49'],
  ...['51', '53', '54', '55'],
  ...['61', '62', '63', '64', '65', '66', '67', '68', '69'],
  ...['71', '73', '74', '75', '77', '79'],
  ...['81', '82', '83', '84', '85', '86', '87', '88', '89'],
  ...['91', '92', '93', '94', '95', '96', '97', '98', '99'],
];

/** Igualdade de tipos em tempo de compilação. */
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** `true` quando `From` é atribuível a `To` em tempo de compilação; `false` quando é recusado. */
type IsAssignable<From, To> = [From] extends [To] ? true : false;

const parsed = (raw: string): Telephone.Telephone => {
  const r = Telephone.parse(raw);
  assert.equal(r.ok, true);
  if (!r.ok) throw new Error(`telefone de referência recusado: ${raw}`);
  return r.value;
};

const errorOf = (raw: string): Telephone.TelephoneError | undefined => {
  const r = Telephone.parse(raw);
  return r.ok ? undefined : r.error;
};

describe('Forma canônica — dígitos nacionais, sem máscara, sem espaço e sem código do país', () => {
  it('aceita celular com máscara e devolve os 11 dígitos', () => {
    assert.equal(parsed(MOBILE_MASKED), MOBILE_BARE);
  });

  it('aceita celular sem máscara e devolve os mesmos 11 dígitos', () => {
    assert.equal(parsed(MOBILE_BARE), MOBILE_BARE);
  });

  it('aceita fixo de 10 dígitos', () => {
    assert.equal(parsed(FIXED_BARE), FIXED_BARE);
  });

  it('"+55" no início é removido, com ou sem máscara, no celular e no fixo', () => {
    assert.deepEqual(
      ['+55 (85) 99999-8888', '+5585999998888', '+558533334444', '  +55 85 3333-4444'].map(parsed),
      ['85999998888', '85999998888', '8533334444', '8533334444'],
    );
  });
  it('sem "+", o 55 sai só com 12 ou 13 dígitos, e o DDD 55 com 10 ou 11 dígitos fica', () => {
    assert.deepEqual(
      ['5585999998888', '558533334444', '(55) 99999-8888', '(55) 3333-4444'].map(parsed),
      ['85999998888', '8533334444', '55999998888', '5533334444'],
    );
  });
  it.todo('14 · espaços nas pontas não entram no valor');
});

describe('Recusa — cada guarda recusa com o próprio erro, no limite e no vizinho', () => {
  it('guarda 0: letra, símbolo, e-mail, dígito de largura cheia e texto extra falham com "telephone-invalid-character"', () => {
    const inputs = [
      '85abc99999888',
      '!@#',
      'contato@exemplo.com',
      '８５９９９９９８８８８',
      '85 99999-8888 ramal2',
    ];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-invalid-character' })),
    );
  });

  it('guarda 0: dígitos com espaço, parênteses, ponto e hífen passam pela guarda', () => {
    assert.equal(parsed('(85) 99999-8888'), '85999998888');
    assert.equal(parsed('85.99999.8888'), '85999998888');
  });

  it('guarda 0: "+" fora do primeiro caractere falha com "telephone-invalid-character"', () => {
    const inputs = ['85+999998888', '+55 +85 99999-8888', '85999998888+'];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-invalid-character' })),
    );
  });

  it('guarda 0: "+" como primeiro caractere, mesmo depois de espaços, passa pela guarda', () => {
    const inputs = ['+5585999998888', '  +55 (85) 99999-8888'];
    assert.deepEqual(
      inputs.map(errorOf).filter((error) => error === 'telephone-invalid-character'),
      [],
    );
  });

  it('guarda 1: "", só espaços, só máscara e "+" sozinho falham com "telephone-empty"', () => {
    const inputs = ['', '   ', '( ) -', '+', '  + '];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-empty' })),
    );
  });
  it('guarda 2: "+" com código diferente de 55 falha com "telephone-unsupported-country-code"', () => {
    const inputs = ['+44 20 7946 0958', '+1 2025550123', '+5 85999998888'];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-unsupported-country-code' })),
    );
  });
  it('guarda 3: fora de 10 ou 11 dígitos nacionais, nos dois lados do limite, falha com "telephone-invalid-length"', () => {
    const inputs = [
      '123456',
      '999998888',
      '859999988887',
      '155997133502',
      '+55 99999-8888',
      '55859999988887',
    ];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-invalid-length' })),
    );
  });
  it('guarda 5: celular de 11 dígitos começando com 7, 8 ou 9 depois do DDD passa', () => {
    assert.deepEqual(['(85) 79999-8888', '(85) 89999-8888', '(85) 99999-8888'].map(parsed), [
      '85799998888',
      '85899998888',
      '85999998888',
    ]);
  });

  it('guarda 5: celular de 11 dígitos começando com 6, 1 ou 0 depois do DDD falha com "telephone-invalid-mobile"', () => {
    const inputs = ['85699998888', '85199998888', '85099998888'];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-invalid-mobile' })),
    );
  });
  it('guarda 6: fixo de 10 dígitos começando com 2 a 6 depois do DDD passa', () => {
    assert.deepEqual(['(85) 2333-4444', '(85) 3333-4444', '(85) 6333-4444'].map(parsed), [
      '8523334444',
      '8533334444',
      '8563334444',
    ]);
  });

  it('guarda 6: fixo de 10 dígitos começando com 0, 1, 7, 8 ou 9 depois do DDD falha com "telephone-invalid-landline"', () => {
    const inputs = ['8503334444', '8513334444', '8573334444', '8583334444', '8593334444'];
    assert.deepEqual(
      inputs.map((raw) => Telephone.parse(raw)),
      inputs.map(() => ({ ok: false, error: 'telephone-invalid-landline' })),
    );
  });

  it('com duas guardas violadas, vence a primeira da ordem', () => {
    const cases = [
      ['+44 abc', 'telephone-invalid-character'],
      ['+44 123', 'telephone-unsupported-country-code'],
      ['10 1234', 'telephone-invalid-length'],
      ['10699998888', 'telephone-unknown-area-code'],
      ['1093334444', 'telephone-unknown-area-code'],
    ] as const;
    assert.deepEqual(
      cases.map(([raw]) => errorOf(raw)),
      cases.map(([, error]) => error),
    );
  });
  it('nenhuma entrada recusada lança exceção: toda recusa volta como `Result` de erro', () => {
    const inputs = [
      ...INVALID_TELEPHONES.map(([raw]) => raw),
      'abc-def',
      '\u0000',
      '+'.repeat(1000),
      '9'.repeat(10_000),
    ];
    const outcomes = inputs.map((raw) => {
      try {
        return Telephone.parse(raw).ok;
      } catch {
        return 'threw';
      }
    });
    assert.deepEqual(
      outcomes,
      inputs.map(() => false),
    );
  });
});

describe('DDD — os aceitos são exatamente os 67 códigos nacionais', () => {
  it('varrendo 00 a 99, aceita exatamente os 67 DDDs e recusa o resto com "telephone-unknown-area-code"', () => {
    const areaCodes = Array.from({ length: 100 }, (_, n) => String(n).padStart(2, '0'));
    const accepted = areaCodes.filter((ddd) => Telephone.parse(`${ddd}999998888`).ok);
    const rejectedErrors = new Set(
      areaCodes.filter((ddd) => !accepted.includes(ddd)).map((ddd) => errorOf(`${ddd}999998888`)),
    );
    assert.deepEqual(accepted, NATIONAL_AREA_CODES);
    assert.deepEqual([...rejectedErrors], ['telephone-unknown-area-code']);
  });
});

describe('Igualdade por valor', () => {
  it('dois telefones com os mesmos dígitos são iguais, ainda que digitados com máscaras diferentes', () => {
    assert.equal(Telephone.equals(parsed(MOBILE_MASKED), parsed(MOBILE_BARE)), true);
  });

  it('telefones com dígitos diferentes não são iguais', () => {
    assert.equal(Telephone.equals(parsed(MOBILE_BARE), parsed(FIXED_BARE)), false);
  });

  it.todo('15 · com e sem "+55" são iguais; fixo e celular com os mesmos dígitos finais não são');
});

describe('Idempotência — o parse da própria saída devolve o mesmo telefone', () => {
  it.todo('16 · parse do valor canônico devolve o mesmo valor');
  it.todo('22 · parse do toE164 é igual ao original por equals');
});

describe('Especialização — todo Telephone é exatamente um celular ou um fixo', () => {
  it.todo('17 · 11 dígitos é celular e 10 é fixo: isMobile e isLandline nunca são iguais');
  it.todo(
    '18 · MobileTelephone é atribuível a Telephone, o inverso não, e isMobile estreita o tipo (idem fixo)',
  );
  it.todo('19 · MobileTelephone e LandlineTelephone não são atribuíveis um ao outro');
});

describe('Getters — derivados do valor canônico', () => {
  it.todo('20 · areaCode são os dois primeiros dígitos do valor');
  it.todo('21 · toE164 é exatamente "+55" seguido do valor');
});

describe('Superfície e contrato', () => {
  it('importado com `import * as Telephone`, expõe em runtime só `equals` e `parse`', () => {
    assert.deepEqual(Object.keys(Telephone), ['equals', 'parse']);
  });

  it('o namespace do módulo satisfaz `ValueObjectContract<Telephone, TelephoneError>`', () => {
    const conforming = Telephone satisfies ValueObjectContract<
      Telephone.Telephone,
      Telephone.TelephoneError
    >;
    assert.equal(conforming, Telephone);
  });

  it('`Telephone` é string brandada com a marca literal "Telephone"', () => {
    const brandIsTelephone: Equals<BrandOf<Telephone.Telephone>, 'Telephone'> = true;
    assert.equal(brandIsTelephone, true);
    assert.equal(typeof parsed(MOBILE_BARE), 'string');
  });

  it('string crua não é atribuível a `Telephone`', () => {
    const rawStringIsTelephone: IsAssignable<string, Telephone.Telephone> = false;
    assert.equal(rawStringIsTelephone, false);
  });

  it('`TelephoneError` é exatamente a união dos códigos de cada guarda, sem o genérico "telephone-invalid"', () => {
    const errorIsUnion: Equals<
      Telephone.TelephoneError,
      | 'telephone-invalid-character'
      | 'telephone-empty'
      | 'telephone-unsupported-country-code'
      | 'telephone-invalid-length'
      | 'telephone-unknown-area-code'
      | 'telephone-invalid-mobile'
      | 'telephone-invalid-landline'
    > = true;
    assert.equal(errorIsUnion, true);
  });

  it('`parse` recebe string e devolve `Result<Telephone, TelephoneError>`', () => {
    const returnsResult: Equals<
      ReturnType<typeof Telephone.parse>,
      Result<Telephone.Telephone, Telephone.TelephoneError>
    > = true;
    const takesString: Equals<Parameters<typeof Telephone.parse>, [raw: string]> = true;
    assert.equal(returnsResult && takesString, true);
  });

  it.todo(
    '23 · as chaves de runtime são exatamente areaCode, equals, isLandline, isMobile, parse, toE164',
  );
});
