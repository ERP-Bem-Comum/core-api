#!/usr/bin/env perl
# Statusline do ERP-CONTRACTS — duas linhas com:
#   L1: [Modelo] 📁 dir | 🌿 branch | 📛 sessão | 🔀 PR#N (status)
#   L2: barra-contexto-colorida | cache-hit-% | cost | rate-limits-5h/7d
#
# Doc: handbook/reference/claude-code/statusline.md
# Performance: cacheia o git status por 5s usando session_id.

use strict;
use warnings;
use utf8;
use JSON::PP ();

binmode STDOUT, ':encoding(UTF-8)';

my $raw   = do { local $/; <STDIN> } // '';
my $input = eval { JSON::PP->new->utf8->decode($raw) };
$input = {} unless ref $input eq 'HASH';

# --- helpers ---
# Caminho com a semântica do `// empty` do jq: ausente, null ou false → ''.
sub get {
  my ($path) = @_;
  my $node = $input;
  for my $key (split /\./, $path) {
    return '' unless ref $node eq 'HASH' && exists $node->{$key};
    $node = $node->{$key};
  }
  return '' if !defined $node || (JSON::PP::is_bool($node) && !$node);
  return "$node";
}
sub getf { my $v = get($_[0]); return length $v ? $v + 0 : 0 }
sub geti { return int getf($_[0]) }

# --- campos básicos ---
my $model        = get('model.display_name');
my $dir          = get('workspace.current_dir');
my $session_id   = get('session_id');
my $session_name = get('session_name');

# --- git (cacheado 5s por session) ---
# Formato do cache: uma linha `CHAVE=valor` por campo (BRANCH, STAGED, MODIFIED).
my $cache_file    = '/tmp/erp-statusline-' . (length $session_id ? $session_id : 'unknown');
my $cache_max_age = 5;

sub git_count {
  my (@args) = @_;
  open(my $fh, '-|', 'git', '-C', $dir, @args) or return 0;
  my @lines = <$fh>;
  close $fh;
  return scalar @lines;
}

my %git = (BRANCH => '', STAGED => 0, MODIFIED => 0);
my $mtime = (stat $cache_file)[9];
if (!defined $mtime || time - $mtime > $cache_max_age) {
  if (length $dir && system("git -C \Q$dir\E rev-parse --git-dir >/dev/null 2>&1") == 0) {
    my $branch = `git -C \Q$dir\E branch --show-current 2>/dev/null` // '';
    chomp $branch;
    %git = (
      BRANCH   => $branch,
      STAGED   => git_count('diff', '--cached', '--numstat'),
      MODIFIED => git_count('diff', '--numstat'),
    );
  }
  if (open my $out, '>:encoding(UTF-8)', $cache_file) {
    print {$out} "$_=$git{$_}\n" for qw(BRANCH STAGED MODIFIED);
    close $out;
  }
}
elsif (open my $in, '<:encoding(UTF-8)', $cache_file) {
  while (my $line = <$in>) {
    chomp $line;
    $git{$1} = $2 if $line =~ /^(BRANCH|STAGED|MODIFIED)=(.*)$/;
  }
  close $in;
}
my ($branch, $staged, $modified) = ($git{BRANCH}, $git{STAGED} || 0, $git{MODIFIED} || 0);

# --- contexto ---
my $pct         = geti('context_window.used_percentage');
my $cache_read  = getf('context_window.current_usage.cache_read_input_tokens');
my $cache_write = getf('context_window.current_usage.cache_creation_input_tokens');
my $fresh_input = getf('context_window.current_usage.input_tokens');

# Cache hit ratio: cache_read / (cache_read + cache_write + fresh_input)
my $total_input = $cache_read + $cache_write + $fresh_input;
my $hit_pct     = $total_input > 0 ? sprintf('%.0f', $cache_read / $total_input * 100) : '--';

# --- custo + tempo ---
my $cost    = getf('cost.total_cost_usd');
my $dur_ms  = geti('cost.total_duration_ms');
my $dur_min = int($dur_ms / 60000);
my $dur_sec = int(($dur_ms % 60000) / 1000);

# --- rate limits (só Pro/Max) ---
my $rl5h = get('rate_limits.five_hour.used_percentage');
my $rl7d = get('rate_limits.seven_day.used_percentage');

# --- PR ---
my $pr_num   = get('pr.number');
my $pr_state = get('pr.review_state');

# --- effort ---
my $effort = get('effort.level');

# --- cores ANSI ---
my $RESET   = "\e[0m";
my $DIM     = "\e[2m";
my $BOLD    = "\e[1m";
my $CYAN    = "\e[36m";
my $GREEN   = "\e[32m";
my $YELLOW  = "\e[33m";
my $RED     = "\e[31m";
my $BLUE    = "\e[34m";

# Cor da barra de contexto: verde < 70%, amarelo 70-89%, vermelho >= 90%
my $bar_color = $pct >= 90 ? $RED : $pct >= 70 ? $YELLOW : $GREEN;

# Barra de 10 chars
my $filled = int($pct / 10);
my $empty  = 10 - $filled;
my $bar    = ($filled > 0 ? '█' x $filled : '') . ($empty > 0 ? '░' x $empty : '');

# Cor do PR
my %pr_colors = (approved => $GREEN, pending => $YELLOW, changes_requested => $RED, draft => $DIM);
my $pr_color  = $pr_colors{$pr_state} // $DIM;
my $pr_icon   = '●';

# Parte inteira de um percentual, como o `${X%.*}` do shell.
sub int_part { my ($v) = @_; $v =~ s/\..*$//; return $v }

# --- Montagem L1 ---
(my $dir_name = $dir) =~ s{.*/}{};
my $l1 = "${CYAN}${BOLD}[$model]${RESET}";
$l1 .= " ${DIM}(effort:$effort)${RESET}" if length $effort;
$l1 .= " ${DIM}📁${RESET} $dir_name";
if (length $branch) {
  my $git_bit = "${GREEN}🌿 $branch${RESET}";
  $git_bit .= " ${GREEN}+${staged}${RESET}"    if $staged > 0;
  $git_bit .= " ${YELLOW}~${modified}${RESET}" if $modified > 0;
  $l1 .= " │ $git_bit";
}
$l1 .= " │ ${BLUE}📛 $session_name${RESET}"              if length $session_name;
$l1 .= " │ ${pr_color}🔀 PR#${pr_num} ${pr_icon}${RESET}" if length $pr_num;

# --- Montagem L2 ---
my $l2 = "${bar_color}${bar}${RESET} ${pct}%";
$l2 .= " │ ${DIM}cache${RESET} ${hit_pct}%";
$l2 .= sprintf(' │ %s$%.3f%s', $YELLOW, $cost, $RESET);
$l2 .= " │ ${DIM}⏱${RESET} ${dur_min}m${dur_sec}s";
if (length $rl5h || length $rl7d) {
  my @rl;
  push @rl, '5h:' . int_part($rl5h) . '%' if length $rl5h;
  push @rl, '7d:' . int_part($rl7d) . '%' if length $rl7d;
  $l2 .= " │ ${DIM}quota${RESET} " . join(' ', @rl);
}

print "$l1\n$l2\n";
