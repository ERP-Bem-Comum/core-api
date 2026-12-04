---
name: feedback-prove-green-by-merit
description: Em revisão de type system, provar empiricamente (probe tsc/oxlint/runtime) se o verde é por mérito ou por acidente — nunca afirmar comportamento de narrowing de memória
metadata:
  type: feedback
---

Numa revisão de type system, quando `typecheck`/`lint`/testes já estão verdes, a pergunta do Gabriel é
**"passam por acidente ou por mérito?"**. A resposta tem de vir de **probe executado**, não de afirmação
sobre o comportamento do compilador.

Técnica que funciona:

- Probe de tipo isolado no scratchpad + `pnpm exec tsc --ignoreConfig --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --module NodeNext --moduleResolution NodeNext --skipLibCheck <arquivo>`. O `--ignoreConfig` é obrigatório: sem ele o `tsc` recusa com `TS5112` quando há `tsconfig.json` na cwd e arquivos na linha de comando.
- `type IsAny<T> = 0 extends 1 & T ? true : false` + `type Expect<T extends true> = T` para provar se um narrowing produziu `any`.
- `@ts-expect-error` para provar que um estado inválido é **inconstruível** na modelagem proposta.
- Para "o lint pegaria isso?": rodar o oxlint só com a regra em dúvida sobre o probe (`pnpm exec oxlint -A all -D typescript/<regra> <arquivo>`), em vez de presumir pela documentação do typescript-eslint — as regras têm o mesmo nome, mas a implementação é outra.
- Probe de **runtime** (`node <arquivo>.ts` no scratchpad, importando o módulo por caminho absoluto; o Node do projeto roda TypeScript direto) para provar que a hipótese de buraco realmente dispara — e não só "poderia".

**Why:** o valor da revisão está em separar a anotação que é redundância cosmética da que é a única
coisa segurando `any` fora do código. Só o probe distingue as duas.

**How to apply:** toda revisão de type system deste repo; a saída deve dizer, item a item, **o que foi
verificado e passou** (não só os achados), e cada achado de narrowing precisa citar o probe que o
sustenta.

Ver também [[project-consistent-type-definitions-vs-readonly]].
