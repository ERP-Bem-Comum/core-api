#!/usr/bin/env perl
# Claude Code hook — SessionStart — instala o hook de pre-commit deste clone.
#
# `core.hooksPath` é estado local em `.git/config`, não conteúdo versionado: clone novo não o traz,
# e sem ele NÃO HÁ hook de commit instalado. A política de regressão zero perde o backstop mecânico
# de commit sem que nada acuse — o repositório parece protegido e não está. O CLAUDE.md registrava
# isso como gotcha para o humano executar à mão uma vez por clone; regra cujo cumprimento depende de
# alguém lembrar não é enforcement, é esperança.
#
# Já houve incidente exatamente aqui: `tests/scripts/gate-blocker.test.ts` documenta a medição de
# 2026-07-29, quando `core.hooksPath` apontava para um `.githooks` que não existia na branch.
#
# stdout de um SessionStart vira contexto que o Claude lê (code.claude.com/docs/en/hooks). Por isso
# só escreve quando AGE: sessão em clone já configurado não gasta contexto dizendo "nada a fazer".
#
# Exit code: sempre 0 — este hook conserta ou avisa, nunca impede a sessão de começar.

use strict;
use warnings;
use utf8;
use FindBin ();
require "$FindBin::Bin/lib/hook.pl";

binmode STDOUT, ':encoding(UTF-8)';
binmode STDERR, ':encoding(UTF-8)';

chdir project_dir() or exit 0;

# Fora de repositório git, ou sem o diretório de hooks versionado, não há o que instalar.
exit 0 unless quiet_ok('git', 'rev-parse', '--git-dir');
exit 0 unless -d '.githooks';

(my $atual = capture('git', 'config', 'core.hooksPath')) =~ s/\s+\z//;
exit 0 if $atual eq '.githooks';

my $mostrado = length $atual ? $atual : '<vazio>';
if (system('git', 'config', 'core.hooksPath', '.githooks') == 0) {
  printf "core.hooksPath estava em \"%s\" e foi apontado para .githooks — o hook de pre-commit deste clone passou a existir.\n",
    $mostrado;
}
else {
  printf STDERR "AVISO: core.hooksPath está em \"%s\" e a correção automática falhou. Sem isso não há hook de pre-commit neste clone; rode `git config core.hooksPath .githooks`.\n",
    $mostrado;
}

exit 0;
