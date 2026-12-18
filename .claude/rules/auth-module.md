---
paths:
  - 'src/modules/auth/**/*.ts'
  - 'tests/modules/auth/**/*.ts'
verify:
  - claim: 'o port `Authenticator` do ADR-0024 não existe em src — nem o nome'
    root: 'src'
    pattern: 'Authenticator'
    expect: []
  - claim: 'o vínculo de identidade externa do ADR-0055 ainda não chegou ao schema'
    root: 'src/modules/auth/adapters/persistence'
    pattern: 'external_subject'
    expect: []
  - claim: 'os use cases que autorizam por conta própria, fora do wrapper, são exatamente quatro'
    root: 'src/modules/auth/application/use-cases'
    pattern: 'authorizationPolicy.authorize'
    expect:
      - 'src/modules/auth/application/use-cases/assign-role.ts'
      - 'src/modules/auth/application/use-cases/create-user-by-admin.ts'
      - 'src/modules/auth/application/use-cases/revoke-role.ts'
      - 'src/modules/auth/application/use-cases/update-user-profile.ts'
---

Identidade própria e RBAC por permissão granular ([ADR-0024](../../handbook/architecture/adr/0024-identity-and-rbac-auth-module.md)). Teste de autorização se escreve contra o `PermissionCatalog` + `authorize`, nunca montando uma `Role` a partir de string crua. O modo de autorização não é deste módulo: `AUTH_RBAC_MODE` é obrigatória, sem default, e é lida uma vez pelo composition root em `src/shared/runtime/authorization-mode-config.ts` ([ADR-0083](../../handbook/architecture/adr/0083-authorization-mode-system-config-supersedes-0052-partial.md)). O `auth` não recebe o modo: recebe a `AuthAuthorization` que o `src/server.ts` escolhe (`rbacAuthorization` ou `allowAllAuthorization`), com a política dos casos de uso e o decorator dos guards juntos. O efeito nas rotas é cobrado por `rbac-bypass.routes.test.ts`, e o literal `'bypass'` fora do composition root, por `tests/cleanup/authorization-mode-decided-at-root.test.ts`. O que segue é o que eles não pegam.

- **Em autenticação, a decisão vigente é o [ADR-0055](../../handbook/architecture/adr/0055-cognito-external-idp-supersedes-0024-authn.md); o RBAC do ADR-0024 segue vigente.** O 0055 substitui em parte o 0024 (fonte de identidade, emissão de token, refresh opaco), mas o arquivo do 0024 não aponta para ele — a skill `estado-do-repo` lista a substituição parcial. O código ainda não implementa o 0055 (sem `external_subject` no schema): a divergência entre decisão e código é defeito registrado, não premissa.

- **O port `Authenticator` citado no ADR-0024 nunca existiu**, e o ADR-0055 repete a premissa ao justificar o nome da coluna `external_subject`. A decisão da coluna neutra continua certa pelo precedente `legacy_id`, não pela razão invocada; não reutilize esse argumento. O que existe de OIDC-ready é real e único: `password_hash` nullable em `auth_user`. A verificação de credencial é o corpo de `authenticate-user.ts`, apoiada em `PasswordHasher`, `TokenIssuer`, `RefreshTokenMinter` e `LoginLockoutStore` — ports do *como*, nenhum da *fonte* da autenticação.

- **RBAC não é ponto único: os guards não alcançam quatro use cases.** O ponto principal são os guards HTTP que `buildAuthHttpDeps` monta, e todo plugin de módulo herda. Mas `assign-role`, `revoke-role`, `create-user-by-admin` e `update-user-profile` chamam `deps.authorizationPolicy.authorize(…, 'user:assign-role')` dentro do use case, porque concedem alçada. Use case novo que autorize por conta própria recebe a `AuthorizationPolicy` nos `Deps`; chamar `authorize` do domínio direto o deixa fora do bypass ([ADR-0052](../../handbook/architecture/adr/0052-rbac-bypass-flag.md)).

- **Uma proteção sobrevive ao bypass de propósito.** Em `revoke-role.ts`, a recusa `cannot-self-lockout` chama `authorize` do domínio direto, não a política, para o ator não revogar de si a capacidade de gestão e deixar o sistema sem gestor quando o `enforced` voltar. Trocar pela política "por consistência" faz o bypass permitir o auto-lockout; o `revoke-role.test.ts` cobre o caso sob a política libera-tudo.

- **`auth` é produtor de evento, não chamador do `notifications`.** `PasswordResetRequested` vai para o `auth_outbox` na mesma transação do save do token ([ADR-0047](../../handbook/architecture/adr/0047-transactional-email-via-producer-domain-event.md)), e quem envia é o worker `email-dispatch`. A anti-enumeração depende de o evento só ser emitido para conta existente e ativa: `request-password-reset.ts` devolve `ok(undefined)` antes disso, e adiantar a emissão vaza quais e-mails existem. O evento carrega o token de uso único, então esse outbox não é logado.
