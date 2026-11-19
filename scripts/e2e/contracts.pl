#!/usr/bin/env perl
# scripts/e2e/contracts.pl — orquestra o smoke E2E da borda contracts (CONTRACTS-HTTP-E2E-SMOKE).
#
# Sobe MySQL (Docker), inicia o servidor real com auth+contracts em MySQL (dual-pool: writer=root,
# reader=readonly_bi) e roda o smoke (tests/e2e/contracts-smoke.e2e.ts) via Node + fetch. O operador
# com contract:read+write vem do seed RBAC via env (CORE_API_E2E + AUTH_SEED_JSON). O cleanup
# (server, compose, secrets) roda no fim do processo mesmo em falha.
#
# Storage: o smoke NÃO faz upload (fora de escopo, SPEC §6) — o composition só valida a config `S3_*`
# (parseAwsS3Env) e cria o client S3 lazy, nunca contatado aqui. Por isso o MinIO NÃO sobe e o
# `S3_ENDPOINT` aponta para uma porta dummy local. (Upload real → ver test:integration:storage.)
#
# Uso: pnpm run test:e2e:contracts   (NÃO faz parte do `pnpm test` — exige Docker).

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

# MySQL 8.4 via compose; --wait bloqueia até o healthcheck passar. (MinIO não sobe — sem upload.)
e2e_compose(qw(up -d mysql --wait)) == 0 or exit 1;

my $db = 'mysql://root:rootpw-migration-test-only@127.0.0.1:3306/core';
e2e_migrate($db) == 0 or exit 1;

# Os SETE módulos vêm do helper (ADR-0068): o boot exige todos, e antes os cinco não citados aqui
# subiam em memória sem aviso. Dual-pool: writer=root, reader=readonly_bi (SELECT-only).
apply_server_env(
  db => $db,
  ro => 'mysql://readonly_bi:ropw-migration-test-only@127.0.0.1:3306/core',
);

# Servidor real em background (applyMigrations:false — schema já provisionado). Semeia o operador
# RBAC (CORE_API_E2E=1 + AUTH_SEED_JSON).
e2e_start_server({
  S3_REGION            => 'us-east-1',
  S3_BUCKET            => 'contracts-documents',
  S3_ACCESS_KEY_ID     => 'dev-access-key',
  S3_SECRET_ACCESS_KEY => 'dev-secret-key-min-8-chars',
  S3_ENDPOINT          => 'http://127.0.0.1:9555',
  S3_FORCE_PATH_STYLE  => 'true',
  CORE_API_E2E         => '1',
  AUTH_SEED_JSON =>
    '{"users":[{"email":"e2e-operator@example.com","password":"Str0ng-Passphrase-2026!","permissions":["contract:read","contract:write"]}]}',
  PORT      => 3100,
  LOG_LEVEL => 'warn',
});

exit e2e_run_smoke('tests/e2e/contracts-smoke.e2e.ts');
