#!/usr/bin/env perl
# Claude Code hook — PreToolUse(Bash) — isolamento core-api <-> legacy.
#
# Razão: o Docker tem UM daemon por máquina, compartilhado por todos os chats.
# Não existe parede por diretório — `docker ps`/`prune`/`rm` de qualquer chat
# atingem o daemon global. Este hook impede que ESTE chat (core-api):
#   1. rode comandos docker mirando recursos do LEGACY (containers erp-mysql /
#      erp-backend, projeto compose erp-backend, db legacy_app, paths legacy*);
#   2. rode prunes GLOBAIS (system/builder/buildx/image/volume/network/
#      container prune), que varrem TODOS os projetos de uma vez.
#
# Stdin : JSON com tool_input.command (string).
# Stdout: JSON com hookSpecificOutput.permissionDecision="deny" ao bloquear;
#         exit 0 sem stdout = allow.
#
# O espelho deste hook vive em legacy-project/.claude/hooks/ e bloqueia o
# sentido inverso (chats do legacy mirando o core-api).

use strict;
use warnings;
use utf8;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";

my $command = field(decode_payload(read_payload()), 'tool_input.command');

# Só comandos docker interessam — o resto passa direto.
exit 0 unless index($command, 'docker') >= 0;

my @lines = split /\n/, $command;

sub deny_docker {
  my ($reason) = @_;
  deny_pretooluse("$reason\n\nComando bloqueado:\n$command");
}

# 1) Prunes globais — atingem TODOS os projetos da máquina, não só o core-api.
if (grep { /docker\s+(system|builder|buildx|image|volume|network|container)\s+prune/ } @lines) {
  deny_docker(<<'EOF' =~ s/\n\z//r);
Prune GLOBAL do Docker é proibido em chats de projeto: ele afeta TODOS os projetos da máquina (o legacy inclusive), não só o core-api.

Para limpar apenas o core-api, derrube o stack pelo nome do projeto compose:
  docker compose -p core-api-dev down        # para os containers
  docker compose -p core-api-dev down -v     # + remove o volume core-api-mysql-data

Limpeza global de cache/imagens só deve ser feita fora de um chat de projeto, com intenção explícita.
EOF
}

# 2) Comandos mirando recursos do LEGACY.
if (grep { /(erp-mysql|erp-backend|legacy-api|legacy-project|legacy_app|\/bem_comum\/legacy)/i } @lines) {
  deny_docker(<<'EOF' =~ s/\n\z//r);
Este chat é do projeto CORE-API e não pode rodar comandos docker mirando o legacy.

Os recursos do legacy (containers erp-mysql / erp-backend, projeto compose erp-backend, db legacy_app) são gerenciados em um chat do legacy. Mexa neles de lá.
EOF
}

exit 0;
