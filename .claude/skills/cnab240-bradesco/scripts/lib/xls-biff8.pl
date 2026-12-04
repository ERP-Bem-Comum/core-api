# Leitor mínimo de .xls BIFF8: container OLE2/CFB e os records de célula.
#
# Existe porque a Tabela de Domínio do SPB é publicada em .xls BIFF8, não OOXML, e o Perl do
# repositório não traz Spreadsheet::ParseExcel. Só lê o necessário para uma planilha de texto:
# nada de fórmula, gráfico, macro ou formatação condicional.

use strict;
use warnings;
use Encode ();
use POSIX ();

my $END_OF_CHAIN = 0xfffffffe;
my $FREE_SECTOR = 0xffffffff;
my $MINI_STREAM_CUTOFF = 4096;
my $CFB_SIGNATURE = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

my %RECORD = (
  EOF => 0x000a,
  BOUNDSHEET => 0x0085,
  MULRK => 0x00bd,
  SST => 0x00fc,
  LABELSST => 0x00fd,
  CONTINUE => 0x003c,
  NUMBER => 0x0203,
  LABEL => 0x0204,
  RK => 0x027e,
  XF => 0x00e0,
  FORMAT => 0x041e,
);

my %BUILTIN_DATE_FORMATS = map { $_ => 1 } (14 .. 17, 22, 27 .. 36, 45 .. 47, 50 .. 58);

sub _slice {
  my ($buf, $offset, $length) = @_;
  return '' if $offset >= length $buf;
  return substr $buf, $offset, $length;
}

sub _u16 { unpack 'v', _slice($_[0], $_[1], 2) . "\0\0" }
sub _u32 { unpack 'V', _slice($_[0], $_[1], 4) . "\0\0\0\0" }

sub _min { $_[0] < $_[1] ? $_[0] : $_[1] }

sub read_cfb_streams {
  my ($buf) = @_;
  die "arquivo não é um container OLE2/CFB\n" unless _slice($buf, 0, 8) eq $CFB_SIGNATURE;

  my $sector_size = 1 << _u16($buf, 30);
  my $mini_sector_size = 1 << _u16($buf, 32);
  my $fat_sector_count = _u32($buf, 44);
  my $dir_start = _u32($buf, 48);
  my $mini_fat_start = _u32($buf, 60);
  my $difat_start = _u32($buf, 68);
  my $difat_sector_count = _u32($buf, 72);

  # O setor 0 começa logo depois do header de 512 bytes.
  my $at = sub { ($_[0] + 1) * $sector_size };

  # DIFAT: 109 entradas cabem no header; o resto encadeia em setores próprios, cuja última
  # entrada aponta para o setor seguinte.
  my @difat;
  for my $i (0 .. 108) {
    my $v = _u32($buf, 76 + $i * 4);
    last if $v == $END_OF_CHAIN || $v == $FREE_SECTOR;
    push @difat, $v;
  }
  my $next = $difat_start;
  for (my $n = 0; $n < $difat_sector_count && $next != $END_OF_CHAIN && $next != $FREE_SECTOR; $n++) {
    my $base = $at->($next);
    my $per_sector = $sector_size / 4 - 1;
    for my $i (0 .. $per_sector - 1) {
      my $v = _u32($buf, $base + $i * 4);
      push @difat, $v if $v != $END_OF_CHAIN && $v != $FREE_SECTOR;
    }
    $next = _u32($buf, $base + $per_sector * 4);
  }

  my $fat_limit = $fat_sector_count || scalar @difat;
  $fat_limit = scalar @difat if $fat_limit > @difat;
  my @fat;
  push @fat, unpack 'V*', _slice($buf, $at->($_), $sector_size) for @difat[0 .. $fat_limit - 1];

  my $follow = sub {
    my ($start, $table) = @_;
    my (@out, %seen);
    my $s = $start;
    while ($s != $END_OF_CHAIN && $s != $FREE_SECTOR && $s < @$table && !$seen{$s}) {
      $seen{$s} = 1;
      push @out, $s;
      $s = $table->[$s];
    }
    return @out;
  };

  my $read_fat = sub {
    my ($start, $size) = @_;
    my $data = join '', map { _slice($buf, $at->($_), $sector_size) } $follow->($start, \@fat);
    return _slice($data, 0, $size);
  };

  my @mini_fat;
  push @mini_fat, unpack 'V*', _slice($buf, $at->($_), $sector_size) for $follow->($mini_fat_start, \@fat);

  # Diretório: entradas de 128 bytes, nome em UTF-16 com o terminador contado no tamanho.
  my @dir_sectors = $follow->($dir_start, \@fat);
  my $dir = $read_fat->($dir_start, @dir_sectors * $sector_size);
  my @entries;
  for (my $off = 0; $off + 128 <= length $dir; $off += 128) {
    my $name_length = _u16($dir, $off + 64);
    next if $name_length == 0;
    push @entries, {
      name => Encode::decode('UTF-16LE', _slice($dir, $off, $name_length > 2 ? $name_length - 2 : 0)),
      type => ord _slice($dir, $off + 66, 1),
      start => _u32($dir, $off + 116),
      size => unpack('Q<', _slice($dir, $off + 120, 8)),
    };
  }

  my ($root) = grep { $_->{type} == 5 } @entries;
  my $mini_stream = $root ? $read_fat->($root->{start}, $root->{size}) : '';
  my $read_mini = sub {
    my ($start, $size) = @_;
    my $data = join '',
      map { _slice($mini_stream, $_ * $mini_sector_size, $mini_sector_size) } $follow->($start, \@mini_fat);
    return _slice($data, 0, $size);
  };

  my %streams;
  for my $entry (grep { $_->{type} == 2 } @entries) {
    $streams{ $entry->{name} } = $entry->{size} < $MINI_STREAM_CUTOFF
      ? $read_mini->($entry->{start}, $entry->{size})
      : $read_fat->($entry->{start}, $entry->{size});
  }
  return \%streams;
}

