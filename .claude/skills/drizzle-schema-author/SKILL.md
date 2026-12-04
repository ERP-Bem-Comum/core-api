---
name: drizzle-schema-author
description: Modela e revisa schema Drizzle `mysql-core` do core-api (tabela, coluna, índice, FK, CHECK) e a migration gerada a partir dele. Use ao tocar `src/modules/*/adapters/persistence/schemas/` ou ao decidir índice, lock ou transação no MySQL.
---

# drizzle-schema-author

Produz o `schemas/mysql.ts` certo para o módulo e audita o SQL que o `drizzle-kit` gera a partir dele. Edita só `src/modules/<m>/adapters/persistence/schemas/`; repositório, mapper e port ficam com quem os escreve ([`drizzle-orm-expert`](../../agents/drizzle-orm-expert.md)). Versões de Drizzle, drizzle-kit e MySQL: invoque a skill [`estado-do-repo`](../estado-do-repo/SKILL.md).

## Fontes, nesta ordem

1. **O schema real do módulo** (`src/modules/<m>/adapters/persistence/schemas/mysql.ts`) e os helpers de `src/shared/persistence/` — é o presente. Leia antes de propor qualquer coluna; não copie valores de exemplo deste arquivo.
2. **ADR aceito**, conferido contra a lista de não vigentes da `estado-do-repo`: [ADR-0020](../../../handbook/architecture/adr/0020-mysql-only-supersedes-dual-dialect.md) (MySQL como dialeto único, mapeamentos canônicos e lista normativa de features SQL — abra lá em vez de confiar em resumo), [ADR-0014](../../../handbook/architecture/adr/0014-mysql-database-isolation.md) (isolamento por prefixo), [ADR-0015](../../../handbook/architecture/adr/0015-mysql-outbox-pattern.md) (outbox no módulo).
3. As rules [`adapters.md`](../../rules/adapters.md) e [`comments.md`](../../rules/comments.md).
4. Documentação do fornecedor em `handbook/reference/drizzle/` (`column-types/mysql.mdx`, `indexes-constraints.mdx`, `generated-columns.mdx`, `custom-types.mdx`, `gotchas.mdx`) e `handbook/reference/mysql/`.

Divergência entre código e texto (inclusive este) é defeito a registrar pela skill [`issue-report`](../issue-report/SKILL.md), conforme o `CLAUDE.md`. Ela não se resolve escolhendo um lado.

## O que já é cobrado por gate e não se repete aqui

- Prefixo de tabela por módulo: `tests/cleanup/table-prefix-isolation.test.ts`. Cada módulo tem o seu; veja nos schemas, não enumere.
- `ENUM` e JSON nativos: `.semgrep/rules.yml`.
- Collation: só `utf8mb4_unicode_ci` e `utf8mb4_bin` (`tests/cleanup/collation-two-only.test.ts`); coluna binária vem do tipo, nunca de `varchar`/`char` cru (`tests/cleanup/identifier-collation-from-type.test.ts`).
- Coluna `*_id`/`*_ref` sem FK precisa de entrada no `REGISTRY` de `tests/cleanup/fk-omission-registry.test.ts`.
- Comentário em `.ts`: a rule `comments.md`. O schema não carrega prosa; a justificativa de uma coluna ou índice está no nome, no tipo, no gate ou no ADR.

## Mapeamentos canônicos

| Conceito                     | Coluna                                                                                                         |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------- |
| Id de entidade (UUID)        | `uuidKey(...)` ou `uuidKeyFixed(...)` de `src/shared/persistence/identifier-columns.ts` — trazem `utf8mb4_bin` |
| Outra chave natural binária  | o helper correspondente do mesmo arquivo (CNPJ, CPF, hash, chave de storage); helper novo vai para lá          |
| Money                        | `bigint('<x>_cents', { mode: 'number' })` — nunca `decimal`                                                    |
| Period                       | decomposto em `*_kind`, `*_start`, `*_end` (fim `NULL` quando indefinido)                                      |
| Instante                     | `datetime(..., { mode: 'date', fsp: 3 })` — nunca `timestamp`                                                  |
| Data sem hora                | `date(..., { mode: 'date' })`                                                                                  |
| Enum de domínio              | `varchar` + `check('<tabela>_<campo>_chk', sql\`... IN (...)\`)`                                               |
| Payload serializado (outbox) | `varchar` com tamanho declarado, preenchido por `JSON.stringify`                                               |
| Referência a outro módulo    | coluna de id **sem** `foreignKey` (o outro módulo é dono da tabela) + entrada no registro de omissão            |

PK de domínio nunca é `serial`/`autoincrement`: o id nasce no domínio.

**CHECK de enum: leia os valores do schema e do tipo do domínio, nunca de exemplo.** O conjunto de status de um agregado muda com ADR (o de contrato já mudou mais de uma vez); um CHECK copiado de documento sai desatualizado e o banco recusa estado válido.

## Nomes

Nome explícito em todo índice, unique, FK e CHECK: o nome automático do Drizzle é ilegível em `SHOW CREATE TABLE` e muda de uma migration para outra.

| Artefato | Padrão                                                                 |
| :------- | :--------------------------------------------------------------------- |
| Tabela   | `<prefixo>_<entidade_plural_snake>`                                    |
| Coluna   | `snake_case`                                                           |
| Índice   | `<tabela>_<colunas>_idx`                                               |
| FK       | `<tabela>_<descrição>_fk`, abreviado quando passa do limite de identificador do MySQL |
| CHECK    | `<tabela>_<descrição>_chk`                                             |

