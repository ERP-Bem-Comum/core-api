import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import {
  create,
  confirmTransmitted,
  markFailed,
  discard,
  holdsPayables,
  includes,
  payableIdsOf,
  documentIdsOf,
} from '#src/modules/financial/domain/remittance/remittance.ts';

const AT = '2026-08-11T14:00:00.000Z';
const LATER = '2026-08-11T14:05:00.000Z';

const pays = (...triples: readonly (readonly [string, string, string])[]) =>
  triples.map(([payableId, documentId, yourNumber]) => ({ payableId, documentId, yourNumber }));

const base = () => ({
  id: RemittanceId.generate(),
  cedenteAccountId: CedenteAccountId.generate(),
  nsa: 7,
  fileName: 'PAG_000000.11082026140000_000007.REM',
  contentHash: 'a'.repeat(64),
  payables: pays(['pay-1', 'doc-1', '000007000001'], ['pay-2', 'doc-2', '000007000002']),
  generatedAt: AT,
});

const queued = () => {
  const r = create(base());
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

describe('Remittance — nasce enfileirada, nunca transmitida', () => {
  it('create devolve Queued', () => {
    assert.equal(queued().status, 'Queued');
  });

  it('guarda os títulos que a compõem', () => {
    const r = queued();
    assert.equal(includes(r, 'pay-1'), true);
    assert.equal(includes(r, 'pay-3'), false);
  });

  it('dois títulos da MESMA nota entram na mesma remessa', () => {
    const r = create({
      ...base(),
      payables: pays(['pay-1', 'doc-1', '000007000001'], ['pay-2', 'doc-1', '000007000002']),
    });
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
    assert.deepEqual([...payableIdsOf(r.value)], ['pay-1', 'pay-2']);
    assert.deepEqual([...documentIdsOf(r.value)], ['doc-1']);
  });

  it('recusa remessa sem título — envelope vazio o banco processa e ninguém recebe', () => {
    const r = create({ ...base(), payables: [] });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-without-payables');
  });

  it('recusa o MESMO título repetido na mesma remessa', () => {
    const r = create({
      ...base(),
      payables: pays(['pay-1', 'doc-1', '000007000001'], ['pay-1', 'doc-1', '000007000002']),
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-duplicated-payable');
  });

  it('recusa título sem referência de casamento, em vez de emitir em branco', () => {
    const r = create({
      ...base(),
      payables: pays(['pay-1', 'doc-1', '000007000001'], ['pay-2', 'doc-2', '']),
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-payable-without-reference');
  });

  it('recusa referência em branco disfarçada de espaço', () => {
    const r = create({ ...base(), payables: pays(['pay-1', 'doc-1', '   ']) });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-payable-without-reference');
  });

  it('recusa referência repetida — o retorno apontaria para dois títulos', () => {
    const r = create({
      ...base(),
      payables: pays(['pay-1', 'doc-1', '000007000001'], ['pay-2', 'doc-2', '000007000001']),
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-duplicated-reference');
  });

  it('recusa nome de arquivo ou hash vazios', () => {
    assert.ok(isErr(create({ ...base(), fileName: '' })));
    assert.ok(isErr(create({ ...base(), contentHash: '' })));
  });
});

describe('Remittance — só o status do agente decide o desfecho', () => {
  it('confirma transmissão a partir de Queued', () => {
    const r = confirmTransmitted(queued(), LATER, 'Arquivo consta em BACKUP');
    assert.ok(isOk(r));
    assert.equal(r.value.remittance.status, 'Transmitted');
    assert.equal(r.value.remittance.settledAt, LATER);
  });

  it('marca falha a partir de Queued', () => {
    const r = markFailed(queued(), LATER, 'Sem confirmacao');
    assert.ok(isOk(r));
    assert.equal(r.value.remittance.status, 'Failed');
  });

  it('confirmar uma remessa já transmitida é no-op, não erro', () => {
    const first = confirmTransmitted(queued(), LATER, 'ok');
    assert.ok(isOk(first));

    const second = confirmTransmitted(
      first.value.remittance,
      '2026-08-11T15:00:00.000Z',
      'ok de novo',
    );
    assert.ok(isOk(second));
    assert.equal(second.value.remittance.settledAt, LATER, 'mantém o primeiro desfecho');
  });

  it('não rebaixa transmitida para falha', () => {
    const t = confirmTransmitted(queued(), LATER, 'ok');
    assert.ok(isOk(t));

    const f = markFailed(t.value.remittance, '2026-08-11T16:00:00.000Z', 'tardio');
    assert.ok(isErr(f));
    assert.equal(f.error, 'remittance-already-transmitted');
  });
});

describe('Remittance — o que ela anuncia', () => {
  it('confirmar emite RemittanceTransmitted com o que o consumidor precisa', () => {
    const r = confirmTransmitted(queued(), LATER, 'Arquivo consta em BACKUP');
    assert.ok(isOk(r));
    assert.equal(r.value.events.length, 1);

    const [event] = r.value.events;
    assert.equal(event?.type, 'RemittanceTransmitted');
    assert.equal(event?.settledAt, LATER);
    assert.equal(event?.detail, 'Arquivo consta em BACKUP');
    assert.equal(event?.nsa, queued().nsa);
    assert.equal(event?.fileName, queued().fileName);
    assert.deepEqual(event?.payableIds, payableIdsOf(queued()));
  });

  it('falhar emite RemittanceFailed', () => {
    const r = markFailed(queued(), LATER, 'Sem confirmacao');
    assert.ok(isOk(r));
    assert.equal(r.value.events.length, 1);
    assert.equal(r.value.events[0]?.type, 'RemittanceFailed');
  });

  it('reconfirmar NÃO reemite — o desfecho já foi anunciado', () => {
    const first = confirmTransmitted(queued(), LATER, 'ok');
    assert.ok(isOk(first));
    assert.equal(first.value.events.length, 1);

    const second = confirmTransmitted(first.value.remittance, LATER, 'ok');
    assert.ok(isOk(second));
    assert.deepEqual(second.value.events, [], 'segunda leitura do mesmo status não reemite');
  });

  it('remarcar falha NÃO reemite', () => {
    const first = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(first));

    const second = markFailed(first.value.remittance, LATER, 'sem confirmacao');
    assert.ok(isOk(second));
    assert.deepEqual(second.value.events, []);
  });

  it('descartar emite RemittanceDiscarded, com o motivo da decisão', () => {
    const failed = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(failed));

    const discarded = discard({
      remittance: failed.value.remittance,
      at: LATER,
      reason: 'operador confirmou com o banco',
      fileInBucket: true,
    });
    assert.ok(isOk(discarded));
    assert.equal(discarded.value.events.length, 1);

    const [evento] = discarded.value.events;
    assert.equal(evento?.type, 'RemittanceDiscarded');
    assert.equal(evento?.detail, 'operador confirmou com o banco', 'o motivo viaja no evento');
    assert.deepEqual(
      evento?.payableIds,
      payableIdsOf(failed.value.remittance),
      'anuncia QUAIS títulos voltaram — sem isso o consumidor teria de voltar ao banco',
    );
  });

  it('descartar de novo devolve o agregado intacto e NENHUM evento', () => {
    const failed = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(failed));
    const first = discard({
      remittance: failed.value.remittance,
      at: LATER,
      reason: 'motivo',
      fileInBucket: false,
    });
    assert.ok(isOk(first));

    const second = discard({
      remittance: first.value.remittance,
      at: LATER,
      reason: 'motivo',
      fileInBucket: false,
    });
    assert.ok(isOk(second));
    assert.deepEqual(second.value.events, []);
  });
});

describe('Remittance — o que prende o documento', () => {
  it('remessa enfileirada prende os documentos', () => {
    assert.equal(holdsPayables(queued()), true);
  });

  it('remessa transmitida prende os documentos', () => {
    const r = confirmTransmitted(queued(), LATER, 'ok');
    assert.ok(isOk(r));
    assert.equal(holdsPayables(r.value.remittance), true);
  });

  it('remessa em FALHA continua prendendo, até decisão humana', () => {
    const r = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(r));
    assert.equal(holdsPayables(r.value.remittance), true);
  });

  it('só o descarte explícito libera os documentos', () => {
    const failed = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(failed));

    const discarded = discard({
      remittance: failed.value.remittance,
      at: LATER,
      reason: 'operador confirmou com o banco que nao saiu',
      fileInBucket: true,
    });
    assert.ok(isOk(discarded));
    assert.equal(discarded.value.remittance.status, 'Discarded');
    assert.equal(holdsPayables(discarded.value.remittance), false);
  });

  it('não descarta remessa transmitida', () => {
    const t = confirmTransmitted(queued(), LATER, 'ok');
    assert.ok(isOk(t));

    const d = discard({
      remittance: t.value.remittance,
      at: LATER,
      reason: 'engano',
      fileInBucket: false,
    });
    assert.ok(isErr(d));
    assert.equal(d.error, 'remittance-already-transmitted');
  });

  it('descarte exige motivo — liberar pagamento sem registro é o que ninguém consegue auditar', () => {
    const failed = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(failed));

    const d = discard({
      remittance: failed.value.remittance,
      at: LATER,
      reason: '   ',
      fileInBucket: true,
    });
    assert.ok(isErr(d));
    assert.equal(d.error, 'remittance-discard-requires-reason');
  });
});

describe('Remittance — descarte de Queued sem arquivo (#787, ADR-0065 §4)', () => {
  it('Queued SEM arquivo em prefixo nenhum pode ser descartada', () => {
    const d = discard({
      remittance: queued(),
      at: LATER,
      reason: 'upload falhou; nada foi ao bucket',
      fileInBucket: false,
    });
    assert.ok(isOk(d));
    assert.equal(d.value.remittance.status, 'Discarded');
    assert.equal(holdsPayables(d.value.remittance), false);
  });

  it('Queued COM arquivo é recusada — o agente ainda pode transmiti-lo', () => {
    const d = discard({
      remittance: queued(),
      at: LATER,
      reason: 'quero cancelar',
      fileInBucket: true,
    });
    assert.ok(isErr(d));
    assert.equal(d.error, 'remittance-discard-requires-failure');
  });

  it('Queued sem arquivo ainda exige motivo', () => {
    const d = discard({ remittance: queued(), at: LATER, reason: '', fileInBucket: false });
    assert.ok(isErr(d));
    assert.equal(d.error, 'remittance-discard-requires-reason');
  });

  it('em Failed, a presença do arquivo não decide nada', () => {
    const failed = markFailed(queued(), LATER, 'sem confirmacao');
    assert.ok(isOk(failed));

    for (const fileInBucket of [true, false]) {
      const d = discard({
        remittance: failed.value.remittance,
        at: LATER,
        reason: 'conferido no banco',
        fileInBucket,
      });
      assert.ok(isOk(d), `esperava descarte com fileInBucket=${String(fileInBucket)}`);
      assert.equal(d.value.remittance.status, 'Discarded');
    }
  });
});
