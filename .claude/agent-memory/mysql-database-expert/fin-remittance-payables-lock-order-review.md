---
name: fin-remittance-payables-lock-order-review
description: Laudo sobre deadlock fin_documents/fin_payables/fin_remittance_payables — releitura sob lock reabriria o gap lock da #803; preferir a FK RESTRICT como autoridade; a ordem das FKs na migration decide a ordem de lock
metadata:
  type: project
---

Revisão read-only (agosto de 2026) de uma proposta para fechar um deadlock medido em MySQL 8.4 real
entre o `save()` de `document-repository.drizzle.ts` (troca de `fin_payables`) e o `save()` de
`remittance-repository.drizzle.ts` (INSERT em `fin_remittance_payables`, que dispara FK checks contra
`fin_payables` e `fin_documents`).

**Achado central:** a proposta incluía uma "releitura sob lock" de `findHeldPayableIds` DENTRO da
transação de `adjust-document`. Isso reintroduz, num terceiro recurso, o mecanismo de gap lock que a
#803 já pagou em `fin_retentions_document_id_idx` — ver [[gap-lock-not-a-mutex-heuristic]].

**Alternativa recomendada, sem lock novo:** deixar a FK `RESTRICT`
(`fin_remittance_payables_payable_id_fk`) ser a autoridade — ela já roda DENTRO do `DELETE FROM
fin_payables` do `save()` do documento, na MESMA ordem relativa (`documents → payables →
remittance_payables`) que a transação de remessa usa. Falta classificar o errno 1451 e devolver erro
de domínio nomeado. `fin_payables.id` tinha UMA ÚNICA FK apontando para ele em todo o schema, então
1451 nesse DELETE é sinal inambíguo de "preso por remessa". Estado conferido depois: o
`src/shared/persistence/driver-error.ts` classifica 1213/1205/1062, não 1451; os dois `save()` passaram
a rodar sob `withDeadlockRetry` (`src/shared/persistence/retry-on-deadlock.ts`). Confira antes de
afirmar que a recomendação foi ou não aplicada.

**Outro achado:** a ordem de aquisição de lock pelas FKs do INSERT em `fin_remittance_payables` não é
decidida por código — é a ordem em que as três `FOREIGN KEY` foram criadas na migration
(`financial/.../0051_charming_scream.sql`: remittance → payable → document). O Refman 8.4 §17.7.3
garante QUE um shared lock é tomado no check de FK, mas NÃO documenta EM QUE ORDEM quando há várias
FKs no mesmo INSERT — é comportamento observado, não contrato. Se a ordem importar, ela deve vir de
lock explícito de aplicação (`SELECT ... FOR UPDATE`) no início da transação.

**How to apply:** antes de propor "reler sob lock" como fix de TOCTOU, verificar se a leitura é por
índice NÃO-único e se o valor buscado TIPICAMENTE NÃO EXISTE no momento (toda checagem "isto já está
preso/vinculado?"). Se sim, a pergunta seguinte é "essa verificação já é feita, de graça, por uma FK
`RESTRICT` dentro de um statement que já ia rodar?" — se sim, capture o errno em vez de adicionar
query e lock. Ver [[adr-0020-prohibitions]] para o pano de fundo: este módulo usa constraint do banco
(CHECK/FK) como defesa em profundidade, não só validação em TS.
