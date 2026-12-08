#!/usr/bin/env bash
# Laboratório descartável, parte 2 da Inquiry-0040: mede o que a parte 1 deixou como "não medido".
# Mesma imagem e mesma tabela mínima do lab-gap-lock.sh. Container próprio, em tmpfs, removido na saída.
# O programa Node do E14 vai embutido no fim e é gravado no diretório de saída antes de rodar.
# Uso: lab-0040b.sh <diretório de saída, fora do repositório> <raiz do repositório (para resolver mysql2)>
set -u

OUT=${1:?diretório de saída}
REPO=${2:?raiz do repositório}
C=core-api-investigacao-0040b
IMG=mysql@sha256:c36050afdca850f23cef85703f84c7531a5ae155a11b5ee1c60acb09937c4084
PW=investigacao-descartavel
PORT=33940
HOLD=1.0

mkdir -p "$OUT"
cleanup() { docker rm -f "$C" >/dev/null 2>&1; }
trap cleanup EXIT
cleanup

docker run -d --name "$C" --tmpfs /var/lib/mysql -p "127.0.0.1:$PORT:3306" \
  -e MYSQL_ROOT_PASSWORD="$PW" -e MYSQL_DATABASE=lab "$IMG" >/dev/null || exit 1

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
wipe() { q -e "DELETE FROM fin_cedente_accounts"; }

# Uma sessão. $1=idioma $2=isolamento $3=id $4=número da conta (chave natural) $5=arquivo de saída
#   locked   : o save atual        — SELECT ... FOR UPDATE, depois INSERT
#   plain    : leitura SEM trava   — SELECT, depois INSERT
#   direct   : INSERT direto       — sem leitura
#   updfirst : UPDATE, depois INSERT (o "tenta atualizar, senão insere")
session() {
  local kind=$1 iso=$2 id=$3 acct=$4 out=$5 body
  local ins="INSERT INTO fin_cedente_accounts (id, bank_code, agency, account_number, account_digit, convenio, document, status, next_nsa) VALUES ('$id', '237', '4321', '$acct', '7', '920001', '00000000000000', 'Active', 1);"
  case $kind in
    locked) body="SELECT id FROM fin_cedente_accounts WHERE id = '$id' LIMIT 1 FOR UPDATE; DO SLEEP($HOLD); $ins" ;;
    plain) body="SELECT id FROM fin_cedente_accounts WHERE id = '$id' LIMIT 1; DO SLEEP($HOLD); $ins DO SLEEP(0.3);" ;;
    direct) body="DO SLEEP(0.2); $ins DO SLEEP($HOLD);" ;;
    updfirst) body="UPDATE fin_cedente_accounts SET nickname = 'x' WHERE id = '$id'; DO SLEEP($HOLD); $ins" ;;
    *) echo "idioma desconhecido: $kind" >&2; return 1 ;;
  esac
  q >"$out" 2>&1 <<SQL &
SET SESSION TRANSACTION ISOLATION LEVEL $iso;
START TRANSACTION;
$body
COMMIT;
SELECT 'OK';
SQL
}

SEQ=0
# Uma rodada de n sessões simultâneas. $1=idioma $2=isolamento $3=n $4=tag $5=distinct|same $6=arquivo de data_locks (opcional)
round() {
  local kind=$1 iso=$2 n=$3 tag=$4 keys=$5 snapshot=${6:-} before after i acct
  before=$(deadlocks)
  rm -f "$OUT/$tag".s*.out
  SEQ=$((SEQ + 1))
  for i in $(seq 1 "$n"); do
    if [ "$keys" = same ]; then acct=$(printf '77%06d' "$SEQ"); else acct=$(printf '9%03d%04d' "$SEQ" "$i"); fi
    session "$kind" "$iso" "$(uuid)" "$acct" "$OUT/$tag.s$i.out"
  done
  if [ -n "$snapshot" ]; then
    sleep 0.6
    q -e "SELECT ENGINE_TRANSACTION_ID, INDEX_NAME, LOCK_TYPE, LOCK_MODE, LOCK_STATUS, LOCK_DATA FROM performance_schema.data_locks WHERE OBJECT_NAME='fin_cedente_accounts' ORDER BY 1, 3" >"$snapshot" 2>&1
  fi
  wait
  after=$(deadlocks)
  echo "ok=$(cat "$OUT/$tag".s*.out | grep -c '^OK$') e1213=$(cat "$OUT/$tag".s*.out | grep -c 'ERROR 1213') e1062=$(cat "$OUT/$tag".s*.out | grep -c 'ERROR 1062') outros=$(cat "$OUT/$tag".s*.out | grep 'ERROR' | grep -vc 'ERROR 1213\|ERROR 1062') metric=+$((after - before))"
}

