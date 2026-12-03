---
name: web-security-backend
description: Segurança server-side do core-api (Node, TypeScript, Fastify, pnpm, storage S3-compatível) com regras MUST/SHOULD por tecnologia. Use para escrever código secure-by-default na borda e nos adapters, revisar segurança ou auditar com relatório priorizado.
---

# Web Security — Backend

Skill de segurança **server-side** do core-api, usada pelo agente [`security-backend-expert`](../../agents/security-backend-expert.md). Adapta o método do `security-best-practices` do openai/skills ao stack e às decisões do projeto. Versões do stack: skill `estado-do-repo`.

Citação de fonte: abra o arquivo e cite literalmente (anti-padrão nº 5 do `CLAUDE.md`).

## Fontes, em ordem

1. **O código** — o que existe hoje.
2. **ADRs vigentes** em `handbook/architecture/adr/` — a skill `estado-do-repo` lista os substituídos, que não valem inteiros. Os que mais pesam aqui: 0005 e 0025 (TLS no BFF, Fastify), 0011 e a decisão vigente de pnpm (supply-chain), 0024 com as partes substituídas pelo 0055 (identidade), 0020 (MySQL), 0027 (Zod na borda), 0021 e o 0019 com as partes substituídas pelo 0071 (storage).
3. `handbook/reference/{nodejs,typescript,fastify,fastify-plugins,pnpm,magalu-cloud}/` — documentação do fornecedor espelhada.
4. `CLAUDE.md` e `.claude/rules/` (em especial `adapters.md`).
5. As `references/` desta skill.
6. OWASP geral, só quando não conflita com o acima.

**Divergência registrada — identidade.** O ADR-0055 substitui a parte de autenticação do ADR-0024 por um IdP externo (Cognito), mas o código não tem Cognito: a autenticação em `src/modules/auth/` é própria (JWT ES256 com `jose`, refresh opaco, senha argon2). Revise o que o código faz e trate a distância até o ADR como defeito a registrar ([`issue-report`](../issue-report/SKILL.md)), não como vulnerabilidade presumida nem como decisão revogada.

## Workflow

1. **Escopo.** Em que camada a mudança está: borda HTTP (`src/shared/http/`, `adapters/http/`), persistência (`adapters/persistence/`), storage (`adapters/storage/`), script de `scripts/` ou supply-chain (`package.json`, lockfile, `pnpm-workspace.yaml`).
2. **Carregue as references da camada** antes de prescrever:
   - [`references/node-fastify-backend-security.md`](references/node-fastify-backend-security.md) — input, injection, authn/authz, output, crypto, logging, hardening Fastify, SSRF.
   - [`references/supply-chain-and-cloud-security.md`](references/supply-chain-and-cloud-security.md) — pnpm, lockfile, aprovação de build script, credenciais e buckets S3.
3. **Opere num dos três modos** abaixo.
4. **Respeite os invariantes** que mudam a postura.

## Modos

### Generation (padrão)

Ao escrever código novo, aplica todo **MUST** das references: Zod na borda e smart constructor no domínio, SQL parametrizado, authz fail-closed, nenhum segredo em log, schema de resposta fechado, CSPRNG para token.

### Passive review (sempre ligado)

Ao ler código vizinho, sinaliza violação de **alto impacto** com conserto curto, sem varrer o repositório: segredo no código, SQL concatenado, `req.body` sem schema, CORS `origin: true`, log de token ou PII, `Math.random()` para segurança.

### Active audit (sob pedido)

Varre o escopo e entrega o relatório no formato abaixo — na resposta ou no caminho que o usuário indicar (pergunte se ambíguo). Achados por severidade, os de maior impacto primeiro; depois **oferece aplicar** os consertos um a um.

## Invariantes do projeto (ajustam a postura — não são bugs)

- **TLS no BFF (ADR-0005/0025):** o core-api é HTTP interno. Não reporte "sem TLS/HTTPS" nem recomende HSTS; cookie `Secure` só sob flag de ambiente.
- **Authz server-side, fail-closed:** access token verificado e permissão exigida por rota; o BFF não decide autorização.
- **IDs opacos (UUID):** nunca auto-incremento exposto.
- **Zod só na borda; invariante no smart constructor (ADR-0006/0027).**
- **MySQL parametrizado (ADR-0020).** Upsert por `onDuplicateKeyUpdate` é permitido.
- **`pnpm` sempre; build script de dependência só com aprovação explícita; lockfile congelado em CI (ADR-0011).**

## Formato do relatório (audit)

```markdown
# Relatório de segurança backend — <escopo>

## Resumo
<postura geral, achados por severidade, maior risco>

## Críticas
### F1 — <título> — `src/.../arquivo.ts`
- **Impacto:** <uma frase: o que dá errado, quem explora>
- **Evidência:** `<trecho>` (símbolo ou linha no momento da auditoria)
- **Conserto:** <mudança mínima>
- **Falso positivo se:** <o que verificar>

## Altas
## Médias
## Baixas
```

## Consertos

- Um achado por vez; o porquê da prática vai para a mensagem de commit ou para um teste que falha sem ela (rule `comments.md`), não para comentário no código.
- Depois de cada conserto, o gate de qualidade do `CLAUDE.md`.
- Commit no formato do projeto; não agrupe achados sem relação.

## Relações

- Implementar a borda: agente [`http-edge-expert`](../../agents/http-edge-expert.md).
- TLS e autenticação do driver MySQL: agente [`drizzle-orm-expert`](../../agents/drizzle-orm-expert.md).
- pnpm, lockfile e imagem: agente [`infra-expert`](../../agents/infra-expert.md).
- Processo externo em script: skill [`node-scripts`](../node-scripts/SKILL.md).
- Revisão de diff (não segurança): [`code-reviewer`](../code-reviewer/SKILL.md).
