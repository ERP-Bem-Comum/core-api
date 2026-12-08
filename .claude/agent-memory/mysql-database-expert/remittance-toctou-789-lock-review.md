---
name: remittance-toctou-789-lock-review
description: Laudo de locking para o TOCTOU da #789 (título em duas remessas) — FOR UPDATE em fin_payables (PK) é a correção validada; ordenar ids no IN não muda nada; reserva com UNIQUE seria o mecanismo estrutural
metadata:
  type: project
---

Issue #789 (CWE-367): `generateRemittance` checava título preso via `findHeldPayableIds` (SELECT sem
lock, fora de transação) e só travava tarde, no `save`. Duas emissões concorrentes liam "livre" e
ambas gravavam. A correção (PR #814) está em `dev`.

**Veredito técnico:**

1. `SELECT id FROM fin_payables WHERE id IN (...) FOR UPDATE` dentro da transação do `save` —
   CORRETO. `fin_payables.id` é PK; igualdade em índice único trava só o registro (sem gap), então a
   segunda transação **espera**, não deadlocka.

2. Travar `fin_remittance_payables` pelo `payable_id` para o mesmo fim seria errado: é gap lock, não
   mutex. A heurística completa está em [[gap-lock-not-a-mutex-heuristic]].

3. "Ordenar ids antes do IN evita deadlock por ordem inversa" — FALSO como técnica, e desnecessário: o
   range optimizer normaliza `IN(...)` em intervalos de índice **independente da ordem sintática**
   (Refman 8.4, `10-optimization.part01.md`), e o InnoDB varre o índice sempre na mesma ordem física —
   duas transações com o mesmo conjunto de PKs adquirem os locks na mesma ordem. Ordenação manual só
   importa entre **statements separados tocando tabelas diferentes**, não dentro de um único `IN`
   sobre um único índice.

4. Mecanismo estruturalmente melhor, fora do escopo da #789: tabela de reserva dedicada com
   `UNIQUE(payable_id)` — transforma o invariante em constraint de banco (erro 1062 determinístico) em
   vez de depender de disciplina de lock no repositório.

**Why:** MySQL não tem índice parcial (`CREATE INDEX ... WHERE`), então "único condicional a status"
não tem solução DDL direta — só (a) disciplina de lock, (b) coluna gerada + desnormalização de status
entre tabelas, ou (c) tabela de reserva dedicada. (b) reintroduz "duas verdades sobre o mesmo fato",
padrão que já causou o defeito da #794.

**How to apply:** se a #789 reabrir ou aparecer outro invariante "único enquanto vivo" em MySQL,
começar pela heurística do gap lock antes de aceitar qualquer `FOR UPDATE` como trava, e lembrar que
a releitura pós-lock é obrigatória (ver [[rr-snapshot-only-first-consistent-read]]).
