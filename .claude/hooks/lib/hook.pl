# Biblioteca dos hooks — leitura do payload, saída JSON e utilidades de processo.
#
# Os hooks do Claude Code recebem um JSON no stdin e, quando opinam, devolvem outro JSON no stdout.
# Antes da migração para Perl, cada hook fazia isso chamando `jq` várias vezes; aqui o `JSON::PP`,
# que vem no core do Perl, cobre tudo sem dependência externa.
#
# ⚠️ `read_payload` DRENA o stdin inteiro e deve ser a primeira coisa que o hook faz — antes de
# qualquer `exit` e antes do `chdir`. Sair sem consumir o payload dá EPIPE em quem o escreve, de
# forma intermitente conforme o tamanho couber ou não no buffer do pipe. A nota longa está em
# `post-compact-rules-reminder.pl`; o gate é `tests/cleanup/hooks-drain-stdin.test.ts`.

use strict;
use warnings;
use JSON::PP ();
use POSIX ();

my $JSON = JSON::PP->new->utf8->canonical;

# Lê o stdin inteiro (bytes crus) e devolve a string, sem as quebras de linha finais — o mesmo que
# `payload=$(cat)` fazia no shell.
sub read_payload {
  binmode STDIN;
  my $raw = do { local $/; <STDIN> };
  $raw = '' unless defined $raw;
  $raw =~ s/\n+\z//;
  return $raw;
}

# Decodifica o payload; JSON inválido ou vazio vira hash vazio — hook nunca morre por payload.
sub decode_payload {
  my ($raw) = @_;
  return {} unless defined $raw && length $raw;
  my $data = eval { $JSON->decode($raw) };
  return ref $data eq 'HASH' ? $data : {};
}

# Caminho dentro do payload, com a semântica do `// ""` do jq: ausente, null ou false → padrão.
sub field {
  my ($data, $path, $default) = @_;
  $default = '' unless defined $default;
  my $node = $data;
  for my $key (split /\./, $path) {
    return $default unless ref $node eq 'HASH' && exists $node->{$key};
    $node = $node->{$key};
  }
  return $default if !defined $node || (JSON::PP::is_bool($node) && !$node);
  return $node;
}

sub encode_json_line {
  my ($data) = @_;
  return $JSON->encode($data);
}

# JSON compacto com a ordem de chaves dada — para logs lidos por humano, onde a ordem importa.
sub ordered_json {
  my (@pairs) = @_;
  my @parts;
  while (my ($k, $v) = splice @pairs, 0, 2) {
    push @parts, JSON::PP->new->utf8->allow_nonref->encode("$k") . ':'
      . JSON::PP->new->utf8->allow_nonref->encode("$v");
  }
  return '{' . join(',', @parts) . '}';
}

# Imprime a recusa de PreToolUse e termina com exit 0 (o veredito vai no JSON, não no exit code).
sub deny_pretooluse {
  my ($reason) = @_;
  print encode_json_line({
    hookSpecificOutput => {
      hookEventName            => 'PreToolUse',
      permissionDecision       => 'deny',
      permissionDecisionReason => $reason,
    },
  }), "\n";
  exit 0;
}

# Timestamp no formato de `date -Iseconds`: 2026-11-18T21:40:00-03:00.
sub iso_now {
  my $ts = POSIX::strftime('%Y-%m-%dT%H:%M:%S%z', localtime);
  $ts =~ s/([+-]\d{2})(\d{2})$/$1:$2/;
  return $ts;
}

sub project_dir {
  return (defined $ENV{CLAUDE_PROJECT_DIR} && length $ENV{CLAUDE_PROJECT_DIR})
    ? $ENV{CLAUDE_PROJECT_DIR}
    : do { require Cwd; Cwd::getcwd() };
}

# Procura um executável no PATH, como `command -v`.
sub which {
  my ($bin) = @_;
  for my $dir (split /:/, ($ENV{PATH} // '')) {
    next unless length $dir;
    my $path = "$dir/$bin";
    return $path if -f $path && -x _;
  }
  return '';
}

# Saída de um comando (lista de argumentos, sem shell), com stderr descartado; '' se falhar.
sub capture {
  my (@cmd) = @_;
  my $pid = open(my $fh, '-|') // return '';
  if ($pid == 0) {
    open STDERR, '>', '/dev/null';
    exec { $cmd[0] } @cmd or POSIX::_exit(127);
  }
  my $out = do { local $/; <$fh> };
  close $fh;
  $out = '' unless defined $out;
  return $out;
}

# Roda um comando (lista de argumentos, sem shell) com stdout e stderr descartados; verdadeiro se
# saiu com 0.
sub quiet_ok {
  my (@cmd) = @_;
  my $pid = fork // return 0;
  if ($pid == 0) {
    open STDOUT, '>', '/dev/null';
    open STDERR, '>', '/dev/null';
    exec { $cmd[0] } @cmd or POSIX::_exit(127);
  }
  waitpid $pid, 0;
  return $? == 0;
}

# Mantém só as últimas `$keep` linhas quando o arquivo passa de `$max` linhas.
sub cap_lines {
  my ($file, $max, $keep) = @_;
  open my $in, '<:raw', $file or return;
  my @lines = <$in>;
  close $in;
  return if @lines <= $max;
  my $tmp = "$file.tmp";
  open my $out, '>:raw', $tmp or return;
  print {$out} @lines[-$keep .. -1];
  close $out;
  rename $tmp, $file;
}

1;