sub _split_records {
  my ($stream) = @_;
  my @out;
  my $p = 0;
  my $total = length $stream;
  while ($p + 4 <= $total) {
    my ($id, $length) = unpack 'vv', substr($stream, $p, 4);
    last if $p + 4 + $length > $total;
    push @out, [ $id, substr($stream, $p + 4, $length) ];
    $p += 4 + $length;
  }
  return @out;
}

# XLUnicodeString curta, usada em BOUNDSHEET, FORMAT e LABEL.
sub _short_string {
  my ($buf, $offset, $char_count) = @_;
  my $flags = ord _slice($buf, $offset, 1);
  my $start = $offset + 1;
  return $flags & 0x01
    ? Encode::decode('UTF-16LE', _slice($buf, $start, $char_count * 2))
    : Encode::decode('latin1', _slice($buf, $start, $char_count));
}

# Leitor da Shared String Table, que atravessa records CONTINUE.
#
# A armadilha: quando os caracteres de uma string cruzam para o CONTINUE seguinte, o byte de
# flags se repete no início do novo record, e o encoding pode inverter (compressed ↔ UTF-16) no
# meio da mesma string. Quem avança de chunk sem reler esse byte desloca a SST inteira a partir
# da primeira fronteira, e as células saem com o texto errado sem erro nenhum.
sub _sst_new { return { chunks => $_[0], index => 0, offset => 0 } }

sub _sst_exhausted {
  my ($r) = @_;
  my $chunk = $r->{chunks}[ $r->{index} ];
  return $r->{offset} >= (defined $chunk ? length $chunk : 0);
}

sub _sst_advance {
  my ($r) = @_;
  if ($r->{index} + 1 >= @{ $r->{chunks} }) {
    $r->{index} = scalar @{ $r->{chunks} };
    return 0;
  }
  $r->{index}++;
  $r->{offset} = 0;
  return 1;
}

sub _sst_done {
  my ($r) = @_;
  my $count = @{ $r->{chunks} };
  return $r->{index} >= $count || (_sst_exhausted($r) && $r->{index} + 1 >= $count);
}

# Bytes de campo numérico: atravessam a fronteira sem reler o byte de flags.
sub _sst_take {
  my ($r, $n) = @_;
  my $out = '';
  my $left = $n;
  while ($left > 0) {
    last if _sst_exhausted($r) && !_sst_advance($r);
    my $chunk = $r->{chunks}[ $r->{index} ];
    my $size = _min($left, length($chunk) - $r->{offset});
    $out .= substr $chunk, $r->{offset}, $size;
    $r->{offset} += $size;
    $left -= $size;
  }
  $out .= "\0" x ($n - length $out) if length $out < $n;
  return $out;
}

# XLUnicodeRichExtendedString.
sub _sst_next {
  my ($r) = @_;
  _sst_advance($r) if _sst_exhausted($r);
  my $char_count = unpack 'v', _sst_take($r, 2);
  my $flags = ord _sst_take($r, 1);
  my $wide = $flags & 0x01;
  my $run_count = $flags & 0x08 ? unpack('v', _sst_take($r, 2)) : 0;
  my $ext_size = $flags & 0x04 ? unpack('V', _sst_take($r, 4)) : 0;

  my $text = '';
  my $left = $char_count;
  while ($left > 0) {
    if (_sst_exhausted($r)) {
      last unless _sst_advance($r);
      $flags = ord _sst_take($r, 1);
      $wide = $flags & 0x01;
    }
    my $chunk = $r->{chunks}[ $r->{index} ];
    my $bytes_per_char = $wide ? 2 : 1;
    my $count = _min($left, int((length($chunk) - $r->{offset}) / $bytes_per_char));
    if ($count == 0) {
      $r->{offset} = length $chunk;
      next;
    }
    my $slice = substr $chunk, $r->{offset}, $count * $bytes_per_char;
    # "compressed" no BIFF8 é o byte baixo do UTF-16: latin1, não cp1252.
    $text .= Encode::decode($wide ? 'UTF-16LE' : 'latin1', $slice);
    $r->{offset} += $count * $bytes_per_char;
    $left -= $count;
  }
  _sst_take($r, $run_count * 4 + $ext_size);
  return $text;
}

