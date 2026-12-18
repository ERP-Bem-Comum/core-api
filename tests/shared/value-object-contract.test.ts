import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err, type Result } from '#src/shared/primitives/result.ts';
import type { Brand } from '#src/shared/primitives/brand.ts';
import * as ContractModule from '#src/shared/primitives/value-object-contract.ts';
import type { ValueObjectContract } from '#src/shared/primitives/value-object-contract.ts';

/** VO mínimo de referência, usado só para exercitar o contrato. */
type Code = Brand<string, 'Code'>;

/** Erro do VO de referência. */
type CodeError = 'code-empty';

/** Smart constructor do VO de referência: recusa string vazia. */
const parseCode = (raw: string): Result<Code, CodeError> =>
  raw === '' ? err('code-empty') : ok(raw as Code);

/** Igualdade do VO de referência. */
const equalsCode = (a: Code, b: Code): boolean => a === b;

describe('ValueObjectContract — módulo', () => {
  it('importado com `import * as`, não expõe nenhum valor em runtime', () => {
    assert.deepEqual(Object.keys(ContractModule), []);
  });
});

describe('ValueObjectContract — conformidade por `satisfies`', () => {
  it('um objeto com `parse` e `equals` nas assinaturas do contrato é aceito e mantém o comportamento', () => {
    const vo = { parse: parseCode, equals: equalsCode } satisfies ValueObjectContract<
      Code,
      CodeError
    >;

    const a = vo.parse('A1');
    const b = vo.parse('A1');
    assert.ok(a.ok && b.ok);
    assert.equal(vo.equals(a.value, b.value), true);
    assert.deepEqual(vo.parse(''), { ok: false, error: 'code-empty' });
  });

  it('o tipo de entrada do `parse` é parametrizável e, por padrão, é `string`', () => {
    const fromNumber = {
      parse: (raw: number): Result<Code, CodeError> => parseCode(String(raw)),
      equals: equalsCode,
    } satisfies ValueObjectContract<Code, CodeError, number>;

    assert.deepEqual(fromNumber.parse(7), { ok: true, value: '7' });
  });

  it('recusa em compilação um objeto sem `equals`', () => {
    // @ts-expect-error
    const missingEquals = { parse: parseCode } satisfies ValueObjectContract<Code, CodeError>;
    assert.equal(typeof missingEquals.parse, 'function');
  });

  it('recusa em compilação um objeto sem `parse`', () => {
    // @ts-expect-error
    const missingParse = { equals: equalsCode } satisfies ValueObjectContract<Code, CodeError>;
    assert.equal(typeof missingParse.equals, 'function');
  });

  it('recusa em compilação um `parse` que devolve o valor cru em vez de `Result`', () => {
    const rawParse = (raw: string): Code => raw as Code;
    // @ts-expect-error
    const notResult = { parse: rawParse, equals: equalsCode } satisfies ValueObjectContract<
      Code,
      CodeError
    >;
    assert.equal(typeof notResult.parse, 'function');
  });

  it('recusa em compilação um erro que não é string', () => {
    // @ts-expect-error
    type NumericError = ValueObjectContract<Code, 404>;
    const proof: NumericError | null = null;
    assert.equal(proof, null);
  });
});
