#!/usr/bin/env perl
# Claude Code hook — Stop — gate de qualidade bloqueante.
#
# Com a árvore limpa, sai com 0. Com QUALQUER mudança (rastreada ou não, em qualquer diretório),
# roda typecheck, format:check, lint e test, e sai com 2 se algum falhar. Não há lista de
# exceções: a suíte lê o repositório inteiro (rules, CLAUDE.md, compose, hooks), e a lista que
# existia deixou passar código novo. Cobrado por tests/scripts/stop-quality-gate.test.ts.
#
# Exit code:
#   0 → nada a verificar, ou gate verde
#   2 → gate vermelho: bloqueia o Stop e devolve o erro para o Claude corrigir

use strict;
use warnings;
use utf8;
use FindBin ();
use POSIX ();
require "$FindBin::Bin/lib/hook.pl";

binmode STDERR, ':encoding(UTF-8)';

chdir project_dir() or die "chdir: $!\n";

my $logfile = '.claude/.last-quality-gate.log';
mkdir '.claude';

# O log é o único testemunho de que este hook rodou, e é truncado a cada execução
# (senão cresce sem limite). Por isso TODO caminho de saída registra seu veredito —
# inclusive os dois que não rodam gate nenhum. Antes, o truncamento acontecia no topo e
# as saídas antecipadas devolviam exit 0 sem escrever nada: um arquivo de zero byte
# não distinguia "gate passou" de "gate nem rodou", e o mtime recente dizia apenas
# que ALGO aconteceu. Com todo caminho registrado, zero byte passa a significar uma
# única coisa — o hook começou e morreu antes de decidir.
open my $truncate, '>', $logfile or die "$logfile: $!\n";
close $truncate;

sub log_line {
  open my $fh, '>>:encoding(UTF-8)', $logfile or return;
  print {$fh} "$_\n" for @_;
  close $fh;
}
log_line('=== Stop hook — ' . iso_now() . ' ===');

# ── o que mudou desde o último commit (working tree + staged) ────────────────
# O último campo de cada linha do porcelain: em rename (`R  a -> b`) é o destino.
my @changed = map { (split ' ')[-1] } grep { /\S/ } split /\n/,
  capture('git', 'status', '--porcelain', '--untracked-files=all');
unless (@changed) {
  log_line('veredito: NÃO SE APLICA — working tree limpa, nada a verificar.');
  exit 0;
}

log_line('arquivos alterados: ' . scalar @changed);

# ── pré-condição: o gate precisa do pnpm no PATH do HOOK ─────────────────────
# O hook roda em processo não-interativo: um pnpm que só existe no PATH montado por um gerenciador
# de versão (nvm, fnm…) ou por outro init de shell interativo não está aqui. Sem esta checagem, o
# "comando não encontrado" saía como QUATRO vermelhos — o gate classificando falta de ferramenta
# como regressão de código. Continua bloqueando (nada foi verificado), mas diz a causa verdadeira.
# A mensagem manda ESCALAR, não consertar: o PATH é ambiente da máquina do humano, fora do repo, e
# o agente que lê isto não deve sair alterando a home de ninguém. O PATH completo vai só ao log.
unless (which('pnpm')) {
  log_line("veredito: NÃO RODOU — `pnpm` não está no PATH do hook (PATH=" . ($ENV{PATH} // '') . ').');
  print STDERR <<"EOF";
🟠 GATE DE QUALIDADE NÃO RODOU — `pnpm` não encontrado no PATH do hook.

Não é vermelho de código: nada foi verificado. O hook roda em processo não-interativo, que não
carrega o gerenciador de versão do Node (nvm, fnm…). É ambiente da máquina, fora do repo:
ESCALE ao humano (saída 3 da regressão zero) — não altere a home/PATH por conta própria.
Detalhe em ${logfile}.
EOF
  exit 2;
}

# ── gate: os comandos, na ordem mais barata primeiro ─────────────────────────
log_line('veredito: EXECUTANDO — a árvore tem mudança.');

my @failed;
sub run_step {
  my ($name, @cmd) = @_;
  log_line('', "── $name");
  my $pid = fork // die "fork: $!\n";
  if ($pid == 0) {
    open STDOUT, '>>', $logfile or POSIX::_exit(126);
    open STDERR, '>&', \*STDOUT;
    open STDIN, '<', '/dev/null';
    exec { $cmd[0] } @cmd or POSIX::_exit(127);
  }
  waitpid $pid, 0;
  if ($? == 0) {
    log_line('   ✓ verde');
  }
  else {
    log_line('   ✗ VERMELHO');
    push @failed, $name;
  }
}

run_step('typecheck',    'pnpm', 'run', 'typecheck');
run_step('format:check', 'pnpm', 'run', 'format:check');
run_step('lint',         'pnpm', 'run', 'lint');
run_step('test',         'pnpm', 'test');

unless (@failed) {
  log_line('', 'veredito: VERDE — todos os comandos do gate passaram.');
  exit 0;
}

my $failed = join(' ', @failed) . ' ';
log_line('', "veredito: VERMELHO — falharam: ${failed}");

# ── vermelho: bloqueia e entrega o diagnóstico ───────────────────────────────
print STDERR <<"EOF";

🔴 GATE DE QUALIDADE VERMELHO — turno bloqueado.

Falharam: ${failed}

Política de regressão zero: vermelho é regressão a corrigir AGORA, tenha
ou não sido causado por esta mudança. Três saídas aceitáveis:
  1. consertar a causa;
  2. corrigir o gate que classifica errado — e PROVAR o verde no caminho certo;
  3. escalar ao humano com causa-raiz, explicitamente.

Saída completa: ${logfile}
EOF

if (open my $fh, '<:raw', $logfile) {
  my @lines = <$fh>;
  close $fh;
  binmode STDERR, ':raw';
  my $start = @lines > 30 ? @lines - 30 : 0;
  print STDERR @lines[$start .. $#lines];
}

exit 2;
