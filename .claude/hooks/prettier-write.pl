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
use File::Basename ();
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
sub checkout_root {
  my ($path) = @_;
  my $dir = File::Basename::dirname($path);
  my $git_pid = open(my $git, '-|') // return undef;
  if ($git_pid == 0) {
    open STDERR, '>', '/dev/null';
    exec { 'git' } 'git', '-C', $dir, 'rev-parse', '--show-toplevel' or POSIX::_exit(127);
  }
  my $out = <$git>;
  close $git;
  return undef if $? != 0 || !defined $out;
  chomp $out;
  return length $out ? $out : undef;
}

my $root = checkout_root($file) // $ENV{CLAUDE_PROJECT_DIR} // '';
exit 0 unless length $root;
chdir $root or exit 0;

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
