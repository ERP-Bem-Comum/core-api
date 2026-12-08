#!/usr/bin/env perl
# tests/e2e/contracts.e2e.pl — comportamento de contratos visto por um cliente HTTP.
#
# Caixa-preta: só HTTP (ver tests/e2e/lib/e2e.pl). Afirma o que o cliente depende: quem pode ler e
# escrever, que o que foi gravado é o que volta (inclusive o VALOR), que a lista e o CSV enxergam o
# contrato, que a numeração não se repete e que vigência impossível é recusada. Orquestrado por
# `pnpm run test:e2e:contracts`; fora do `pnpm test`.

use strict;
use warnings;
use utf8;
use FindBin ();
use Test::More;

require "$FindBin::Bin/lib/e2e.pl";
our ($PASSWORD, $RBAC_BYPASS_TODO);

binmode Test::More->builder->$_, ':encoding(UTF-8)' for qw(output failure_output todo_output);

my $OPERATOR = $ENV{E2E_SEED_EMAIL} || 'e2e-operator@example.com';

# Corpo de criação de contrato Active com título único e valor conhecido.
sub active_contract {
  my (%over) = @_;
  return {
    mode               => 'Active',
    title              => 'Contrato E2E ' . unique_tag(),
    objective          => 'Smoke ponta a ponta',
    signedAt           => '2026-01-15',
    originalValueCents => 1_234_567,
    periodStart        => '2026-02-01',
    periodEnd          => '2026-12-31',
    contractor         => { type => 'supplier', id => uuid_v4() },
    %over,
  };
}

wait_ready();

subtest 'sem credencial e sem permissão' => sub {
  is(api(GET => '/health')->{status}, 200, '/health responde 200');
  is(api(GET => '/api/v2/contracts')->{status}, 401, 'lista sem token → 401');

  my $plain = login(register_user('e2e-ctr-plain'))->{accessToken};
  TODO: {
    local $TODO = $RBAC_BYPASS_TODO;
    is(api(GET => '/api/v2/contracts', token => $plain)->{status}, 403, 'lista sem contract:read → 403');
    is(api(GET => '/api/v2/contracts/' . uuid_v4(), token => $plain)->{status}, 403,
      'detalhe sem contract:read → 403');
    is(api(POST => '/api/v2/contracts', token => $plain, json => active_contract())->{status}, 403,
      'criação sem contract:write → 403');
  }
};

my $token = login($OPERATOR)->{accessToken};

subtest 'criar: o que foi gravado é o que volta' => sub {
  my $body = active_contract();
  my $r    = api(POST => '/api/v2/contracts', token => $token, json => $body);
  is($r->{status}, 201, 'POST /contracts → 201') or diag($r->{body});
  my $id = $r->{json}{id} // '';
  is($r->{headers}{location}, "/api/v2/contracts/$id", 'Location aponta para o contrato criado');
  is($r->{json}{status}, 'Active', 'nasce Active');
  is($r->{json}{originalValue}{cents}, 1_234_567, 'a resposta traz o valor enviado, em centavos');

  my $d = api(GET => "/api/v2/contracts/$id", token => $token);
  is($d->{status}, 200, 'GET /contracts/:id → 200');
  is($d->{json}{id},    $id,           'o detalhe é do mesmo contrato');
  is($d->{json}{title}, $body->{title}, 'o título persistido é o enviado');
  is($d->{json}{originalValue}{cents}, 1_234_567, 'o valor persistido é o enviado, em centavos');
  is($d->{json}{currentValue}{cents},  1_234_567, 'sem aditivo, valor vigente = valor original');

  my $list = api(GET => '/api/v2/contracts?search=' . q_escape($body->{title}), token => $token);
  is($list->{status}, 200, 'lista filtrada → 200');
  ok((grep { ($_->{id} // '') eq $id } @{ $list->{json}{items} // [] }), 'a lista contém o contrato criado');

  my $csv = api(GET => '/api/v2/contracts/export.csv', token => $token);
  is($csv->{status}, 200, 'export.csv → 200');
  like($csv->{headers}{'content-type'} // '', qr{text/csv}, 'o export é CSV');
  like($csv->{body}, qr/\Q$id\E/, 'o CSV contém o contrato criado');
};

subtest 'numeração gerada não se repete' => sub {
  my $a = api(POST => '/api/v2/contracts', token => $token, json => active_contract());
  my $b = api(POST => '/api/v2/contracts', token => $token, json => active_contract());
  is($a->{status}, 201, 'primeiro → 201');
  is($b->{status}, 201, 'segundo → 201');
  ok(length($a->{json}{sequentialNumber} // ''), 'o backend gera sequentialNumber');
  isnt($a->{json}{sequentialNumber}, $b->{json}{sequentialNumber}, 'dois contratos, dois números');
};

subtest 'vigência impossível é recusada' => sub {
  my $r = api(POST => '/api/v2/contracts', token => $token,
    json => active_contract(periodStart => '2026-12-31', periodEnd => '2026-01-01'));
  ok($r->{status} >= 400 && $r->{status} < 500, "fim antes do início → 4xx (veio $r->{status})");
};

done_testing();
