#!/usr/bin/env perl
# scripts/e2e/auth.pl — orquestra o smoke E2E da borda auth (AUTH-HTTP-E2E-SMOKE).
#
# Sobe MySQL (Docker), provisiona o schema (job migrate), inicia o servidor real (AUTH_DRIVER=mysql)
# e roda o smoke caixa-preta (tests/e2e/auth.e2e.pl) por HTTP. O cleanup (mata o server, derruba
# o compose, restaura os secrets) roda no fim do processo mesmo em falha.
#
# Uso: pnpm run test:e2e:auth   (NÃO faz parte do `pnpm test` — exige Docker).

use strict;
use warnings;
use FindBin ();

# Projeto Docker isolado + backup/restore dos secrets (#517) — sem isto, o teardown apagava o
# banco e os secrets do dev local.
require "$FindBin::Bin/_e2e-env.pl";
require "$FindBin::Bin/server-env.pl";

chdir "$FindBin::Bin/../.." or die "chdir: $!\n";

e2e_install_cleanup();

# Secrets de teste (mesmo padrão de test:integration:auth) — efêmeros; os do dev são restaurados.
e2e_setup();

# MySQL 8.4 via compose na porta de e2e_mysql_port (MYSQL_PORT); --wait bloqueia até o healthcheck.
e2e_mysql_port();
e2e_compose(qw(up -d mysql --wait)) == 0 or exit 1;

my $db = e2e_mysql_url('root');
e2e_migrate($db) == 0 or exit 1;

# Os SETE módulos são declarados pelo helper, e não só o `auth`: sob o ADR-0068 o boot exige a
# configuração de todos, porque o `server.ts` compõe todos. Antes, os seis não citados aqui subiam
# em memória sem aviso — este smoke media um servidor meio configurado e não tinha como saber.
apply_server_env(db => $db);

# Servidor real em background (applyMigrations:false — schema já provisionado acima).
e2e_start_server({ PORT => 3100, LOG_LEVEL => 'warn' });

exit e2e_run_smoke('tests/e2e/auth.e2e.pl');
