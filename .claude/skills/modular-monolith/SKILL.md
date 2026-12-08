---
name: modular-monolith
description: Fronteiras entre módulos do core-api — o que cada um expõe na `public-api/`, como outro módulo o consome (evento ou leitura síncrona) e quem é dono de cada tabela. Use ao criar módulo, mover arquivo ou fazer um módulo depender de outro.
---

# modular-monolith

Cada pasta de `src/modules/` é um bounded context com dados próprios, que um dia pode ser extraído como serviço cortando pelo eixo que já existe. Esta skill decide **onde** cada coisa vive e **por onde** um módulo alcança outro; lógica de negócio é da [`ts-domain-modeler`](../ts-domain-modeler/SKILL.md), port e adapter da [`ports-and-adapters`](../ports-and-adapters/SKILL.md). A lista de módulos e o que cada `public-api/` exporta hoje: invoque a skill [`estado-do-repo`](../estado-do-repo/SKILL.md).

Decisão: [ADR-0006](../../../handbook/architecture/adr/0006-modular-monolith-core-api.md) (monolito modular), [ADR-0014](../../../handbook/architecture/adr/0014-mysql-database-isolation.md) (isolamento de dados por prefixo), [ADR-0015](../../../handbook/architecture/adr/0015-mysql-outbox-pattern.md) (outbox), [ADR-0032](../../../handbook/architecture/adr/0032-transient-http-composition-read-until-bff.md) (leitura síncrona transitória).

## O que já é cobrado por gate

- Import de outro módulo só por `src/modules/<m>/public-api/`: `tests/cleanup/module-boundary.test.ts` (anti-padrão 3 do `CLAUDE.md`).
- `application/` não importa `adapters/`: `tests/cleanup/application-depends-inward.test.ts`.
- Cada módulo declara só tabelas com o próprio prefixo, e nenhuma com o de outro: `tests/cleanup/table-prefix-isolation.test.ts`. A única tabela cross-módulo é `eventos_processados`, declarada em `src/shared/persistence/schemas/` ([`adapters.md`](../../rules/adapters.md)).

O resto é julgamento.

## Layout

```
src/
├── shared/
│   ├── primitives/   Result, Brand, immutable
│   ├── kernel/       VOs transversais estáveis (Money, Period, PlainDate, Cpf, Cnpj, UserRef)
│   ├── ports/        ports usados por todo módulo (Clock)
│   ├── outbox/       mecânica de outbox compartilhada
│   ├── persistence/  pool, transação, colunas de identificador
│   └── http/, observability/, runtime/, adapters/, utils/
├── modules/<m>/
│   ├── domain/       TS puro
│   ├── application/  use cases e ports
│   ├── adapters/     persistence, http, storage, outbox
│   ├── worker/       consumidores do módulo, quando há
│   └── public-api/   a fachada do módulo
├── jobs/, workers/   entrypoints
└── server.ts         entrypoint HTTP
```

Para quem `src/shared/kernel/` e `src/shared/primitives/` existem: [`domain.md`](../../rules/domain.md) e [`shared-primitives.md`](../../rules/shared-primitives.md). Algo sobe de um módulo para `src/shared/` quando dois ou mais módulos precisam do **mesmo** conceito; compartilhar cedo é acoplamento.

## `public-api/` é a fachada, não só tipos

É tudo o que sai do módulo: tipos e decoder dos eventos de integração (`events.ts`), ports de leitura e suas implementações (`read.ts`), plugin e composição HTTP (`http.ts`), aplicação de migrations (`migrate.ts`), permissões. Quem a consome: outros módulos e os composition roots (`src/server.ts`, `src/jobs/`, `src/workers/`).

- Arquivo de `public-api/` reexporta de dentro do próprio módulo; nunca implementa regra.
- Evento de integração publica o subconjunto que o consumidor precisa, versionado por `schema_version`. Campo aditivo não exige bump; mudança de forma é coordenada com todo consumidor.
- Ao extrair o módulo, `public-api/` vira o contrato de rede; o resto fica opaco.

## Dois regimes de consumo, e qual escolher

1. **Assíncrono, por evento** (o padrão). O produtor grava o evento no **próprio** outbox, na transação do `save`; o consumidor tem worker próprio, marca progresso em `eventos_processados` e mantém uma projeção idempotente nas **próprias** tabelas. Use quando o consumidor reage a um fato ou precisa de dado do outro módulo para consulta frequente.
2. **Síncrono, por leitura na `public-api/`** (`read.ts`). Composição na borda, explicitamente transitória até o BFF (ADR-0032). Use só quando o dado precisa estar atualizado no momento da operação (ex.: validar que uma referência existe) e a decisão pertence ao dono do dado.

Nunca: um módulo lê ou escreve tabela de outro, importa o `domain/`/`application/` de outro, ou chama use case alheio por fora da `public-api/`. Referência a entidade de outro módulo é coluna de id sem FK, registrada em `tests/cleanup/fk-omission-registry.test.ts`.

**Sessão de trabalho mexe em um módulo por vez** (anti-padrão 2 do `CLAUDE.md`).

## Exemplo — consumidor de evento de outro módulo

```ts
import type { ContractsModuleEvent } from '#src/modules/contracts/public-api/events.ts';

export type ContractSeen = Readonly<{ contractId: string; seenAt: Date }>;

export const toContractSeen = (event: ContractsModuleEvent): ContractSeen | undefined =>
  event.type === 'ContractCreated'
    ? { contractId: event.contractId, seenAt: event.occurredAt }
    : undefined;
```

Forma, não contrato: os campos reais do evento estão em `src/modules/contracts/public-api/events.ts`.

## Anti-padrões

| Errado                                                          | Certo                                                         |
| :-------------------------------------------------------------- | :------------------------------------------------------------ |
| `import … from '#src/modules/contracts/domain/…'` noutro módulo | importar de `#src/modules/contracts/public-api/…`             |
| Tabela lida por dois módulos                                    | dono único; o outro projeta por evento                        |
| Use case de um módulo chamando repositório de outro             | evento, ou port de leitura da `public-api/`                   |
| Helper de um módulo reutilizado por outro                       | subir para `src/shared/`                                      |
| Leitura síncrona nova "porque é mais simples"                   | evento; síncrono só com a justificativa do ADR-0032           |
| Outbox compartilhado sabendo o schema de cada módulo            | cada módulo tem o seu; o transporte não conhece o payload     |