scenario() {
  local title=$1 kind=$2 iso=$3 n=$4 tag=$5 keys=$6 rounds=$7 r
  echo
  echo "== $title ($rounds rodadas) =="
  for r in $(seq 1 "$rounds"); do
    wipe
    if [ "$r" = 1 ]; then
      echo "rodada $r: $(round "$kind" "$iso" "$n" "$tag" "$keys" "$OUT/$tag-data-locks.txt")"
    else
      echo "rodada $r: $(round "$kind" "$iso" "$n" "$tag" "$keys")"
    fi
  done
  echo "--- data_locks durante a espera (rodada 1): trx, índice, tipo, modo, status, dado"
  cat "$OUT/$tag-data-locks.txt"
}

echo
echo "== E6: retry SINCRONIZADO do save atual, 8 contas novas, tabela vazia, REPEATABLE READ (15 ensaios) =="
echo "   Cada rodada relança juntas, com os MESMOS ids, as vítimas da rodada anterior."
E6_TRIALS=15
exhausted_total=0
rounds_total=0
for t in $(seq 1 "$E6_TRIALS"); do
  wipe
  pending=()
  for i in $(seq 1 8); do pending+=("$(uuid)"); done
  per_round=""
  committed=0
  after3=""
  r=0
  while [ "${#pending[@]}" -gt 0 ] && [ "$r" -lt 9 ]; do
    r=$((r + 1))
    rm -f "$OUT"/e6.*.out
    for id in "${pending[@]}"; do
      session locked 'REPEATABLE READ' "$id" "6${id:0:7}" "$OUT/e6.$id.out"
    done
    wait
    next=()
    wrote=0
    for id in "${pending[@]}"; do
      if grep -q '^OK$' "$OUT/e6.$id.out"; then wrote=$((wrote + 1)); else next+=("$id"); fi
    done
    committed=$((committed + wrote))
    per_round="$per_round $wrote"
    pending=("${next[@]+"${next[@]}"}")
    [ "$r" = 3 ] && after3=${#pending[@]}
  done
  [ -z "$after3" ] && after3=0
  exhausted_total=$((exhausted_total + after3))
  rounds_total=$((rounds_total + r))
  echo "ensaio $t: gravadas por rodada =$per_round | sem gravar após 3 rodadas = $after3 | rodadas até todas = $r"
done
echo "E6 resumo: esgotariam 3 tentativas, em média = $(awk "BEGIN{printf \"%.2f\", $exhausted_total/$E6_TRIALS}") de 8; rodadas até todas, em média = $(awk "BEGIN{printf \"%.2f\", $rounds_total/$E6_TRIALS}")"

scenario "E7: INSERT direto (sem leitura), 8 contas novas distintas, REPEATABLE READ" direct 'REPEATABLE READ' 8 e7 distinct 10
scenario "E8: leitura SEM trava e depois INSERT, 8 contas novas distintas, REPEATABLE READ" plain 'REPEATABLE READ' 8 e8 distinct 10
scenario "E9: UPDATE primeiro e depois INSERT, 8 contas novas distintas, REPEATABLE READ" updfirst 'REPEATABLE READ' 8 e9 distinct 10
scenario "E10: save atual, 8 criações da MESMA chave natural, REPEATABLE READ" locked 'REPEATABLE READ' 8 e10 same 5
scenario "E11: save atual em READ COMMITTED, 8 criações da MESMA chave natural" locked 'READ COMMITTED' 8 e11 same 10
scenario "E12: INSERT direto, 8 criações da MESMA chave natural, REPEATABLE READ" direct 'REPEATABLE READ' 8 e12 same 10
scenario "E13: leitura SEM trava e depois INSERT, 8 criações da MESMA chave natural, REPEATABLE READ" plain 'REPEATABLE READ' 8 e13 same 10

echo
echo "== E14: políticas de retry com o tempo NATURAL do driver (mysql2, pool de 8), tabela esvaziada por DELETE a cada iteração =="
cat >"$OUT/lab-0040b-retry.mjs" <<'NODE_PROGRAM'
// E14 da Inquiry-0040: mede idiomas de gravação e políticas de retry com o tempo natural do driver.
// Não importa código do repositório: reproduz o que o `save` e o `withDeadlockRetry` executam.
// Uso: node lab-0040b-retry.mjs <raiz do repositório>   (só para resolver o pacote mysql2)
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import process from 'node:process';

const repoRoot = process.argv[2];
if (repoRoot === undefined) throw new Error('informe a raiz do repositório');
const require = createRequire(`${repoRoot}/package.json`);
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: '127.0.0.1',
  port: Number(process.env.LAB_MYSQL_PORT),
  user: 'root',
  password: process.env.LAB_MYSQL_PW,
  database: 'lab',
  connectionLimit: 8,
});

