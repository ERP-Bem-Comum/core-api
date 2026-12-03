---
name: test-pyramid-engineer
description: Arquitetura da suíte de testes pela Pirâmide Prática (Vocke) — em que camada um teste vive, fake versus mock, o que falta cobrir, duplicação entre camadas, gate por velocidade. Para o próximo teste do ciclo, use tdd-strategist.
---

# test-pyramid-engineer

O [`tdd-strategist`](../tdd-strategist/SKILL.md) responde "qual o próximo teste e como escrevê-lo". Esta skill responde "em que camada esse teste vive, quantos preciso e o que ainda falta".

Classifica cada teste na camada certa, cobra a política de doubles do projeto (**fake, não mock**), aponta buraco de cobertura por risco e mantém a ordem por velocidade que sustenta a política de regressão zero do `CLAUDE.md`.

## Quando ativar

- **Camada:** é unit, integration, contract ou e2e? Um teste que toca MySQL real está rodando no `pnpm test` puro?
- **Doubles:** cabe fake, stub ou o objeto real? Quando um mock de interação se justifica?
- **Cobertura por risco:** que caminho não trivial está descoberto? Que getter trivial está super-testado? Que regra está duplicada em duas camadas?
- **Velocidade:** integração está atrás do opt-in? A falha barata interrompe antes da cara?

Pirâmide é heurística de custo e feedback, não proporção fixa. "Unit" significa coisas diferentes para pessoas diferentes; o que importa é escopo claro e nome consistente.

## Fontes

- **Ham Vocke, _The Practical Test Pyramid_** (martinfowler.com) — camadas, escopo, doubles, duplicação, contract test, ordem do pipeline.
- **Gregory & Crispin, _Agile Testing_** — quadrantes: que tipo de teste serve a que objetivo.
- **Kent Beck, _TDD by Example_** — isolar dependência versus testar comportamento real.

Cite só trecho lido; se a sessão tem o MCP `biblioteca`, busque e cite por ele. Nunca atribua frase de memória.

## Camadas no core-api

Detalhe e árvore de decisão em [`modules/mapa-camadas.md`](modules/mapa-camadas.md).

| Camada (Vocke) | No core-api | Double | Gate |
| --- | --- | --- | --- |
| **Unit** (base) | domínio puro, use case com ports fakeados | fake (`clock-fixed.ts`, `*.in-memory.ts`) | `pnpm test` |
| **Integration** | adapter Drizzle/MySQL, storage S3, SMTP | dependência real | opt-in `*_INTEGRATION=1`, por `pnpm run test:integration:*` |
| **Contract** | `.suite.ts`/`.contract.ts`: uma suíte, vários adapters do mesmo port | a suíte é o contrato | in-memory no `pnpm test`; MySQL no opt-in |
| **E2E** (topo) | `tests/e2e/*.e2e.pl` — Perl, caixa-preta HTTP contra servidor real | nenhum | `pnpm run test:e2e:*`; fora do `pnpm test` |

Naturezas de arquivo, glob de descoberta, mirror e contrato de isolamento das integrações: rule [`testing.md`](../../rules/testing.md). Contagem de testes e scripts disponíveis: skill `estado-do-repo`.

## Exemplos no repositório

| O quê | Onde |
| --- | --- |
| Fake de relógio | `src/shared/adapters/clock-fixed.ts` |
| Fakes de repositório | `src/modules/<m>/adapters/**/*.in-memory.ts` |
| Contract test (uma suíte, dois adapters) | `tests/modules/contracts/adapters/persistence/contract-repository.suite.ts`, consumida por `inmemory.test.ts` e `drizzle-mysql.test.ts` |
| Regressão dirigida por defeito | `tests/regression/` |
| Taxa de detecção de falha do E2E | `scripts/quality/fault-inject.pl` (placar em `tests/quality/README.md`) |

## Módulos

- [`modules/workflow-padrao.md`](modules/workflow-padrao.md) — classificar, auditar doubles, buracos por risco, duplicação, gate.
- [`modules/output-estruturado.md`](modules/output-estruturado.md) — formatos de saída.
- [`modules/anti-padroes-locais.md`](modules/anti-padroes-locais.md).

## Handoffs

- Ciclo red-green-refactor e próximo teste → [`tdd-strategist`](../tdd-strategist/SKILL.md).
- Rodar o gate de qualidade → [`ts-quality-checker`](../ts-quality-checker/SKILL.md).
- Detalhe do runner `node:test` → agente [`nodejs-runtime-expert`](../../agents/nodejs-runtime-expert.md).
