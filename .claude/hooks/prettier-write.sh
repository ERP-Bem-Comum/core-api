#!/usr/bin/env bash
# Claude Code hook — PostToolUse(Edit|Write) — aplica Prettier no arquivo tocado.
#
# Por quê: nos últimos tickets (CTR-SHARED-IMMUTABLE, CTR-DOMAIN-TAGGED-ERRORS)
# o W3 detectou drift de Prettier que W1/W2 deixaram passar. Esta heurística
# elimina a classe inteira no momento certo — logo após o Edit/Write.
#
# Stdin: JSON com `tool_input.file_path=<absolute path>`
# Estratégia:
#   1. Extrai file_path.
#   2. Filtra: só roda em arquivos que o Prettier reconhece (`.ts`, `.tsx`,
#      `.js`, `.json`, `.md`, `.yaml`, etc).
#   3. Skip silencioso se arquivo está em `node_modules/`, `.pipeline/`,
#      `handbook/reference/` (cópia offline da doc — não auto-formatar).
#   4. Roda `npx prettier --write --ignore-unknown <file>` com timeout curto.
#   5. Sucesso → exit 0 (Claude não vê nada). Falha → exit 0 mas printa stderr
#      (não bloqueia o turno; só sinaliza).

set -uo pipefail

FILE=$(jq -r '.tool_input.file_path // ""')

# Sem file_path? Ignora (alguns Edit/Write podem não ter este campo).
if [[ -z "$FILE" || "$FILE" == "null" ]]; then
  exit 0
fi

# Arquivo não existe mais? (Write seguido de delete acontece raramente.)
if [[ ! -f "$FILE" ]]; then
  exit 0
fi

# Pasta-blocklist: não auto-formatar nesses paths.
case "$FILE" in
  */node_modules/*) exit 0 ;;
  */\.git/*)        exit 0 ;;
  */\.pipeline/*)   exit 0 ;;
  */handbook/reference/*) exit 0 ;;
  */dist/*)         exit 0 ;;
  */build/*)        exit 0 ;;
esac

# Extensão-allowlist: Prettier conhece bem essas.
case "$FILE" in
  *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs|*.json|*.jsonc|*.md|*.mdx|*.yaml|*.yml|*.html|*.css|*.scss) ;;
  *) exit 0 ;;  # qualquer outra extensão → skip
esac

# Roda Prettier via pnpm (NUNCA npx: npm aborta com EBADDEVENGINES quando a versão
# de Node diverge de package.json#devEngines.runtime — ADR-0076, pnpm é canônico).
# Ignora código de saída pra não bloquear o turno (apenas log).
#
# Roda da raiz do projeto: o Prettier procura o `.prettierignore` no cwd, e o cwd do hook é o
# da sessão. Com a sessão num subdiretório (ex.: `handbook/inquiries/`), o ignore não era
# achado e o hook reformatava o `handbook/` — que o `.prettierignore` exclui de propósito.
# Medido em 2026-11-23: `prettier --check` de dentro de `handbook/inquiries/` acusa o INDEX.md;
# da raiz, o mesmo arquivo é ignorado.
#
# A raiz é a do checkout DO ARQUIVO, não a da sessão: numa worktree (`.claude/worktrees/<x>/`),
# o `CLAUDE_PROJECT_DIR` aponta o checkout principal, cujo `.prettierignore` exclui
# `.claude/worktrees/` — o arquivo seria ignorado e o `format:check` da worktree reprovaria longe
# da causa. `CLAUDE_PROJECT_DIR` só entra quando o arquivo está fora de qualquer repositório.
ROOT=$(git -C "$(dirname "$FILE")" rev-parse --show-toplevel 2>/dev/null) || ROOT="${CLAUDE_PROJECT_DIR:-}"
[[ -n "$ROOT" ]] || exit 0
cd "$ROOT" || exit 0
if ! pnpm exec prettier --write --ignore-unknown --log-level warn "$FILE" 2>&1 | grep -v '^$' >&2; then
  # Prettier não instalado ou erro real — silencioso (não atrapalha o Claude).
  :
fi

exit 0
