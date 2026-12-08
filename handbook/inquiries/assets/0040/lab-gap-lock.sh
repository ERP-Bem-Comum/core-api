#!/usr/bin/env bash
# Laboratório descartável: reproduz o `save` da conta cedente (SELECT ... FOR UPDATE pela PK e
# depois INSERT) contra MySQL 8.4, numa tabela mínima com os mesmos dois índices únicos.
# Não toca a infra de dev nem a de teste do projeto: container próprio, sem porta publicada.
set -u

OUT=${1:?diretório de saída}
C=core-api-investigacao-mysql
IMG=mysql@sha256:c36050afdca850f23cef85703f84c7531a5ae155a11b5ee1c60acb09937c4084
PW=investigacao-descartavel
HOLD=1.5

mkdir -p "$OUT"
cleanup() { docker rm -f "$C" >/dev/null 2>&1; }
trap cleanup EXIT
cleanup

docker run -d --name "$C" --tmpfs /var/lib/mysql -e MYSQL_ROOT_PASSWORD="$PW" -e MYSQL_DATABASE=lab "$IMG" >/dev/null || exit 1

q() { docker exec -i -e MYSQL_PWD="$PW" "$C" mysql -uroot -N -B lab "$@"; }

until q -e 'SELECT 1' >/dev/null 2>&1; do sleep 1; done
sleep 2
until q -e 'SELECT 1' >/dev/null 2>&1; do sleep 1; done

q <<'SQL'
CREATE TABLE fin_cedente_accounts (
  id varchar(36) COLLATE utf8mb4_bin NOT NULL,
  bank_code varchar(8) NOT NULL,
  agency varchar(12) NOT NULL,
  account_number varchar(20) NOT NULL,
  account_digit varchar(4) NOT NULL,
  convenio varchar(30) NOT NULL,
  document varchar(20) NOT NULL,
  status varchar(8) NOT NULL,
  natural_key_slot varchar(36) COLLATE utf8mb4_bin NOT NULL DEFAULT 'LIVE',
  next_nsa int NOT NULL,
  nickname varchar(120),
  PRIMARY KEY (id),
  UNIQUE KEY fin_cedente_accounts_natural_key_uq (bank_code, agency, account_number, account_digit, natural_key_slot)
) ENGINE=InnoDB;
SQL

echo "versao_e_isolamento: $(q -e 'SELECT @@version, @@global.transaction_isolation, @@innodb_deadlock_detect')"

deadlocks() { q -e "SELECT COUNT FROM information_schema.INNODB_METRICS WHERE NAME='lock_deadlocks'"; }
uuid() { cat /proc/sys/kernel/random/uuid; }

SEQ=0
# Uma sessão que faz o que o `save` faz para conta NOVA. $1=isolamento  $2=arquivo de saída
create_session() {
  local iso=$1 out=$2 id acct
  id=$(uuid)
  SEQ=$((SEQ + 1))
  acct=$(printf '99%06d' "$SEQ")
  q >"$out" 2>&1 <<SQL &
SET SESSION TRANSACTION ISOLATION LEVEL $iso;
START TRANSACTION;
SELECT id FROM fin_cedente_accounts WHERE id = '$id' LIMIT 1 FOR UPDATE;
DO SLEEP($HOLD);
INSERT INTO fin_cedente_accounts (id, bank_code, agency, account_number, account_digit, convenio, document, status, next_nsa)
VALUES ('$id', '237', '4321', '$acct', '7', '920001', '00000000000000', 'Active', 1);
COMMIT;
SELECT 'OK';
SQL
}

# Uma rodada: N criações simultâneas. Imprime "ok=<n> vitimas=<n> metric=+<n>".
round() {
  local iso=$1 n=$2 tag=$3 snapshot=${4:-} before after ok dead i
  before=$(deadlocks)
  rm -f "$OUT/$tag".s*.out
  for i in $(seq 1 "$n"); do create_session "$iso" "$OUT/$tag.s$i.out"; done
  if [ -n "$snapshot" ]; then
    sleep 0.9
    q -e "SELECT ENGINE_TRANSACTION_ID, INDEX_NAME, LOCK_TYPE, LOCK_MODE, LOCK_STATUS, LOCK_DATA FROM performance_schema.data_locks WHERE OBJECT_NAME='fin_cedente_accounts' ORDER BY 1, 3" >"$snapshot" 2>&1
  fi
  wait
  after=$(deadlocks)
  ok=$(cat "$OUT/$tag".s*.out | grep -c '^OK$')
  dead=$(cat "$OUT/$tag".s*.out | grep -c 'ERROR 1213')
  echo "ok=$ok vitimas=$dead metric=+$((after - before))"
}

