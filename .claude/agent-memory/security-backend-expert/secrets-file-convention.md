---
name: secrets-file-convention
description: qual é o padrão canônico de secret-por-arquivo no core-api e qual precedente NÃO copiar
metadata:
  type: reference
---

O core-api tem duas camadas de segredo coexistindo, e só uma é o padrão a recomendar em review/design:

- **Padrão certo (copiar):** convenção `<NOME>` XOR `<NOME>_FILE`, função pura que recebe `env` e devolve
  `Result<string, Erro>`, falha explícita em ambíguo/ausente/vazio. Exemplo real:
  `resolveConnectionString` em `src/jobs/contracts/sweeper/config.ts`, consumindo
  `CONTRACTS_DATABASE_URL_FILE`. O arquivo é montado via `secrets:` top-level do `compose.yaml` em
  `/run/secrets/<name>` (não aparece em `docker inspect`).
- **Padrão a NÃO copiar, apesar de existir no código:** `AUTH_JWT_PRIVATE_KEY`/`AUTH_JWT_PUBLIC_KEY`
  (`src/modules/auth/adapters/http/jwt-key-config.ts`) leem o valor PEM direto de env, sem
  variante `_FILE`. É o segredo mais sensível do sistema (chave de assinatura de access token) e usa o
  mecanismo mais fraco dos dois. Não citar isso como "o jeito que o projeto faz" ao desenhar segredo
  novo — citar o `sweeper/config.ts` em vez disso.
- `scripts/setup/secrets.ts` só sabe gerar dois formatos: senha aleatória hex (`randomPassword`) e
  connection-string composta (`writeDatabaseUrlSecret`). Não há geração de par de chaves assimétrico
  (SSH/PEM) nessa ferramenta — se uma feature nova precisar disso, é extensão a construir, não algo
  que já existe e passou despercebido.

Boot-guard fail-closed em produção (com degradação avisada fora dela) tem molde pronto em
`readAuthJwtKeys` (`jwt-key-config.ts`) — função pura, `Result`, produção decidida por
`isProductionEnv`, e `process.exitCode = 78` (EX_CONFIG) atribuído pelo `server.ts`, nunca
`console.error`+`process.exit` direto no meio do código. Ao copiar o molde para uma chave que não tem
fallback são (uma chave efêmera que nunca bateria com o outro lado), o guard deve ser fail-closed em
**todo** ambiente, não só em produção.
