#!/usr/bin/env perl
# scripts/quality/fault-inject.pl — mede a taxa de detecção de falha (TDF) de uma suíte.
#
# Para cada defeito do catálogo: aplica a edição no código, roda o comando do smoke, restaura o
# arquivo e registra se a suíte FALHOU (defeito pego) ou PASSOU (defeito sobreviveu). Antes de
# tudo roda a suíte sem defeito: se ela já falha limpa, nenhum número que viria depois significa
# algo, e o harness para.
#
# Uso (a partir da raiz do repositório):
#   perl scripts/quality/fault-inject.pl --catalog tests/quality/faults-e2e.pl \
#        --smoke auth --run 'perl scripts/e2e/auth.pl' [--only A2,A3] [--label ts]
#
# Saída: tabela no terminal e um JSON por execução em .tmp/quality/ (gitignored), para comparar
# placares ao longo do tempo.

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
die "uso: --catalog <arquivo> --smoke <nome> --run '<comando>'\n" unless $catalog && $smoke && $run;

my $faults = do "./$catalog";
die "catálogo $catalog: " . ($@ || $! || 'não devolveu lista') . "\n" unless ref $faults eq 'ARRAY';
my %wanted = map { $_ => 1 } grep { length } split /,/, $only;
my @faults = grep { $_->{smoke} eq $smoke && (!%wanted || $wanted{ $_->{id} }) } @$faults;
die "nenhum defeito do catálogo para o smoke '$smoke'\n" unless @faults;

make_path('.tmp/quality');
my $stamp   = strftime('%Y%m%dT%H%M%S', localtime);
my $logdir  = ".tmp/quality/$stamp-$smoke-$label";
make_path($logdir);

sub slurp { my ($f) = @_; open my $fh, '<:raw', $f or die "$f: $!\n"; local $/; my $s = <$fh>; close $fh; return $s }
sub spew  { my ($f, $s) = @_; open my $fh, '>:raw', $f or die "$f: $!\n"; print {$fh} $s; close $fh }

# Roda o comando do smoke com stdout+stderr num log; devolve [exit, segundos].
sub run_suite {
  my ($log) = @_;
  my $t0 = time;
  system("$run > \Q$log\E 2>&1");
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

printf "▶ linha de base (%s, sem defeito)…\n", $label;
my $base = run_suite("$logdir/baseline.log");
if ($base->[0] != 0) {
  print "✖ a suíte falha SEM defeito (exit $base->[0]) — placar inválido. Log: $logdir/baseline.log\n";
  my @bf = failures_in("$logdir/baseline.log"); print "  $_\n" for grep { defined } @bf[0 .. 9];
  exit 2;
}
printf "✔ linha de base verde em %.0fs\n\n", $base->[1];

my @results;
for my $f (@faults) {
  # Defeito que nenhum teste PODE pegar no estado atual do código (ex.: remover um `authorize` que já
  # é no-op porque o RBAC está fixado em bypass). Contá-lo derrubaria o placar sem dizer nada sobre a
  # suíte; omiti-lo esconderia a lacuna. Fica fora da conta, mas listado, com o motivo.
  if ($f->{blocked}) {
    printf "%-4s BLOQUEADO  %s — %s\n", $f->{id}, $f->{what}, $f->{blocked};
    push @results, { id => $f->{id}, what => $f->{what}, status => 'blocked', reason => $f->{blocked} };
    next;
  }
  if ($f->{equivalent}) {
    printf "%-4s EQUIVALENTE %s — %s\n", $f->{id}, $f->{what}, $f->{equivalent};
    push @results, { id => $f->{id}, what => $f->{what}, status => 'equivalent', reason => $f->{equivalent} };
    next;
  }
  my $src   = slurp($f->{file});
  my $count = () = $src =~ /\Q$f->{find}\E/g;
  if ($count != 1) {
    printf "%-4s INVÁLIDO  o trecho casa %d vez(es) em %s — revise o catálogo\n", $f->{id}, $count, $f->{file};
    push @results, { %$f, status => 'invalid', matches => $count };
    next;
  }
  $original{ $f->{file} } = $src;
  (my $mutated = $src) =~ s/\Q$f->{find}\E/$f->{replace}/;
  spew($f->{file}, $mutated);

  my $log = "$logdir/$f->{id}.log";
  my $r   = run_suite($log);
  restore_all();

  my $killed = $r->[0] != 0;
  my @why    = failures_in($log);
  printf "%-4s %-10s %4.0fs  %s%s\n", $f->{id}, ($killed ? 'PEGOU' : 'ESCAPOU'), $r->[1], $f->{what},
    ($killed && @why ? "\n               ↳ $why[0]" : '');
  push @results, {
    id => $f->{id}, what => $f->{what}, file => $f->{file},
    status => ($killed ? 'killed' : 'survived'), exit => $r->[0], seconds => sprintf('%.1f', $r->[1]),
    evidence => [@why[0 .. ($#why < 2 ? $#why : 2)]],
  };
}

my @valid  = grep { $_->{status} eq 'killed' || $_->{status} eq 'survived' } @results;
my $killed = grep { $_->{status} eq 'killed' } @valid;
my $tdf    = @valid ? 100 * $killed / @valid : 0;
printf "\nTDF %s/%s: %d de %d defeitos pegos = %.0f%%\n", $smoke, $label, $killed, scalar @valid, $tdf;

my $json = JSON::PP->new->utf8->canonical->pretty;
spew("$logdir/result.json", $json->encode({
  smoke => $smoke, label => $label, at => $stamp, run => $run,
  baseline_seconds => sprintf('%.1f', $base->[1]),
  detected => $killed, total => scalar @valid, tdf => sprintf('%.1f', $tdf),
  faults => \@results,
}));
print "Resultado: $logdir/result.json\n";
