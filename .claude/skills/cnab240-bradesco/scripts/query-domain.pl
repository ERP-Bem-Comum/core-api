#!/usr/bin/env perl
# Consulta a Tabela de Domínio do SPB. A saída é uma linha de JSON.
#
#   perl .claude/skills/cnab240-bradesco/scripts/query-domain.pl CanPgto 4
#   → {"description":"Pix","production_start":"2023-07-01","validity":"active"}
#
#   query-domain.pl FinlddIF                    # os vigentes do tipo
#   query-domain.pl FinlddIF --all              # inclui os extintos e os futuros
#   query-domain.pl CanPgto 4 --full            # a linha inteira da planilha
#   query-domain.pl --search "pagamento de tributo" [--limit 10]
#   query-domain.pl --types [filtro]
#   query-domain.pl --meta                      # proveniência da edição
#   query-domain.pl ... --as-of 2026-08-25      # data de referência (padrão: hoje)
#   query-domain.pl --rebuild ...               # reconstrói o cache antes de consultar
#
# Erro sai com código 1 e um JSON com a chave `error`.

use strict;
use warnings;
use FindBin ();
use JSON::PP ();
use POSIX ();

require "$FindBin::Bin/lib/domain-table.pl";

my $JSON = JSON::PP->new->utf8->canonical;
my %VALUE_FLAGS = map { $_ => 1 } qw(--search --limit --as-of);
my %OPTIONAL_VALUE_FLAGS = map { $_ => 1 } qw(--types);

sub emit {
  print $JSON->encode($_[0]), "\n";
}

sub fail {
  my ($error, %extra) = @_;
  emit({ error => $error, %extra });
  exit 1;
}

sub parse_arguments {
  my @argv = @_;
  my (%flags, @positionals);
  while (@argv) {
    my $arg = shift @argv;
    if ($arg !~ /^--/) {
      push @positionals, $arg;
    } elsif ($VALUE_FLAGS{$arg}) {
      $flags{$arg} = shift @argv;
    } elsif ($OPTIONAL_VALUE_FLAGS{$arg}) {
      $flags{$arg} = @argv && $argv[0] !~ /^--/ ? shift @argv : '';
    } else {
      $flags{$arg} = 1;
    }
  }
  return (\%flags, \@positionals);
}

sub by_domain { lc $a->{domain} cmp lc $b->{domain} }

sub query_one {
  my ($table, $type, $domain, $as_of, $full) = @_;
  my @of_type = grep { lc $_->{type} eq lc $type } @{ $table->{rows} };
  fail('type-not-found', type => $type) unless @of_type;

  my ($row) = grep { lc $_->{domain} eq lc $domain } @of_type;
  unless ($row) {
    my @existing = map { $_->{domain} } sort by_domain @of_type;
    fail('domain-not-found', type => $type, existing => [ @existing[ 0 .. ($#existing < 11 ? $#existing : 11) ] ]);
  }

  my $validity = classify_validity($row, $as_of);
  if ($full) {
    emit({ %$row, validity => $validity });
    return;
  }
  emit({
    description => $row->{description},
    validity => $validity,
    production_start => $row->{production_start},
    (defined $row->{production_end} ? (production_end => $row->{production_end}) : ()),
  });
}

sub list_type {
  my ($table, $type, $as_of, $all) = @_;
  my @rows = sort { length $a->{domain} <=> length $b->{domain} || by_domain() }
    grep { lc $_->{type} eq lc $type } @{ $table->{rows} };
  fail('type-not-found', type => $type) unless @rows;

  my @items;
  for my $row (@rows) {
    my $validity = classify_validity($row, $as_of);
    next unless $all || $validity eq 'active';
    push @items, {
      domain => $row->{domain},
      description => $row->{description},
      ($validity eq 'active' ? () : (validity => $validity)),
    };
  }
  emit({ type => $type, total => scalar @rows, shown => scalar @items, items => \@items });
}

# Acha as linhas cuja descrição tem todas as palavras do termo, sem caixa nem acento. As de
# descrição mais curta vêm primeiro: nelas o termo pesa mais.
sub search {
  my ($table, $term, $as_of, $limit) = @_;
  my @wanted = words($term);
  fail('search-without-term') unless @wanted;

  my @hits;
  for my $row (@{ $table->{rows} }) {
    my @found = words($row->{description});
    my %present = map { $_ => 1 } @found;
    next if grep { !$present{$_} } @wanted;
    push @hits, [ scalar @found, $row ];
  }
  @hits = map { $_->[1] }
    sort { $a->[0] <=> $b->[0] || lc $a->[1]{type} cmp lc $b->[1]{type} || lc $a->[1]{domain} cmp lc $b->[1]{domain} } @hits;
  splice @hits, $limit if @hits > $limit;

  emit({
    term => $term,
    count => scalar @hits,
    hits => [ map { {
      type => $_->{type},
      domain => $_->{domain},
      description => $_->{description},
      validity => classify_validity($_, $as_of),
    } } @hits ],
  });
}

sub list_types {
  my ($table, $filter) = @_;
  my (%count, %name);
  for my $row (@{ $table->{rows} }) {
    my $key = lc $row->{type};
    $name{$key} //= $row->{type};
    $count{$key}++;
  }
  my @keys = sort keys %count;
  @keys = grep { index($_, lc $filter) >= 0 } @keys if length $filter;
  emit({ count => scalar @keys, types => [ map { "$name{$_}:$count{$_}" } @keys ] });
}

sub main {
  my ($flags, $positionals) = parse_arguments(@ARGV);

  my $as_of = $flags->{'--as-of'} // POSIX::strftime('%Y-%m-%d', localtime);
  fail('invalid-date', received => $as_of) unless $as_of =~ /^\d{4}-\d{2}-\d{2}$/;

  my $table = eval { load_domain_table(rebuild => $flags->{'--rebuild'}) };
  unless ($table) {
    my $reason = $@ || 'cache vazio';
    chomp $reason;
    fail('domain-table-unavailable', reason => $reason);
  }

  return emit($table->{meta}) if $flags->{'--meta'};
  return list_types($table, $flags->{'--types'}) if exists $flags->{'--types'};
  if (exists $flags->{'--search'}) {
    my $term = $flags->{'--search'};
    fail('search-without-term') unless defined $term && length $term;
    my $limit = $flags->{'--limit'} // 10;
    fail('invalid-limit', received => $limit) unless $limit =~ /^[1-9]\d*$/;
    return search($table, $term, $as_of, $limit);
  }

  my ($type, $domain) = @$positionals;
  fail('usage', forms => [ '<tipo> <dominio> [--full]', '<tipo> [--all]', '--search <texto> [--limit n]', '--types [filtro]', '--meta' ])
    unless defined $type;
  return defined $domain
    ? query_one($table, $type, $domain, $as_of, $flags->{'--full'})
    : list_type($table, $type, $as_of, $flags->{'--all'});
}

main();
