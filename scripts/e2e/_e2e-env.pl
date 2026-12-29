# scripts/e2e/_e2e-env.pl — ambiente efêmero dos smokes E2E, sem destruir o dev local (#517).
#
# Os quatro scripts de e2e repetiam, cada um por sua conta, o padrão que a #500 já tinha corrigido
# no runner de integração: `docker compose down -v` SEM `-p` (projeto default `core-api-dev` → apaga
# o volume do dev) e `rm -f secrets/mysql_*.txt` SEM backup (apaga os secrets do dev). Rodar
# `pnpm run test:e2e:*` custava o ambiente local de quem rodou.
#
# A lógica vive AQUI, num lugar só, e não copiada em cada smoke — foi a cópia que deixou os quatro
# para trás quando a #500 consertou o runner.
#
# Par de `scripts/ci/compose-project` e `scripts/ci/secrets-vault` do runner de integração. A
# paridade é intencional e está coberta por `tests/scripts/e2e-scripts-non-destructive.test.ts`.
#
# Uso, a partir da raiz do repositório:
#   require "$FindBin::Bin/_e2e-env.pl";
#   e2e_setup();                               # backup dos secrets do dev + escrita dos de teste
#   e2e_compose(qw(up -d mysql --wait));       # sempre no projeto isolado
#   END { e2e_teardown() }                     # derruba o projeto de teste e RESTAURA os secrets

use strict;
use warnings;
use File::Copy ();
use File::Path ();
use File::Temp ();

# Projeto Docker isolado. O mesmo nome que o runner de integração usa (`TEST_COMPOSE_PROJECT` em
# scripts/ci/compose-project): `down -v` aqui remove o volume `core-api-test_*` e nunca o
# `mysql-data` do dev.
our $E2E_COMPOSE_PROJECT = $ENV{E2E_COMPOSE_PROJECT} || 'core-api-test';

# Os três secrets que os smokes sobrescrevem, com o valor efêmero de cada um.
our %E2E_TEST_SECRETS = (
  'mysql_root_password.txt'     => 'rootpw-migration-test-only',
  'mysql_app_password.txt'      => 'apppw-migration-test-only',
  'mysql_readonly_password.txt' => 'ropw-migration-test-only',
);

our $E2E_SECRETS_BACKUP = '';

# `-p <projeto>` vem ANTES do subcomando — depois dele o docker compose o ignora em silêncio, que é
# justamente como o `down -v` acabava no projeto do dev. Devolve o exit code do docker.
sub e2e_compose {
  my (@args) = @_;
  system('docker', 'compose', '-p', $E2E_COMPOSE_PROJECT, @args);
  return $? >> 8;
}

# Copia preservando modo e timestamps (o `cp -p` da versão em shell), para o dev recuperar idêntico.
sub _copy_preserving {
  my ($from, $to) = @_;
  File::Copy::copy($from, $to) or die "copiar $from → $to: $!\n";
  my @st = stat $from;
  chmod $st[2] & 07777, $to;
  utime $st[8], $st[9], $to;
}

sub e2e_setup {
  $E2E_SECRETS_BACKUP = File::Temp::tempdir('e2e-secrets-XXXXXX', TMPDIR => 1);
  File::Path::make_path('secrets');

  # Guarda o que já existia.
  for my $f (sort keys %E2E_TEST_SECRETS) {
    _copy_preserving("secrets/$f", "$E2E_SECRETS_BACKUP/$f") if -f "secrets/$f";
  }

  for my $f (sort keys %E2E_TEST_SECRETS) {
    open my $fh, '>', "secrets/$f" or die "secrets/$f: $!\n";
    print {$fh} $E2E_TEST_SECRETS{$f};
    close $fh;
    # 0644 e não algo mais restrito: o seed do `readonly_bi` roda como uid `mysql` e lê os arquivos
    # via `cat` — modo mais fechado, owned pelo host, faz o seed abortar por Permission denied
    # (mesma invariante registrada em scripts/ci/secrets-vault).
    chmod 0644, "secrets/$f";
  }
}

# Restaura o que existia; REMOVE o que não existia. Quem não tinha secrets continua sem, e quem
# tinha recupera os seus — os dois casos que o `rm -f` cego tratava igual.
sub e2e_restore_secrets {
  return unless length $E2E_SECRETS_BACKUP;
  for my $f (sort keys %E2E_TEST_SECRETS) {
    if (-f "$E2E_SECRETS_BACKUP/$f") {
      _copy_preserving("$E2E_SECRETS_BACKUP/$f", "secrets/$f");
    }
    else {
      unlink "secrets/$f";
    }
  }
  File::Path::remove_tree($E2E_SECRETS_BACKUP);
  $E2E_SECRETS_BACKUP = '';
}

sub e2e_teardown {
  my $pid = fork;
  if (defined $pid && $pid == 0) {
    open STDOUT, '>', '/dev/null';
    open STDERR, '>', '/dev/null';
    exec 'docker', 'compose', '-p', $E2E_COMPOSE_PROJECT, 'down', '-v' or POSIX::_exit(127);
  }
  waitpid $pid, 0 if defined $pid;
  e2e_restore_secrets();
}

