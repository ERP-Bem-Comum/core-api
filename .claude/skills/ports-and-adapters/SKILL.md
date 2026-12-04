---
name: ports-and-adapters
description: Como o core-api expressa dependência externa como port (type) e a implementa em adapter, e como o use case orquestra os dois. Use ao criar ou mudar arquivo em `src/modules/*/application/` ou `src/modules/*/adapters/`.
---

# ports-and-adapters

O domínio nunca conhece infra: declara o que precisa como **port** (um `type`), e um **adapter** fora dele implementa. Esta skill cobre `src/modules/<m>/application/` (use cases, ports) e `src/modules/<m>/adapters/`; tipo de agregado, VO e evento são da [`ts-domain-modeler`](../ts-domain-modeler/SKILL.md), fronteira entre módulos é da [`modular-monolith`](../modular-monolith/SKILL.md).

As regras de camada que gates já cobram — `interface` em port, `application/` importando `adapters/`, `class` — e as que exigem julgamento estão nas rules [`application.md`](../../rules/application.md) e [`adapters.md`](../../rules/adapters.md). Leia-as; não se repetem aqui.

## Onde cada port mora

| Port                                                   | Lugar                                                         |
| :----------------------------------------------------- | :------------------------------------------------------------ |
| Repositório de um agregado                             | `src/modules/<m>/domain/<agregado>/repository.ts`              |
| Outra dependência do módulo (storage, outbox, leitura) | `src/modules/<m>/application/ports/`                           |
| Compartilhado por todo módulo                          | `src/shared/ports/` — ex.: o `Clock`, em `clock.ts`            |

Port sobe para `src/shared/ports/` quando dois ou mais módulos precisam do **mesmo** contrato, não antes.

## Driving e driven

- **Driving** (quem chama): rota HTTP, worker, job, teste. Não tem `type` próprio: o use case **é** a porta de entrada.
- **Driven** (o que o núcleo chama): repositório, storage, clock, envio de e-mail. Sempre um `type Readonly<{ … }>` de funções que devolvem `Result` (ou `Promise<Result>`), recebido pelo use case em `Deps`.

Não inverta dependência sem motivo: port se justifica quando há mais de uma implementação (real e de teste) ou quando o efeito muda comportamento observável (banco, relógio, rede, evento). Função pura e observabilidade (`src/shared/observability/`) não precisam de port.

## Use case

Factory `(deps) => (input) => Promise<Result<O, E>>`, com `Deps` `Readonly`. Sequência: validar a entrada → buscar → decidir no domínio → persistir. A operação de domínio devolve o agregado novo **e** o evento; o use case entrega os dois ao `save` do repositório, e o adapter grava estado e outbox na mesma transação. Não existe "publicar depois do save" como chamada separada.

Referência viva: `cancelContract` em `src/modules/contracts/application/use-cases/cancel-contract.ts`. O `E` do `Result` é a união dos erros do domínio e de cada port que o use case chama.

## Adapter

- **Converte exceção em `Result` na borda** — único lugar com `try/catch`. Referência: `createDrizzleContractRepository` em `src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts` (o helper `safe` e o `save` transacional).
- **Mapper row → domínio devolve `Result`**: o banco pode conter estado que o domínio recusa.
- **Par real + in-memory** é o padrão para repositório. O teste de use case roda contra o in-memory; uma suíte de contrato (`*.suite.ts`, ex.: `tests/modules/contracts/adapters/persistence/contract-repository.suite.ts`) roda os mesmos cenários contra os dois e é o que impede o in-memory de mentir.
- **Comportamento transversal é decorator** que preserva a assinatura do port (`with*`), composto num ponto só — o modelo é `buildEmailSender` ([`adapters.md`](../../rules/adapters.md)).

## Exemplo de port

```ts
import type { Result } from '#src/shared/primitives/result.ts';

import type { InvoiceId } from '../shared/ids.ts';
import type { Invoice } from './types.ts';
import type { InvoiceEvent } from './events.ts';

export type InvoiceRepositoryError = 'invoice-repo-unavailable' | 'invoice-repo-conflict';

export type InvoiceRepository = Readonly<{
  findById: (id: InvoiceId) => Promise<Result<Invoice | null, InvoiceRepositoryError>>;
  save: (
    invoice: Invoice,
    events: readonly InvoiceEvent[],
  ) => Promise<Result<void, InvoiceRepositoryError>>;
}>;
```

## Checklist

- [ ] Port no lugar da tabela acima, como `type Readonly<{ … }>` de funções.
- [ ] Use case é factory, recebe `Clock` em vez de chamar `new Date()`, e não tem `if` que decide estado de negócio.
- [ ] Evento vai no `save`, gravado na mesma transação do estado.
- [ ] Adapter devolve `Result`; nenhuma exceção sobe para `application/`.
- [ ] Repositório novo tem in-memory e entra numa suíte de contrato.

## Fontes

Decisão: [ADR-0015](../../../handbook/architecture/adr/0015-mysql-outbox-pattern.md) (outbox), [ADR-0010](../../../handbook/architecture/adr/0010-email-port-adapter-pattern.md) (e-mail como port), [ADR-0019](../../../handbook/architecture/adr/0019-document-storage-s3-with-minio-dev.md) (storage) — confira na skill [`estado-do-repo`](../estado-do-repo/SKILL.md) quais valem inteiros. Schema e migration: [`drizzle-schema-author`](../drizzle-schema-author/SKILL.md).
