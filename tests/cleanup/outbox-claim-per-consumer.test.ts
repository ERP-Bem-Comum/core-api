import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { PROJECT_ROOT, walkFiles, readSource, isCommentLine } from '../support/source-scan.ts';
import { join } from 'node:path';

/** Linhas de CÓDIGO de um arquivo — comentário não conta como uso (nem como violação). */
const codeLines = (rel: string): readonly string[] =>
  readSource(rel)
    .split('\n')
    .filter((l) => !isCommentLine(l));

/**
 * Consumidores de outbox, identificados por USO e não por caminho: quem declara `withPendingBatch`
 * consome.
 */
const outboxConsumers = (): readonly string[] =>
  walkFiles(join(PROJECT_ROOT, 'src/modules'), { ext: '.ts' }).filter((rel) =>
    codeLines(rel).some((l) => l.includes('withPendingBatch')),
  );

describe('OUTBOX-CLAIM — pendência é por consumidor, e a origem nunca é apagada', () => {
  it('a varredura encontra os consumidores (guarda contra verde por vacuidade)', () => {
    const found = outboxConsumers();
    assert.ok(
      found.length >= 5,
      `esperado 5+ consumidores de outbox, encontrado ${found.length}: ${found.join(', ')}`,
    );
  });

  it('todo consumidor decide pendência contra o progresso do consumidor', () => {
    const offenders = outboxConsumers().filter((rel) => {
      const code = codeLines(rel).join('\n');
      return !code.includes('eventosProcessados') && !code.includes('createInMemoryProgressStore');
    });
    assert.deepEqual(
      offenders,
      [],
      'Consumidor de outbox que não consulta o progresso por consumidor — ele decide pendência ' +
        'pelo estado GLOBAL da linha, e sob dois consumidores isso vira fila em vez de fanout, ' +
        `perdendo evento em silêncio (#800, #824): ${offenders.join(', ')}`,
    );
  });

  it('nenhum consumidor apaga a linha de origem do outbox', () => {
    const offenders: string[] = [];
    for (const rel of outboxConsumers()) {
      for (const [i, line] of codeLines(rel).entries()) {
        const deletesOutbox = /\.delete\(\s*\w*[Ss]chema\w*\.\w*[Oo]utbox\b/.test(line);
        const splicesRows = /\brows\.splice\(/.test(line);
        if (deletesOutbox || splicesRows) offenders.push(`${rel}:${i + 1}`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      'Consumidor de outbox que APAGA a linha de origem. Sob fanout, a desistência de um ' +
        'consumidor roubaria o evento dos demais; e o ADR-0022:27-29 decide que "o outbox RETÉM ' +
        'as entradas após a entrega… NÃO deleta", garantia de que depende a reconstrução de ' +
        `0022:40: ${offenders.join(', ')}`,
    );
  });

  it('os consumerId declarados são únicos entre si', () => {
    const declared = walkFiles(join(PROJECT_ROOT, 'src/workers'), { ext: '.ts' }).flatMap((rel) =>
      codeLines(rel)
        .flatMap((l) => [...l.matchAll(/consumerId:\s*'([^']+)'/g)])
        .map((m) => m[1] ?? ''),
    );
    const duplicates = declared.filter((id, i) => declared.indexOf(id) !== i);
    assert.deepEqual(
      [...new Set(duplicates)],
      [],
      `consumerId repetido entre consumidores: ${duplicates.join(', ')} — dois consumidores com ` +
        'o mesmo id dividem a fila em vez de cada um receber todos os eventos',
    );
    assert.ok(declared.length >= 3, `esperado 3+ consumerId declarados, achei ${declared.length}`);
  });

  it('todo consumerId registrado num worker está na lista que o sweeper usa', () => {
    const registered = readSource('src/shared/outbox/registered-consumers.ts');
    const declared = walkFiles(join(PROJECT_ROOT, 'src/workers'), { ext: '.ts' }).flatMap((rel) =>
      codeLines(rel)
        .flatMap((l) => [...l.matchAll(/consumerId:\s*'([^']+)'/g)])
        .map((m) => m[1] ?? ''),
    );

    const missing = [...new Set(declared)].filter((id) => !registered.includes(`'${id}'`)).sort();
    assert.deepEqual(
      missing,
      [],
      'consumerId registrado num worker mas AUSENTE de registered-consumers.ts — o sweeper ' +
        'marcaria o evento como resolvido antes de este consumidor processá-lo, e ele o perderia ' +
        `em silêncio: ${missing.join(', ')}`,
    );
  });

  it('o claim roda em READ COMMITTED, não no default do servidor', () => {
    const offenders = outboxConsumers().filter((rel) => {
      const code = codeLines(rel).join('\n');
      return code.includes('db.transaction(') && !code.includes('CLAIM_ISOLATION');
    });
    assert.deepEqual(
      offenders,
      [],
      'Consumidor de outbox que abre a transação de claim sem `CLAIM_ISOLATION` (READ ' +
        `COMMITTED) — sob REPEATABLE READ o gap lock bloqueia o INSERT do produtor: ${offenders.join(', ')}`,
    );
  });

  it('todo claim com SKIP LOCKED confere de novo a pendência depois da trava', () => {
    const claimers = outboxConsumers().filter((rel) =>
      codeLines(rel).join('\n').includes('skipLocked'),
    );
    assert.ok(claimers.length >= 5, `esperado 5+ claims com SKIP LOCKED, achei ${claimers.length}`);
    const offenders = claimers.filter(
      (rel) => !codeLines(rel).join('\n').includes('= pendingClaims(claimed, progressByEvent)'),
    );
    assert.deepEqual(
      offenders,
      [],
      'Claim que entrega a linha travada sem passar por `pendingClaims`. O anti-join lê a foto do ' +
        'início do comando: se outra instância do mesmo consumidor confirma o lote antes da ' +
        `trava, o evento volta como pendente e é entregue duas vezes: ${offenders.join(', ')}`,
    );
  });
});
