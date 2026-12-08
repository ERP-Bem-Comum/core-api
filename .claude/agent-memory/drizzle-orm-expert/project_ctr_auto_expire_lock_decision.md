---
name: ctr-auto-expire-lock-decision
description: findExpirable usa SELECT simples (sem FOR UPDATE) porque o sweeper lê e salva em transações separadas; a coordenação entre instâncias é o claimJobRun (PK composta), não lock de leitura
metadata:
  type: project
---

`findExpirable` (`src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts`) usa
`SELECT` simples, sem `FOR UPDATE SKIP LOCKED`, filtrando `status='Active'`, `current_period_kind='Fixed'`
e `current_period_end < :cutoff`, ordenado por `(current_period_end, id)`, servido pelo índice
`ctr_contracts_expirable_idx`.

**Why:** o sweeper (`src/jobs/contracts/sweeper/sweeper.ts`) chama `findExpirable` numa transação e
depois `save` por contrato em outra. Um `FOR UPDATE` na leitura soltaria os locks no COMMIT dela, antes
do `save` — o lock não atravessa as duas transações e não impediria expiração dupla entre instâncias.
A coordenação entre instâncias é feita antes, por janela: `claimJobRun`
(`repos/job-run.drizzle.ts`) faz `INSERT IGNORE` em `ctr_job_runs`, cuja PK é `(job_name, run_key)`; só
quem inseriu a linha roda. É a §4 do ADR-0041, que segue vigente (o ADR-0077 substituiu outras partes dele).

**How to apply:** não redesenhar `findExpirable` com `FOR UPDATE` sem revisar o ciclo de vida das
transações primeiro. Para outro job periódico que precise rodar uma vez por janela, reusar o molde do
`claimJobRun`, não um lock de leitura.
