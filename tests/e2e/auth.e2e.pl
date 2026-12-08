#!/usr/bin/env perl
# tests/e2e/auth.e2e.pl — comportamento da autenticação visto por um cliente HTTP.
#
# Caixa-preta: só HTTP (ver tests/e2e/lib/e2e.pl). Cada bloco afirma uma promessa que um cliente
# real depende — inclusive as NEGATIVAS (senha errada, token inválido, replay de refresh), que são
# justamente as que um smoke de "caminho feliz" deixa passar. Orquestrado por
# `pnpm run test:e2e:auth`; fora do `pnpm test`.

use strict;
use warnings;
use utf8;
use FindBin ();
use Test::More;

require "$FindBin::Bin/lib/e2e.pl";
our $PASSWORD;

binmode Test::More->builder->$_, ':encoding(UTF-8)' for qw(output failure_output todo_output);

wait_ready();

subtest 'saúde e rota protegida sem credencial' => sub {
  is(api(GET => '/health')->{status}, 200, '/health responde 200');
  is(api(GET => '/api/v2/auth/me')->{status}, 401, '/me sem token → 401');
  is(api(GET => '/api/v2/auth/me', token => 'nao.e.um.jwt')->{status}, 401, '/me com token inválido → 401');
};

subtest 'registro: cria, recusa duplicado e recusa senha fraca' => sub {
  my $email = unique_email('e2e-reg');
  my $r = api(POST => '/api/v2/auth/register', json => { email => $email, password => $PASSWORD });
  is($r->{status}, 201, 'register → 201');
  is($r->{json}{email}, $email, 'o corpo devolve o e-mail cadastrado');
  ok(length($r->{json}{userId} // ''), 'o corpo devolve um userId');

  my $dup = api(POST => '/api/v2/auth/register', json => { email => $email, password => $PASSWORD });
  is($dup->{status}, 409, 'mesmo e-mail de novo → 409');

  my $weak = api(POST => '/api/v2/auth/register', json => { email => unique_email('e2e-weak'), password => 'Ab1!xyz' });
  is($weak->{status}, 422, 'senha abaixo da política → 422');
};

subtest 'login: senha errada não entra; certa entra e o token identifica o usuário' => sub {
  my $email = register_user('e2e-login');

  my $bad = api(POST => '/api/v2/auth/login', json => { email => $email, password => 'Senha-Errada-2026!' });
  is($bad->{status}, 401, 'senha errada → 401');

  my $t = login($email);
  ok(length $t->{accessToken},  'login devolve accessToken');
  ok(length $t->{refreshToken}, 'login devolve refreshToken');

  my $me = api(GET => '/api/v2/auth/me', token => $t->{accessToken});
  is($me->{status}, 200, '/me com o token → 200');
  is($me->{json}{userId}, $t->{userId}, '/me identifica o MESMO usuário do login');
};

subtest 'refresh: rotaciona, e o refresh antigo reapresentado derruba a sessão inteira' => sub {
  my $email = register_user('e2e-refresh');
  my $t     = login($email);

  my $r1 = api(POST => '/api/v2/auth/refresh', json => { refreshToken => $t->{refreshToken} });
  is($r1->{status}, 200, 'refresh → 200');
  isnt($r1->{json}{refreshToken}, $t->{refreshToken}, 'o refresh devolvido é NOVO (rotação)');
  is(api(GET => '/api/v2/auth/me', token => $r1->{json}{accessToken})->{status}, 200,
    'o access token novo funciona');

  my $replay = api(POST => '/api/v2/auth/refresh', json => { refreshToken => $t->{refreshToken} });
  is($replay->{status}, 401, 'reapresentar o refresh antigo (replay) → 401');

  my $after = api(POST => '/api/v2/auth/refresh', json => { refreshToken => $r1->{json}{refreshToken} });
  is($after->{status}, 401, 'depois do replay, até o refresh legítimo mais novo morre (cadeia revogada)');
};

subtest 'logout: revoga a sessão de verdade' => sub {
  my $email = register_user('e2e-logout');
  my $t     = login($email);
  is(api(POST => '/api/v2/auth/logout', json => { refreshToken => $t->{refreshToken} })->{status}, 204,
    'logout → 204');
  is(api(POST => '/api/v2/auth/refresh', json => { refreshToken => $t->{refreshToken} })->{status}, 401,
    'refresh com o token do logout → 401');
};

subtest 'força bruta no login é contida' => sub {
  my $email = unique_email('e2e-brute');
  my @status;
  for (1 .. 8) {
    my $r = api(POST => '/api/v2/auth/login', json => { email => $email, password => "Tentativa-$_-2026!" });
    push @status, $r->{status};
    last if $r->{status} == 429;
  }
  ok((grep { $_ == 429 } @status), 'tentativas repetidas acabam em 429')
    or diag("status recebidos: @status");
};

done_testing();
