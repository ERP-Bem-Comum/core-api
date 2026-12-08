import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { createInMemoryRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.in-memory.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import {
  create,
  markFailed,
  discard,
  confirmTransmitted,
} from '#src/modules/financial/domain/remittance/remittance.ts';

const repoWith = (...approvedIds: readonly string[]) =>
  createInMemoryRemittanceRepository({
    payableStatuses: Object.fromEntries(approvedIds.map((id) => [id, 'Approved' as const])),
  });

let seq = 0;
const build = (payableIds: readonly string[]) => {
  seq += 1;
  const r = create({
    id: RemittanceId.generate(),
    cedenteAccountId: CedenteAccountId.generate(),
    nsa: seq,
    fileName: `PAG_1.1108202614000${seq}_00000${seq}.REM`,
    contentHash: 'a'.repeat(64),
    payables: payableIds.map((payableId, i) => ({
      payableId,
      documentId: payableId,
      yourNumber: `${String(seq).padStart(6, '0')}${String(i + 1).padStart(6, '0')}`,
    })),
    generatedAt: '2026-08-11T14:00:00.000Z',
  });
  assert.ok(isOk(r));
  return r.value;
};

describe('RemittanceRepository (fake) — round-trip', () => {
  it('salva e recupera por id e por nome de arquivo', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);

    assert.equal((await repo.createAll([rem])).ok, true);

    const byId = await repo.findById(rem.id);
    assert.ok(isOk(byId) && byId.value !== null);
    assert.equal(byId.value.fileName, rem.fileName);

    const byName = await repo.findByFileName(rem.fileName);
    assert.ok(isOk(byName) && byName.value !== null);
    assert.equal(byName.value.id, rem.id);
  });
});

describe('RemittanceRepository (fake) — quem está preso', () => {
  it('remessa enfileirada prende seus documentos', async () => {
    const repo = repoWith('doc-1', 'doc-2');
    await repo.createAll([build(['doc-1', 'doc-2'])]);

    const held = await repo.findHeldPayables(['doc-1', 'doc-2', 'doc-3']);
    assert.ok(isOk(held));
    assert.deepEqual(
      held.value.map((h) => h.payableId),
      ['doc-1', 'doc-2'],
    );

    for (const vinculo of held.value) {
      assert.ok(vinculo.remittanceId.length > 0);
      assert.ok(Number.isInteger(vinculo.nsa) && vinculo.nsa >= 1);
    }
  });

  it('remessa transmitida continua prendendo', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);
    await repo.createAll([rem]);
    const t = confirmTransmitted(rem, '2026-08-11T14:05:00.000Z', 'ok');
    assert.ok(isOk(t));
    await repo.save(t.value.remittance, t.value.events);

    const held = await repo.findHeldPayables(['doc-1']);
    assert.ok(isOk(held) && held.value.length === 1);
  });

  it('remessa em FALHA continua prendendo', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);
    await repo.createAll([rem]);
    const f = markFailed(rem, '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    await repo.save(f.value.remittance, f.value.events);

    const held = await repo.findHeldPayables(['doc-1']);
    assert.ok(isOk(held) && held.value.length === 1);
  });

  it('só o descarte devolve o documento para a fila', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);
    await repo.createAll([rem]);
    const f = markFailed(rem, '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    const d = discard({
      remittance: f.value.remittance,
      at: '2026-08-11T15:00:00.000Z',
      reason: 'confirmado com o banco que nao saiu',
      fileInBucket: true,
    });
    assert.ok(isOk(d));
    await repo.save(d.value.remittance, d.value.events);

    const held = await repo.findHeldPayables(['doc-1']);
    assert.ok(isOk(held));
    assert.deepEqual(held.value, []);
  });

  it('lista vazia não consulta nada e devolve vazio', async () => {
    const repo = repoWith();
    const held = await repo.findHeldPayables([]);
    assert.ok(isOk(held));
    assert.deepEqual(held.value, []);
  });
});

