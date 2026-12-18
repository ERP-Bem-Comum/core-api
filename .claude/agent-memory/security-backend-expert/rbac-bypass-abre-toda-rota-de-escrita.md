---
name: rbac-bypass-abre-toda-rota-de-escrita
description: Com AUTH_RBAC_MODE=bypass ligado, todo usuário autenticado alcança toda rota de escrita — rota nova sensível herda o risco no dia em que nasce, não depois
metadata:
  type: project
---

`AUTH_RBAC_MODE=bypass` desliga a autorização por permissão e mantém só a autenticação
(lido em `src/shared/runtime/authorization-mode-config.ts` e escolhido em `src/server.ts`; decisão no
ADR-0052, com a parte de aprovação substituída pelo ADR-0069 e o lugar do modo pelo ADR-0083). O `compose.yaml` o liga. Enquanto estiver ligado, **qualquer usuário
autenticado dispara qualquer rota de escrita**, inclusive as que movem dinheiro (gerar remessa,
aprovar título).

**Why:** a issue #634 pedia reverter o bypass antes de expor a rota de disparo da remessa. Ela foi
fechada como duplicata, e a guarda que recusava gerar remessa sob bypass foi removida por decisão do
dono (#846): o bypass fica ligado até o aceite da VAN. O risco, portanto, é **aceito e vigente**, não
resolvido.

**How to apply:** ao revisar rota nova de escrita, não conte a checagem de permissão dela como
controle efetivo — confira primeiro, no `compose.yaml` e no ambiente de destino, se o bypass está
ligado. Se estiver, diga no laudo que a rota fica aberta a todo autenticado, e trate o que ela faz
(irreversibilidade, valor envolvido) como o critério de severidade. Antes de afirmar o estado do
bypass ou das issues, confira-os na hora (`gh issue view`, `git grep AUTH_RBAC_MODE`).

Ver [[secrets-file-convention]].
