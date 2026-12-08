#!/usr/bin/env perl
# Modelo do vão: confere as fórmulas fechadas por Monte Carlo e contra o E4 do laboratório.
#
# Hipótese única: os N ids existentes e os k ids novos são i.i.d. de uma distribuição contínua
# (UUID v4). Então a ordem relativa dos N+k pontos é uma permutação uniforme.
use strict;
use warnings;
use utf8;
binmode STDOUT, ':encoding(UTF-8)';

srand(40);

# P(todos os k novos em vãos distintos) = C(N+1,k)/C(N+k,k) = prod_{j=0}^{k-1} (N+1-j)/(N+k-j)
sub p_deadlock {
    my ($n, $k) = @_;
    my $distinct = 1;
    for my $j (0 .. $k - 1) {
        my $num = $n + 1 - $j;
        return 1 if $num <= 0;
        $distinct *= $num / ($n + $k - $j);
    }
    return 1 - $distinct;
}

# E[vítimas] = k - E[vãos ocupados] = k(k-1)/(N+k)
sub e_victims { my ($n, $k) = @_; return $k * ($k - 1) / ($n + $k) }

sub simulate_round {
    my ($n, $k) = @_;
    my @pts = sort { $a->[0] <=> $b->[0] }
      ((map { [rand(), 0] } 1 .. $n), (map { [rand(), 1] } 1 .. $k));
    my ($victims, $run) = (0, 0);
    for my $p (@pts) {
        if ($p->[1]) { $run++ }
        else { $victims += $run - 1 if $run > 1; $run = 0 }
    }
    $victims += $run - 1 if $run > 1;
    return $victims;
}

print "== 1. Uma rodada de k criações simultâneas numa tabela de N linhas ==\n";
printf "%6s %2s | %12s %8s | %12s %8s\n", 'N', 'k', 'P(deadlock)', 'MC', 'E[vítimas]', 'MC';
for my $n (0, 1, 10, 100, 1000, 10000) {
    for my $k (2, 6, 8) {
        my $trials = $n <= 100 ? 20000 : $n <= 1000 ? 5000 : 800;
        my ($hit, $sum) = (0, 0);
        for (1 .. $trials) {
            my $v = simulate_round($n, $k);
            $sum += $v;
            $hit++ if $v > 0;
        }
        printf "%6d %2d | %12.4f %8.4f | %12.4f %8.4f\n", $n, $k, p_deadlock($n, $k),
          $hit / $trials, e_victims($n, $k), $sum / $trials;
    }
}

print "\n== 2. Previsão contra o E4 medido (k=8, 15 rodadas por N) ==\n";
my %measured = (10 => [15, 47], 100 => [6, 6], 1000 => [0, 0], 10000 => [0, 0]);
printf "%6s | %-28s | %-22s | %s\n", 'N', 'rodadas c/ deadlock prev/med',
  'vítimas prev/med', 'P(0 rodadas em 15)';
for my $n (sort { $a <=> $b } keys %measured) {
    my $p = p_deadlock($n, 8);
    printf "%6d | %14.2f / %-11d | %10.2f / %-9d | %.3f\n", $n, 15 * $p, $measured{$n}[0],
      15 * e_victims($n, 8), $measured{$n}[1], (1 - $p)**15;
}

print "\n== 3. Retry sincronizado, tabela vazia ==\n";
print "Cada rodada grava UMA transação por vão ocupado, e a linha gravada divide o vão.\n";
print "A transação grava na rodada igual à sua profundidade numa árvore binária de busca aleatória.\n";

sub depths {
    my ($k) = @_;
    my @out;
    my @stack = ([$k, 1]);
    while (my $item = pop @stack) {
        my ($m, $d) = @$item;
        next if $m == 0;
        push @out, $d;
        my $left = int(rand($m));
        push @stack, [$left, $d + 1], [$m - 1 - $left, $d + 1];
    }
    return @out;
}

my $T = 200000;
printf "%2s | %-24s %-14s | %-22s %-22s | %s\n", 'k', 'P(alguém esgota 3 tent.)', 'E[esgotadas]',
  'E[rodadas até todas]', 'rodadas p/ 99% dos casos', 'pior caso';
for my $k (2, 3, 4, 5, 6, 7, 8, 16) {
    my ($fail, $exhausted, $sumh) = (0, 0, 0);
    my @heights;
    for (1 .. $T) {
        my @d    = depths($k);
        my $h    = 0;
        my $over = 0;
        for my $x (@d) { $h = $x if $x > $h; $over++ if $x > 3 }
        push @heights, $h;
        $sumh      += $h;
        $exhausted += $over;
        $fail++ if $over;
    }
    @heights = sort { $a <=> $b } @heights;
    printf "%2d | %24.4f %14.3f | %22.2f %24d | %9d\n", $k, $fail / $T, $exhausted / $T,
      $sumh / $T, $heights[int(0.99 * $T)], $k;
}