describe('RemittanceRepository (fake) — o save reconfere o hold (#789)', () => {
  it('recusa criar remessa com título já preso por outra remessa viva', async () => {
    const repo = repoWith('doc-1', 'doc-2', 'doc-3');
    await repo.createAll([build(['doc-1', 'doc-2'])]);

    const segunda = await repo.createAll([build(['doc-2', 'doc-3'])]);
    assert.equal(segunda.ok, false, 'esperava recusa: doc-2 já está preso');
    assert.equal(isErr(segunda) ? segunda.error : null, 'remittance-payables-already-held');
  });

  it('permite atualizar uma remessa existente, cujos títulos ela mesma prende', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);
    await repo.createAll([rem]);

    const t = confirmTransmitted(rem, '2026-08-11T14:05:00.000Z', 'ok');
    assert.ok(isOk(t));
    const atualizacao = await repo.save(t.value.remittance, t.value.events);
    assert.equal(atualizacao.ok, true, 'atualização de desfecho não passa pela reserva');
  });

  it('o descarte devolve o título — vínculo solto E status de volta a Approved (§4)', async () => {
    const repo = repoWith('doc-1');
    const primeira = build(['doc-1']);
    await repo.createAll([primeira]);
    assert.equal(repo.payableStatus('doc-1'), 'Transmitted', 'a emissão transicionou o título');

    const f = markFailed(primeira, '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    const d = discard({
      remittance: f.value.remittance,
      at: '2026-08-11T15:00:00.000Z',
      reason: 'banco confirmou que nao saiu',
      fileInBucket: true,
    });
    assert.ok(isOk(d));
    await repo.save(d.value.remittance, d.value.events);

    const held = await repo.findHeldPayables(['doc-1']);
    assert.ok(isOk(held));
    assert.deepEqual(held.value, [], 'remessa descartada não prende');

    assert.equal(repo.payableStatus('doc-1'), 'Approved');
    const segunda = await repo.createAll([build(['doc-1'])]);
    assert.equal(segunda.ok, true, 'o descarte devolve o título para a fila, de verdade');
    assert.equal(repo.payableStatus('doc-1'), 'Transmitted', 'e a remessa nova o transiciona');
  });

  it('a devolução NÃO alcança título de outra remessa', async () => {
    const repo = repoWith('doc-1', 'doc-2');
    const primeira = build(['doc-1']);
    const outra = build(['doc-2']);
    await repo.createAll([primeira]);
    await repo.createAll([outra]);

    const f = markFailed(primeira, '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    const d = discard({
      remittance: f.value.remittance,
      at: '2026-08-11T15:00:00.000Z',
      reason: 'motivo',
      fileInBucket: true,
    });
    assert.ok(isOk(d));
    await repo.save(d.value.remittance, d.value.events);

    assert.equal(repo.payableStatus('doc-1'), 'Approved', 'o título desta remessa voltou');
    assert.equal(
      repo.payableStatus('doc-2'),
      'Transmitted',
      'o da outra remessa, que segue viva, não foi tocado',
    );
  });

  it('título que já virou Pago não é devolvido pelo descarte', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1']);
    await repo.createAll([rem]);
    repo.setPayableStatus('doc-1', 'Paid');

    const f = markFailed(rem, '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    const d = discard({
      remittance: f.value.remittance,
      at: '2026-08-11T15:00:00.000Z',
      reason: 'motivo',
      fileInBucket: true,
    });
    assert.ok(isOk(d));
    await repo.save(d.value.remittance, d.value.events);

    assert.equal(repo.payableStatus('doc-1'), 'Paid', 'pagamento consumado não volta para a fila');
  });
});

