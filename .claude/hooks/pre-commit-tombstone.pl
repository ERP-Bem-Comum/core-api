#!/usr/bin/env perl
# Gate de tombstone — Fase 2 da spec 041.
#
# Recusa o commit que apaga ou renomeia um `.md` ainda citado por outro documento, sem declarar o
# destino (ou a lápide) em handbook/redirects.json.
#
# POR QUE NÃO VIVE NO pre-commit-typecheck.pl: aquele gate sai cedo quando não há `.ts` staged, e o
# commit que apaga só documentação é exatamente o que ele nunca inspecionaria. Este roda antes dele,
# a partir do .githooks/pre-commit.
#
# CUSTO: o filtro barato mora aqui. Só invoca o verificador quando o diff staged tem `.md` deletado
# ou renomeado — o caso raro. Commit comum não paga nada além de um `git diff --cached`.
#
# Autocontido de propósito (sem `lib/`): os testes copiam os hooks de commit para um repositório
# isolado, e um `require` de biblioteca quebraria lá.
#
# Exit 0 = segue. Exit != 0 = commit recusado. Escape: git commit --no-verify.

use strict;
use warnings;
use utf8;

binmode STDERR, ':encoding(UTF-8)';

sub git_lines {
  my (@args) = @_;
  open(my $fh, '-|', 'git', @args) or return ();
  my @out = <$fh>;
  close $fh;
  chomp @out;
  return @out;
}

sub which {
  my ($bin) = @_;
  for my $dir (split /:/, ($ENV{PATH} // '')) {
    return "$dir/$bin" if length $dir && -f "$dir/$bin" && -x _;
  }
  return '';
}

(my $REPO_ROOT = `git rev-parse --show-toplevel 2>/dev/null` // '') =~ s/\s+\z//;
exit 0 unless length $REPO_ROOT;
exit 0 unless -f "${REPO_ROOT}/tsconfig.json";

my @removed = grep { /\.md$/ } git_lines('diff', '--cached', '--diff-filter=DR', '--name-only');
exit 0 unless @removed;

my $node = which('node');
unless ($node) {
  # Fail-closed, mesmo critério do "pnpm ausente" no gate de qualidade: um portão que não
  # conseguiu decidir não deve liberar. O caminho é raro e o escape está documentado.
  print STDERR "❌ pre-commit: node não encontrado no PATH — o gate de tombstone não pôde rodar.\n";
  print STDERR "   Se for deliberado: git commit --no-verify\n";
  exit 1;
}

exec { $node } $node, "${REPO_ROOT}/scripts/handbook/tombstone.ts";
