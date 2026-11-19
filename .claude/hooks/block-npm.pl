#!/usr/bin/env perl
# Claude Code hook — PreToolUse(Bash) — bloqueia comandos `npm`.
#
# Razão: o projeto usa pnpm canonicamente (ADR-0029, que supersedes o ADR-0012).
# `npm install`/`npm run` corrompem o pnpm-lock.yaml e violam a política de
# supply-chain (ADR-0011).
#
# Stdin: JSON com `tool_name=Bash` + `tool_input.command=<string>`
# Stdout: JSON com hookSpecificOutput.permissionDecision (deny) — vazio = allow silencioso.
#
# IMPORTANTE: o `if: "Bash(npm *)"` do settings.json é best-effort. A doc oficial
# (https://code.claude.com/docs/en/hooks, §"Common fields") diz literalmente:
#   "The filter also fails open, running your hook regardless of pattern, when the
#    Bash command can't be parsed."
# — e, na sequência: "Because the `if` filter is best-effort, use the permission
# system rather than a hook to enforce a hard allow or deny."
# Por isso este script revalida o comando internamente, e o bloqueio DURO de `npm`
# mora em `permissions.deny` do settings.json. O hook é a mensagem pedagógica.
#
# Detecção de `npm` como TOKEN ISOLADO, linha a linha (como o `grep -E` da versão em shell):
#   (^|[;&|()[:space:]])npm([[:space:]]|$)
#
# Casos cobertos:
#   ✗ npm install            → bloqueia
#   ✗ FOO=bar npm test       → bloqueia (após assignment)
#   ✗ pnpm test && npm test  → bloqueia (após &&)
#   ✗ (npm test)             → bloqueia (após paren)
#   ✓ npx prettier           → permite
#   ✓ pnpm install           → permite
#   ✓ name=$(basename foo)   → permite (assignment sem comando npm)

use strict;
use warnings;
use utf8;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";

my $command = field(decode_payload(read_payload()), 'tool_input.command');

exit 0 unless grep { /(^|[;&|()\s])npm(\s|$)/ } split /\n/, $command;

my $reason = <<'EOF';
Use `pnpm` em vez de `npm` neste projeto.

Razão canônica:
  • ADR-0029 (handbook/architecture/adr/0029-pnpm-11-supply-chain-defaults.md)
    define pnpm 11 como package manager único do core-api. Ele supersedes o
    ADR-0012, que era a referência antiga desta mensagem.
  • ADR-0011 (supply-chain hardening) exige --frozen-lockfile + approve-builds,
    workflow que só funciona com pnpm.
  • `npm install` regrava package-lock.json em paralelo, criando drift
    silencioso com pnpm-lock.yaml.

Substituições:
  npm install            →  pnpm install
  npm install <pkg>      →  pnpm add <pkg>
  npm install -D <pkg>   →  pnpm add -D <pkg>
  npm run <script>       →  pnpm run <script>   (ou apenas `pnpm <script>`)
  npm test               →  pnpm test
  npm exec <cmd>         →  pnpm exec <cmd>
  npx <cmd>              →  pnpm dlx <cmd>      (ou `pnpm exec <cmd>` se já instalado)
EOF
chomp $reason;

deny_pretooluse("$reason\n\nComando bloqueado:\n$command");
