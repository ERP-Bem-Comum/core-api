# Mapa de camadas — Vocke aplicado ao core-api

A pirâmide de Vocke não é proporção fixa; é heurística de custo e feedback. Cada camada tem escopo, double e gate próprios neste projeto.

## Unit (base — a maioria)

> Vocke: _"The foundation of your test suite will be made up of unit tests. (…) Unit tests have the narrowest scope of all the tests in your test suite. The number of unit tests in your test suite will largely outnumber any other type of test."_ (_The Practical Test Pyramid_, seção "Unit tests")

- **No core-api:** domínio puro (VOs, agregados) e use cases com ports fakeados.
- **Double:** **fake**, não mock de verificação. Um fake é implementação real e simplificada do port: `clock-fixed.ts`, `*.in-memory.ts`.
- **O que testar:** interface pública e caminhos não triviais (feliz e bordas). Não getter trivial nem estrutura interna.
- **Gate:** `pnpm test` (rápido, sempre roda).

## Integration

> Vocke: _"All non-trivial applications will integrate with some other parts (databases, filesystems, network calls to other applications). (…) Integration Tests are there to help. They test the integration of your application with all the parts that live outside of your application."_ (_The Practical Test Pyramid_, seção "Integration Tests")

- **No core-api:** adapter Drizzle/MySQL, storage S3, SMTP — com a dependência **real**.
- **Double:** nenhum na fronteira testada; o ponto é exercitar serialização e IO de verdade.
- **Gate:** opt-in `*_INTEGRATION=1`, por `pnpm run test:integration:*` (sobe a infra num projeto Docker próprio; ver o `CLAUDE.md`). Teste de IO real rodando no `pnpm test` puro é gate mal classificado.

## Contract

- **No core-api:** suíte parametrizada `.suite.ts`/`.contract.ts` — **uma** suíte que os adapters do mesmo port (in-memory e Drizzle) consomem.
- **Não confundir** com o contract test entre serviços (CDC, Pact) de Vocke: aqui o contrato é entre **port e adapters**. Mesma ideia, escopo local.
- **Gate:** a instância in-memory roda no `pnpm test`; a MySQL, atrás do opt-in.

## E2E (topo — o mínimo)

Vocke: empurre teste pirâmide abaixo; no topo, só jornadas críticas.

- **No core-api:** `tests/e2e/*.e2e.pl` — Perl, caixa-preta, só HTTP contra o servidor real; não conhece banco nem código.
- **Double:** nenhum.
- **Gate:** `pnpm run test:e2e:*`. **Não** roda no `pnpm test`; escrever um e2e esperando que o gate o execute deixa o caso sem cobertura.
- **Régua:** taxa de detecção de falha, medida por `scripts/quality/fault-inject.pl`.

## Heurística de classificação

```
Toca IO real (banco, FS, rede, SMTP)?
├── sim → está atrás de *_INTEGRATION=1?
│         ├── sim → Integration
│         └── não → MAL CLASSIFICADO: mover para o gate de integração
└── não → exercita uma unidade com fakes? → Unit
          é a mesma suíte para vários adapters? → Contract
          fala HTTP com o servidor de pé, sem conhecer o código? → E2E (.e2e.pl)
```
