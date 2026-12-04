# Catálogo agregado das sondas dos gates estruturais (tests/cleanup/), tipo 7 do inventário.
#
# Os lotes vivem em tests/quality/gates/ e foram desenhados por tema. Cada gate tem uma sonda S1 —
# a violação "de livro", que o gate TEM que pegar (prova de que a sonda funciona) — mais variações
# plausíveis da mesma violação (S2+) e reescritas inofensivas que ele tem que tolerar (F, `expect =>
# 'pass'`).
#
# Rodar a partir da raiz do repositório:
#   perl scripts/quality/fault-inject.pl --catalog tests/quality/faults-gates.pl \
#        --run 'node --enable-source-maps --test tests/cleanup/{smoke}.test.ts'
#
# `schema-collation` fica de fora: só roda com MYSQL_INTEGRATION=1. Sem banco ele pula e passa, e
# toda sonda sairia como escape falso.

use strict;
use warnings;
use utf8;

my @all;
for my $lote (qw(lote1-arquitetura lote2-tipos-e-schema lote3-persistencia-e-jobs lote4-seguranca-e-docs)) {
  my $file  = "./tests/quality/gates/$lote.pl";
  my $probe = do $file;
  die "$file: " . ($@ || $! || 'não devolveu lista') . "\n" unless ref $probe eq 'ARRAY';
  push @all, @$probe;
}

return [ grep { $_->{smoke} ne 'schema-collation' } @all ];