# ── Orquestração comum aos smokes ────────────────────────────────────────────────────────────────
#
# Antes da migração para Perl, cada `.sh` repetia o mesmo esqueleto: trap de cleanup, servidor em
# background guardado em `$SRV`, `pkill` de órfão, migrate, smoke cujo exit code vira o do script.
# Aqui o esqueleto vive uma vez; o smoke declara só o que é dele.

use POSIX ();

our $E2E_SERVER_PID;
our $E2E_KILL_ORPHANS = 0;

# Mata qualquer `src/server.ts` órfão de uma run anterior: na PORT 3100, conectado a um MySQL já
# destruído, ele responderia /health mas falharia as queries — fazendo o smoke bater no processo
# errado.
sub e2e_kill_orphan_servers {
  my $pid = fork;
  if (defined $pid && $pid == 0) {
    open STDOUT, '>', '/dev/null';
    open STDERR, '>', '/dev/null';
    exec 'pkill', '-f', 'bun .*src/server.ts' or POSIX::_exit(127);
  }
  waitpid $pid, 0 if defined $pid;
}

sub e2e_cleanup {
  kill 'TERM', $E2E_SERVER_PID if $E2E_SERVER_PID;
  undef $E2E_SERVER_PID;
  # Fallback: kill por PID pode falhar se o processo forkou/escapou.
  e2e_kill_orphan_servers() if $E2E_KILL_ORPHANS;
  e2e_teardown();
}

# Instala o cleanup no fim do processo — inclusive em Ctrl-C/TERM, que viram `exit` e passam pelo
# END. O exit code de quem chamou é preservado.
sub e2e_install_cleanup {
  my (%opt) = @_;
  $E2E_KILL_ORPHANS = $opt{kill_orphans} ? 1 : 0;
  $SIG{INT} = $SIG{TERM} = sub { exit 130 };
}

END {
  if (length $E2E_SECRETS_BACKUP || $E2E_SERVER_PID) {
    local $?;
    e2e_cleanup();
  }
}

# Porta do MySQL de teste no host, a MESMA para o compose e para toda URL de conexão.
#
# O compose publica `${MYSQL_PORT:-3306}`. Antes, só o smoke de collaborators lia a variável; os
# outros cravavam 3306 na URL. Numa máquina com MySQL/MariaDB local na 3306, o compose recebia
# outra porta e o migrate do teste apontava para o banco DE OUTRA PESSOA — só não estragava nada
# porque a senha de teste não batia. Uma função só, usada por todos, fecha a divergência.
sub e2e_mysql_port {
  $ENV{MYSQL_PORT} = $ENV{MYSQL_PORT} || '3306';
  return $ENV{MYSQL_PORT};
}

# Connection string do MySQL de teste para um usuário dos secrets efêmeros.
sub e2e_mysql_url {
  my ($user) = @_;
  my %password = (root => 'rootpw-migration-test-only', readonly_bi => 'ropw-migration-test-only');
  die "e2e_mysql_url: usuário sem senha de teste: $user\n" unless exists $password{$user};
  return sprintf 'mysql://%s:%s@127.0.0.1:%s/core', $user, $password{$user}, e2e_mysql_port();
}

# Roda um comando com env extra, sem shell; devolve o exit code.
sub e2e_run {
  my ($env, @cmd) = @_;
  local %ENV = (%ENV, %$env);
  system { $cmd[0] } @cmd;
  return $? == -1 ? 127 : ($? & 127 ? 128 + ($? & 127) : $? >> 8);
}

# Provisiona o schema (CORE-MIGRATE-BOOT-INVERT: o servidor NÃO migra mais no boot).
sub e2e_migrate {
  my ($url) = @_;
  return e2e_run({ MIGRATE_DATABASE_URL => $url }, 'bun', 'src/jobs/migrate/run.ts');
}

# Sobe o servidor real em background, com o env corrente mais o extra.
sub e2e_start_server {
  my ($env) = @_;
  my $pid = fork // die "fork: $!\n";
  if ($pid == 0) {
    $SIG{INT} = $SIG{TERM} = 'DEFAULT';
    %ENV = (%ENV, %$env);
    exec 'bun', 'src/server.ts' or POSIX::_exit(127);
  }
  $E2E_SERVER_PID = $pid;
  return $pid;
}

# Roda o smoke contra o servidor — ele espera o /health antes de começar; o exit code dele vira o
# do script. O runner sai da extensão: `.pl` é Perl caixa-preta (TAP via Test::More), `.ts` é
# node:test. `E2E_SMOKE` sobrescreve o arquivo — é como o harness de qualidade compara duas
# implementações do mesmo smoke contra o mesmo catálogo de defeitos.
sub e2e_run_smoke {
  my ($test_file) = @_;
  $test_file = $ENV{E2E_SMOKE} if length($ENV{E2E_SMOKE} // '');
  my @runner = $test_file =~ /\.pl$/ ? ('perl') : ('bun', 'test', '--timeout=60000');
  $test_file = "./$test_file" if $runner[0] eq 'bun' && $test_file !~ m{^\.{0,2}/};
  return e2e_run({ E2E_BASE_URL => 'http://127.0.0.1:3100' }, @runner, $test_file);
}

1;