const INSERT_SQL =
  'INSERT INTO fin_cedente_accounts (id, bank_code, agency, account_number, account_digit, convenio, document, status, next_nsa) ' +
  "VALUES (?, '237', '4321', ?, '7', '920001', '00000000000000', 'Active', 1)";

let accountSeq = 0;
const newAccount = () => {
  accountSeq += 1;
  return { id: randomUUID(), number: `8${String(accountSeq).padStart(9, '0')}` };
};

const inTransaction = async (isolation, body) => {
  const conn = await pool.getConnection();
  try {
    if (isolation !== null) await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
    await conn.beginTransaction();
    await body(conn);
    await conn.commit();
  } catch (cause) {
    await conn.rollback().catch(() => undefined);
    throw cause;
  } finally {
    conn.release();
  }
};

const IDIOMS = {
  'save atual (FOR UPDATE + INSERT), RR': async (account) =>
    inTransaction(null, async (conn) => {
      const [rows] = await conn.execute(
        'SELECT id FROM fin_cedente_accounts WHERE id = ? LIMIT 1 FOR UPDATE',
        [account.id],
      );
      if (rows.length === 0) await conn.execute(INSERT_SQL, [account.id, account.number]);
    }),
  'save atual em READ COMMITTED': async (account) =>
    inTransaction('READ COMMITTED', async (conn) => {
      const [rows] = await conn.execute(
        'SELECT id FROM fin_cedente_accounts WHERE id = ? LIMIT 1 FOR UPDATE',
        [account.id],
      );
      if (rows.length === 0) await conn.execute(INSERT_SQL, [account.id, account.number]);
    }),
  'leitura sem trava + INSERT, RR': async (account) =>
    inTransaction(null, async (conn) => {
      const [rows] = await conn.execute('SELECT id FROM fin_cedente_accounts WHERE id = ? LIMIT 1', [
        account.id,
      ]);
      if (rows.length === 0) await conn.execute(INSERT_SQL, [account.id, account.number]);
    }),
  'INSERT direto, RR': async (account) =>
    inTransaction(null, async (conn) => {
      await conn.execute(INSERT_SQL, [account.id, account.number]);
    }),
};

const fixed = (attempt) => 25 * attempt;
const fullJitter = (attempt) => Math.random() * 50 * attempt;
const expoJitter = (attempt) => Math.random() * 25 * 2 ** attempt;

const POLICIES = {
  'sem retry (1 execução)': { maxAttempts: 1, delayMsFor: fixed },
  'atual: 3 execuções, 25/50 ms fixos': { maxAttempts: 3, delayMsFor: fixed },
  '3 execuções, jitter total (0 a 50·n ms)': { maxAttempts: 3, delayMsFor: fullJitter },
  '5 execuções, 25·n ms fixos': { maxAttempts: 5, delayMsFor: fixed },
  '5 execuções, jitter total (0 a 50·n ms)': { maxAttempts: 5, delayMsFor: fullJitter },
  '8 execuções, 25·n ms fixos': { maxAttempts: 8, delayMsFor: fixed },
  '8 execuções, jitter exponencial (0 a 25·2^n ms)': { maxAttempts: 8, delayMsFor: expoJitter },
};

