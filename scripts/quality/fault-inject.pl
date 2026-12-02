#!/usr/bin/env perl
# scripts/quality/fault-inject.pl — mede o quanto uma suíte realmente protege.
#
# Duas réguas, a partir do mesmo catálogo de edições no código:
#
#   SENSIBILIDADE (o padrão)  a edição introduz um DEFEITO; a suíte tem que FALHAR. Falhou = PEGOU.
#                             Passou = ESCAPOU. Placar: taxa de detecção de falha (TDF).
#   FRAGILIDADE (`expect => 'pass'`)  a edição é uma reescrita que NÃO muda o comportamento; a suíte
#                             tem que PASSAR. Passou = TOLEROU. Falhou = ALARME FALSO — o teste
#                             trava refatoração legítima e ensina o time a ignorá-lo.
#
# Antes de tudo roda a suíte sem edição: se ela já falha limpa, nenhum número depois significa algo,
# e aquela suíte é marcada inválida.
#
# Uso (a partir da raiz do repositório):
#   perl scripts/quality/fault-inject.pl --catalog tests/quality/faults-e2e.pl \
#        --smoke auth --run 'perl scripts/e2e/auth.pl' [--only A2,A3] [--label ts]
#
#   # todas as suítes do catálogo, comando montado pelo nome ({smoke} é substituído):
#   perl scripts/quality/fault-inject.pl --catalog tests/quality/faults-gates.pl \
#        --run 'node --test tests/cleanup/{smoke}.test.ts'
#
# Saída: tabela no terminal e um JSON por suíte em .tmp/quality/ (gitignored), para comparar placares
# ao longo do tempo.

use strict;
use warnings;
use utf8;
use Getopt::Long qw(GetOptions);
use JSON::PP ();
use POSIX qw(strftime);
use File::Path qw(make_path);
use Time::HiRes qw(time);

binmode STDOUT, ':encoding(UTF-8)';
binmode STDERR, ':encoding(UTF-8)';

my ($catalog, $smoke, $run, $only, $label) = ('', '', '', '', 'suite');
GetOptions(
  'catalog=s' => \$catalog,
  'smoke=s'   => \$smoke,
  'run=s'     => \$run,
  'only=s'    => \$only,
  'label=s'   => \$label,
) or die "opções inválidas\n";
die "uso: --catalog <arquivo> --run '<comando com {smoke} opcional>' [--smoke <nome>]\n"
  unless $catalog && $run;

my $faults = do($catalog =~ m{^/} ? $catalog : "./$catalog");
die "catálogo $catalog: " . ($@ || $! || 'não devolveu lista') . "\n" unless ref $faults eq 'ARRAY';
my %wanted = map { $_ => 1 } grep { length } split /,/, $only;
my @selected = grep { (!length $smoke || $_->{smoke} eq $smoke) && (!%wanted || $wanted{ $_->{id} }) } @$faults;
die "nenhuma entrada do catálogo para o filtro dado\n" unless @selected;

my (@smokes, %seen);
push @smokes, grep { !$seen{$_}++ } map { $_->{smoke} } @selected;

my $stamp = strftime('%Y%m%dT%H%M%S', localtime);

sub slurp { my ($f) = @_; open my $fh, '<:raw', $f or die "$f: $!\n"; local $/; my $s = <$fh>; close $fh; return $s }
sub spew  { my ($f, $s) = @_; open my $fh, '>:raw', $f or die "$f: $!\n"; print {$fh} $s; close $fh }

# Roda o comando da suíte com stdout+stderr num log; devolve [exit, segundos].
sub run_suite {
  my ($cmd, $log) = @_;
  my $t0 = time;
  system("$cmd > \Q$log\E 2>&1");
  my $code = $? == -1 ? 127 : $? >> 8;
  return [$code, time - $t0];
}

