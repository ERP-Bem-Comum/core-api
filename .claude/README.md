[← Voltar ao CLAUDE.md](../CLAUDE.md)

# `.claude/` — o harness do `core-api`

> **Só primitivas nativas do Claude Code**, e o mais mecânico possível: o que precisa acontecer
> sempre é hook ou gate; o que o agente precisa saber do repositório é lido na hora; o texto em
> prosa guarda só regra.

---

## O que vive aqui

| Diretório | O que é | Quando carrega |
| :--- | :--- | :--- |
| [`rules/`](./rules/) | Regras por camada, com `paths:` no frontmatter | Quando um arquivo do glob é lido |
| [`skills/`](./skills/) | Conhecimento e workflows invocáveis por `/nome` | Descrição sempre; conteúdo ao ser usada |
| [`agents/`](./agents/) | Subagentes com contexto isolado | Quando um é acionado |
| [`hooks/`](./hooks/) | Enforcement determinístico | No evento de ciclo de vida |
| `agent-memory/` | Memória que os subagentes escrevem sozinhos | No subagente dono dela |
| `settings.json` | Permissões e registro de hooks | Sessão |

`agent-memory/` é **versionado e compartilhado com o time**: `memory: project` no frontmatter de
um subagente grava em `agent-memory/<nome-do-agente>/`. Este repositório é **público** — o que um
subagente escreve ali é publicado junto; audite antes de commitar memória que cite host,
credencial ou dado de cliente.

---

## Regra, fato, efeito e história

| Tipo | Onde vive | Por quê |
| :--- | :--- | :--- |
| **Regra** — invariante, critério de decisão | rule, skill, agent, em prosa | muda pouco |
| **Fato** — versão, contagem, lista de arquivos, número de linha, ADR vigente | nunca escrito à mão: a skill [`estado-do-repo`](./skills/estado-do-repo/SKILL.md) lê do repositório na hora | escrito à mão, envelhece calado |
| **Efeito** — barrar, formatar, gate | hook (`settings.json`) ou skill que só o humano dispara | prosa é pedido; hook é garantia |
| **História** — por que decidimos, quanto custou, quando | git, ADR, issue | não é instrução |

A skill `estado-do-repo` roda `scripts/claude/repo-state.ts` pelo `!` do Claude Code: o texto
injetado é lido no momento em que ela carrega — por `/estado-do-repo`, quando o modelo a invoca, ou
pré-carregada no `skills:` de um subagente. Ela não roda quando uma skill entra por `paths:`, e
rule não executa comando: por isso rule guarda só regra.

`scripts/ci/check-harness-facts.ts` barra fato escrito à mão no `CLAUDE.md`, neste README e nos
`.md` de rules, skills e agents: versão, contagem, data, `arquivo:linha`, caminho que o git não
conhece, artefato removido e `//` em prosa nos exemplos `ts` (cobrado por
`tests/cleanup/harness-facts.test.ts`). Faltou um fato que envelhece? Ele entra em
`repo-state.ts`, com teste, não no texto.

---

## Os hooks, e o que cada um garante

Registrados em `settings.json`, que é a lista canônica:

| Evento | Script | Garante |
| :--- | :--- | :--- |
| `SessionStart` | `ensure-git-hookspath.pl` | `core.hooksPath` aponta para `.githooks` neste clone |
| `SessionStart` (`compact`), `PostCompact` | `post-compact-rules-reminder.pl` | Lista as rules que a compactação derrubou |
| `SessionStart`, `SessionEnd`, `PreCompact`, `PostCompact`, `Stop` | `logbook.pl` | Diário de bordo das sessões (`pnpm run logbook`) |
| `PreToolUse` | `block-npm.pl` | `npm` nunca roda |
| `PreToolUse` | `block-cross-project-docker.pl` | Docker não toca projeto vizinho |
| `PreToolUse` | `block-inline-interpreter.pl` | Script utilitário não nasce como interpretador inline |
| `PreToolUse` | `block-bash-file-io.pl` | Código do repositório não é lido nem escrito por shell |
| `PreToolUse` | `pre-push-review-reminder.pl` | Push não sai sem a revisão dimensionada pelo diff |
| `PostToolUse` | `prettier-write.pl` | Arquivo editado sai formatado |
| `PostToolUse` | `regen-inquiry-index.pl` | Índice de inquiries acompanha o que foi escrito |
| `Stop` | `stop-quality-gate.pl` | Com qualquer mudança na árvore, roda o gate e bloqueia se vermelho |
| `InstructionsLoaded` | `log-instructions-loaded.pl` | Registra quais rules entraram em contexto, e por quê |

Todos os hooks são **Perl** (`#!/usr/bin/env perl`, só módulos do core). O que é comum a eles vive
em `hooks/lib/`: `hook.pl` (payload, saída JSON, processos) e `heredoc.pl` (poda do corpo de
heredoc antes de varrer o comando).

**Git hooks** vivem em `.githooks/`: `pre-commit` chama `hooks/pre-commit-typecheck.pl` (quando há
`.ts` staged, roda os quatro gates no repositório inteiro) e `hooks/pre-commit-tombstone.pl` (`.md`
removido ou renomeado exige lápide ou link corrigido); `commit-msg` cobra o trailer. Os dois
`pre-commit-*.pl` são autocontidos, sem `lib/`, porque `tests/scripts/gate-blocker.test.ts` os copia
para um repositório isolado.

O `Stop` é o backstop da política de regressão zero. Todo caminho de saída dele registra o
veredito em `.last-quality-gate.log`, inclusive quando a árvore está limpa — log vazio significa uma
coisa só: o hook morreu antes de decidir.

---

## Como o trabalho acontece

1. Faz a mudança.
2. Roda o gate — `pnpm run typecheck && pnpm run format:check && pnpm run lint && pnpm test`.
3. Commita.

**Decisão** que precisa sobreviver vai para
[`handbook/architecture/adr/`](../handbook/architecture/adr/); **raciocínio em curso**, para
[`handbook/inquiries/`](../handbook/inquiries/); **achado fora do escopo** vira issue pela skill
[`issue-report`](./skills/issue-report/SKILL.md).

---

## Hierarquia quando as fontes divergem

1. **O código** — a verdade sobre o que existe.
2. **ADR aceito e não substituído** — a verdade sobre o que foi decidido (a skill `estado-do-repo`
   lista os substituídos).
3. `CLAUDE.md` e `.claude/rules/`.
4. `.claude/agents/` e `.claude/skills/`.

`handbook/` fora de `architecture/adr/` é acervo, não norma. Divergência entre fontes é defeito a
registrar, nunca resolvida escolhendo o texto mais bonito. Anti-padrões: ver o `CLAUDE.md`.
