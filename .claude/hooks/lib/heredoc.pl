# Biblioteca dos hooks — remoção do CORPO de heredoc antes de qualquer varredura por padrão.
#
# Existe porque três hooks precisam da mesma coisa (`block-inline-interpreter.pl`,
# `block-bash-file-io.pl` e `pre-push-review-reminder.pl`) e porque a alternativa — copiar a
# rotina — é a fábrica de drift conhecida desta base: a segunda cópia diverge da primeira no dia em
# que só uma for corrigida.
#
# O QUE resolve: o casamento por padrão é feito por LINHA, então uma menção dentro de um heredoc —
# a mensagem de commit que descreve o próprio gate, por exemplo — vira "posição de comando" e é
# bloqueada. Isso já quase matou o `block-inline-interpreter` na estreia: ele recusou o commit que
# o introduzia.
#
# O QUE preserva: a linha que ABRE o heredoc continua no texto varrido. É justamente onde mora o
# caso real (`python3 - <<'PY'`, `cat > arquivo.ts <<'EOF'`). Some só o corpo, até o delimitador.
#
# COMO decide: UM passe léxico linear sobre o texto inteiro, no modelo do bash. Estados: normal,
# aspas simples, aspas duplas, `$'...'`, crase e `$( )` (pilha com profundidade de parênteses, que
# respeita as aspas aninhadas). `\` escapa o próximo caractere; `#` só abre comentário no início de
# palavra. Início de heredoc só vale em contexto normal, no nível superior ou dentro de `$( )` não
# aritmético (o bash consome o corpo também ali: `x=$(tr a-z A-Z <<EOF ...)`, o commit
# `-m "$(cat <<'EOF' ...)"`); dentro de crase não vale. `<<<` (here-string), `<<=` e `<<` em
# `$(( ))`/`(( ))` nunca abrem heredoc. O fechamento é a linha exatamente igual ao delimitador
# (`EOF;` NÃO fecha, como no bash).
#
# LIMITAÇÃO conhecida (fail closed): `case ... esac` dentro de `$( )` (o `pat)` desbalancearia a
# pilha) e `${...}` que contenha aspas, crase ou `$( )` não são interpretados com segurança; nesses
# casos o texto volta INTEIRO. O delimitador é lido como palavra inteira (aspas e `\`
# removidos); se não der para lê-la com segurança, o início não é reconhecido. Os corpos são
# consumidos no fim da linha que os abriu e o léxico retoma depois da linha delimitadora.
#
# ⚠️ FAIL CLOSED: texto que termina com aspas ou substituição abertas, ou com heredoc sem linha de
# fechamento, volta INTEIRO, sem remover nada. Na dúvida, analisar a mais.
#
# Uso:
#   require "$FindBin::Bin/lib/heredoc.pl";
#   my $scan = strip_heredoc_bodies($command);

use strict;
use warnings;

sub _char_at {
  my ($s, $i) = @_;
  return $i < length $s ? substr($s, $i, 1) : '';
}

