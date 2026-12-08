---
name: edit-use-cases-skip-smart-constructor
description: PATCH use cases (ex. edit-cedente-account.ts) fazem spread direto sem chamar create() — invariante novo em create() não protege edição
metadata:
  type: project
---

Em `src/modules/financial/application/use-cases/edit-cedente-account.ts`, o objeto `updated` é
montado por spread (`{ ...found.value, ...(campo !== undefined ? {...} : {}) }`) e vai direto para
`deps.cedenteStore.save(updated)` — **sem** passar por `create()` (o smart constructor em
`domain/cedente/cedente-account.ts`). Isso vale para TODOS os invariantes de `create()`, não só um novo:
`bank-code-required`/`agency-required`/etc. não são reafirmados numa edição.

**Por quê isso importa:** qualquer regra nova adicionada só em `create()` (ex.: verificação de módulo 11
via `account-check-digit.ts`, já usada para o FAVORECIDO em `payout/payee-account.ts` mas nunca para o
CEDENTE) protege apenas o cadastro novo — uma edição que troca `accountDigit` para outro valor errado
passa batido. O validador da borda HTTP também não salva: ele confere forma, não o invariante do
agregado. `wantsBankDataChange` já isola exatamente quando os campos bancários mudam; é o ponto
natural para rotear por uma validação equivalente à de `create()` antes do `save`.

**Como aplicar:** ao revisar qualquer PATCH/edit use case, checar se ele reconstrói o agregado via
smart constructor ou só faz spread. Spread sem revalidação é o padrão atual — não assumir que "já
existe uma validação lá" só porque `create()` a tem, nem porque o schema da rota a tem.
