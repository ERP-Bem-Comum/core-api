#!/usr/bin/env perl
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
#      `.js`, `.json`, `.md`, `.yaml`, etc). `.pl` fica de fora: o Prettier não
#      formata Perl sem plugin.
#   3. Skip silencioso se arquivo está em `node_modules/`, `.pipeline/`,
#      `handbook/reference/` (cópia offline da doc — não auto-formatar).
#   4. Roda `pnpm exec prettier --write --ignore-unknown <file>`.
#   5. Sucesso → exit 0 (Claude não vê nada). Falha → exit 0 mas printa stderr
#      (não bloqueia o turno; só sinaliza).

use strict;
use warnings;
use FindBin ();
use POSIX ();
require "$FindBin::Bin/lib/hook.pl";

my $file = field(decode_payload(read_payload()), 'tool_input.file_path');

# Sem file_path? Ignora (alguns Edit/Write podem não ter este campo).
exit 0 if !length $file || $file eq 'null';

# Arquivo não existe mais? (Write seguido de delete acontece raramente.)
exit 0 unless -f $file;

# Pasta-blocklist: não auto-formatar nesses paths.
exit 0 if $file =~ m{/(?:node_modules|\.git|\.pipeline|dist|build)/} || $file =~ m{/handbook/reference/};

# Extensão-allowlist: Prettier conhece bem essas.
exit 0 unless $file =~ /\.(?:ts|tsx|js|jsx|mjs|cjs|json|jsonc|md|mdx|yaml|yml|html|css|scss)$/;

# Roda Prettier via pnpm (NUNCA npx: npm aborta com EBADDEVENGINES quando a versão
# de Node diverge de package.json#devEngines.runtime — ADR-0029, pnpm é canônico).
# Ignora código de saída pra não bloquear o turno (apenas log).
my $pid = open(my $fh, '-|') // exit 0;
if ($pid == 0) {
  open STDERR, '>&', \*STDOUT;
  exec { 'pnpm' } 'pnpm', 'exec', 'prettier', '--write', '--ignore-unknown', '--log-level', 'warn', $file
    or POSIX::_exit(127);
}
while (my $line = <$fh>) {
  print STDERR $line unless $line =~ /^\s*$/;
}
close $fh;

exit 0;
