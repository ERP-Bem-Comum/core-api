# Biblioteca dos hooks — remoção do CORPO de heredoc antes de qualquer varredura por padrão.
#
# Existe porque três hooks precisam da mesma coisa (`block-inline-interpreter.pl`,
# `block-bash-file-io.pl` e `pre-push-review-reminder.pl`) e porque a alternativa — copiar a
# rotina — é a fábrica de drift conhecida desta base: a segunda cópia diverge da primeira no dia em
# que só uma for corrigida. Até a migração para Perl, o `pre-push-review-reminder` tinha um awk
# próprio, que já divergia deste (não reconhecia `<<"EOF"` nem o fechamento `EOF;`).
#
# O QUE resolve: o casamento por padrão é feito por LINHA, então uma menção dentro de um heredoc —
# a mensagem de commit que descreve o próprio gate, por exemplo — vira "posição de comando" e é
# bloqueada. Isso já quase matou o `block-inline-interpreter` na estreia: ele recusou o commit que
# o introduzia.
#
# O QUE preserva: a linha que ABRE o heredoc continua no texto varrido. É justamente onde mora o
# caso real (`python3 - <<'PY'`, `cat > arquivo.ts <<'EOF'`). Some só o corpo, até o delimitador.
#
# Uso:
#   require "$FindBin::Bin/lib/heredoc.pl";
#   my $scan = strip_heredoc_bodies($command);

use strict;
use warnings;

sub strip_heredoc_bodies {
  my ($text) = @_;
  my @out;
  my $delim;
  for my $line (split /\n/, $text, -1) {
    if (defined $delim) {
      undef $delim if $line eq $delim || $line eq "$delim;";
      next;
    }
    push @out, $line;
    if ($line =~ /(<<-?[ \t]*"?'?[A-Za-z_][A-Za-z0-9_]*'?"?)/) {
      my $d = $1;
      $d =~ s/^<<-?[ \t]*//;
      $d =~ s/["']//g;
      $delim = $d;
    }
  }
  return join "\n", @out;
}

1;
