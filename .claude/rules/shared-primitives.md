---
paths:
  - 'src/shared/primitives/**/*.ts'
  - 'tests/shared/*.test.ts'
verify:
  - claim: 'os testes das primitivas ficam fora do mirror, em tests/shared/'
    glob: 'tests/shared/primitives/**/*.ts'
    expect: []
  - claim: 'as cinco primitivas têm teste em tests/shared/'
    glob: 'tests/shared/*.test.ts'
    expect:
      - 'tests/shared/brand.test.ts'
      - 'tests/shared/exhaustive.test.ts'
      - 'tests/shared/immutable.test.ts'
      - 'tests/shared/result.test.ts'
      - 'tests/shared/value-object-contract.test.ts'
---

Cinco arquivos que sustentam o `src/`; os quatro primeiros quase todo arquivo consome, e o `value-object-contract.ts` é o tipo que os VOs do kernel satisfazem ([ADR-0081](../../handbook/architecture/adr/0081-telephone-kernel-value-object-contract.md)). O TSDoc de cada um descreve só o comportamento provado pelos testes em `tests/shared/` (rule `comments.md`); o porquê não mora no arquivo. `Brand` é para VO folha, nunca para agregado. `Object.freeze` fora da facade é cobrado por `tests/cleanup/immutable-facade-single-source.test.ts`; a semântica de `combine`, pelos dois `describe('combine — …')` de `tests/shared/result.test.ts`.

- **`result.ts` é a fundação do repositório — e não parece.** `Result` é importado por mais arquivos que qualquer outra coisa. Mudar a forma de `Result<T, E>`, de `ok`/`err` ou dos type predicates é breaking em massa. A rede é o `tsc`, que pega assinatura e não pega semântica de quem já consumia.

- **Os testes das primitivas não seguem o espelho da [`testing.md`](./testing.md).** Estão direto em `tests/shared/` (`result.test.ts`, `brand.test.ts`, `immutable.test.ts`, `exhaustive.test.ts`, `value-object-contract.test.ts`), não numa pasta `primitives/` espelhando `src/shared/primitives/`. Ao procurar o teste de uma primitiva, olhe um nível acima do esperado; ao criar um, crie ao lado dos outros — uma pasta nova passaria a ter dois lugares para a mesma coisa.
