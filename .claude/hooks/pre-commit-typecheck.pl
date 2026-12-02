#!/usr/bin/env perl
# Git hook de pre-commit (invocado por .githooks/pre-commit — ver core.hooksPath).
# Roda 4 gates antes do commit: format → typecheck → lint → tests.
# Exit 0 = permite commit. Exit != 0 = bloqueia commit. Escape: git commit --no-verify.
#
# HRN-BLOCKING-GATE: até 2026-07-29 este script era inalcançável — checava um
# subdiretório de pacote que não existe nesta topologia e saía 0 antes de qualquer
# verificação. O core-api é a raiz do repo; não há pacote a atravessar.
#
# Autocontido de propósito (sem `lib/`): `tests/scripts/gate-blocker.test.ts` copia este arquivo
# para um repositório isolado e exercita `git commit` de verdade — um `require` quebraria lá.

use strict;
use warnings;
use utf8;
use POSIX ();

binmode STDERR, ':encoding(UTF-8)';

my $FAILED   = 0;
my $HAVE_PNPM = 0;
my $CORE_API_DIR;

# Roda `pnpm --dir=<projeto> --silent <script>`, indentando a saída no stderr.
#
# Lista de argumentos, sem shell: a versão em bash já tinha caído uma vez num clone com espaço no
# caminho ("Área de trabalho"), quando o `--dir` partia em dois e os quatro gates morriam com
# `ENOENT ... lstat '/home/.../Área'`.
sub run_pnpm_script {
  my ($script, $label) = @_;
  if ($HAVE_PNPM) {
    my $pid = open(my $fh, '-|') // die "fork: $!";
    if ($pid == 0) {
      open STDERR, '>&', \*STDOUT;
      exec { 'pnpm' } 'pnpm', "--dir=${CORE_API_DIR}", '--silent', $script
        or POSIX::_exit(127);
    }
    binmode $fh;
    while (my $line = <$fh>) {
      utf8::decode($line);
      print STDERR "    $line";
    }
    close $fh;
    if ($? != 0) {
      print STDERR "❌ ${label} falhou\n";
      $FAILED = 1;
    }
    else {
      print STDERR "✅ ${label} OK\n";
    }
  } else {
    # Fail-closed: um gate que não conseguiu rodar NÃO é um gate que aprovou.
    # Git hooks rodam em shell não-interativo e não-login, que não carrega os rc
    # onde o fnm injeta o PATH do Node/pnpm — então "pnpm ausente" é cenário real
    # (cliente GUI de git, editor com integração, processo com PATH mínimo), não
    # hipotético. Liberar o commit aqui reproduziria a classe de defeito que este
    # ticket existe para corrigir.
    print STDERR "❌ pnpm não encontrado no PATH — o gate não pôde rodar (${label})\n";
    $FAILED = 1;
  }
}

sub git_out {
  my (@args) = @_;
  my $pid = open(my $fh, '-|') // return '';
  if ($pid == 0) {
    open STDERR, '>', '/dev/null';
    exec { 'git' } 'git', @args or POSIX::_exit(127);
  }
  my $out = do { local $/; <$fh> } // '';
  close $fh;
  return $out;
}

# Skip cedo se não estiver em repo git (smoke test fora de repo, instalação inicial).
(my $REPO_ROOT = git_out('rev-parse', '--show-toplevel')) =~ s/\s+\z//;
exit 0 unless length $REPO_ROOT;

# O core-api É a raiz do repositório — não há subdiretório de pacote a atravessar.
$CORE_API_DIR = $REPO_ROOT;

# Se o toplevel não for um projeto TS (ex: hook copiado para outro repo), passa.
exit 0 unless -f "${REPO_ROOT}/tsconfig.json";

# Só roda se houver mudanças staged em arquivos .ts/.tsx.
# ACMRD e não ACM: apagar (D) ou renomear (R) um .ts que outros importam quebra o
# tsc tanto quanto editá-lo — e seria justamente o commit que o gate não inspecionaria.
my @staged_ts = grep { /\.tsx?$/ }
  split /\n/, git_out('diff', '--cached', '--name-only', '--diff-filter=ACMRD');
exit 0 unless @staged_ts;

print STDERR "\n🧪 Pre-commit checks (core-api) — format → typecheck → lint → tests\n\n";

# Resolver pnpm — sem fallback: ausente, o gate falha fechado (ver o else de run_pnpm_script).
for my $dir (split /:/, ($ENV{PATH} // '')) {
  if (length $dir && -f "$dir/pnpm" && -x _) { $HAVE_PNPM = 1; last }
}

# Check 1 — Format check (Prettier, mais rápido). Dev resolve com `pnpm format`.
print STDERR "▶ [1/4] Format check (prettier --check)...\n";
run_pnpm_script('format:check', 'format');

# Check 2 — Type check (mais rápido a falhar dos type-aware).
print STDERR "\n▶ [2/4] Type check (tsc --noEmit)...\n";
run_pnpm_script('typecheck', 'typecheck');

# Check 3 — Lint (oxlint, type-aware via oxlint-tsgolint).
print STDERR "\n▶ [3/4] Lint (oxlint)...\n";
run_pnpm_script('lint', 'lint');

# Check 4 — Tests (node:test; o stripping de tipos é default no Node 24, sem flag).
my $has_tests = 0;
if (-d "${CORE_API_DIR}/tests") {
  require File::Find;
  eval {
    File::Find::find(sub { if (/\.test\.ts$/ && -f $_) { $has_tests = 1; die "achou\n" } },
      "${CORE_API_DIR}/tests");
  };
}
if ($has_tests) {
  print STDERR "\n▶ [4/4] Test run (node --test)...\n";
  run_pnpm_script('test', 'tests');
}
else {
  print STDERR "\nℹ  [4/4] Nenhum arquivo *.test.ts encontrado em tests/ — pulando\n";
}

# Veredito.
if ($FAILED) {
  print STDERR "\n🚫 BLOCKED: corrija os erros acima antes de commitar.\n";
  print STDERR "   Bypass de emergência (NÃO recomendado): git commit --no-verify\n";
  exit 2;
}

print STDERR "\n🚀 Pre-commit OK — prosseguindo com o commit\n";
exit 0;
