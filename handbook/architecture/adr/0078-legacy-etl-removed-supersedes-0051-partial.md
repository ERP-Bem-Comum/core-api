[← Voltar para ADRs](./README.md)

# ADR-0078: O ETL do legado sai do repositório, com a coluna `legacy_id` — supersedes ADR-0051 §5

- **Status:** Accepted
- **Date:** 2026-12-03
- **Deciders:** Gabriel Aderaldo (Tech Lead)
- **Supersedes:** [ADR-0051](./0051-taxonomy-owner-budget-plan-scoped.md), **parcialmente**: a §5 ("Regra do ETL do legado"). O resto do 0051 (o `budget-plans` como dono da taxonomia de planejamento) segue vigente.
- **Relacionado:** [Inquiry-0039](../../inquiries/0039-postgresql-no-lugar-do-mysql.md) (P1, onde a decisão foi tomada, e P7, a carga de produção) · [ADR-0031](./0031-partners-registry-module.md) · [ADR-0048](./0048-legacy-categorization-installments-mapping.md) (`Proposed`, o mapeamento que o ETL aplicaria) · [ADR-0006](./0006-modular-monolith-core-api.md)

---

## Contexto

Em 2026-11-23, na Inquiry-0039 (P1), o dono do repositório decidiu desligar o ETL do legado:

> O ETL vai ser desligado: foi identificado como a maior fonte de bugs do código, mais problema do que solução.

Em 2026-12-03 ele confirmou que a carga dos dados de produção (Inquiry-0039, P7) **não usa o ETL**: ela parte do dump do próprio core-api. Com isso, nada no repositório depende mais do caminho legado → core-api.

Medido na `dev` em `e11dab6e`, o ETL ocupava três camadas:

1. **A ferramenta:** `scripts/etl/` (26 arquivos), `tests/etl/` (23), `compose.etl.yaml`, 5 scripts no `package.json`, 5 suítes de integração e 4 legs da matrix de CI.
2. **Os módulos:** um `public-api/etl.ts` em `auth`, `budget-plans`, `financial` e `partners`, as stores de escrita idempotente (`*-etl-store`, `legacy-entity-store`, `provisioned-user-store`) e o caso de uso `provisionLegacyUser`. Nenhuma dessas peças é chamada pela API nem pelos workers.
3. **O dado e o contrato:** a coluna `legacy_id`, com índice único, em 13 tabelas (`auth_user`, 6 `bgp_*`, `fin_documents`, 5 `par_*`), e o campo `legacyId` nas respostas HTTP de supplier, collaborator, financier e act.

## Decisão

1. **A ferramenta sai inteira** (camada 1).
2. **As peças de módulo que só o ETL usa saem** (camada 2), junto com os testes delas.
3. **A coluna `legacy_id` e o índice único saem das 13 tabelas** por migration gerada com `drizzle-kit generate`, uma por módulo.
4. **O contrato HTTP não quebra nesta rodada.** O campo `legacyId` continua no schema de resposta do `partners`, já `nullable`, e passa a ser sempre `null`. Removê-lo exige combinar com o web-app e fica registrado como issue.

### O que fica, apesar do nome

- **`etl:mass-approver`** é uma permissão de runtime: `create-user-by-admin` e `update-user-profile` a concedem e revogam, e ela fica gravada como role no banco. Renomeá-la seria migração de dado e mudança de contrato, fora desta decisão.
- **`LEGACY_MIGRATION`**, motivo de desativação do colaborador, continua aceito, porque pode existir nos dados já gravados.
- **O typo `ONGANIZACAO_DE_EVENTOS`** do `serviceCategory` continua, porque é valor gravado nos dados.
- **Os campos de perfil do `User`** (nome, CPF, telefone, foto), que nasceram para o ETL, são editados pela API (`update-user-profile`) e ficam.

## Consequências

### Positivas

- Sai do repositório o que o dono identificou como a maior fonte de bugs, com a suíte e o CI que só existiam para ele.
- Os quatro módulos perdem uma segunda porta de escrita, que contornava os casos de uso.
- A reescrita do SQL para o PostgreSQL (Inquiry-0039) tem 13 colunas, 13 índices e 4 stores a menos para traduzir.

### Negativas

- **O vínculo entre o id do legado e o do core-api se perde** nas linhas já migradas. Quem precisar dele consulta o dump de reserva da P7.
- O `legacyId` sempre `null` na resposta HTTP é um campo morto até o web-app deixar de lê-lo.
- A §5 do ADR-0051 e o mapeamento do ADR-0048 perdem o objeto: não há mais ETL para aplicá-los.
