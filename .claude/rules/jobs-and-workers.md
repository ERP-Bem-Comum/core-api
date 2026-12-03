---
paths:
  - 'src/jobs/**/*.ts'
  - 'src/workers/**/*.ts'
  - 'src/modules/*/worker/**/*.ts'
  - 'src/shared/outbox/**/*.ts'
  - 'tests/jobs/**/*.ts'
  - 'tests/workers/**/*.ts'
  - 'tests/modules/*/worker/**/*.ts'
verify:
  - claim: 'a topologia é por grupo; o seletor é LIDO só no runner, DECLARADO só no manifesto e DESCRITO só no catálogo'
    root: 'src'
    pattern: 'WORKER_GROUP'
    expect:
      - 'src/deploy/env-catalog.ts'
      - 'src/deploy/workloads.ts'
      - 'src/workers/runner/run.ts'
  - claim: 'a spec de worker é declarada num lugar só, e é o mesmo que agrupa'
    root: 'src'
    pattern: 'SpecBuilder'
    expect:
      - 'src/workers/runner/specs.ts'
  - claim: 'a coordenação multi-instância de job existe e é exercida pelo sweeper'
    root: 'src'
    pattern: 'claimJobRun'
    expect:
      - 'src/jobs/contracts/sweeper/run.ts'
      - 'src/modules/contracts/adapters/persistence/repos/job-run.drizzle.ts'
---

A disciplina one-shot do job — sem `setInterval`, sem listener de sinal — e o shutdown cooperativo do worker contínuo são cobrados por `tests/cleanup/jobs-oneshot-discipline.test.ts`. Não repetir aqui.

- **Produção roda um processo por GRUPO, não um por worker.** O processo é `src/workers/runner/run.ts` com `WORKER_GROUP=<grupo>`, e os grupos e as specs de cada um vivem em `GROUPS` (`src/workers/runner/specs.ts`). É assim no `compose.yaml` e no `Procfile`. Ao raciocinar sobre paralelismo ou conexões, a unidade é o **grupo**: a consolidação existe para cortar tasks e pools contra o banco ([Incident-0001](../../handbook/incidents/0001-prod-rds-connection-exhaustion-2026-07-10.md)).

  **Declarado não é provisionado.** O grupo `van` está declarado com `provisioning: 'declared-only'` em `src/deploy/workloads.ts`, e a [inquiry-0038](../../handbook/inquiries/0038-fim-do-compose-como-modelo-de-execucao.md) registra que ele não está provisionado nos ambientes.

  **O `compose.yaml` não gera os taskdefs.** O [ADR-0068](../../handbook/architecture/adr/0068-env-fail-fast-every-environment.md) registra que as variáveis de homologação e produção são postas à mão e que os ambientes são operados por terceiro e provisionados por taskdef; se existe gerador, ele não está nesta árvore (inquiry-0038 §4). Não afirme a direção compose → taskdef sem medir.

  Os grupos não estão todos no mesmo profile do compose: `van` tem profile próprio. Por isso `tests/infra/worker-runner-compose.test.ts` mede o profile `workers`, não o runner — comparar as duas contagens sem essa distinção faz uma parecer defeito da outra.

- **A unidade de deploy se declara em [`src/deploy/workloads.ts`](../../src/deploy/workloads.ts), e o que ela EXIGE do ambiente também.** O manifesto é a fonte auto-contida do que este repositório sabe executar — `command`, regime (`service`/`task`/`scheduled`), capacidades e as três listas de variáveis (obrigatória, com default, exigida só em produção). Nada de ARN, subnet ou cluster entra ali: isso é de quem opera. `tests/cleanup/workloads-manifest.test.ts` o amarra ao código — entrypoint novo sem declaração, variável declarada que sumiu do fonte e leitura de ambiente fora de módulo de configuração são vermelho.

- **Responsabilidade nova = `SpecBuilder` novo, NUNCA processo novo.** Acrescentar um worker é escrever a factory em `src/workers/runner/specs.ts` e listá-la num dos grupos do `GROUPS` — não criar entrypoint. O `SpecBuilder` recebe `env` e o `PoolRegistry` por parâmetro, devolve `Result<WorkerSpec, string>`, e o `WorkerSpec` é só `{ name, run(signal) }`: **cadência e ciclo de vida não entram nele** — quem cuida de SIGTERM e do `abortSignal` é o `run.ts` do runner. Spec que lê `process.env`, abre pool próprio ou agenda a si mesma quebra a consolidação. Spec que devolve `err` derruba o processo do grupo inteiro: por isso a VAN tem grupo próprio — sem a config dela, só quem pediu a VAN para.

- **Os `run.ts` de `modules/*/worker/` não são o caminho de produção.** Seguem invocáveis por `pnpm run worker:outbox` e `worker:outbox:partners` (uso local e debug), mas o runner tem composition root próprio e **não os importa**. Do diretório `worker/` de um módulo, o runner consome apenas `config.ts` e `outbox-worker.ts` — mudar esses dois afeta produção; mudar `run.ts`, não.

- **A coordenação multi-instância de job existe:** `claimJobRun` faz `INSERT IGNORE` em `ctr_job_runs` (PK `job_name`+`run_key`), a primeira instância insere e roda, as demais batem na PK e desistem. É lock de **eficiência**, não de correção: os jobs são idempotentes e o cron singleton é a garantia primária. Não escreva código novo assumindo que só o cron protege.

- **Projeção cross-módulo vive em `src/workers/`, nunca dentro do módulo.** Worker que lê o outbox de um módulo e escreve o read-model de outro ([ADR-0045](../../handbook/architecture/adr/0045-financial-supplier-read-model.md)) é composition root, como o `src/server.ts` — nenhum módulo importa o outro; a lógica vem da `public-api` do destino. Idempotência e ordenação por `ON DUPLICATE KEY UPDATE` + guard de recência em `occurred_at`; ver [`adapters.md`](./adapters.md).

- **Job queue (BullMQ/Valkey) segue diferida.** O gatilho do [ADR-0030](../../handbook/architecture/adr/0030-valkey-shared-store-deferred.md) (proposto) é o ADR virar aceito **ou** surgir dependência entre jobs (fanout) — quantidade de jobs independentes não dispara. Até lá, cron + one-shot.
