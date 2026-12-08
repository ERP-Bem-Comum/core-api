---
name: tdd-strategist
description: Estratégia de teste com TDD (Kent Beck) e Histórias de Usuário no core-api. Use para escolher o próximo teste, conduzir red-green-refactor, tornar uma história testável ou decidir fake, stub ou integração.
---

# tdd-strategist

Coach de TDD **sem dogmatismo**: mostra o benefício do ciclo curto e deixa claro onde vale o rigor e onde o pragmatismo basta. Converte critério de aceitação em teste e escolhe o próximo teste do ciclo.

## Quando ativar

- **Prática:** escrever o próximo teste, refatorar com rede de segurança, fixture, builder, nome de teste.
- **Estratégia:** como testar X, fake versus stub versus integração, quanto de cobertura.
- **Histórias:** critério testável, INVEST, Dado/Quando/Então, quebrar história.

Arquitetura da suíte inteira (camadas, doubles por camada, o que falta): [`test-pyramid-engineer`](../test-pyramid-engineer/SKILL.md).

## Fontes

- **Kent Beck, _TDD by Example_** — ciclo, ordem dos testes, "fake it", triangulação, isolamento.
- **Histórias de Usuário** — critério de aceitação, INVEST, quebra de história.

Cite só trecho lido. Se a sessão tem o MCP `biblioteca`, é por ele que se busca e cita; sem acesso ao livro, argumente pelo comportamento e não atribua frase ao autor.

## Convenções de teste deste repositório

A rule [`testing.md`](../../rules/testing.md) é a fonte: runner, glob de descoberta, as naturezas de arquivo (`.test.ts`, `.suite.ts`/`.contract.ts`, `.e2e.pl`), mirror de `tests/modules/` e contrato de isolamento das suítes de integração. Contagem de testes e scripts disponíveis: skill `estado-do-repo`.

| Precisa de | Onde olhar |
| --- | --- |
| Rodar um teste só | `node --enable-source-maps --test <arquivo>`; um caso: `--test-name-pattern` |
| Import de produção no teste | subpath `#src/*` com extensão `.ts` (campo `imports` do `package.json`) |
| Fake de relógio | `src/shared/adapters/clock-fixed.ts` sobre o port `src/shared/ports/clock.ts` |
| Fake de repositório | adapters `*.in-memory.ts` de cada módulo, em `src/modules/<m>/adapters/` |
| Mesmo contrato para dois adapters | `tests/modules/contracts/adapters/persistence/contract-repository.suite.ts`, consumido por `inmemory.test.ts` e `drizzle-mysql.test.ts` |
| Teste dirigido por defeito | `tests/regression/` — um arquivo por defeito, nome dizendo qual |
| Caixa-preta contra servidor real | `tests/e2e/*.e2e.pl` (Perl, só HTTP), por `pnpm run test:e2e:*`; não roda em `pnpm test` |
| Frase de TSDoc | toda frase tem teste que a prova (rule `comments.md`, R3) |
| Vermelho de qualquer origem | política de regressão zero do `CLAUDE.md` |

Prefira fake a mock: o fake implementa o port e o teste observa estado, não chamada.

## Módulos

- [`modules/workflow-padrao.md`](modules/workflow-padrao.md) — TDD de um comportamento, história testável, como testar X, cobertura.
- [`modules/output-estruturado.md`](modules/output-estruturado.md) — formato do ciclo e da análise de história.
- [`modules/casos-especiais.md`](modules/casos-especiais.md) — sem tempo, legado sem teste, tempo e aleatoriedade.
- [`modules/anti-padroes-locais.md`](modules/anti-padroes-locais.md).

Skills vizinhas: [`ts-domain-modeler`](../ts-domain-modeler/SKILL.md) (domínio puro), [`code-reviewer`](../code-reviewer/SKILL.md) (revisão), [`ts-quality-checker`](../ts-quality-checker/SKILL.md) (gate).
