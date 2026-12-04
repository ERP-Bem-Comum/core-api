---
name: gap-lock-not-a-mutex-heuristic
description: FOR UPDATE/FOR SHARE sobre chave AUSENTE ou em índice não-único não serve de mutex entre SELECTs — vira deadlock 1213 na hora do INSERT, não espera limpa
metadata:
  type: project
---

Fonte única desta heurística neste diretório; as outras memórias referenciam esta.

Antes de propor `SELECT ... FOR UPDATE`/`FOR SHARE` como trava de "isso já existe / já está preso?",
perguntar primeiro: **a busca é por índice ÚNICO com valor que EXISTE (record lock, mutex de
verdade), ou por índice NÃO-único, ou por valor AUSENTE (gap lock)?**

- Índice único + valor existente → record lock puro (Refman 8.4 §17.7.1 e §17.7.3, em
  `handbook/reference/mysql/mysql-refman-8.4--oracle/17-innodb-storage-engine.part01.md`): X↔X
  conflita, a segunda transação ESPERA. Seguro como mutex.
- Índice não-único, OU busca por valor que ainda não existe (mesmo em índice único) → gap lock ("If id
  is not indexed or has a nonunique index, the statement does lock the preceding gap"; a exceção
  "locks only the record found" não se aplica a único-sem-match, porque não há record). Gap locks
  **não conflitam entre si** ("can co-exist... do not conflict with each other") — duas transações
  passam JUNTAS pelo SELECT e só colidem depois, no INSERT (insert-intention lock contra o gap lock
  retido) → **deadlock 1213 detectado na hora**, não proteção silenciosa.
- `FOR SHARE` para check-then-claim é rejeitado pelo próprio Refman: S+S é compatível, as duas
  leituras passam juntas e colidem só na escrita.

**Exemplo onde isso decidiu o design:** o `save()` de `remittance-repository.drizzle.ts` (correção da
#789, PR #814, já em `dev`) trava `fin_payables` por PK (existe, único → record lock) e
DELIBERADAMENTE não trava `fin_remittance_payables` (índice `fin_remittance_payables_payable_idx`,
não-único, valor ainda ausente) para o mesmo propósito. Ver [[remittance-toctou-789-lock-review]].

**Contra-exemplo quase recomendado:** uma "releitura sob lock" de `findHeldPayableIds` dentro da
transação de `adjust-document`, batendo no mesmo índice não-único atrás de um `payable_id` que
tipicamente NÃO existe ainda. Ver [[fin-remittance-payables-lock-order-review]].

**How to apply:** todo pedido de "adicionar um `FOR UPDATE`/`FOR SHARE` pra impedir corrida de
existência" neste repositório passa primeiro por essa pergunta, antes de qualquer citação de Refman
sobre lock em geral. Se a resposta for gap lock, a pergunta seguinte é se uma constraint (FK
`RESTRICT`, `UNIQUE`) dentro de um statement que já roda faz a mesma verificação de graça.
