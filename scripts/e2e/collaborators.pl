#!/usr/bin/env perl
# scripts/e2e/collaborators.pl — orquestra o smoke E2E da borda /api/v1/collaborators (P4-SMOKE).
#
# [ATENÇÃO — 2026-10-06] Um aviso antigo dizia que a cobertura havia migrado para a coleção Bruno
# em api-collections/ e mandava usar um npm-script de Bruno. Nada disso existe mais: a pasta e o
# @usebruno/cli foram removidos (ADR-0074) e aquele script nunca voltou. A coleção equivalente agora
# é `api-collections-hurl/casos/partners/collaborators.hurl` — que NÃO é gate (fora do git, e exige
# o seed E2E). Enquanto isso, ESTE script é a única cobertura executável de /api/v1/collaborators:
# não removê-lo sem substituto medido.
#
# Sobe MySQL (Docker), inicia o servidor real com partners em MySQL (RW split: writer=root,
# reader=readonly_bi) e roda o smoke caixa-preta (tests/e2e/collaborators.e2e.pl) por HTTP. O
# operador com collaborator:read+write vem do seed RBAC via env (CORE_API_E2E + AUTH_SEED_JSON). O
# cleanup (server, compose, secrets) roda no fim do processo mesmo em falha.
#
# Uso: pnpm run test:e2e:collaborators   (NÃO faz parte do `pnpm test` — exige Docker).

use strict;
use warnings;
use FindBin ();

# Projeto Docker isolado + backup/restore dos secrets (#517) — sem isto, o teardown apagava o
# banco e os secrets do dev local.
require "$FindBin::Bin/_e2e-env.pl";
require "$FindBin::Bin/server-env.pl";

chdir "$FindBin::Bin/../.." or die "chdir: $!\n";

e2e_install_cleanup(kill_orphans => 1);

# Limpeza preventiva de server órfão de uma run anterior — ver e2e_kill_orphan_servers.
e2e_kill_orphan_servers();

# Secrets de teste (mesmo padrão de test:integration:*) — efêmeros; os do dev são restaurados.
e2e_setup();

# Porta do host configurável (MYSQL_PORT) — ver e2e_mysql_port no helper.
e2e_mysql_port();

# MySQL 8.4 via compose; --wait bloqueia até o healthcheck passar.
e2e_compose(qw(up -d mysql --wait)) == 0 or exit 1;

my $db = e2e_mysql_url('root');
e2e_migrate($db) == 0 or exit 1;

# ⚠️ O seed roda AGORA sobre auth=mysql, e não mais sobre memory: sob o ADR-0068 os SETE módulos são
# obrigatórios, e o helper os declara. `applyRbacSeed` não distingue driver (`composition.ts:448`) e
# persiste o Role antes do usuário justamente para satisfazer a FK que só existe em mysql
# (`composition.ts:349-350`) — o caminho mysql é o mais exigente dos dois, não o mais frouxo.
apply_server_env(
  db => $db,
  ro => e2e_mysql_url('readonly_bi'),
);

# Servidor real em background (applyMigrations:false — schema já provisionado). O operador RBAC é
# semeado por CORE_API_E2E=1 + AUTH_SEED_JSON (collaborator:read+write).
e2e_start_server({
  CORE_API_E2E => '1',
  AUTH_SEED_JSON =>
    '{"users":[{"email":"e2e-rh@example.com","password":"Str0ng-Passphrase-2026!","permissions":["collaborator:read","collaborator:write"]}]}',
  PORT      => 3100,
  LOG_LEVEL => 'warn',
});

exit e2e_run_smoke('tests/e2e/collaborators.e2e.pl');