describe('RemittanceRepository (fake) — a transição do título na reserva (#792)', () => {
  it('a criação move para Transmitted todos os títulos da remessa', async () => {
    const repo = repoWith('doc-1', 'doc-2');
    assert.equal((await repo.createAll([build(['doc-1', 'doc-2'])])).ok, true);

    assert.equal(repo.payableStatus('doc-1'), 'Transmitted');
    assert.equal(repo.payableStatus('doc-2'), 'Transmitted');
  });

  it('recusa a remessa inteira quando UM título não está aprovado, e não transiciona nenhum', async () => {
    const repo = repoWith('doc-1');
    const r = await repo.createAll([build(['doc-1', 'doc-2'])]);

    assert.equal(isErr(r) ? r.error : null, 'remittance-payable-not-approved');
    assert.equal(
      repo.payableStatus('doc-1'),
      'Approved',
      'o título aprovado NÃO pode ter transicionado: a transação desfaz tudo',
    );
  });

  it('a recusa não deixa rastro: nem remessa, nem evento', async () => {
    const repo = repoWith('doc-1');
    const rem = build(['doc-1', 'doc-2']);
    const r = await repo.createAll([rem]);
    assert.equal(r.ok, false);

    const found = await repo.findById(rem.id);
    assert.ok(isOk(found));
    assert.equal(found.value, null, 'remessa recusada não fica registrada');
    assert.deepEqual(repo.published(), [], 'evento existe se e somente se o estado foi persistido');
  });

  it('o perdedor da corrida por título preso fica com o status intocado', async () => {
    const repo = repoWith('doc-1', 'doc-2', 'doc-3');
    await repo.createAll([build(['doc-1', 'doc-2'])]);

    const perdedora = await repo.createAll([build(['doc-2', 'doc-3'])]);
    assert.equal(isErr(perdedora) ? perdedora.error : null, 'remittance-payables-already-held');
    assert.equal(repo.payableStatus('doc-3'), 'Approved', 'título da remessa perdedora não muda');
  });
});

describe('RemittanceRepository (fake) — criar e atualizar são operações distintas', () => {
  it('createAll com id já gravado é recusado e não altera a remessa existente', async () => {
    const repo = repoWith('doc-1', 'doc-2');
    const original = build(['doc-1']);
    assert.equal((await repo.createAll([original])).ok, true);

    const impostora = { ...build(['doc-2']), id: original.id };
    const r = await repo.createAll([impostora]);

    assert.equal(isErr(r) ? r.error : null, 'remittance-repository-unavailable');
    const back = await repo.findById(original.id);
    assert.ok(isOk(back) && back.value !== null);
    assert.equal(back.value.fileName, original.fileName);
    assert.equal(repo.payableStatus('doc-2'), 'Approved');
  });

  it('save de id nunca criado devolve remittance-not-found e não grava nada', async () => {
    const repo = repoWith('doc-1');
    const nunca = build(['doc-1']);
    const t = confirmTransmitted(nunca, '2026-08-11T14:05:00.000Z', 'ok');
    assert.ok(isOk(t));

    const r = await repo.save(t.value.remittance, t.value.events);

    assert.equal(isErr(r) ? r.error : null, 'remittance-not-found');
    const back = await repo.findById(nunca.id);
    assert.ok(isOk(back));
    assert.equal(back.value, null);
    assert.deepEqual(repo.published(), []);
    assert.equal(repo.payableStatus('doc-1'), 'Approved');
  });

  it('save de remessa descartada nunca criada não devolve título preso por outra remessa', async () => {
    const repo = repoWith('doc-1');
    assert.equal((await repo.createAll([build(['doc-1'])])).ok, true);

    const f = markFailed(build(['doc-1']), '2026-08-11T14:05:00.000Z', 'sem confirmacao');
    assert.ok(isOk(f));
    const d = discard({
      remittance: f.value.remittance,
      at: '2026-08-11T15:00:00.000Z',
      reason: 'motivo',
      fileInBucket: true,
    });
    assert.ok(isOk(d));

    const r = await repo.save(d.value.remittance, d.value.events);

    assert.equal(isErr(r) ? r.error : null, 'remittance-not-found');
    assert.equal(repo.payableStatus('doc-1'), 'Transmitted');
  });
});
