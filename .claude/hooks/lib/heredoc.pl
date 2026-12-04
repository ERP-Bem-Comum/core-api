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

# Troca por espaços (mantendo o comprimento) o que o bash não executa como início de heredoc:
# texto entre aspas simples ou duplas e comentário `#` (no começo da linha ou após espaço).
# O delimitador quotado logo após `<<-?` fica intacto. Aspas sem fechamento mascaram até o fim da
# linha: o início some e o corpo não é removido.
sub mask_quotes_and_comments {
  my ($line) = @_;
  my $n = length $line;
  my $m = '';
  my $i = 0;
  while ($i < $n) {
    my $c    = substr($line, $i, 1);
    my $prev = $i > 0 ? substr($line, $i - 1, 1) : '';
    if ($c eq '\\') {
      $m .= substr($line, $i, 2);
      $i += 2;
      next;
    }
    if ($c eq '<' && $prev ne '<'
      && substr($line, $i) =~ /^(<<(?![<=])-?[ \t]*(?:"[^"\n]+"|'[^'\n]+'))/) {
      $m .= $1;
      $i += length $1;
      next;
    }
    if ($c eq "'" || $c eq '"') {
      my $j = $i + 1;
      while ($j < $n) {
        my $d = substr($line, $j, 1);
        if ($c eq '"' && $d eq '\\') { $j += 2; next; }
        last if $d eq $c;
        $j++;
      }
      my $end = $j < $n ? $j : $n - 1;
      $m .= ' ' x ($end - $i + 1);
      $i = $end + 1;
      next;
    }
    if ($c eq '#' && ($i == 0 || $prev =~ /\s/)) {
      $m .= ' ' x ($n - $i);
      last;
    }
    $m .= $c;
    $i++;
  }
  return $m;
}

# ⚠️ FAIL CLOSED — na dúvida, analisar a mais. Um corpo só some quando (1) o início é inequívoco e
# (2) a linha de fechamento existe. Sem fechamento, nada é removido: o texto todo segue para a
# varredura. Inícios que NÃO são heredoc:
#   - `<<<` (here-string): não tem corpo. Maximal munch — `<<<` nunca vira `<<`.
#   - `<<=` e `<<` dentro de `$(( ))`/`(( ))`: shift aritmético. Os trechos aritméticos da linha são
#     mascarados antes de procurar o início; `((` sem `))` mascara até o fim da linha.
# Delimitador: `<<EOF`, `<<'EOF'`, `<<"EOF"`, `<<\EOF`; `<<-` aceita tabs à frente do fechamento.
sub strip_heredoc_bodies {
  my ($text) = @_;
  my @lines = split /\n/, $text, -1;
  my @out;
  my $i = 0;
  while ($i < @lines) {
    my $line = $lines[$i];
    push @out, $line;
    $i++;

    my $masked = mask_quotes_and_comments($line);
    $masked =~ s/\(\(.*?\)\)/' ' x length($&)/ge;
    $masked =~ s/\(\(.*$/' ' x length($&)/e;

    my @openers;
    while ($masked =~ /(?<!<)<<(?![<=])(-?)[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|\\?([A-Za-z_][A-Za-z0-9_]*))/g) {
      my $d = defined $2 ? $2 : defined $3 ? $3 : $4;
      push @openers, { delim => $d, strip => ($1 eq '-') };
    }
    next unless @openers;

    my $cursor = $i;
    my $ok     = 1;
    for my $o (@openers) {
      my $found;
      for my $j ($cursor .. $#lines) {
        my $l = $lines[$j];
        $l =~ s/^\t+// if $o->{strip};
        if ($l eq $o->{delim} || $l eq "$o->{delim};") { $found = $j; last; }
      }
      if (!defined $found) { $ok = 0; last; }
      $cursor = $found + 1;
    }
    $i = $cursor if $ok;
  }
  return join "\n", @out;
}

1;
