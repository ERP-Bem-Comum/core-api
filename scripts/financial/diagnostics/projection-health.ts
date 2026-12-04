import process from 'node:process';

import { createConnection, type RowDataPacket } from 'mysql2/promise';

const TAG = '[projection-health] ';

type Counted = RowDataPacket & { readonly n: number };
type Aged = RowDataPacket & { readonly n: number; readonly ageSeconds: number | null };

const pad = (label: string): string => label.padEnd(38);

const main = async (): Promise<number> => {
  const url = process.env['FINANCIAL_DATABASE_URL'];
  if (url === undefined || url.trim() === '') {
    process.stderr.write(`${TAG}FINANCIAL_DATABASE_URL é obrigatório\n`);
    return 2;
  }

  const conn = await createConnection(url);
  const one = async <T extends RowDataPacket>(sql: string): Promise<T> => {
    const [rows] = await conn.query<T[]>(sql);
    const first = rows[0];
    if (first === undefined) throw new Error(`consulta sem linha: ${sql}`);
    return first;
  };

  try {
    const pending = await one<Aged>(`SELECT COUNT(*) AS n,
              TIMESTAMPDIFF(SECOND, MIN(occurred_at), NOW()) AS ageSeconds
         FROM fin_outbox WHERE processed_at IS NULL`);

    const dead = await one<Aged>(`SELECT COUNT(*) AS n,
              TIMESTAMPDIFF(SECOND, MAX(failed_at), NOW()) AS ageSeconds
         FROM fin_outbox_dead_letter`);

    const view = await one<Aged>(`SELECT COUNT(*) AS n,
              TIMESTAMPDIFF(SECOND, MAX(updated_at), NOW()) AS ageSeconds
         FROM fin_payable_view`);

    const source = await one<Counted>(`SELECT COUNT(*) AS n
         FROM fin_payables p INNER JOIN fin_documents d ON d.id = p.document_id`);

    const missing = await one<Counted>(`SELECT COUNT(*) AS n
         FROM fin_payables p
         INNER JOIN fin_documents d ON d.id = p.document_id
         LEFT JOIN fin_payable_view v ON v.payable_id = p.id
        WHERE v.payable_id IS NULL`);

    const orphan = await one<Counted>(`SELECT COUNT(*) AS n
         FROM fin_payable_view v
         LEFT JOIN fin_payables p ON p.id = v.payable_id
        WHERE p.id IS NULL`);

    const hours = (s: number | null): string =>
      s === null ? '—' : `${(s / 3600).toFixed(1)}h atrás`;

    process.stdout.write(`\n${TAG}fin_payable_view ← fin_outbox\n\n`);
    process.stdout.write(`  ${pad('eventos pendentes na fila')}${String(pending.n)}\n`);
    process.stdout.write(`  ${pad('  mais antigo ocorreu')}${hours(pending.ageSeconds)}\n`);
    process.stdout.write(`  ${pad('eventos mortos (DLQ)')}${String(dead.n)}\n`);
    process.stdout.write(`  ${pad('  último morreu')}${hours(dead.ageSeconds)}\n\n`);
    process.stdout.write(`  ${pad('linhas na projeção')}${String(view.n)}\n`);
    process.stdout.write(`  ${pad('  última escrita')}${hours(view.ageSeconds)}\n`);
    process.stdout.write(`  ${pad('payables na fonte')}${String(source.n)}\n`);
    process.stdout.write(`  ${pad('faltando na projeção')}${String(missing.n)}\n`);
    process.stdout.write(`  ${pad('órfãs na projeção')}${String(orphan.n)}\n\n`);

    const problems: string[] = [];
    if (missing.n > 0)
      problems.push(
        `${String(missing.n)} payable(s) da fonte sem linha na projeção — rode o backfill (idempotente): pnpm run job:financial:payable-view-backfill`,
      );
    if (orphan.n > 0)
      problems.push(
        `${String(orphan.n)} linha(s) órfã(s) na projeção — a fonte foi deletada e a view não acompanhou (não há FK). Precisa de limpeza manual.`,
      );
    if (dead.n > 0)
      problems.push(
        `${String(dead.n)} evento(s) na dead-letter — nunca foram projetados. Investigue fin_outbox_dead_letter.last_error.`,
      );
    if (pending.n > 0 && pending.ageSeconds !== null && pending.ageSeconds > 3600)
      problems.push(
        `fila parada: o evento mais antigo espera há ${hours(pending.ageSeconds)} — o worker payable-view-projection provavelmente não está rodando.`,
      );

    if (problems.length > 0) {
      process.stdout.write(`${TAG}DIVERGÊNCIA:\n`);
      for (const p of problems) process.stdout.write(`  • ${p}\n`);
      return 3;
    }

    if (pending.n === 0 && (view.ageSeconds === null || view.ageSeconds > 86_400)) {
      process.stdout.write(
        `${TAG}INDETERMINADO: fila vazia e nenhuma escrita na projeção nas últimas 24h.\n` +
          `  Isso é compatível com "em dia, sem movimento" E com "worker morto". Nenhuma consulta\n` +
          `  distingue os dois — falta heartbeat no worker. Confirme pelo processo/log da task.\n`,
      );
      return 4;
    }

    process.stdout.write(`${TAG}SAUDÁVEL: fila em dia, projeção sem divergência.\n`);
    return 0;
  } finally {
    await conn.end();
  }
};

main().then(
  (code) => {
    process.exit(code);
  },
  (cause: unknown) => {
    process.stderr.write(`${TAG}erro: ${String(cause)}\n`);
    process.exit(1);
  },
);