reset_own() { q -e "DELETE FROM fin_cedente_accounts WHERE agency='4321'"; }

fill() {
  local n=$1
  q -e "DELETE FROM fin_cedente_accounts"
  [ "$n" -gt 0 ] || return 0
  q <<SQL
SET SESSION cte_max_recursion_depth = 100000;
INSERT INTO fin_cedente_accounts (id, bank_code, agency, account_number, account_digit, convenio, document, status, next_nsa)
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < $n)
SELECT LOWER(CONCAT(HEX(RANDOM_BYTES(4)), '-', HEX(RANDOM_BYTES(2)), '-4', SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-a', SUBSTR(HEX(RANDOM_BYTES(2)), 2), '-', HEX(RANDOM_BYTES(6)))),
       '237', '0001', LPAD(n, 8, '0'), '1', '000000', '00000000000000', 'Active', 1
FROM s;
SQL
}

echo
echo "== E1: 2 criações simultâneas, tabela vazia, REPEATABLE READ (10 rodadas) =="
for r in $(seq 1 10); do
  reset_own
  if [ "$r" = 1 ]; then echo "rodada $r: $(round 'REPEATABLE READ' 2 e1 "$OUT/e1-data-locks.txt")"; else echo "rodada $r: $(round 'REPEATABLE READ' 2 e1)"; fi
done
echo "--- data_locks durante a espera (rodada 1): trx, índice, tipo, modo, status, dado"
cat "$OUT/e1-data-locks.txt"
q -e 'SHOW ENGINE INNODB STATUS' >"$OUT/e1-innodb-status.txt" 2>&1

echo
echo "== E2: 8 criações simultâneas, tabela vazia, REPEATABLE READ (10 rodadas) =="
for r in $(seq 1 10); do reset_own; echo "rodada $r: $(round 'REPEATABLE READ' 8 e2)"; done

echo
echo "== E3: 8 criações simultâneas, tabela vazia, READ COMMITTED (10 rodadas) =="
for r in $(seq 1 10); do
  reset_own
  if [ "$r" = 1 ]; then echo "rodada $r: $(round 'READ COMMITTED' 8 e3 "$OUT/e3-data-locks.txt")"; else echo "rodada $r: $(round 'READ COMMITTED' 8 e3)"; fi
done
echo "--- data_locks durante a espera (rodada 1)"
cat "$OUT/e3-data-locks.txt"

echo
echo "== E4: 8 criações simultâneas com N linhas pré-existentes de id aleatório, REPEATABLE READ (15 rodadas por N) =="
for n in 10 100 1000 10000; do
  fill "$n"
  total=0
  rounds_hit=0
  for r in $(seq 1 15); do
    reset_own
    res=$(round 'REPEATABLE READ' 8 "e4-$n")
    v=${res#*vitimas=}; v=${v%% *}
    total=$((total + v))
    [ "$v" -gt 0 ] && rounds_hit=$((rounds_hit + 1))
  done
  echo "N=$n: rodadas com deadlock=$rounds_hit/15, vítimas no total=$total de $((15 * 8)) criações"
done

echo
echo "== E5 (controle): 2 saves simultâneos da MESMA conta já existente (caminho do UPDATE), REPEATABLE READ (10 rodadas) =="
fill 0
ID=$(uuid)
q -e "INSERT INTO fin_cedente_accounts (id, bank_code, agency, account_number, account_digit, convenio, document, status, next_nsa) VALUES ('$ID','237','4321','99000000','7','920001','00000000000000','Active',1)"
for r in $(seq 1 10); do
  before=$(deadlocks)
  for i in 1 2; do
    q >"$OUT/e5.s$i.out" 2>&1 <<SQL &
START TRANSACTION;
SELECT id FROM fin_cedente_accounts WHERE id = '$ID' LIMIT 1 FOR UPDATE;
DO SLEEP($HOLD);
UPDATE fin_cedente_accounts SET nickname = 'sessao $i rodada $r' WHERE id = '$ID';
COMMIT;
SELECT 'OK';
SQL
  done
  wait
  echo "rodada $r: ok=$(cat "$OUT"/e5.s*.out | grep -c '^OK$') vitimas=$(cat "$OUT"/e5.s*.out | grep -c 'ERROR 1213') metric=+$(($(deadlocks) - before))"
done

echo
echo "FIM"
