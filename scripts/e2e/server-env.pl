# scripts/e2e/server-env.pl — as envs mínimas para o servidor real SUBIR (ADR-0068).
#
# Por que este arquivo existe: sob o ADR-0068 toda variável de ambiente lida é obrigatória, em todo
# ambiente. O `src/server.ts` compõe os SETE módulos no boot, então um smoke que exercita um só
# ainda precisa declarar a configuração de todos — antes, os módulos não citados degradavam para
# memória em silêncio, e o smoke passava sobre um servidor meio configurado.
#
# Os scripts de E2E declaravam entre 1 e 4 drivers. Centralizar aqui é o que impede o próximo
# script de nascer com o mesmo buraco, e o que faz "acrescentei um módulo" ser uma edição só.
#
# Uso, ANTES de subir `src/server.ts`:
#
#   require "$FindBin::Bin/server-env.pl";
#   apply_server_env(db => 'mysql://…/core', ro => 'mysql://…/core');
#
# Parâmetros:
#   db       (obrigatório) connection string do MySQL de teste — vale para os 6 módulos com writer
#   ro       (opcional)    réplica de leitura; ausente, os readers reusam o writer (ADR-0026)
#   s3_host  (opcional)    host:porta do MinIO; default é uma porta dummy local — o logo não é
#                          exercitado nos smokes
#
# ⚠️ Todos os endereços apontam para o MESMO database `core`: o isolamento é por PREFIXO de tabela
# (ADR-0014), não por schema. Não é atalho de teste — é como produção roda.

use strict;
use warnings;

sub apply_server_env {
  my (%opt) = @_;
  my $db = $opt{db};
  die "server-env.pl: informe db com a connection string do MySQL de teste\n"
    unless defined $db && length $db;
  my $s3_host = $opt{s3_host} || '127.0.0.1:9555';

  # Os 6 módulos com writer próprio.
  for my $mod (qw(AUTH CONTRACTS PARTNERS PROGRAMS FINANCIAL BUDGET_PLANS)) {
    $ENV{"${mod}_DRIVER"}       = 'mysql';
    $ENV{"${mod}_DATABASE_URL"} = $db;
  }

  # `reports` não tem endereço próprio: resolve os quatro por cascata a partir dos acima (FR-012).
  $ENV{REPORTS_DRIVER} = 'mysql';

  # Réplica de leitura é OPCIONAL (ADR-0026, fora da guarda por FR-008): ausente, reusa o writer.
  if (defined $opt{ro} && length $opt{ro}) {
    $ENV{CONTRACTS_READER_URL} = $opt{ro};
    $ENV{PARTNERS_READER_URL}  = $opt{ro};
  }

  # Storage do logo do programs (#516 + ADR-0068): obrigatório para o boot em qualquer ambiente.
  # Credenciais DE PROPÓSITO ausentes onde não há MinIO — ausência das duas é caminho legítimo
  # (provider chain), e é o XOR que seria erro.
  $ENV{PROGRAMS_LOGO_S3_ENDPOINT} = "http://${s3_host}";
  $ENV{PROGRAMS_LOGO_S3_BUCKET}   = 'programs-logo';
}

1;
