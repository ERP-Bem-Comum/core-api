# Tabela de Domínio do SPB: construção do cache a partir do .xls, leitura e regra de vigência.
#
# O cache é um TSV derivado, nunca versionado. A fonte de verdade é o .xls da skill, e o sha256
# dele fica gravado no cabeçalho do cache: quando o .xls muda, o cache é reconstruído sozinho.

use strict;
use warnings;
use Digest::SHA ();
use Encode ();
use File::Basename ();
use File::Path ();
use File::Spec ();
use Unicode::Normalize ();

my $LIB_DIR = File::Spec->rel2abs(File::Basename::dirname(__FILE__));
require File::Spec->catfile($LIB_DIR, 'xls-biff8.pl');

my $SKILL_DIR = File::Spec->catdir($LIB_DIR, File::Spec->updir, File::Spec->updir);

our $SOURCE_XLS = File::Spec->catfile($SKILL_DIR, 'tabela_de_dominio_20260724.xls');
our $CACHE_FILE = $ENV{CNAB_DOMAIN_TABLE_CACHE} || File::Spec->catfile($SKILL_DIR, '.cache', 'domain-table.tsv');

my @FIELDS = qw(type domain description control homologation_start production_start homologation_end production_end);

# Colunas da planilha, na ordem em que o Bacen publica; mesma ordem de @FIELDS.
my %COLUMN = (
  type => 0,
  domain => 1,
  description => 2,
  control => 3,
  homologation_start => 4,
  production_start => 5,
  homologation_end => 6,
  production_end => 7,
);

my @DATE_FIELDS = qw(homologation_start production_start homologation_end production_end);

sub _text {
  my ($value) = @_;
  return '' unless defined $value;
  my $text = "$value";
  $text =~ s/^\s+|\s+$//g;
  return $text;
}

# `dd/mm/aaaa` → `aaaa-mm-dd`: ISO ordena e compara como string, o formato BR não.
sub _iso_date {
  my ($value) = @_;
  my $raw = _text($value);
  return undef if $raw eq '';
  return "$3-$2-$1" if $raw =~ m{^(\d{2})/(\d{2})/(\d{4})$};
  return $raw if $raw =~ /^\d{4}-\d{2}-\d{2}$/;
  die "data em formato inesperado: '$raw'\n";
}

sub _escape {
  my ($value) = @_;
  return '' unless defined $value;
  $value =~ s/\\/\\\\/g;
  $value =~ s/\t/\\t/g;
  $value =~ s/\n/\\n/g;
  $value =~ s/\r/\\r/g;
  return $value;
}

sub _unescape {
  my ($value) = @_;
  return undef if $value eq '';
  my %map = (t => "\t", n => "\n", r => "\r", '\\' => '\\');
  $value =~ s/\\([tnr\\])/$map{$1}/g;
  return $value;
}

sub _key { lc($_[0]) . "\t" . lc($_[1]) }

sub source_sha256 {
  my $sha = Digest::SHA->new(256);
  $sha->addfile($SOURCE_XLS, 'b');
  return $sha->hexdigest;
}

