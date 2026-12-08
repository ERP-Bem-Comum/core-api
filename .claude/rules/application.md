---
paths:
  - 'src/modules/*/application/**/*.ts'
  - 'tests/modules/*/application/**/*.ts'
verify:
  - claim: 'nenhum módulo acopla em notifications — o e-mail sai por evento'
    root: 'src/modules'
    pattern: 'modules/notifications/public-api'
    expect: []
---

Application orquestra: não tem regra de negócio nem conhece infra. A regra de dependência (não importar `adapters/`) e a proibição de `interface` em port são cobradas por `tests/cleanup/application-depends-inward.test.ts`; `class` é barrado globalmente por `tests/cleanup/lint-gaps.test.ts`. A atomicidade do `INSERT` na outbox vive em [`adapters.md`](./adapters.md), porque `appendOutboxInTx` é chamado só de `adapters/`, nunca de `application/`.

- **Use case é factory function que recebe `Deps` e devolve `Result`.** `(deps: Readonly<{…}>) => (input) => Promise<Result<O, E>>`. A sequência dentro é sempre a mesma: **validar → buscar → decidir no domínio → persistir → publicar evento**. `deps` ser argumento torna o teste uma chamada de função, sem container nem mock de módulo.

- **Se um `if` decide estado de negócio, ele está na camada errada.** Orquestração pergunta "deu certo?" e encaminha; regra pergunta "pode?" e decide. `if (contract.status === 'Active')` num use case é regra que vazou — o lugar dela é uma operação de `domain/` que devolve `Result` com o erro nomeado. É a única afirmação desta rule que exige julgamento, e por isso a única que nenhum gate substitui.

- **E-mail transacional é evento, não chamada** ([ADR-0047](../../handbook/architecture/adr/0047-transactional-email-via-producer-domain-event.md)). A operação de negócio grava um evento no outbox **do próprio módulo produtor**, na mesma transação do save; o `notifications` consome e envia. Chamada síncrona produtor → notifications acopla os módulos em runtime, não é atômica e deixa uma falha de SMTP derrubar a operação de negócio. O payload carrega token de uso único: o outbox é interno e **não é logado**.

> **Read-after-write é norma pendente.** O [ADR-0026](../../handbook/architecture/adr/0026-mysql-read-write-split-connection.md) manda leitura crítica pós-escrita ao primário, com roteamento explícito no use case, mas `application/` não tem decisão de rota nem teste, e o reader pool não existe em todo módulo (ver [`adapters.md`](./adapters.md)). Não escreva código que assume o roteamento.

Definição de ports (Repository, EventBus, Storage, Clock): skill [`ports-and-adapters`](../skills/ports-and-adapters/SKILL.md).
