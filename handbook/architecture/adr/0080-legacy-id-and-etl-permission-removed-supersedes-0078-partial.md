[← Voltar para ADRs](./README.md)

# ADR-0080: O `legacyId` sai do contrato HTTP e a permissão `etl:mass-approver` sai do catálogo — supersedes ADR-0078 §4 e o item da permissão

- **Status:** Accepted
- **Date:** 2026-12-04
- **Deciders:** Gabriel Aderaldo (Tech Lead)
- **Supersedes (parcial):** [ADR-0078](./0078-legacy-etl-removed-supersedes-0051-partial.md) — a decisão 4 ("O contrato HTTP não quebra nesta rodada") e, em "O que fica, apesar do nome", o item da permissão `etl:mass-approver`. O resto do 0078 (a ferramenta, as peças de módulo, a coluna `legacy_id`, o motivo `LEGACY_MIGRATION`, o typo `ONGANIZACAO_DE_EVENTOS` e os campos de perfil do `User`) segue vigente.
- **Relacionado:** [ADR-0033](./0033-api-versioning-v1-legacy-mirror.md) (o contrato v1 congelado, "só correção") · [ADR-0049](./0049-core-api-bff-boundary.md) (o consumidor do contrato é o web-app) · [ADR-0006](./0006-modular-monolith-core-api.md)

---

## Contexto

O ADR-0078 removeu o ETL e a coluna `legacy_id`, e deixou dois restos, ambos explicados como "fica, apesar do nome":

1. O campo `legacyId` nas respostas HTTP de `act`, `collaborator`, `supplier` e `financier`, que passou a valer sempre `null`. O 0078 só o manteve porque removê-lo exigia combinar com o web-app, e registrou o campo morto como consequência negativa.
2. A permissão `etl:mass-approver`, mantida porque o 0078 a tratou como permissão de runtime, que `create-user-by-admin` e `update-user-profile` concedem e revogam.

Duas coisas mudaram:

- O web-app deixa de exigir `legacyId`, num PR que vai a produção **antes** deste. O consumidor que justificava o campo morto deixa de existir.
- Relida no código, a permissão e o papel de mesmo nome são coisas distintas. O que `create-user-by-admin` e `update-user-profile` manipulam é o **papel** (`role`) de nome `etl:mass-approver` (a constante `MASS_APPROVER_ROLE_NAME`), criado por `resolveMassApproverRole` com uma única permissão: `contract:mass-approve`. A entrada `etl:mass-approver` no catálogo de permissões não é concedida por nada, e nenhum ETL a usa.

## Decisão

1. **O campo `legacyId` sai das respostas de `act`, `collaborator`, `supplier` e `financier`**, no DTO e no schema Zod de resposta, e portanto no OpenAPI. É uma quebra deliberada do contrato v1, aceita pelo dono: o único consumidor é o front interno.
2. **Ordem de deploy: o web-app primeiro.** O parse de `act` do web-app exigia o campo no schema do ato; sem a versão dele que deixa de exigi-lo em produção, o core-api sem o campo faz o parse falhar. O core-api só é promovido depois.
3. **A permissão `etl:mass-approver` sai do catálogo** (`PermissionCatalog`) e de todo lugar que a referencia como permissão. O dado sai junto: uma migration de dado, gerada com `drizzle-kit generate --custom` no módulo `auth`, apaga as associações `role → permissão` dessa permissão e a linha em `auth_permission`. É idempotente. Sem a limpeza, um papel customizado que ainda carrega a permissão recusa `update-role` com `role-permission-not-in-catalog`, porque o front devolve o conjunto de permissões que leu.
4. **O papel `etl:mass-approver` continua.** O nome do papel, `MASS_APPROVER_ROLE_NAME`, a permissão `contract:mass-approve` que ele concede e o fluxo de `create-user-by-admin` e `update-user-profile` não mudam. Renomeá-lo seria migração de dado e mudança de contrato, e segue fora de decisão, como o 0078 já dizia.

## Consequências

### Positivas

- O contrato deixa de carregar um campo que o servidor nunca preenche, e o schema de resposta passa a dizer a verdade.
- O catálogo de permissões só lista permissões que alguém pode conceder e que o código checa. Ninguém mais confunde a permissão removida com o papel que fica.

### Negativas

- **Quebra de contrato v1.** Qualquer cliente que ainda leia `legacyId` recebe `undefined`. O risco é coberto pela ordem de deploy (decisão 2), e o web-app é o único consumidor conhecido.
- **A migration é de dado e não tem volta.** As associações apagadas só voltam por restauração do banco. Papéis customizados que tinham a permissão perdem só ela, sem efeito de autorização, porque nenhuma rota a checava.
- O 0078 continua dizendo o contrário na decisão 4 e no item da permissão. Quem lê o 0078 precisa chegar a este ADR pelo campo `Supersedes (parcial)`.
