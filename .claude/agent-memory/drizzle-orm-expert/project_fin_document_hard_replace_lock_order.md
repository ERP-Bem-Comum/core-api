---
name: fin-document-hard-replace-lock-order
description: document-repository.drizzle.ts save() — o diff nas filhas (conjunto ou linha) não resolve o deadlock de ORDEM contra fin_remittance_payables; documento-antes-de-título é estrutural
metadata:
  type: project
---

O `save()` do agregado `Document` (`src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts`)
trava `fin_documents` com `SELECT ... FOR UPDATE` **primeiro**, antes de qualquer escrita nas filhas, e
depois difere as filhas com os helpers de `child-rows-diff.ts`:

- `sameRowSet` pula a escrita quando o multiconjunto não mudou (chave por conteúdo: `taxLikeKey` sem
  `id`, `payableKey` com `id`);
- `fin_payables`: com o mesmo conjunto de ids (`sameIdSet`), faz `UPDATE` por PK só das linhas que
  mudaram (diff de linha); com conjunto diferente, `DELETE ... WHERE id IN (...)` + `INSERT`;
- `fin_retentions` e `fin_registered_taxes`: `DELETE` por PK + `INSERT` quando o conjunto muda.

`DELETE` por igualdade de PK não toma gap lock — foi isso que fechou o deadlock cross-documento da #803.
`fin_document_timeline`/`fin_timeline_field_changes` são append-only, fora deste padrão.

**Laudo (agosto de 2026):** pediu-se trocar tudo por diff DE LINHA para resolver outro deadlock —
inversão de ordem intra-documento contra `fin_remittance_payables` (emissão de remessa). O INSERT em
`fin_remittance_payables` segura S(`fin_payables`) e espera S(`fin_documents`), na ordem das três FKs
`RESTRICT` (remittance → payable → document); o `save()` do documento adquire X(`fin_documents`) antes
e só depois toca `fin_payables` — ordem inversa.

**Conclusão: diff de linha REDUZ a superfície** (menos linhas tocadas no caso comum), **mas NÃO
elimina a classe de deadlock**, porque a ORDEM de aquisição (documento antes de título) é estrutural ao
desenho, seja a escrita `DELETE+INSERT` ou `UPDATE`. `onDuplicateKeyUpdate` sofre a mesma limitação
(não resolve remoção de linha nem muda ordem). Os dois `save()` rodam hoje sob `withDeadlockRetry`,
que mitiga o sintoma sem mudar a ordem.

Armadilha para quem for atacar a ORDEM: travar `fin_payables` por `document_id` (índice não-único)
ANTES do `FOR UPDATE` em `fin_documents` reintroduziria o gap lock cross-documento da #803 — travar por
PK exige já saber os ids, que só se descobre com um `SELECT` que roda DEPOIS do lock em
`fin_documents`. Ver [[drizzle-error-and-tx-semantics]].

**How to apply:** antes de propor mudança no `save()` por causa de deadlock, classificar: é
cross-documento (→ já resolvido pelo diff por PK) ou intra-documento contra outra tabela como
`fin_remittance_payables` (→ é ordem de aquisição, não granularidade). Não confundir diff de conjunto
com diff de linha, nem granularidade de escrita com ordem de lock entre transações.
