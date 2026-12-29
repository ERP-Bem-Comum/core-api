[← Voltar para ADRs](./README.md)

# ADR-0085: Bun como gerenciador de pacotes, com proteções próprias — supersedes ADR-0076

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** Gabriel Aderaldo
- **Supersedes:** [ADR-0076](./0076-pnpm-12-supersedes-0029.md) por inteiro, com o que ele herdou do [ADR-0029](./0029-pnpm-11-supply-chain-defaults.md) e do [ADR-0012](./0012-pnpm-package-manager.md); [ADR-0011](./0011-supply-chain-hardening.md) apenas onde nomeia o pnpm (§1 e §2). A política do 0011 permanece, inclusive a proibição de lockfile binário.
- **Relacionado:** [ADR-0083](./0083-bun-mvp-swift-final-route-by-route.md) · [ADR-0084](./0084-bun-runtime-supersedes-0002.md)

---

## Contexto

A [Inquiry-0006](../../inquiries/0006-package-manager-pnpm-vs-bun.md) recusou o Bun por falta de auditoria, lockfile binário e falta de verificação de procedência. As duas primeiras objeções caíram: o `bun.lock` é texto, e o `bun audit` existe.

A [Inquiry-0042](../../inquiries/0042-bun-como-runtime-e-gerenciador-de-pacotes.md) comparou as proteções uma a uma. Faltam equivalentes para duas: `blockExoticSubdeps` e `trustPolicy: no-downgrade`. A segunda cobre o vetor do ataque ao axios, que motivou o ADR-0011.

## Decisão

**O Bun passa a ser o gerenciador de pacotes único, e o pnpm só sai quando as proteções abaixo estiverem ativas.**

| Proteção | Como fica |
| :-- | :-- |
| Lockfile | `bun.lock` versionado; CI e Docker instalam com `--frozen-lockfile` |
| Quarentena de 24 horas | `minimumReleaseAge = 86400` no `bunfig.toml`. A unidade é **segundos**; no pnpm era minutos (1440) |
| Scripts de instalação | `trustedDependencies` explícita, só com o que foi auditado. Declarada, ela desliga a lista padrão do Bun |
| Auditoria | `bun audit --prod --audit-level=high`, bloqueante no CI |
| Origem exótica | **gate nosso**: teste que lê o `bun.lock` e reprova pacote que não venha do registry |
| Queda de procedência | **scanner nosso**, pela API de segurança do Bun: cancela a instalação quando a versão nova perde a procedência que a anterior tinha |
| `overrides` | migram do `pnpm-workspace.yaml` para o `package.json`; o histórico das advisories precisa de outro lugar, porque JSON não aceita comentário |

### Regras das proteções próprias

1. Cada uma nasce com teste que prova que **reprova** um caso ruim.
2. O scanner não tem dependências, para não ampliar a superfície que protege.
3. Se o scanner não conseguir consultar o registry, a instalação falha.
4. Exceção é por pacote e versão, com motivo escrito.
5. O gate de origem lê o lockfile depois da resolução. Ele barra o merge, mas não o download na máquina de quem instalou; o bloqueio na hora da instalação cabe ao scanner.

### Ordem da troca

1. Criar e testar o gate e o scanner.
2. Gerar o `bun.lock` a partir do `pnpm-lock.yaml` e conferir que as versões resolvidas são as mesmas.
3. Trocar CI, Docker, hooks, scripts e a guarda `only-allow-pnpm`.
4. Remover `pnpm-lock.yaml`, `pnpm-workspace.yaml` e os campos do pnpm no `package.json`.

## Consequências

### Positivas

- Uma ferramenta a menos para instalar, fixar e atualizar.
- As proteções do ADR-0011 são mantidas.
- A instalação medida levou 2,7 s para 173 pacotes.

### Negativas

- Passamos a manter código de segurança que antes era do pnpm. Um defeito nele abre a porta em silêncio.
- O scanner depende de metadados do registry, e nem todo pacote publica procedência. Ele detecta queda, não ausência.
- O Bun não ativa o lockfile congelado sozinho no CI: esquecer a flag passa despercebido sem um gate.
- O Dependabot precisa ser reconfigurado e validado com o novo lockfile.

### Neutras

- As versões das dependências não mudam nesta troca.

## Alternativas Consideradas

### A. Manter o pnpm e trocar só o runtime

Rejeitada pelo dono, que quer uma ferramenta única. Preservaria as proteções sem código próprio.

### B. Trocar já e aceitar a perda

Rejeitada: afrouxaria a política de supply chain de um sistema financeiro.

## Quando Re-avaliar

- O Bun oferecer nativamente uma das duas proteções: a nossa sai.
- O scanner gerar alarmes falsos a ponto de as exceções virarem rotina.
- Novo incidente de supply chain que as proteções não cobririam.

## Referências

- [Inquiry-0042](../../inquiries/0042-bun-como-runtime-e-gerenciador-de-pacotes.md)
- Instalação: <https://bun.com/docs/pm/cli/install>
- API de scanner: <https://bun.com/docs/pm/security-scanner-api>