const isDeadlock = (cause) => cause?.errno === 1213;

const withRetry = async (operation, policy, counters) => {
  let attempt = 1;
  for (;;) {
    try {
      return await operation();
    } catch (cause) {
      if (!isDeadlock(cause)) throw cause;
      counters.deadlocksSeen += 1;
      if (attempt >= policy.maxAttempts) throw cause;
      await sleep(policy.delayMsFor(attempt));
      attempt += 1;
    }
  }
};

const deadlockMetric = async () => {
  const [rows] = await pool.query(
    "SELECT COUNT AS n FROM information_schema.INNODB_METRICS WHERE NAME = 'lock_deadlocks'",
  );
  return Number(rows[0].n);
};

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

const measure = async (idiomName, policyName, k, iterations) => {
  const idiom = IDIOMS[idiomName];
  const policy = POLICIES[policyName];
  const counters = { deadlocksSeen: 0 };
  let redIterations = 0;
  let exhaustedSaves = 0;
  let otherErrors = 0;
  const wallMs = [];
  const before = await deadlockMetric();

  for (let i = 0; i < iterations; i += 1) {
    await pool.query('DELETE FROM fin_cedente_accounts');
    const accounts = Array.from({ length: k }, newAccount);
    const startedAt = performance.now();
    const results = await Promise.allSettled(
      accounts.map(async (account) => withRetry(async () => idiom(account), policy, counters)),
    );
    wallMs.push(performance.now() - startedAt);
    const failed = results.filter((r) => r.status === 'rejected');
    const exhausted = failed.filter((r) => isDeadlock(r.reason)).length;
    exhaustedSaves += exhausted;
    otherErrors += failed.length - exhausted;
    if (failed.length > 0) redIterations += 1;
  }

  const after = await deadlockMetric();
  wallMs.sort((a, b) => a - b);
  return {
    idiomName,
    policyName,
    k,
    iterations,
    redIterations,
    exhaustedSaves,
    otherErrors,
    deadlocks: after - before,
    p50: percentile(wallMs, 0.5),
    p95: percentile(wallMs, 0.95),
    max: wallMs[wallMs.length - 1],
  };
};

const report = (r) => {
  const pct = ((100 * r.redIterations) / r.iterations).toFixed(1);
  process.stdout.write(
    `k=${String(r.k)} | ${r.idiomName} | ${r.policyName} | vermelhas ${String(r.redIterations)}/${String(r.iterations)} (${pct} %)` +
      ` | saves esgotados ${String(r.exhaustedSaves)} | outros erros ${String(r.otherErrors)}` +
      ` | deadlocks ${String(r.deadlocks)} (${(r.deadlocks / r.iterations).toFixed(2)} por iteração)` +
      ` | tempo p50 ${r.p50.toFixed(0)} ms, p95 ${r.p95.toFixed(0)} ms, máx ${r.max.toFixed(0)} ms\n`,
  );
};

const ITERATIONS = 300;
const SAVE_NOW = 'save atual (FOR UPDATE + INSERT), RR';

process.stdout.write(`-- A. O save atual sob cada política de retry (${String(ITERATIONS)} iterações cada)\n`);
for (const k of [8, 6, 2]) {
  for (const policyName of Object.keys(POLICIES)) {
    report(await measure(SAVE_NOW, policyName, k, ITERATIONS));
  }
}

process.stdout.write(`-- B. Os outros idiomas, SEM retry (${String(ITERATIONS)} iterações cada)\n`);
for (const k of [8, 2]) {
  for (const idiomName of Object.keys(IDIOMS)) {
    if (idiomName === SAVE_NOW) continue;
    report(await measure(idiomName, 'sem retry (1 execução)', k, ITERATIONS));
  }
}

await pool.end();
NODE_PROGRAM
LAB_MYSQL_PW="$PW" LAB_MYSQL_PORT="$PORT" node "$OUT/lab-0040b-retry.mjs" "$REPO"

echo
echo "FIM"
