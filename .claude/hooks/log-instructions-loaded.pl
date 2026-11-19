#!/usr/bin/env perl
# Claude Code hook — InstructionsLoaded — testemunho de quais instruções entraram em contexto.
#
# As rules de `.claude/rules/` carregam por path-matching (`paths:`), e isso é invisível de
# dentro da sessão: ninguém consegue afirmar, olhando para trás, se a rule de `domain/` chegou a
# valer quando o arquivo foi editado. A dúvida é concreta — a auditoria de 2026-08-17 gastou meia
# investigação para decidir se aquelas rules eram carregadas por alguma coisa ou eram letra morta.
#
# Com este log, "essa regra estava carregada?" deixa de ser suposição e vira consulta.
#
# Grava o JSON do stdin sem interpretá-lo: a doc oficial fixa os valores de matcher do evento
# (session_start, nested_traversal, path_glob_match, include, compact) mas ainda não fixa o schema
# do payload. Inventar campos aqui seria criar mais um artefato afirmando o que não conferiu.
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

my $logfile = '.claude/.last-instructions.log';
mkdir '.claude';

exit 0 unless length $payload;

if (open my $fh, '>>:raw', $logfile) {
  print {$fh} iso_now(), "\t", $payload, "\n";
  close $fh;
}

# Teto de tamanho: isto é testemunho recente, não arquivo histórico. Sem o corte, um log de evento
# assíncrono cresce sem limite e cala justamente quando alguém precisa dele.
cap_lines($logfile, 500, 200);

exit 0;
