# scripts/e2e/server-env.pl — o ambiente completo para o servidor real SUBIR nos smokes (ADR-0068).
#
# Por que este arquivo existe: sob o ADR-0068 toda variável de ambiente lida é obrigatória, em todo
# ambiente, e o `src/server.ts` compõe TODOS os módulos no boot. Um smoke que exercita um módulo só
# ainda precisa da configuração de todos.
#
# ─── Por que a base é o `.env.example` ───────────────────────────────────────────────────────────
#
# A versão anterior declarava as variáveis à mão, e apodreceu do jeito previsível: cada variável
# obrigatória nova (`S3_*` do contracts, depois `VAN_S3_*`) derrubava o boot dos smokes que não a
# conheciam — `test:e2e:auth` e `test:e2e:collaborators` passaram a morrer com
# `... nao configurada — obrigatoria em todo ambiente`, sem ninguém saber, porque e2e não roda no
# gate. Medido em 2026-11-19: o smoke de auth não subia nem o /health.
#
# O `.env.example` é GERADO do catálogo (`pnpm run env:generate`) e o gate
# `tests/cleanup/env-artifacts-generated.test.ts` exige que ele seja idêntico ao gerado. Partir dele
# faz variável nova chegar aqui sozinha. Este arquivo só sobrescreve o que é do TESTE.
#
# ⚠️ O `.env.example` aponta todas as URLs de banco para `127.0.0.1:3306` — que, numa máquina com
# MySQL/MariaDB local, é o banco de OUTRA PESSOA. Por isso TODA variável `*_DATABASE_URL` e
# `*_READER_URL` é sobrescrita pelo banco de teste, e as variantes `*_FILE` (que poderiam ter
# precedência sobre a URL) são removidas. Variável de banco que o catálogo ganhar no futuro cai na
# mesma regra pelo nome, sem edição aqui.
#
# Uso, a partir da raiz do repositório, ANTES de subir `src/server.ts`:
#
#   require "$FindBin::Bin/server-env.pl";
#   apply_server_env(db => e2e_mysql_url('root'), ro => e2e_mysql_url('readonly_bi'));
#
# Parâmetros:
#   db  (obrigatório) connection string do MySQL de teste
#   ro  (opcional)    réplica de leitura; ausente, os readers reusam o writer (ADR-0026)
#
# ⚠️ Todos os endereços apontam para o MESMO database `core`: o isolamento é por PREFIXO de tabela
# (ADR-0014), não por schema. Não é atalho de teste — é como produção roda.

use strict;
use warnings;

my $EXAMPLE = '.env.example';

# Lê o `.env.example`: `CHAVE=valor`, valor cru (o gerador não emite aspas nem expansão).
sub _example_env {
  open my $fh, '<', $EXAMPLE or die "server-env.pl: $EXAMPLE: $! (rode a partir da raiz do repositório)\n";
  my %env;
  while (my $line = <$fh>) {
    chomp $line;
    next if $line =~ /^\s*(?:#|$)/;
    my ($k, $v) = $line =~ /^([A-Z][A-Z0-9_]*)=(.*)$/ or next;
    die "server-env.pl: $EXAMPLE:$.: valor com aspas ou expansão não é suportado ($k)\n" if $v =~ /^['"]|\$/;
    $env{$k} = $v;
  }
  close $fh;
  die "server-env.pl: $EXAMPLE não trouxe variável alguma\n" unless %env;
  return %env;
}

sub apply_server_env {
  my (%opt) = @_;
  my $db = $opt{db};
  die "server-env.pl: informe db com a connection string do MySQL de teste\n"
    unless defined $db && length $db;
  my $ro = (defined $opt{ro} && length $opt{ro}) ? $opt{ro} : $db;

  my %env = _example_env();
  for my $k (keys %env) {
    if    ($k =~ /_FILE$/)         { next }
    elsif ($k =~ /_READER_URL$/)   { $ENV{$k} = $ro }
    elsif ($k =~ /DATABASE_URL$/)  { $ENV{$k} = $db }
    elsif ($k =~ /_DRIVER$/)       { $ENV{$k} = 'mysql' }
    else                           { $ENV{$k} = $env{$k} }
  }
  delete $ENV{$_} for grep { /_FILE$/ && /DATABASE_URL/ } keys %ENV;
}

1;