# Linhas de falha do runner (node:test em TAP ou spec; prove/TAP do Perl).
sub failures_in {
  my ($log) = @_;
  my $s = eval { slurp($log) } // '';
  utf8::decode($s);
  # `# TODO` é falha CONHECIDA (não derruba a suíte) — não serve de evidência de que o defeito foi pego.
  my @l = grep { (/^\s*not ok\b/ && !/#\s*TODO\b/) || /^\s*✖ (?!failing tests)/ } split /\n/, $s;
  s/^\s+// for @l;
  return @l;
}

# Restaura todo arquivo tocado, mesmo em Ctrl-C ou die.
my %original;
sub restore_all { spew($_, $original{$_}) for keys %original; %original = () }
$SIG{INT} = $SIG{TERM} = sub { restore_all(); exit 130 };
END { restore_all() if %original }

my $json = JSON::PP->new->utf8->canonical->pretty;
my %total = (killed => 0, sens => 0, alarms => 0, frag => 0);

for my $suite (@smokes) {
  (my $cmd = $run) =~ s/\{smoke\}/$suite/g;
  my @faults = grep { $_->{smoke} eq $suite } @selected;
  my $logdir = ".tmp/quality/$stamp-$suite-$label";
  make_path($logdir);

  printf "━━ %s  (%s)\n", $suite, $cmd;
  my $base = run_suite($cmd, "$logdir/baseline.log");
  if ($base->[0] != 0) {
    print "✖ falha SEM edição (exit $base->[0]) — placar inválido. Log: $logdir/baseline.log\n";
    my @bf = failures_in("$logdir/baseline.log");
    print "  $_\n" for grep { defined } @bf[0 .. 4];
    spew("$logdir/result.json", $json->encode({ smoke => $suite, label => $label, at => $stamp, invalid => JSON::PP::true }));
    print "\n";
    next;
  }
  printf "✔ linha de base verde em %.1fs\n", $base->[1];

  my @results;
  for my $f (@faults) {
    my $fragility = ($f->{expect} // 'fail') eq 'pass';
    # Edição que nenhum teste PODE pegar no estado atual do código (ex.: remover um `authorize` que
    # já é no-op porque o RBAC está fixado em bypass). Contá-la derrubaria o placar sem dizer nada
    # sobre a suíte; omiti-la esconderia a lacuna. Fica fora da conta, mas listada, com o motivo.
    if ($f->{blocked} || $f->{equivalent}) {
      my $kind = $f->{blocked} ? 'BLOQUEADO' : 'EQUIVALENTE';
      printf "%-6s %-12s %s — %s\n", $f->{id}, $kind, $f->{what}, $f->{blocked} // $f->{equivalent};
      push @results, { id => $f->{id}, what => $f->{what}, status => lc $kind, reason => $f->{blocked} // $f->{equivalent} };
      next;
    }
    # O catálogo é UTF-8 (`use utf8`): o casamento é feito sobre o TEXTO decodificado, senão todo
    # trecho com acento (rules em PT-BR, descrições de schema) nunca casaria contra os bytes crus.
    my $src  = slurp($f->{file});
    my $text = $src;
    utf8::decode($text);
    my $count = () = $text =~ /\Q$f->{find}\E/g;
    if ($count != 1) {
      printf "%-6s %-12s o trecho casa %d vez(es) em %s — revise o catálogo\n", $f->{id}, 'INVÁLIDO', $count, $f->{file};
      push @results, { id => $f->{id}, what => $f->{what}, status => 'invalid', matches => $count };
      next;
    }
    $original{ $f->{file} } = $src;
    (my $mutated = $text) =~ s/\Q$f->{find}\E/$f->{replace}/;
    utf8::encode($mutated);
    spew($f->{file}, $mutated);

    my $log = "$logdir/$f->{id}.log";
    my $r   = run_suite($cmd, $log);
    restore_all();

    my $failed = $r->[0] != 0;
    my @why    = failures_in($log);
    my ($status, $word) =
        $fragility ? ($failed ? ('false_alarm', 'ALARME FALSO') : ('tolerated', 'TOLEROU'))
      :              ($failed ? ('killed',      'PEGOU')        : ('survived',  'ESCAPOU'));
    printf "%-6s %-12s %5.1fs  %s%s\n", $f->{id}, $word, $r->[1], $f->{what},
      ($failed && @why ? "\n                      ↳ $why[0]" : '');
    push @results, {
      id => $f->{id}, what => $f->{what}, file => $f->{file}, kind => ($fragility ? 'fragility' : 'sensitivity'),
      status => $status, exit => $r->[0], seconds => sprintf('%.1f', $r->[1]),
      evidence => [@why[0 .. ($#why < 2 ? $#why : 2)]],
    };
  }

  my $sens   = grep { $_->{status} eq 'killed' || $_->{status} eq 'survived' } @results;
  my $killed = grep { $_->{status} eq 'killed' } @results;
  my $frag   = grep { $_->{status} eq 'tolerated' || $_->{status} eq 'false_alarm' } @results;
  my $alarms = grep { $_->{status} eq 'false_alarm' } @results;
  $total{killed} += $killed; $total{sens} += $sens; $total{alarms} += $alarms; $total{frag} += $frag;
  printf "  sensibilidade %d/%d · alarmes falsos %d/%d\n\n", $killed, $sens, $alarms, $frag;

  spew("$logdir/result.json", $json->encode({
    smoke => $suite, label => $label, at => $stamp, run => $cmd,
    baseline_seconds => sprintf('%.1f', $base->[1]),
    sensitivity => { detected => $killed, total => $sens },
    fragility   => { false_alarms => $alarms, total => $frag },
    faults => \@results,
  }));
}

printf "TOTAL  sensibilidade %d/%d (%.0f%%) · alarmes falsos %d/%d\n",
  $total{killed}, $total{sens}, ($total{sens} ? 100 * $total{killed} / $total{sens} : 0),
  $total{alarms}, $total{frag};
print "Resultados: .tmp/quality/$stamp-*-$label/result.json\n";
