[← Voltar para ADRs](./README.md)

# ADR-0077: Trabalho de fundo dentro do processo, por configuração — supersedes ADR-0041 §1, §2 e o layout de job

- **Status:** Accepted
- **Date:** 2026-12-02
- **Deciders:** Gabriel Aderaldo (Tech Lead)
- **Supersedes:** [ADR-0041](./0041-specialized-workers-and-oneshot-jobs.md), **parcialmente**: a Decisão §1 (um processo por responsabilidade), a §2 para os jobs **periódicos** (cron externo) e o §"Padrão canônico de um job novo". Seguem vigentes a §3 (`worker_threads`/`cluster` não servem para trabalho I/O-bound), a §4 (coordenação por `UNIQUE`, hoje o `claimJobRun`) e a §5 (fila de jobs adiada).
- **Registra:** a consolidação dos workers em grupos (`WORKER_GROUP`, #407), que estava em produção sem ADR.
- **Relacionado:** [ADR-0015](./0015-mysql-outbox-pattern.md) (outbox com polling) · [ADR-0064](./0064-outbox-fanout-per-consumer-progress.md) (progresso por consumidor, claim com `SKIP LOCKED`) · [Inquiry-0022](../../inquiries/0022-jobs-anti-pattern-essential-vs-accidental.md) (a mesma sensação de excesso em `src/jobs/`, lida então como complexidade essencial) · [Inquiry-0038](../../inquiries/0038-fim-do-compose-como-modelo-de-execucao.md) (fim do compose como modelo de execução)

---

## Contexto

Medido em 2026-12-02, sobre `dev` em `dc691544`:

- `src/workers` + `src/jobs` somam **3.056 linhas**, com **647 de comentário** (21%), fora do gate de comentários.
- **Duas ligações para a mesma lógica.** Os 6 `run.ts` avulsos de worker (694 linhas) não rodam em produção. Em produção roda `src/workers/runner/run.ts`, que monta tudo em `runner/specs.ts` (471 linhas, **sem teste direto**). Os avulsos sobrevivem com 6 scripts no `package.json` e uma allowlist em `tests/cleanup/workloads-manifest.test.ts:79-86`.
- **Esqueleto copiado em 15 entrypoints, sem helper:** `EX_CONFIG` ×15, cauda `main().then().catch()` ×14, formatação de `cause` ×23 e o bloco de sinal e drain ×7. São cerca de 380 linhas.
- **Os 4 containers de worker são o mesmo código.** O que muda entre eles é só configuração (`WORKER_GROUP`). Os dois scans da VAN reescrevem o loop em vez de usar o `runLoop` de `src/shared/outbox/outbox-worker.ts`.
- **Acoplamento sem vigilância.** Workers e jobs importam `adapters/`, `application/` e `domain/` de módulos, e `tests/cleanup/module-boundary.test.ts:17-20` os exclui como "composition root".
- **Os dois jobs periódicos não rodam.** O `contracts-sweeper` (o piloto do ADR-0041) e o `outbox-sweeper`, de que o ADR-0064 §3 depende, estão `declared-only` em `src/deploy/workloads.ts`. O cron externo que a §2 previa nunca foi provisionado.

### O que dizem as fontes

- **Documentação do Node** (v26.13.1, <https://beta.docs.nodejs.org/>):
  - `worker_threads` servem para CPU: "They do not help much with I/O-intensive work. The Node.js built-in asynchronous I/O operations are more efficient than Workers can be."
  - Sobre processos: "Each process has its own memory, with their own V8 instances. […] spawning a large number of child Node.js processes is not recommended" (`child_process`).
  - O loop periódico cancelável é nativo e Stable: `timers/promises` (`setInterval` como *async iterator*, com `signal`), mais `AbortSignal.any()` e `AbortSignal.timeout()`.
- **Newman** chama o monólito de "the sensible default choice" (*Building Microservices*, cap. 1, Advantages of Monoliths). Separar exige razão explícita: escala independente, isolamento real ou trabalho longo. E distribuir em processos "não garante mais robustez; poderia significar exatamente o contrário, pois a área de superfície para falhas seria maior" (*Migrando Sistemas Monolíticos para Microsserviços*, cap. 2, Aumentar a robustez).
- **Parnas.** Os módulos devem esconder decisões difíceis ou que mudam e, por isso, "will not correspond to steps in the processing" (*On the Criteria…*, Conclusion). O ADR-0041 usou Parnas para justificar **processos** separados. Responsabilidade isolada, porém, é fronteira de **módulo**, e não exige processo próprio. A decisão que muda e merece ficar escondida é o mecanismo de claim e despacho, não cada worker.
- **Fowler** (*Refactoring*, cap. 3): *Middle Man*, *Lazy Element* e *Speculative Generality* descrevem os `run.ts` que só repetem a ligação do runner.
- **Shvets** (*Mergulho nos Padrões de Projeto*, Strategy): em linguagem com funções, a estratégia pode ser uma função, "sem inchar seu código com classes e interfaces adicionais". Um mapa `grupo → loops` e `tipo de evento → handler` já é Strategy.
- **Contraponto.** Nenhum autor do acervo afirma que assíncrono é erro, e Newman declara viés a favor da colaboração orientada a eventos (*Building Microservices*, cap. 5). O outbox fica. O que muda é **onde** ele roda e quanta cerimônia o cerca.

## Decisão

1. **Um runtime de processo de fundo, em funções.** Em `src/shared/runtime/`:
   - `runJob(main)`: código de saída, formatação de erro e handlers de último recurso;
   - `runLoops(loops, signal)`: um `AbortController` por processo, `SIGTERM`/`SIGINT` → `abort`, drain do pool;
   - o loop periódico sobre `timers/promises`.

   Nenhum entrypoint repete esse esqueleto. Os scans da VAN passam a ser *loops* do mesmo runtime.
2. **Os 6 `run.ts` avulsos de worker saem**, com os scripts e a allowlist. Cada grupo é uma lista de loops, montada por uma função testada, com configuração tipada.
3. **Os grupos de worker rodam dentro do processo HTTP, ligados por configuração.**
   - `WORKER_GROUPS=outbox,projections,email,van` liga os grupos no próprio `server.ts`, e o padrão de deploy é um processo só.
   - Separar continua possível sem código novo: outra instância com `HTTP=off` e só os grupos que se quer isolar. Isso é para quando houver motivo medido (escala ou isolamento).
   - O claim por consumidor com `SKIP LOCKED` (ADR-0064) já aceita várias instâncias consumindo ao mesmo tempo.
4. **Os jobs periódicos rodam dentro do processo, agendados** pelo mesmo runtime. A execução única por janela já é garantida pelo `claimJobRun` (`UNIQUE`, ADR-0041 §4). Com isso, não é preciso cron externo. `migrate`, `sync-permissions` e os backfills **continuam one-shot**: rodam antes do deploy, ou sob demanda.
5. **Workers e jobs entram na fronteira.** Só importam `<module>/public-api/`, e o `module-boundary.test.ts` passa a varrê-los. Os entrypoints entram no `SANITIZED_ROOTS` do gate de comentários.

### Execução por fases

Cada fase é um commit com gate verde:

1. Runtime (decisão 1) e remoção dos avulsos (2), sem mudar a topologia.
2. Fronteira e comentários (5).
3. Grupos no processo HTTP (3), com o compose, o Procfile e o `workloads.ts` refletindo um processo só.
4. Jobs periódicos agendados no processo (4), e retirada dos serviços de cron e dos `declared-only`.

## Consequências

### Positivas

- Menos código de cerimônia (alvo: −700 linhas de `run.ts` e −380 de esqueleto) e um ponto só para sinal, drain e erro.
- Os dois sweepers passam a rodar de fato, sem infraestrutura de cron.
- Um deployável e um processo no caso comum. Menos variáveis por unidade em `workloads.ts` e `env-catalog.ts`.
- O que roda em produção (`specs.ts` e o runtime) ganha teste direto.

### Negativas / custos

- **Event loop compartilhado.** Um handler que gaste CPU atrasa requisições HTTP. Hoje todos são I/O (MySQL, S3, SMTP), e a doc do Node manda isolar CPU-bound em `worker_threads` de um pool: essa é a regra para um handler pesado no futuro.
- **Isolamento de falha menor no processo único.** Uma exceção não tratada num loop derruba também o HTTP. A mitigação é `Promise.allSettled` entre loops, `Result` na borda de cada handler e handlers de último recurso. Quando um grupo precisar de isolamento real, ele vai para outra instância por configuração (decisão 3).
- **Toda instância HTTP passa a consumir**, se o grupo estiver ligado. É seguro pelo claim por consumidor, mas multiplica o polling. O padrão é ligar os grupos numa instância só.

## Alternativas consideradas

| Alternativa | Por que não |
| :--- | :--- |
| Manter a topologia e só extrair helpers | Resolve a repetição, mas mantém 4 processos que são o mesmo código e o cron que nunca foi provisionado |
| `worker_threads` para os workers | A doc do Node: não ajudam em I/O; custo de criação e de memória sem ganho |
| `cluster` | Serve para compartilhar porta TCP; duplicaria o polling em cada worker |
| Fila (BullMQ/Valkey) | Segue adiada pela §5 do ADR-0041; acrescenta infraestrutura e assíncrono, contra a direção deste ADR |

## Referências

- Documentação do Node v26.13.1: `worker_threads`, `child_process`, `timers` (Timers Promises API), `globals` (`AbortSignal.any`/`timeout`), `process` (Signal events).
- Newman, *Building Microservices*, cap. 1 (The Modular Monolith; Advantages of Monoliths) e cap. 5 (Proceed with Caution); *Migrando Sistemas Monolíticos para Microsserviços*, cap. 2.
- Parnas, *On the Criteria To Be Used in Decomposing Systems into Modules*, The Criteria e Conclusion.
- Fowler, *Refactoring*, cap. 3 (Lazy Element, Speculative Generality, Middle Man).
- Shvets, *Mergulho nos Padrões de Projeto*, Strategy e Template Method (Prós e contras; Relações com outros padrões).
- Stemmler, *SOLID*, cap. 51 (Hexagonal: Drawbacks) e cap. 56 (Minimal Classes & Methods).
