#!/usr/bin/env perl
# tests/e2e/collaborators.e2e.pl — comportamento de colaboradores visto por um cliente HTTP.
#
# Caixa-preta: só HTTP (ver tests/e2e/lib/e2e.pl). Cada transição é conferida RELENDO o
# colaborador pela API — um 200 sem a mudança persistida é exatamente o defeito que um smoke de
# "status 200" deixa passar. CPF único por execução: o smoke roda de novo sem recriar banco.
# Orquestrado por `pnpm run test:e2e:collaborators`; fora do `pnpm test`.

use strict;
use warnings;
use utf8;
use FindBin ();
use Test::More;

require "$FindBin::Bin/lib/e2e.pl";
our ($PASSWORD, $RBAC_BYPASS_TODO);

binmode Test::More->builder->$_, ':encoding(UTF-8)' for qw(output failure_output todo_output);

my $OPERATOR = $ENV{E2E_SEED_EMAIL} || 'e2e-rh@example.com';
my $BASE     = '/api/v1/collaborators';

sub new_collaborator {
  my (%over) = @_;
  my $tag = unique_tag();
  return {
    name                   => "Colaborador E2E $tag",
    email                  => "colab-$tag\@example.com",
    cpf                    => unique_cpf(),
    occupationArea         => 'PARC',
    role                   => 'Analista',
    startOfContract        => '2026-01-10',
    employmentRelationship => 'CLT',
    %over,
  };
}

wait_ready();

subtest 'sem credencial e sem permissão' => sub {
  is(api(GET => '/health')->{status}, 200, '/health responde 200');
  is(api(GET => $BASE)->{status}, 401, 'lista sem token → 401');

  my $plain = login(register_user('e2e-col-plain'))->{accessToken};
  TODO: {
    local $TODO = $RBAC_BYPASS_TODO;
    is(api(GET => $BASE, token => $plain)->{status}, 403, 'lista sem collaborator:read → 403');
    is(api(POST => $BASE, token => $plain, json => new_collaborator())->{status}, 403,
      'criação sem collaborator:write → 403');
  }
};

my $token = login($OPERATOR)->{accessToken};

sub fetch_collaborator {
  my ($id) = @_;
  my $r = api(GET => "$BASE/$id", token => $token);
  return $r->{status} == 200 ? $r->{json} : undef;
}

subtest 'cadastro: grava, devolve e aparece na lista' => sub {
  my $body = new_collaborator();
  my $r    = api(POST => $BASE, token => $token, json => $body);
  is($r->{status}, 201, 'POST → 201') or diag($r->{body});
  like($r->{headers}{location} // '', qr{^\Q$BASE\E/[0-9a-f-]{36}$}, 'Location aponta para o recurso');
  (my $id = $r->{headers}{location} // '') =~ s{^\Q$BASE\E/}{};

  my $c = fetch_collaborator($id);
  ok($c, 'GET /:id → 200');
  is($c->{cpf},    $body->{cpf},     'o CPF persistido é o enviado');
  is($c->{name},   $body->{name},    'o nome persistido é o enviado');
  is($c->{status}, 'PreRegistration', 'nasce em pré-cadastro');
  ok($c->{active}, 'nasce ativo');

  my $list = api(GET => "$BASE?search=" . q_escape($body->{name}), token => $token);
  is($list->{status}, 200, 'lista filtrada → 200');
  ok((grep { ($_->{id} // '') eq $id } @{ $list->{json}{items} // [] }), 'a lista contém o colaborador');
};

subtest 'CPF: recusa duplicado e recusa dígito verificador errado' => sub {
  my $body = new_collaborator();
  is(api(POST => $BASE, token => $token, json => $body)->{status}, 201, 'primeiro cadastro → 201');
  is(api(POST => $BASE, token => $token, json => new_collaborator(cpf => $body->{cpf}))->{status}, 409,
    'mesmo CPF de novo → 409');

  my $cpf = unique_cpf();
  substr($cpf, -1, 1) = (substr($cpf, -1, 1) + 1) % 10;
  my $bad = api(POST => $BASE, token => $token, json => new_collaborator(cpf => $cpf));
  ok($bad->{status} >= 400 && $bad->{status} < 500, "CPF com DV errado → 4xx (veio $bad->{status})");
};

subtest 'ciclo: completar, inativar e reativar — conferido relendo' => sub {
  my $r = api(POST => $BASE, token => $token,
    json => new_collaborator(occupationArea => 'DDI', role => 'Gestor', employmentRelationship => 'PJ'));
  is($r->{status}, 201, 'cadastro → 201');
  (my $id = $r->{headers}{location} // '') =~ s{^\Q$BASE\E/}{};

  is(api(PATCH => "$BASE/$id/complete-registration", token => $token,
    json => { genderIdentity => 'MULHER_CIS' })->{status}, 200, 'complete-registration → 200');
  my $c = fetch_collaborator($id);
  is($c->{status},         'Complete',   'relido: cadastro completo');
  is($c->{genderIdentity}, 'MULHER_CIS', 'relido: dado do complemento persistido');

  is(api(POST => "$BASE/$id/deactivate", token => $token,
    json => { disableBy => 'SOLICITACAO_RESCISAO_CONTRATUAL' })->{status}, 200, 'deactivate → 200');
  ok(!fetch_collaborator($id)->{active}, 'relido: inativo');

  is(api(POST => "$BASE/$id/reactivate", token => $token, json => {})->{status}, 200, 'reactivate → 200');
  ok(fetch_collaborator($id)->{active}, 'relido: ativo de novo');
};

done_testing();
