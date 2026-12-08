---
name: estado-do-repo
description: Fatos atuais do repositório, lidos na hora — versões de Node, pnpm e dependências, scripts do package.json, módulos e public-api, contagem de testes e quais ADRs não valem inteiros. Use antes de afirmar versão, script, módulo ou ADR vigente.
allowed-tools: Bash(node --enable-source-maps ${CLAUDE_PROJECT_DIR}/scripts/claude/repo-state.ts)
---

!`node --enable-source-maps ${CLAUDE_PROJECT_DIR}/scripts/claude/repo-state.ts`

Os fatos acima foram lidos do repositório no momento em que esta skill carregou, por `scripts/claude/repo-state.ts`.

- Não copie nenhum deles para rule, skill, agent, README ou `CLAUDE.md`: quem precisar do fato invoca esta skill.
- O texto fica na conversa como estava no carregamento. Depois de mudar `package.json`, `src/modules/` ou um ADR, invoque de novo.
- Faltou um fato que envelhece? Ele entra em `scripts/claude/repo-state.ts`, com teste em `tests/scripts/repo-state.test.ts`, não aqui.