# Lê o .xls e grava o cache. Devolve o hash de proveniência que foi gravado no cabeçalho.
sub build_domain_table {
  open my $in, '<:raw', $SOURCE_XLS or die "não consegui abrir $SOURCE_XLS: $!\n";
  my $bytes = do { local $/; <$in> };
  close $in;

  my $sheets = read_xls($bytes);
  my ($dictionary) = grep { $_->{name} =~ /dicion/i } @$sheets;
  die 'planilha de dicionário não encontrada; abas: ' . join(', ', map { $_->{name} } @$sheets) . "\n"
    unless $dictionary;

  my @source_rows = @{ $dictionary->{rows} };
  shift @source_rows;
  @source_rows = grep { defined $_ && _text($_->[ $COLUMN{type} ]) ne '' } @source_rows;
  die "nenhuma linha de dado: o leitor de .xls regrediu\n" unless @source_rows;

  my (@rows, %seen, @collisions, %types);
  my $inactive = 0;
  for my $source (@source_rows) {
    my %row = map { $_ => _text($source->[ $COLUMN{$_} ]) } qw(type domain description control);
    $row{control} = undef if $row{control} eq '';
    $row{$_} = _iso_date($source->[ $COLUMN{$_} ]) for @DATE_FIELDS;

    # A consulta é insensível a caixa; duas chaves que só diferem na caixa perderiam domínio.
    my $key = _key($row{type}, $row{domain});
    if ($seen{$key}++) {
      push @collisions, "$row{type}/$row{domain}";
      next;
    }
    $types{ lc $row{type} } = 1;
    $inactive++ if defined $row{production_end};
    push @rows, \%row;
  }
  die 'chave repetida sem distinção de caixa (' . scalar(@collisions) . "):\n  "
    . join("\n  ", @collisions[ 0 .. ($#collisions < 9 ? $#collisions : 9) ]) . "\n"
    if @collisions;

  my @meta = (
    [ source_file => File::Basename::basename($SOURCE_XLS) ],
    [ source_sha256 => Digest::SHA::sha256_hex($bytes) ],
    [ source_sheet => $dictionary->{name} ],
    [ rows => scalar @rows ],
    [ types => scalar keys %types ],
    [ inactive_in_production => $inactive ],
    [ sheets_in_xls => join(' | ', map { $_->{name} } @$sheets) ],
  );

  File::Path::make_path(File::Basename::dirname($CACHE_FILE));
  my $temporary = "$CACHE_FILE.$$.tmp";
  open my $out, '>:encoding(UTF-8)', $temporary or die "não consegui gravar $temporary: $!\n";
  print {$out} '#', $_->[0], "\t", _escape($_->[1]), "\n" for @meta;
  print {$out} join("\t", map { _escape($_) } @{$_}{@FIELDS}), "\n" for @rows;
  close $out or die "não consegui gravar $temporary: $!\n";
  rename $temporary, $CACHE_FILE or die "não consegui mover o cache para $CACHE_FILE: $!\n";

  return { map { $_->[0] => "$_->[1]" } @meta };
}

sub _read_cache {
  return undef unless -f $CACHE_FILE;
  open my $in, '<:encoding(UTF-8)', $CACHE_FILE or return undef;
  my (%meta, @rows);
  while (my $line = <$in>) {
    chomp $line;
    if ($line =~ /^#([^\t]+)\t(.*)$/) {
      $meta{$1} = _unescape($2) // '';
      next;
    }
    my @values = split /\t/, $line, -1;
    my %row;
    @row{@FIELDS} = map { _unescape($_ // '') } @values;
    push @rows, \%row;
  }
  close $in;
  return { meta => \%meta, rows => \@rows };
}

# Devolve { meta => {...}, rows => [...] }, reconstruindo o cache se ele faltar ou se o .xls mudou.
sub load_domain_table {
  my (%options) = @_;
  my $cache = $options{rebuild} ? undef : _read_cache();
  if (!$cache || ($cache->{meta}{source_sha256} // '') ne source_sha256()) {
    print STDERR "construindo o cache da Tabela de Domínio em $CACHE_FILE\n";
    build_domain_table();
    $cache = _read_cache();
  }
  return $cache;
}

# Estado de um domínio na data `aaaa-mm-dd`. São três estados porque "não vale hoje" tem duas
# causas com consequências opostas: um código extinto exige achar o substituto, um futuro exige
# só esperar.
#
# - Só as datas de produção entram. A homologação do ERP precisa emitir o arquivo idêntico ao de
#   produção; classificar pelas datas de homologação faria os dois ambientes divergirem.
# - Bordas fechadas: o fim igual à data ainda vale o dia inteiro, e o início igual à data já vale.
# - Data ausente é vigência infinita, não desconhecido: sem início, sempre valeu; sem fim, nunca
#   foi desativado.
sub classify_validity {
  my ($row, $as_of) = @_;
  return 'future' if defined $row->{production_start} && $row->{production_start} gt $as_of;
  return 'expired' if defined $row->{production_end} && $row->{production_end} lt $as_of;
  return 'active';
}

# Minúsculas e sem acento: quem consulta digita "negociacao", e a fonte escreve "Negociação".
sub fold_text {
  my ($text) = @_;
  my $decomposed = Unicode::Normalize::NFD($text // '');
  $decomposed =~ s/\p{Mn}+//g;
  return lc $decomposed;
}

sub words { grep { length } split /[^\p{L}\p{N}]+/, fold_text($_[0]) }

1;
