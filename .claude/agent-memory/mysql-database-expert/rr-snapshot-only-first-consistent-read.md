---
name: rr-snapshot-only-first-consistent-read
description: Sob REPEATABLE READ, só a primeira consistent read (SELECT sem FOR UPDATE/SHARE) fixa o snapshot da tx; locking reads sempre leem o dado mais recente — Refman avisa que misturar os dois é frágil
metadata:
  type: project
---

Validado no PR #814 (`save()` de `remittance-repository.drizzle.ts`): a sequência é `FOR UPDATE` em
`fin_payables` (①, reserva por PK) → `FOR UPDATE` em `fin_remittances` → `SELECT` **sem** lock em
`fin_remittance_payables JOIN fin_remittances` (②, releitura do hold, `heldNow`). Confira a ordem no
código antes de repeti-la.

**Fato de Refman** (`handbook/reference/mysql/mysql-refman-8.4--oracle/17-innodb-storage-engine.part01.md`,
§17.7.2.3 "Consistent Nonlocking Reads" e §17.7.2.4 "Locking Reads"):

- Sob RR, todas as consistent reads da MESMA transação leem o snapshot fixado pela **primeira**
  consistent read. "Consistent read" é, por definição, NÃO-locking.
- `SELECT ... FOR UPDATE` lê "the latest available data" — locking read NÃO fixa nem consome o
  snapshot; opera sempre sobre o estado mais recente.
- **Consequência prática:** se NENHUMA consistent read precede um `SELECT` sem lock — só locking reads
  antes dele — esse `SELECT` é a PRIMEIRA consistent read e fixa o snapshot NAQUELE momento, não no
  início da transação. É isso que faz ② enxergar o commit de quem ganhou a corrida em ①: ① não fixa
  snapshot e bloqueia até o vencedor commitar, então ② roda DEPOIS do commit e pega snapshot fresco.
- O PRÓPRIO Refman avisa: misturar locking statements com `SELECT` não-locking na mesma transação RR
  **"is not recommended... difficult to parse"**. O padrão funciona aqui, mas depende de NENHUMA
  consistent read aparecer antes de ② — invariante não protegida por teste nem tipo, só pela ordem do
  código. Um `SELECT` de diagnóstico inserido antes de ② quebraria isso em silêncio, só sob
  concorrência real.

**Achado complementar, sobre PK composta:** numa tabela com PK composta onde o campo que MUDA por
transação (aqui `remittance_id`, um UUID novo por emissão) faz parte da chave, duas transações
concorrentes NUNCA colidem em UNIQUE — cada uma insere uma linha "diferente" pela PK, mesmo disputando
o MESMO recurso de negócio (`payable_id`). O lock por PK (①) SERIALIZA mas não REJEITA; quem rejeita
é a releitura pós-lock (②). Ver [[gap-lock-not-a-mutex-heuristic]] para quando NÃO usar lock nessa
releitura.

**How to apply:** antes de aprovar qualquer padrão "trava por PK, depois relê sem lock para decidir",
checar (a) se algum SELECT sem lock roda ANTES da trava na mesma transação (quebra a premissa) e (b) se
a PK da tabela relida tem um campo que MUDA por tentativa (o lock vira só serializador, e a releitura
passa a ser obrigatória, não decorativa).
