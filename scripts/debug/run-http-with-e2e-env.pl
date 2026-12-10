#!/usr/bin/env perl
#
# Sobe a borda HTTP com o ambiente de E2E aplicado SOBRESCREVENDO o env de processo — nunca por
# `--env-file`.
#
# POR QUE SOBRESCREVER. Medido em 14/10/2026, em três passos:
#
#   1. `--env-file` do Node não sobrescreve env de PROCESSO:
#        X_TESTE=do-ambiente node --env-file=arq.env -e 'console.log(process.env.X_TESTE)'
#        → do-ambiente
#   2. O overmind carrega o `.env` e o injeta como env de processo no filho.
#   3. O `.env` GERADO traz `AUTH_SEED_JSON=""` e `CORE_API_E2E="false"` — são variáveis
#      catalogadas, e o template as declara vazias/desligadas, que é o correto para ele.
#
# Resultado: o `--env-file=.tmp/e2e.env` não vencia, `AUTH_SEED_JSON` chegava VAZIO, e a guarda
# dupla de `parseE2eAuthSeed` devolvia `undefined` — o caminho correto de produção, onde o seed deve
# ser inerte. Nenhum erro, nenhum aviso: o sintoma aparecia 8 requests depois, como 401 por usuário
# inexistente.
#
# A versão em shell fazia `set -a; . ./.tmp/e2e.env`. Aqui o arquivo é lido com a MESMA semântica
# de quoting do `sh` para as formas que o gerador (`scripts/debug/e2e-profiles`) produz — aspas
# simples, aspas duplas com escape, valor cru — e o resultado SOBRESCREVE o env antes do `exec`.
#
# ⚠️ Forma que este leitor não entende é ERRO, nunca aproximação. O precedente é concreto: trocar
# `--env-file` por `source` sem requotar fez o shell comer as aspas de um JSON — 2255 caracteres
# viraram 1999 e o valor chegou presente e corrompido. Um parser que "faz o melhor possível" repete
# exatamente esse modo de falha; um que recusa diz onde está o problema.

use strict;
use warnings;
use FindBin ();

# Dois níveis: este arquivo vive em `scripts/debug/`, e os caminhos abaixo são relativos à RAIZ.
chdir "$FindBin::Bin/../.." or die "chdir: $!\n";

my $file = './.tmp/e2e.env';

# Interpreta UM valor com a gramática de quoting do `sh` restrita ao que o gerador produz.
sub parse_shell_value {
  my ($raw, $where) = @_;
  my $out = '';
  pos($raw) = 0;
  while (pos($raw) < length $raw) {
    if ($raw =~ /\G'([^']*)'/gc) {
      $out .= $1;
    }
    elsif ($raw =~ /\G"((?:[^"\\]|\\.)*)"/gc) {
      my $seg = $1;
      die "$where: aspas duplas com expansão (\$ ou `) não são suportadas\n" if $seg =~ /(?<!\\)[\$`]/;
      $seg =~ s/\\([\$`"\\\n])/$1/g;
      $out .= $seg;
    }
    elsif ($raw =~ /\G([^\s'"\\\$`;&|<>()]+)/gc) {
      $out .= $1;
    }
    elsif ($raw =~ /\G\s+#.*\z/gc || $raw =~ /\G\s*\z/gc) {
      last;
    }
    else {
      die "$where: forma de valor não suportada a partir de: " . substr($raw, pos($raw), 20) . "\n";
    }
  }
  return $out;
}

open my $fh, '<', $file or die "$file: $! (gere com o e2e-profiles antes)\n";
while (my $line = <$fh>) {
  chomp $line;
  next if $line =~ /^\s*(?:#|$)/;
  my $where = "$file:$.";
  my ($name, $raw) = $line =~ /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/
    or die "$where: linha não é atribuição CHAVE=valor\n";
  $ENV{$name} = parse_shell_value($raw, $where);
}
close $fh;

exec 'node', '--enable-source-maps', 'src/server.ts' or die "exec node: $!\n";