sub _skip_backtick {
  my ($s, $i) = @_;
  my $j = $i + 1;
  while (1) {
    pos($s) = $j;
    $s =~ /\G[^`\\]*/gc;
    my $p = pos($s);
    return undef if $p >= length $s;
    return $p + 1 if substr($s, $p, 1) eq '`';
    $j = $p + 2;
  }
}

sub _skip_ansi_quote {
  my ($s, $i) = @_;
  my $j = $i + 2;
  while (1) {
    pos($s) = $j;
    $s =~ /\G[^'\\]*/gc;
    my $p = pos($s);
    return undef if $p >= length $s;
    return $p + 1 if substr($s, $p, 1) eq "'";
    $j = $p + 2;
  }
}

sub _skip_braces {
  my ($s, $i) = @_;
  my $depth = 1;
  my $j     = $i + 2;
  my $n     = length $s;
  while ($j < $n) {
    pos($s) = $j;
    $s =~ /\G[^{}\\'"`\$]*/gc;
    my $p = pos($s);
    return undef if $p >= $n;
    my $ch = substr($s, $p, 1);
    if ($ch eq '}') {
      $depth--;
      return $p + 1 if $depth == 0;
      $j = $p + 1;
    } elsif ($ch eq '{') {
      $depth++;
      $j = $p + 1;
    } elsif ($ch eq '\\') {
      $j = $p + 2;
    } elsif ($ch eq '$') {
      my $next = _char_at($s, $p + 1);
      return undef if $next eq '(';
      if ($next eq '{') {
        $depth++;
        $j = $p + 2;
      } else {
        $j = $p + 1;
      }
    } else {
      return undef;
    }
  }
  return undef;
}

sub _read_delimiter {
  my ($s, $j) = @_;
  my $n     = length $s;
  my $delim = '';
  while ($j < $n) {
    pos($s) = $j;
    if ($s =~ /\G([^\s;&|()<>'"\\\$`]+)/gc) {
      $delim .= $1;
      $j = pos($s);
      next;
    }
    my $ch = substr($s, $j, 1);
    if ($ch eq "'") {
      my $e = index($s, "'", $j + 1);
      return unless $e >= 0;
      $delim .= substr($s, $j + 1, $e - $j - 1);
      $j = $e + 1;
    } elsif ($ch eq '"') {
      my $e = index($s, '"', $j + 1);
      return unless $e >= 0;
      my $inner = substr($s, $j + 1, $e - $j - 1);
      return if $inner =~ /[\\\$`]/;
      $delim .= $inner;
      $j = $e + 1;
    } elsif ($ch eq '\\') {
      my $next = $j + 1 < $n ? substr($s, $j + 1, 1) : '';
      return if $next eq '' || $next eq "\n";
      $delim .= $next;
      $j += 2;
    } elsif ($ch =~ /[\$`]/) {
      return;
    } else {
      last;
    }
  }
  return if $delim eq '';
  return ($delim, $j);
}

sub strip_heredoc_bodies {
  my ($s) = @_;
  my $n  = length $s;
  my $i  = 0;
  my $dq = 0;
  my (@stack, @pending, @cuts);
  my $case_re = qr/(?:\A|[\s;&|])case\s/;

  while ($i < $n) {
    pos($s) = $i;
    if ($dq) {
      $s =~ /\G[^\\"`\$]+/gc;
      if ($s =~ /\G(?:\$[A-Za-z_][A-Za-z0-9_]*|`[^`\\]*`)/gc) {
        $i = pos($s);
        next;
      }
      if ($s =~ /\G\$\(([^()\\'"`\$#<\n]*)\)/gc) {
        return $_[0] if $1 =~ $case_re;
        $i = pos($s);
        next;
      }
      $i = pos($s);
      last if $i >= $n;
      my $c = substr($s, $i, 1);
      if ($c eq '\\') {
        $i += 2;
      } elsif ($c eq '"') {
        $dq = 0;
        $i++;
      } elsif ($c eq '`') {
        my $j = _skip_backtick($s, $i);
        return $_[0] unless defined $j;
        $i = $j;
      } elsif (substr($s, $i + 1, 1) eq '(') {
        my $arith = _char_at($s, $i + 2) eq '(';
        push @stack, { ret => 1, depth => $arith ? 1 : 0, arith => $arith, start => $i + 2 };
        $dq = 0;
        $i += $arith ? 3 : 2;
      } elsif (substr($s, $i + 1, 1) eq '{') {
        my $j = _skip_braces($s, $i);
        return $_[0] unless defined $j;
        $i = $j;
      } else {
        $i++;
      }
      next;
    }

    if ($s =~ /\G([^\\'"`\$()#<\n]+)/gc) {
      return $_[0] if @stack && $1 =~ $case_re;
    }
    if ($s =~ /\G(?:"[^\\"`\$]*(?:\$[A-Za-z_][A-Za-z0-9_]*[^\\"`\$]*)*"|'[^']*'|`[^`\\]*`)/gc) {
      $i = pos($s);
      next;
    }
    if ($s =~ /\G\$\(([^()\\'"`\$#<\n]*)\)/gc) {
      return $_[0] if $1 =~ $case_re;
      $i = pos($s);
      next;
    }
    $i = pos($s);
    last if $i >= $n;
    my $c = substr($s, $i, 1);

    if ($c eq "\n") {
      if (!@pending) {
        $i++;
        next;
      }
      my $p = $i + 1;
      for my $h (@pending) {
        my $from  = $p;
        my $found = 0;
        while ($p < $n) {
          my $e    = index($s, "\n", $p);
          my $lend = $e < 0 ? $n : $e;
          my $line = substr($s, $p, $lend - $p);
          $line =~ s/^\t+// if $h->{strip};
          my $next = $e < 0 ? $n : $e + 1;
          if ($line eq $h->{delim}) {
            push @cuts, $e < 0 ? [$from - 1, $n] : [$from, $next];
            $p     = $next;
            $found = 1;
            last;
          }
          $p = $next;
        }
        return $_[0] unless $found;
      }
      @pending = ();
      $i       = $p;
    } elsif ($c eq '\\') {
      $i += 2;
    } elsif ($c eq "'") {
      my $j = index($s, "'", $i + 1);
      return $_[0] if $j < 0;
      $i = $j + 1;
    } elsif ($c eq '"') {
      $dq = 1;
      $i++;
    } elsif ($c eq '`') {
      my $j = _skip_backtick($s, $i);
      return $_[0] unless defined $j;
      $i = $j;
    } elsif ($c eq '$') {
      my $next = substr($s, $i + 1, 1);
      if ($next eq '(') {
        my $arith = _char_at($s, $i + 2) eq '(';
        push @stack, { ret => 0, depth => $arith ? 1 : 0, arith => $arith, start => $i + 2 };
        $i += $arith ? 3 : 2;
      } elsif ($next eq "'") {
        my $j = _skip_ansi_quote($s, $i);
        return $_[0] unless defined $j;
        $i = $j;
      } elsif ($next eq '{') {
        my $j = _skip_braces($s, $i);
        return $_[0] unless defined $j;
        $i = $j;
      } else {
        $i++;
      }
    } elsif ($c eq '(') {
      if (substr($s, $i + 1, 1) eq '(') {
        push @stack, { ret => 0, depth => 1, arith => 1, start => $i + 2 };
        $i += 2;
      } else {
        $stack[-1]{depth}++ if @stack;
        $i++;
      }
    } elsif ($c eq ')') {
      if (@stack) {
        if ($stack[-1]{depth} == 0) {
          $dq = (pop @stack)->{ret};
        } else {
          $stack[-1]{depth}--;
        }
      }
      $i++;
    } elsif ($c eq '#') {
      my $prev = $i > 0 ? substr($s, $i - 1, 1) : '';
      if ($prev eq '' || $prev =~ /[\s;&|()<>]/) {
        my $e = index($s, "\n", $i);
        $i = $e < 0 ? $n : $e;
      } else {
        $i++;
      }
    } else {
      my $three = substr($s, $i, 3);
      if ($three eq '<<<' || $three eq '<<=') {
        $i += 3;
        next;
      }
      if (substr($s, $i + 1, 1) ne '<') {
        $i++;
        next;
      }
      my $allowed = !@stack || (!$stack[-1]{arith} && $stack[-1]{depth} == 0);
      my $j = $i + 2;
      my $strip = substr($s, $j, 1) eq '-';
      $j++ if $strip;
      if ($allowed) {
        pos($s) = $j;
        $s =~ /\G[ \t]*/gc;
        my ($delim, $after) = _read_delimiter($s, pos($s));
        if (defined $delim) {
          push @pending, { delim => $delim, strip => $strip };
          $i = $after;
          next;
        }
      }
      $i += 2;
    }
  }

  return $_[0] if @stack || $dq || @pending;

  my $out  = '';
  my $last = 0;
  for my $cut (@cuts) {
    my ($from, $to) = @$cut;
    $from = $last if $from < $last;
    next if $to <= $from;
    $out .= substr($s, $last, $from - $last);
    $last = $to;
  }
  return $out . substr($s, $last);
}

1;
