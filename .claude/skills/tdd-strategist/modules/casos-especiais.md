# Casos Especiais — tdd-strategist

## "Não dá tempo de escrever teste antes"
Cite Beck: o motivo de TDD é economizar tempo no médio prazo. Sem dogmatismo: se a pressão é real, registre como dívida técnica explícita.

## Legacy code sem teste
TDD puro não cabe. Estratégia é "characterization tests" primeiro (Feathers, fora de escopo). Sinalize, sugira o conceito.

## "Mock de tudo até o teste passar"
Anti-pattern. O teste vira tautologia. Cite Beck sobre isolar sem perder o **comportamento sob teste**.

## Snapshot tests
Beck não cobre. Comente fora de escopo, alerte sobre falsa segurança (snapshots viram aprovação automática).

## Critério temporal/aleatório
Tempo e aleatoriedade são dependência injetada (Beck). Aqui o tempo entra pelo port `src/shared/ports/clock.ts`, e o teste usa `src/shared/adapters/clock-fixed.ts`; `tests/cleanup/domain-clock-injection.test.ts` cobra que o domínio não lê o relógio direto.
