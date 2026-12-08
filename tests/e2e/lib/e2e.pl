# tests/e2e/lib/e2e.pl — cliente caixa-preta dos smokes E2E.
#
# Princípio desta pasta: o teste conhece o sistema SÓ pela porta mais externa — HTTP. Nada de
# SELECT, nome de tabela, driver, log interno ou import do código da aplicação. Preparação e
# conferência acontecem pela própria API. É o que deixa o teste passar idêntico se a tecnologia por
# trás mudar (outro banco, outro framework, outra linguagem): ele mede o COMPORTAMENTO que o cliente
# enxerga, e só isso.
#
# Também por isso todo dado é único por execução (e-mail, CPF): o smoke roda de novo sobre o mesmo
# ambiente sem recriar banco. Teste que só passa em banco vazio está testando o banco vazio.
#
# Uso:
#   use FindBin ();
#   require "$FindBin::Bin/lib/e2e.pl";
#   my $r = api(POST => '/api/v2/auth/login', json => { email => $e, password => $p });
#   is($r->{status}, 200, 'login');

use strict;
use warnings;
use utf8;
use HTTP::Tiny ();
use JSON::PP ();
use Time::HiRes ();

our $BASE     = $ENV{E2E_BASE_URL} || 'http://127.0.0.1:3100';
our $PASSWORD = $ENV{E2E_SEED_PASSWORD} || 'Str0ng-Passphrase-2026!';

# Motivo dos blocos TODO de autorização. O RBAC está FIXADO em `bypass` no composition root
# (`src/server.ts`, decisão do dono em 24/08/2026, até o aceite da VAN — #634): todo autenticado
# passa. As asserções de 403 descrevem o comportamento que o sistema DEVE voltar a ter; como TODO
# elas aparecem no relatório como falha conhecida sem derrubar a suíte, e o TAP acusa
# "unexpectedly succeeded" no dia em que o RBAC for religado — o sinal para tirar o TODO.
our $RBAC_BYPASS_TODO = 'RBAC fixado em bypass no composition root até o aceite da VAN (#634)';

my $http = HTTP::Tiny->new(timeout => 30, agent => 'core-api-e2e/1');
my $json = JSON::PP->new->utf8->canonical;

# Uma requisição. Devolve { status, headers, body, json } — `json` é undef se o corpo não for JSON.
sub api {
  my ($method, $path, %opt) = @_;
  my %headers = (accept => 'application/json');
  $headers{authorization} = "Bearer $opt{token}" if defined $opt{token};
  my %req = (headers => \%headers);
  if (exists $opt{json}) {
    $headers{'content-type'} = 'application/json';
    $req{content} = $json->encode($opt{json});
  }
  my $res = $http->request($method, "$BASE$path", \%req);
  my $data;
  if (defined $res->{content} && ($res->{headers}{'content-type'} // '') =~ m{application/json}) {
    $data = eval { $json->decode($res->{content}) };
  }
  return { status => $res->{status}, headers => $res->{headers}, body => $res->{content} // '', json => $data };
}

# Espera o /health responder 200 — o servidor sobe em background, fora deste processo.
sub wait_ready {
  my $timeout  = ($ENV{E2E_READY_TIMEOUT_MS} || 30000) / 1000;
  my $deadline = Time::HiRes::time() + $timeout;
  my $last     = 'sem tentativa';
  while (Time::HiRes::time() < $deadline) {
    my $r = api(GET => '/health');
    return 1 if $r->{status} == 200;
    $last = "status $r->{status}";
    Time::HiRes::sleep(0.5);
  }
  die "servidor em $BASE não respondeu /health em ${timeout}s ($last)\n";
}

# Sufixo único por execução e por chamada — base dos dados que não podem colidir entre runs.
my $seq = 0;
sub unique_tag {
  $seq++;
  return sprintf '%d-%d-%d', time, $$, $seq;
}

sub unique_email {
  my ($prefix) = @_;
  return sprintf '%s-%s@example.com', $prefix, unique_tag();
}

# CPF válido e único por chamada: 9 dígitos derivados de tempo/pid/seq + os 2 verificadores.
sub unique_cpf {
  my $n    = (time * 1000 + $$ * 7 + ++$seq) % 1_000_000_000;
  my @d    = split //, sprintf('%09d', $n);
  @d = split //, sprintf('%09d', $n + 1) if keys %{ { map { $_ => 1 } @d } } == 1;    # todos iguais é inválido
  for my $len (9, 10) {
    my $sum = 0;
    $sum += $d[$_] * ($len + 1 - $_) for 0 .. $len - 1;
    my $r = ($sum * 10) % 11;
    push @d, $r == 10 ? 0 : $r;
  }
  return join '', @d;
}

# UUID v4 aleatório — para referências que a API aceita sem exigir que existam (ex.: contratado).
sub uuid_v4 {
  my @b = map { int rand 256 } 1 .. 16;
  $b[6] = ($b[6] & 0x0f) | 0x40;
  $b[8] = ($b[8] & 0x3f) | 0x80;
  return sprintf '%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x', @b;
}

# Percent-encoding de um valor de query string.
sub q_escape {
  my ($s) = @_;
  utf8::encode($s) if utf8::is_utf8($s);
  $s =~ s/([^A-Za-z0-9\-_.~])/sprintf('%%%02X', ord $1)/ge;
  return $s;
}

# Registra um usuário novo e devolve o e-mail; falha o teste se o registro não der 201.
sub register_user {
  my ($prefix) = @_;
  my $email = unique_email($prefix);
  my $r = api(POST => '/api/v2/auth/register', json => { email => $email, password => $PASSWORD });
  die "register de $email devolveu $r->{status}: $r->{body}\n" unless $r->{status} == 201;
  return $email;
}

# Login; devolve o corpo ({ accessToken, refreshToken, userId }) ou morre com o status.
sub login {
  my ($email, $password) = @_;
  my $r = api(POST => '/api/v2/auth/login', json => { email => $email, password => $password // $PASSWORD });
  die "login de $email devolveu $r->{status}: $r->{body}\n" unless $r->{status} == 200 && $r->{json};
  return $r->{json};
}

1;
