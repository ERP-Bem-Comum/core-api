#!/usr/bin/env perl
# Regenera os derivados de `handbook/inquiries/` depois de escrever uma inquiry.
#
# O INDEX.md é derivado do disco: este hook o regenera, e o gate em tests/cleanup/inquiry-hygiene
# acusa quando ele diverge.
#
# Falha ABERTA de propósito: aqui não há decisão de segurança em jogo.
# Se o gerador quebrar, o gate de teste acusa no fim do turno; travar a edição de um .md porque um
# script auxiliar falhou custaria mais do que protege.
#
# Não regenera quando o arquivo tocado É um derivado — senão o próprio `docs:index` reentra em loop
# através do PostToolUse do Write que ele mesmo faz.

use strict;
use warnings;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";

my $file = field(decode_payload(read_payload()), 'tool_input.file_path');
exit 0 unless length $file;

exit 0 if $file =~ m{/handbook/inquiries/(?:INDEX|PERGUNTAS-EM-ABERTO)\.md$};
exit 0 unless $file =~ m{/handbook/inquiries/[0-9]{4}-[^/]*\.md$};

chdir($ENV{CLAUDE_PROJECT_DIR} || '.') or exit 0;
quiet_ok('node', 'scripts/handbook/inquiry-index.ts');

exit 0;