## Decisões que exigem julgamento

- **Índice nasce de uma query-alvo do repositório** (`findBy…`, `list…`, claim de outbox), não de intuição. Composto: igualdade primeiro, depois range, depois `ORDER BY`. Confirme com `EXPLAIN` contra o MySQL de dev quando a tabela é quente.
- **FK cross-agregado é `RESTRICT`; `CASCADE` só dentro do boundary** do agregado ([`adapters.md`](../../rules/adapters.md)). Omitir `onDelete` dá o default do InnoDB, equivalente a `RESTRICT`.
- **Antes de apontar para o id de uma entidade filha**, confirme que o `save` do agregado dono preserva esse id em vez de regenerá-lo ([`adapters.md`](../../rules/adapters.md)).
- **CHECK é defesa em profundidade**: reafirma invariante que o smart constructor já cobra, inclusive de consistência entre colunas (estado × colunas preenchidas). Não substitui a validação do domínio.
- **Coluna nullable no `$inferInsert` mas obrigatória no domínio**: reveja o `.notNull()`.
- **`text` em vez de `varchar(N)`** só com motivo: `text` não indexa sem prefixo.
- **Exporte `$inferSelect`/`$inferInsert`** quando um mapper consome a linha.

## Transação, lock e upsert

- O `INSERT` na outbox vai dentro da transação da mudança de domínio (`appendOutboxInTx`, chamado de `adapters/`).
- `onDuplicateKeyUpdate` é permitido (lista normativa do ADR-0020) — e mascara colisão de UNIQUE como UPDATE; veja a rule `testing.md` antes de usá-lo em chave que teste reutiliza.
- Isolation level explícito só onde o default (`REPEATABLE READ`) causa gap lock que derruba o produtor: o claim de outbox roda em `READ COMMITTED` (`CLAIM_ISOLATION` em `src/shared/outbox/claim.ts`). Nível novo exige o mesmo tipo de justificativa, num teste.
- Deadlock e lock-wait: diagnóstico com `SHOW ENGINE INNODB STATUS`; ordene a aquisição de locks por PK e confirme que o `WHERE` do `UPDATE`/`FOR UPDATE` usa índice. Para análise de plano e lock em profundidade, o agente [`mysql-database-expert`](../../agents/mysql-database-expert.md).

## Workflow

1. Ler o tipo do agregado em `src/modules/<m>/domain/` e o port do repositório (`domain/<agregado>/repository.ts`): o schema espelha a forma persistível, e as queries do port decidem os índices.
2. Editar `schemas/mysql.ts` do módulo — um arquivo por módulo.
3. **Gerar a migration, nunca escrevê-la** (anti-padrão 4 do `CLAUDE.md`): `pnpm run db:generate` para `contracts`, `pnpm run db:generate:<módulo>` para os demais (config em `db/drizzle/<módulo>.ts`). Não edite `meta/_journal.json` nem snapshot.
4. Auditar o SQL gerado em `src/modules/<m>/adapters/persistence/migrations/mysql/`: tipos, nomes, `COLLATE utf8mb4_bin` nas colunas de identificador (vem do helper), FKs e CHECKs.
5. Rodar os testes do repositório afetado e a suíte de integração do módulo (`pnpm run test:integration:<módulo>`, quando houver).

**`ENGINE`/`DEFAULT CHARSET`/`COLLATE` por tabela.** Parte das migrations versionadas traz `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` no `CREATE TABLE`, cláusula que o Drizzle não emite — ou seja, foram ajustadas depois de geradas. Isso diverge do anti-padrão 4, e a divergência não está resolvida: o database e o servidor de dev já têm esse default (`docker/mysql/`). Não acrescente a cláusula à mão por conta própria: gerar é a regra, e o ajuste manual precisa de decisão registrada.

## Anti-padrões

| Errado                                                  | Certo                                                  |
| :------------------------------------------------------ | :----------------------------------------------------- |
| `varchar('id', { length: 36 })`                         | `uuidKey('id')`                                        |
| `mysqlEnum('status', [...])`                            | `varchar` + `check` com os valores lidos do domínio    |
| `decimal('value', ...)` para dinheiro                   | `bigint('value_cents', { mode: 'number' })`            |
| `timestamp('created_at')`                               | `datetime('created_at', { mode: 'date', fsp: 3 })`     |
| `index().on(t.status)`                                  | `index('<tabela>_status_idx').on(t.status)`            |
| `foreignKey` para tabela de outro módulo                | coluna sem FK + entrada no registro de omissão         |
| Schema fragmentado por entidade                         | `schemas/mysql.ts` único por módulo                    |
| Comentário no schema justificando a coluna              | nome, tipo, gate ou ADR                                |
| Migration escrita ou editada à mão                      | `pnpm run db:generate[:<módulo>]`                      |

## Exemplo

Forma, não conteúdo: os valores do CHECK abaixo são ilustrativos.

```ts
import { bigint, check, datetime, index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

import { uuidKey } from '#src/shared/persistence/identifier-columns.ts';

export const invoices = mysqlTable(
  'xyz_invoices',
  {
    id: uuidKey('id').primaryKey().notNull(),
    ownerId: uuidKey('owner_id').notNull(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    issuedAt: datetime('issued_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    check('xyz_invoices_status_chk', sql`${t.status} IN ('Open','Paid')`),
    index('xyz_invoices_owner_status_idx').on(t.ownerId, t.status),
  ],
);

export type InvoiceRow = typeof invoices.$inferSelect;
export type NewInvoiceRow = typeof invoices.$inferInsert;
```
