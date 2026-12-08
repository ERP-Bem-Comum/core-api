---
paths:
  - 'package.json'
  - 'pnpm-workspace.yaml'
  - 'Dockerfile*'
  - 'compose*.yaml'
verify:
  - claim: 'os composes da raiz são dois, e a rule carrega em todos'
    glob: 'compose*.yaml'
    expect:
      - 'compose.ci.yaml'
      - 'compose.yaml'
---

Estes arquivos carregam **decisão de segurança**, não configuração incidental ([ADR-0011](../../handbook/architecture/adr/0011-supply-chain-hardening.md)).

As settings de quarentena e a concordância de versão do pnpm entre `packageManager`, `engines.pnpm`, `ENV PNPM_VERSION` e a tag do stage `ghcr.io/pnpm/pnpm` do `Dockerfile` são cobradas por `tests/cleanup/supply-chain-settings.test.ts`. A lista de libs banidas do ADR-0011 §4 é enforced por `no-restricted-imports` no `.oxlintrc.json`. Nenhuma das duas se repete aqui. Para a decisão vigente sobre o pnpm, a skill `estado-do-repo` diz qual ADR substituiu qual.

- **Setting de supply-chain não se afrouxa para destravar install.** As settings de `pnpm-workspace.yaml` ficam explícitas mesmo coincidindo com o default do pnpm, porque explícito é auditável em diff de PR — e `trustPolicy: no-downgrade` cobre o vetor do incidente que motivou o ADR-0011. Se uma dependência recém-publicada travar a resolução, a saída é `minimumReleaseAgeExclude` **por pacote**; desligar a setting troca um bloqueio de minutos por uma janela permanente.

- **Dependência nova se justifica no PR, antes do merge** (ADR-0011 §5): por que **esta** lib e não a alternativa — inclusive "implementar interno"; mantenedor com 2FA, atividade recente, bus factor; publicação recente. Antes, verifique se o **Node já resolve**: `fetch` global, `crypto.randomUUID()`, `crypto.subtle`, `node --env-file`, `structuredClone`, `node --watch`, `node:test`. Cada dependência removida é superfície de ataque a menos.

- **Ferramenta de teste nunca vira dependência de produção, e a melhor é a que fica fora do manifesto.** A suíte da borda é Hurl, um binário instalado por fora, sem árvore transitiva no projeto ([ADR-0074](../../handbook/architecture/adr/0074-hurl-replaces-bruno-http-edge-suite.md)). Exceção de política (`trustPolicyExclude`, `minimumReleaseAgeExclude`) sobrevive à dependência que a justificou se ninguém a varrer: ao remover uma dependência, confira com `pnpm why` se a exceção ainda tem dono.

- **PBE (MagaluCloud) não recebe dado real** ([ADR-0021](../../handbook/architecture/adr/0021-aws-primary-magalu-pbe-supersedes-0007.md)). Ao editar config de deploy, `compose*.yaml` ou connection string de homologação: **sem** dump do legado, **sem** dado real ou pessoal, **sem** integração Bradesco real — só sandbox e dataset sintético. Produção e dado pessoal vivem na AWS, com residência no Brasil. Esta restrição é de LGPD e **não tem enforcement mecânico**: depende de quem edita.

- **Toda `dependencies` tem versão exata; `devDependencies` pode usar faixa.** Num backend, `dependencies` só carrega o que serve tráfego (assina credencial, fala com banco, sai pela rede, parseia entrada não confiável), então a fronteira crítica coincide com a borda entre os dois blocos do manifesto — e ela não envelhece a cada dependência nova, ao contrário de uma lista de nomes. Cobrada por `tests/cleanup/production-deps-pinned.test.ts`. O `minimumReleaseAge` dá quarentena, mas com `^` a resolução escolhe sozinha uma versão que ninguém revisou; o pin faz subir de versão ser ato deliberado, visível em diff de PR.

Lockfile, settings, Dockerfile e compose: [`infra-expert`](../agents/infra-expert.md) · risco de dependência: [`security-backend-expert`](../agents/security-backend-expert.md).