sub _decode_rk {
  my ($rk) = @_;
  my $value;
  if ($rk & 0x02) {
    my $signed = $rk >= 2**31 ? $rk - 2**32 : $rk;
    $value = POSIX::floor($signed / 4);
  } else {
    $value = unpack 'd<', pack('VV', 0, $rk & 0xfffffffc);
  }
  return $rk & 0x01 ? $value / 100 : $value;
}

# Serial do Excel → ISO. O +1 abaixo de 61 compensa o 29/02/1900, que o Excel conta e não existe.
sub _serial_to_iso_date {
  my ($serial) = @_;
  my $adjusted = $serial < 61 ? $serial + 1 : $serial;
  my $milliseconds = POSIX::floor(($adjusted - 25569) * 86400000 + 0.5);
  return POSIX::strftime('%Y-%m-%d', gmtime POSIX::floor($milliseconds / 1000));
}

# Devolve [ { name => ..., rows => [ [célula, ...], ... ] }, ... ]. Célula é texto, número ou
# undef; número em célula com formato de data já sai como `aaaa-mm-dd`.
sub parse_workbook {
  my ($workbook) = @_;
  my @records = _split_records($workbook);

  my (@bound_sheets, %formats, @xf_format_index, @shared_strings);
  for (my $i = 0; $i < @records; $i++) {
    my ($id, $data) = @{ $records[$i] };
    if ($id == $RECORD{BOUNDSHEET}) {
      push @bound_sheets, { position => _u32($data, 0), name => _short_string($data, 7, ord _slice($data, 6, 1)) };
    } elsif ($id == $RECORD{FORMAT}) {
      $formats{ _u16($data, 0) } = _short_string($data, 4, _u16($data, 2));
    } elsif ($id == $RECORD{XF}) {
      push @xf_format_index, _u16($data, 2);
    } elsif ($id == $RECORD{SST}) {
      my @chunks = (_slice($data, 8, length $data));
      my $j = $i + 1;
      push @chunks, $records[ $j++ ][1] while $j < @records && $records[$j][0] == $RECORD{CONTINUE};
      my $unique = _u32($data, 4);
      my $reader = _sst_new(\@chunks);
      @shared_strings = ();
      for (my $k = 0; $k < $unique && !_sst_done($reader); $k++) {
        push @shared_strings, _sst_next($reader);
      }
    }
  }

  my $is_date_cell = sub {
    my ($xf_index) = @_;
    my $format_index = $xf_format_index[$xf_index];
    return 0 unless defined $format_index;
    return 1 if $BUILTIN_DATE_FORMATS{$format_index};
    my $pattern = $formats{$format_index};
    return 0 unless defined $pattern;
    $pattern =~ s/\[[^\]]*\]//g;
    return $pattern =~ /[dmy]/i && $pattern =~ m{[/\-.]};
  };
  my $number_cell = sub {
    my ($value, $xf_index) = @_;
    return $is_date_cell->($xf_index) ? _serial_to_iso_date($value) : $value;
  };

  my @sheets;
  for my $sheet (@bound_sheets) {
    my @rows;
    my $p = $sheet->{position};
    my $total = length $workbook;
    while ($p + 4 <= $total) {
      my ($id, $length) = unpack 'vv', substr($workbook, $p, 4);
      last if $p + 4 + $length > $total;
      my $data = substr $workbook, $p + 4, $length;
      $p += 4 + $length;
      last if $id == $RECORD{EOF};

      my ($row, $col) = length $data >= 4 ? unpack('vv', $data) : (0, 0);
      if ($id == $RECORD{LABELSST}) {
        $rows[$row][$col] = $shared_strings[ _u32($data, 6) ] // '';
      } elsif ($id == $RECORD{LABEL}) {
        $rows[$row][$col] = _short_string($data, 8, _u16($data, 6));
      } elsif ($id == $RECORD{RK}) {
        $rows[$row][$col] = $number_cell->(_decode_rk(_u32($data, 6)), _u16($data, 4));
      } elsif ($id == $RECORD{NUMBER}) {
        $rows[$row][$col] = $number_cell->(unpack('d<', _slice($data, 6, 8)), _u16($data, 4));
      } elsif ($id == $RECORD{MULRK}) {
        my $count = int((length($data) - 6) / 6);
        for my $k (0 .. $count - 1) {
          $rows[$row][ $col + $k ] = $number_cell->(_decode_rk(_u32($data, 6 + $k * 6)), _u16($data, 4 + $k * 6));
        }
      }
    }
    push @sheets, { name => $sheet->{name}, rows => \@rows };
  }
  return \@sheets;
}

sub read_xls {
  my ($bytes) = @_;
  my $streams = read_cfb_streams($bytes);
  my $workbook = $streams->{Workbook} // $streams->{Book};
  die 'stream Workbook ausente; streams: ' . join(', ', sort keys %$streams) . "\n" unless defined $workbook;
  return parse_workbook($workbook);
}

1;
