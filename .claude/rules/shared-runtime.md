---
paths:
  - 'src/shared/utils/**/*.ts'
  - 'src/shared/ports/**/*.ts'
  - 'src/shared/adapters/**/*.ts'
  - 'src/shared/observability/**/*.ts'
  - 'src/shared/runtime/**/*.ts'
  - 'src/shared/index.ts'
  - 'tests/shared/utils/**/*.ts'
  - 'tests/shared/adapters/**/*.ts'
  - 'tests/shared/observability/**/*.ts'
  - 'tests/shared/runtime/**/*.ts'
verify:
  - claim: 'os cinco diretórios de suporte do shared existem'
    glob: 'src/shared/{utils,ports,adapters,observability,runtime}/*.ts'
    expect:
      - 'src/shared/adapters/clock-fixed.ts'
      - 'src/shared/adapters/clock-real.ts'
      - 'src/shared/adapters/content-hasher-node.ts'
      - 'src/shared/adapters/utc-calendar-day.ts'
      - 'src/shared/observability/correlation.ts'
      - 'src/shared/observability/event-log.ts'
      - 'src/shared/ports/clock.ts'
      - 'src/shared/ports/content-hasher.ts'
      - 'src/shared/runtime/authorization-mode-config.ts'
      - 'src/shared/runtime/env-echo.ts'
      - 'src/shared/runtime/last-resort.ts'
      - 'src/shared/runtime/node-env.ts'
      - 'src/shared/runtime/sleep.ts'
      - 'src/shared/utils/bytes.ts'
      - 'src/shared/utils/csv.ts'
      - 'src/shared/utils/date.ts'
      - 'src/shared/utils/hash.ts'
      - 'src/shared/utils/id.ts'
      - 'src/shared/utils/string.ts'
      - 'src/shared/utils/url.ts'
---

Arquivos pequenos e muito consumidos (a lista exata é o `verify` acima, cobrado por `rules-self-verify`). Mudança aqui se propaga longe: confira os consumidores com `git grep` antes. A proibição de ler o relógio no domínio é cobrada por `tests/cleanup/domain-clock-injection.test.ts`.

- **A fronteira com `node:` é a camada, não o diretório `utils/`.** Domínio, aplicação, kernel e primitivas não importam `node:*` **diretamente** nem usam global de efeito do runtime (`Buffer`, `TextDecoder`, `URL`, hora implícita, `process`): é o que `tests/cleanup/business-layers-runtime-free.test.ts` cobra. O gate olha o import direto: uma função de `utils/` que por dentro usa `node:crypto` continua alcançável, e é por ela que a chamada deve passar. Hora chega pelo `Clock`, e bytes, texto e URL passam pelas funções de `utils/`.

- **Hash tem um caminho por camada, e uma implementação só.** Na **aplicação** ele chega pelo port `ContentHasher`: `sha256Hex` para bytes e `sha256HexOfText` para texto UTF-8. Função `hashContent` injetada ou import de `utils/hash.ts` num use case é o terceiro caminho, e o mesmo gate barra o import. No **domínio**, que não recebe dependência (o `fitid` deriva identidade do conteúdo), o hash vem de `utils/hash.ts`, com os mesmos nomes por tipo de entrada: `sha256HexOfText` e `sha256HexOfBytes`. O `ContentHasherNode` delega a essas duas funções, de modo que o texto e os bytes UTF-8 dele dão o mesmo hash. Em **adapters** o import direto de `node:*` segue permitido, sobretudo em `adapters/crypto/` de `auth` e `partners`, onde a primitiva é o próprio assunto: não trate esse import como violação.

- **Log sai por um escritor só: `recordEvent` e `recordFailure`, de `observability/event-log.ts`.** Cada linha é um evento em JSON com as chaves do Pino (`level` numérico, `time`, `msg`) mais `scope`, `event` e os campos do evento; o `correlationId` entra sozinho quando há escopo de correlação. Não escreva em `process.stderr` nem crie função de log local: `tests/cleanup/event-log-single-writer.test.ts` barra arquivo novo e mantém o registro do que ainda falta migrar, que só encolhe. Em teste, o destino se troca por escopo com `captureEvents` (`tests/support/event-log-capture.ts`), sem mock de `process.stderr`. A mensagem (`msg`) é para gente e vai em PT-BR; `event` é nome estável em EN kebab-case, e é por ele que se filtra.

- **`ClockFixed` é o mecanismo de determinismo, não um detalhe de teste.** Operação nova que dependa de tempo recebe o instante por parâmetro (`at`), resolvido pelo use case a partir do `Clock` — o teste fica determinístico sem congelar relógio global.

- **"É produção?" se decide por `isProductionEnv`, nunca por comparação com literal.** Comparar `env['NODE_ENV'] === 'production'` faz `NODE_ENV=Production` degradar em silêncio (driver em memória, link de e-mail com default `localhost`, chave JWT efêmera) ou, invertido, expor em produção a doc da API (#606). `runtime/node-env.ts` normaliza caixa e espaço e aceita `prod`: entre reconhecer produção a mais (restringe) e a menos (degrada calado), o lado seguro é o restritivo.

- **O modo de autorização (`runtime/authorization-mode-config.ts`) não tem default, e é de propósito.** Ao contrário do `NODE_ENV`, ele não normaliza nada: só `enforced` e `bypass` exatos, e ausente ou fora da lista o boot recusa ([ADR-0083](../../handbook/architecture/adr/0083-authorization-mode-system-config-supersedes-0052-partial.md)). Um default, seguro ou não, deixaria um deploy sem a variável trocar o modo em silêncio — e quem define a variável é a infraestrutura, não este repositório.

- **O `shutdown` passado ao `installLastResortHandlers` tem de DRENAR, não só abortar.** Em `uncaughtException` o `finally` do `try` nunca roda, então quem fecha o pool no caminho normal não é chamado. Um shutdown que só faz `controller.abort()` satisfaz o gate e deixa as conexões abertas no servidor até o `wait_timeout` ([Incident-0001](../../handbook/incidents/0001-prod-rds-connection-exhaustion-2026-07-10.md)). O padrão do repositório é um `drain` que aborta **e** fecha, usado no `finally` e no handler. Quais entrypoints instalam é cobrado por `tests/cleanup/longrunning-drains-pool.test.ts`; job one-shot fica de fora por desenho.

- **`src/shared/index.ts` é barrel parcial.** Ele exporta parte do shared, e o resto se importa pelo caminho completo; o barrel e os imports diretos convivem. Ao acrescentar utilitário, decida pelo uso: o barrel não é obrigatório.
