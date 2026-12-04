---
name: auto-expire-db-hypothesis-session
description: Hipóteses de fazer o auto-expire de contratos no banco — MySQL EVENT viola ADR-0020; UPDATE direto perde o outbox; status gerado não serve para estado mutável; o read-model já existe
metadata:
  type: project
---

Contexto: o auto-expire de contratos roda em TS (`src/jobs/contracts/sweeper/`, domínio + outbox). A pergunta era se MySQL Event Scheduler, UPDATE direto ou projeção/read-model seriam mais simples.

Veredito das hipóteses:

1. MySQL EVENT (`CREATE EVENT ... DO UPDATE`) — DESCARTADA: viola o ADR-0020 (ver [[adr-0020-prohibitions]]).
2. UPDATE direto de aplicação sem domínio — DESCARTADA: duplica a regra D+1, perde o `ContractEnded` no outbox, perde type safety.
3. Status como coluna derivada (VIRTUAL GENERATED) — DESCARTADA para status mutável: generated column é read-only, não pode ser alvo de UPDATE.
4. Read-model de "contratos vencidos hoje" separado da mutation — NEUTRA: já existe na prática (índice `ctr_contracts_expirable_idx` + a query especializada `findExpirable`).

**Why:** sessão de estudo pré-lançamento, com o Gabriel sentindo que havia anti-pattern no auto-expire.

**How to apply:** se a discussão reabrir, a resposta é: a estrutura TS + outbox é a correta para este projeto. O único ajuste legítimo no banco seria uma view/generated column para relatório de "quantos expiram hoje", e ela não substitui a mutation. Onde e como o sweeper é agendado mudou com o ADR-0077; confira o código antes de descrevê-lo.
