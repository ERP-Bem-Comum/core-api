#!/usr/bin/env perl
# Claude Code hook — diário de bordo da sessão (SessionStart, SessionEnd, PreCompact, PostCompact,
# Stop). Uma linha JSON por evento, para que "a sessão caiu, o que aconteceu?" seja consulta e não
# arqueologia.
#
# ─── Por que existe ──────────────────────────────────────────────────────────────────────────────
#
# Em 18/08/2026 uma sessão morreu com `API Error: 529 Overloaded` no meio de um Edit. Descobrir
# isso custou garimpar um transcript de 5,1 MB em `~/.claude/projects/**.jsonl` — o dado estava
# lá, misturado a todo o conteúdo da conversa. O diário separa o que é OPERAÇÃO da sessão do que é
# CONVERSA: início, fim, compactações, turnos. É pouco byte e responde direto.
#
# ⚠️ O sinal mais importante deste arquivo é uma AUSÊNCIA. Sessão que caiu não emite `SessionEnd` —
# ela simplesmente para. Uma sessão cujo último evento é `session_start` ou `stop`, sem
# `session_end`, morreu; o timestamp do último evento é a hora do óbito, para cruzar com
# status.claude.com ou com o horário de um incidente. Ver `scripts/claude/logbook.ts`.
#
# Não registra conteúdo de prompt nem de ferramenta: diário é sobre a operação da sessão, e log que
# duplica a conversa vira mais um lugar onde dado sensível vaza.
#
# Exit code: sempre 0 — observabilidade nunca bloqueia o trabalho.

use strict;
use warnings;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";

# Drena o stdin ANTES do primeiro `exit` — ver a nota longa em post-compact-rules-reminder.pl:
# sair sem consumir o payload dá EPIPE em quem o escreve, de forma intermitente conforme o
# tamanho couber ou não no buffer do pipe. Aqui o `chdir` é a saída antecipada em questão.
my $payload = read_payload();

chdir project_dir() or exit 0;

# `.log` já é coberto pelo `*.log` do .gitignore — diário é estado local, nunca versionado.
my $logfile = '.claude/.session-logbook.log';
mkdir '.claude';

exit 0 unless length $payload;

my $data    = decode_payload($payload);
my $session = field($data, 'session_id');
exit 0 unless length $session;
my $event = field($data, 'hook_event_name', 'unknown');

my $source = '';
for my $key (qw(source trigger reason)) {
  my $v = field($data, $key, undef);
  if (defined $v) { $source = $v; last }
}

# Contexto de git só no início — é o que situa a sessão ("qual branch eu estava mexendo?"). Repetir
# a cada turno seria custo de processo por evento sem informação nova.
my ($branch, $head) = ('', '');
if ($event eq 'SessionStart') {
  ($branch = capture('git', 'rev-parse', '--abbrev-ref', 'HEAD')) =~ s/\s+\z//;
  ($head   = capture('git', 'rev-parse', '--short',      'HEAD')) =~ s/\s+\z//;
}

my @pairs = (ts => iso_now(), session => $session, event => $event);
push @pairs, source  => $source                     if length $source;
push @pairs, version => $ENV{CLAUDE_CODE_VERSION}   if length($ENV{CLAUDE_CODE_VERSION} // '');
push @pairs, branch  => $branch                     if length $branch;
push @pairs, head    => $head                       if length $head;

if (open my $fh, '>>:raw', $logfile) {
  print {$fh} ordered_json(@pairs), "\n";
  close $fh;
}

# Teto de tamanho: isto é testemunho recente, não arquivo histórico — mesma disciplina do
# `.last-instructions.log`. Sem o corte, o diário cresce sem limite e fica ilegível justamente
# quando alguém precisa dele.
cap_lines($logfile, 2000, 1000);

exit 0;
