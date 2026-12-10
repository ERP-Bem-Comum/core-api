import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { eq, inArray } from 'drizzle-orm';

import { isErr, isOk } from '#src/shared/index.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import {
  createDrizzleRemittanceRepository,
  HOLDING,
  toMysqlDateTime,
} from '#src/modules/financial/adapters/persistence/repos/remittance-repository.drizzle.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import {
  create,
  confirmTransmitted,
  markFailed,
  discard,
  payableIdsOf,
} from '#src/modules/financial/domain/remittance/remittance.ts';
import {
  finOutbox,
  finDocuments,
  finPayables,
  finRemittances,
  finRemittancePayables,
  finDocumentTimeline,
  finTimelineFieldChanges,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import type { UserRef } from '#src/shared/kernel/user-ref.ts';
import type { DocumentId } from '#src/modules/financial/domain/shared/document-id.ts';
import type { PayableId } from '#src/modules/financial/domain/shared/payable-id.ts';
import { projectTransmission } from '#src/modules/financial/domain/timeline/projection.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';

const account = CedenteAccountId.generate();
let nsaSeq = 0;

/** Um título e a nota que o originou — o par que a remessa vincula. */
type SeededPayable = Readonly<{ payableId: string; documentId: string }>;

const build = (payables: readonly SeededPayable[], cedente = account) => {
  nsaSeq += 1;
  const r = create({
    id: RemittanceId.generate(),
    cedenteAccountId: cedente,
    nsa: nsaSeq,
    fileName: `PAG_INT.11082026140000_${String(nsaSeq).padStart(6, '0')}.REM`,
    contentHash: 'b'.repeat(64),
    payables: payables.map((p, i) => ({
      payableId: p.payableId,
      documentId: p.documentId,
      yourNumber: `900001${String(nsaSeq).padStart(6, '0')}${String(i + 1).padStart(6, '0')}`,
    })),
    generatedAt: '2026-08-11T14:00:00.000Z',
  });
  if (!r.ok) throw new Error(`test setup: remittance (${r.error})`);
  return r.value;
};

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write('[financial:remittance-repo] MYSQL_INTEGRATION não definido — pulando.\n');
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('RemittanceRepository — Drizzle + MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 8 });
      if (!r.ok) throw new Error(`[financial:remittance-repo] Falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    const seedPayable = async (
      status: 'Approved' | 'Open' = 'Approved',
    ): Promise<SeededPayable> => {
      const documentId = newUuid();
      const payableId = newUuid();
      await handle.db.insert(finDocuments).values({
        id: documentId,
        status,
        createdAt: new Date('2026-08-11T00:00:00.000Z'),
      });
      await handle.db.insert(finPayables).values({
        id: payableId,
        documentId,
        kind: 'Parent',
        status,
        value: 150000,
        dueDate: new Date('2026-09-30T00:00:00.000Z'),
        paymentMethod: 'TED',
        createdAt: new Date('2026-08-11T00:00:00.000Z'),
      });
      return { payableId, documentId };
    };

    const statusDoTitulo = async (payableId: string): Promise<string | undefined> => {
      const rows = await handle.db
        .select({ status: finPayables.status })
        .from(finPayables)
        .where(eq(finPayables.id, payableId));
      return rows[0]?.status;
    };

    beforeEach(async () => {
      await handle.db.delete(finRemittancePayables);
      await handle.db.delete(finRemittances);
      await handle.db.delete(finPayables);
      await handle.db.delete(finDocuments);
      await handle.db.delete(finOutbox);
    });

    after(async () => {
      await handle.db.delete(finRemittancePayables);
      await handle.db.delete(finRemittances);
      await handle.db.delete(finPayables);
      await handle.db.delete(finDocuments);
      await handle?.close();
    });

    const outboxRowsOf = async (remittanceId: string) =>
      handle.db
        .select({
          eventType: finOutbox.eventType,
          aggregateType: finOutbox.aggregateType,
          payload: finOutbox.payload,
        })
        .from(finOutbox)
        .where(eq(finOutbox.aggregateId, remittanceId));

    it('salva cabeçalho e vínculos, e recupera os títulos junto', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const p1 = await seedPayable();
      const p2 = await seedPayable();
      const rem = build([p1, p2]);

      assert.equal((await repo.createAll([rem])).ok, true);

      const back = await repo.findById(rem.id);
      assert.ok(isOk(back) && back.value !== null);
      assert.equal(back.value.status, 'Queued');
      assert.deepEqual([...payableIdsOf(back.value)].sort(), [p1.payableId, p2.payableId].sort());
    });

    it('recupera por nome de arquivo — a chave de idempotência do agente', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const rem = build([await seedPayable()]);
      await repo.createAll([rem]);

      const back = await repo.findByFileName(rem.fileName);
      assert.ok(isOk(back) && back.value !== null);
      assert.equal(back.value.id, rem.id);
    });

    it('título em remessa viva aparece como preso; título livre não', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const preso = await seedPayable();
      const livre = await seedPayable();
      await repo.createAll([build([preso])]);

      const held = await repo.findHeldPayables([preso.payableId, livre.payableId]);
      assert.ok(isOk(held));
      assert.deepEqual(
        held.value.map((h) => h.payableId),
        [preso.payableId],
      );

      const vinculo = held.value[0];
      assert.ok(vinculo !== undefined);
      assert.equal(typeof vinculo.nsa, 'number');
      assert.ok(Number.isInteger(vinculo.nsa));
    });

    it('falha prende; descarte libera', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const d = await seedPayable();
      const rem = build([d]);
      await repo.createAll([rem]);

      const failed = markFailed(rem, '2026-08-11 14:05:00.000', 'sem confirmacao');
      assert.ok(isOk(failed));
      await repo.save(failed.value.remittance, failed.value.events);

      const aindaPreso = await repo.findHeldPayables([d.payableId]);
      assert.ok(isOk(aindaPreso) && aindaPreso.value.length === 1);

      const discarded = discard({
        remittance: failed.value.remittance,
        at: '2026-08-11 15:00:00.000',
        reason: 'confirmado com o banco',
        fileInBucket: true,
      });
      assert.ok(isOk(discarded));
      await repo.save(discarded.value.remittance, discarded.value.events);

      const liberado = await repo.findHeldPayables([d.payableId]);
      assert.ok(isOk(liberado));
      assert.deepEqual(liberado.value, []);
    });

    it('save é idempotente: reprocessar o mesmo status não duplica vínculo', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const d = await seedPayable();
      const rem = build([d]);
      await repo.createAll([rem]);

      const t = confirmTransmitted(rem, '2026-08-11 14:05:00.000', 'ok');
      assert.ok(isOk(t));
      await repo.save(t.value.remittance, t.value.events);
      await repo.save(t.value.remittance, t.value.events);

      const back = await repo.findById(rem.id);
      assert.ok(isOk(back) && back.value !== null);
      assert.equal(back.value.status, 'Transmitted');
      assert.deepEqual(payableIdsOf(back.value), [d.payableId]);
    });

    it('recusa NSA repetido na mesma conta-cedente', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const primeira = build([await seedPayable()]);
      await repo.createAll([primeira]);

      const colidente = {
        ...build([await seedPayable()]),
        nsa: primeira.nsa,
        cedenteAccountId: primeira.cedenteAccountId,
      };
      const r = await repo.createAll([colidente]);
      assert.equal(r.ok, false, 'UNIQUE (cedente_account_id, nsa) deveria barrar');
    });

    it('recusa nome de arquivo repetido', async () => {
      const repo = createDrizzleRemittanceRepository(handle);
      const primeira = build([await seedPayable()]);
      await repo.createAll([primeira]);

      const colidente = { ...build([await seedPayable()]), fileName: primeira.fileName };
      const r = await repo.createAll([colidente]);
      assert.equal(r.ok, false, 'UNIQUE (file_name) deveria barrar');
    });

    describe('outbox transacional', () => {
      it('grava RemittanceTransmitted no fin_outbox junto do desfecho', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const rem = build([await seedPayable()]);
        await repo.createAll([rem]);

        const t = confirmTransmitted(rem, '2026-08-11 14:05:00.000', 'consta em BACKUP');
        assert.ok(isOk(t));
        assert.equal((await repo.save(t.value.remittance, t.value.events)).ok, true);

        const rows = await outboxRowsOf(rem.id);
        assert.equal(rows.length, 1);
        assert.equal(rows[0]?.eventType, 'RemittanceTransmitted');
        assert.equal(rows[0]?.aggregateType, 'Remittance');
        assert.match(rows[0]?.payload ?? '', /consta em BACKUP/);
      });

      it('reprocessar o mesmo status não duplica o evento', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const rem = build([await seedPayable()]);
        await repo.createAll([rem]);

        const t = confirmTransmitted(rem, '2026-08-11 14:05:00.000', 'ok');
        assert.ok(isOk(t));
        await repo.save(t.value.remittance, t.value.events);

        const again = confirmTransmitted(t.value.remittance, '2026-08-11 14:10:00.000', 'ok');
        assert.ok(isOk(again));
        await repo.save(again.value.remittance, again.value.events);

        assert.equal((await outboxRowsOf(rem.id)).length, 1, 'um desfecho, um evento');
      });

      it('save que falha não deixa evento órfão', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const primeira = build([await seedPayable()]);
        await repo.createAll([primeira]);

        const colidente = { ...build([await seedPayable()]), fileName: primeira.fileName };
        const t = confirmTransmitted(colidente, '2026-08-11 14:05:00.000', 'ok');
        assert.ok(isOk(t));
        const r = await repo.createAll([t.value.remittance], t.value.events);
        assert.equal(r.ok, false, 'a colisão deveria falhar o save');

        assert.deepEqual(
          await outboxRowsOf(colidente.id),
          [],
          'evento não pode sobreviver ao rollback do estado',
        );
      });
    });

    describe('emissão concorrente — a janela TOCTOU (#789)', () => {
      it('duas emissões do mesmo título: exatamente uma grava, a outra perde com nome próprio', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const disputado = await seedPayable();
        const soDaPrimeira = await seedPayable();
        const soDaSegunda = await seedPayable();

        const a = build([disputado, soDaPrimeira]);
        const b = build([disputado, soDaSegunda]);

        const [ra, rb] = await Promise.all([repo.createAll([a]), repo.createAll([b])]);

        const vencedoras = [ra, rb].filter((r) => r.ok);
        const perdedoras = [ra, rb].filter((r) => !r.ok);

        assert.equal(vencedoras.length, 1, 'exatamente UMA emissão pode gravar');
        assert.equal(perdedoras.length, 1);
        assert.equal(
          isErr(perdedoras[0]!) ? perdedoras[0]!.error : null,
          'remittance-payables-already-held',
          'a perdedora sai com o erro de negócio, nunca como falha de infraestrutura',
        );

        const vinculos = await handle.db
          .select({ remittanceId: finRemittancePayables.remittanceId })
          .from(finRemittancePayables)
          .where(eq(finRemittancePayables.payableId, disputado.payableId));
        assert.equal(vinculos.length, 1, 'o título disputado não pode estar em duas remessas');

        const soDaVencedora = ra.ok ? soDaPrimeira : soDaSegunda;
        const soDaPerdedora = ra.ok ? soDaSegunda : soDaPrimeira;

        assert.equal(await statusDoTitulo(soDaVencedora.payableId), 'Transmitted');
        assert.equal(
          await statusDoTitulo(soDaPerdedora.payableId),
          'Approved',
          'quem perde a corrida não escreve nada — nem o status do próprio título',
        );
      });

      it('a emissão que perde a corrida não deixa rastro algum', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const disputado = await seedPayable();

        const a = build([disputado]);
        const b = build([disputado]);
        const [ra, rb] = await Promise.all([repo.createAll([a]), repo.createAll([b])]);

        const perdedora = ra.ok ? b : a;
        assert.equal(ra.ok !== rb.ok, true, 'uma vence e a outra perde');

        const cabecalho = await handle.db
          .select({ id: finRemittances.id })
          .from(finRemittances)
          .where(eq(finRemittances.id, perdedora.id));
        assert.deepEqual(cabecalho, [], 'a remessa perdedora não pode ter cabeçalho gravado');
        assert.deepEqual(
          await outboxRowsOf(perdedora.id),
          [],
          'nem evento — o rollback leva a transação inteira',
        );

        assert.equal(
          await statusDoTitulo(disputado.payableId),
          'Transmitted',
          'a vencedora transicionou o título, e só ela',
        );
      });
    });

    describe('criar e atualizar são operações distintas', () => {
      it('createAll com id já gravado é recusado e não altera a remessa existente', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const original = build([await seedPayable()]);
        assert.equal((await repo.createAll([original])).ok, true);

        const outroTitulo = await seedPayable();
        const impostora = { ...build([outroTitulo]), id: original.id };
        const r = await repo.createAll([impostora]);

        assert.equal(isErr(r) ? r.error : null, 'remittance-repository-unavailable');
        const back = await repo.findById(original.id);
        assert.ok(isOk(back) && back.value !== null);
        assert.equal(back.value.fileName, original.fileName);
        assert.deepEqual(payableIdsOf(back.value), payableIdsOf(original));
        assert.equal(await statusDoTitulo(outroTitulo.payableId), 'Approved');
      });

      it('save de id nunca criado devolve remittance-not-found e não grava nada', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        const nunca = build([titulo]);
        const t = confirmTransmitted(nunca, '2026-08-11 14:05:00.000', 'ok');
        assert.ok(isOk(t));

        const r = await repo.save(t.value.remittance, t.value.events);

        assert.equal(isErr(r) ? r.error : null, 'remittance-not-found');
        const back = await repo.findById(nunca.id);
        assert.ok(isOk(back));
        assert.equal(back.value, null);
        assert.deepEqual(await outboxRowsOf(nunca.id), []);
        assert.equal(await statusDoTitulo(titulo.payableId), 'Approved');
      });

      it('save de remessa descartada nunca criada não devolve título preso por outra remessa', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        assert.equal((await repo.createAll([build([titulo])])).ok, true);

        const nunca = build([titulo]);
        const failed = markFailed(nunca, '2026-08-11 15:00:00.000', 'sem confirmacao');
        assert.ok(isOk(failed));
        const discarded = discard({
          remittance: failed.value.remittance,
          at: '2026-08-11 16:00:00.000',
          reason: 'operador conferiu no banco: nao saiu',
          fileInBucket: true,
        });
        assert.ok(isOk(discarded));

        const r = await repo.save(discarded.value.remittance, discarded.value.events);

        assert.equal(isErr(r) ? r.error : null, 'remittance-not-found');
        assert.equal(await statusDoTitulo(titulo.payableId), 'Transmitted');
      });
    });

    describe('emissão concorrente de remessas distintas — sem deadlock', () => {
      const CONCURRENT_EMISSIONS = 6;
      const ROUNDS = 3;

      it('seis emissões simultâneas com títulos distintos gravam todas e o InnoDB não registra deadlock', async () => {
        const repo = createDrizzleRemittanceRepository(handle);

        for (let round = 0; round < ROUNDS; round += 1) {
          const remittances: ReturnType<typeof build>[] = [];
          for (let i = 0; i < CONCURRENT_EMISSIONS; i += 1) {
            remittances.push(build([await seedPayable(), await seedPayable()]));
          }

          let results: Awaited<ReturnType<typeof repo.createAll>>[] = [];
          const deadlocks = await countDeadlocksDuring(handle.db, async () => {
            results = await Promise.all(remittances.map(async (r) => repo.createAll([r])));
          });

          assert.deepEqual(
            results.map((r) => (r.ok ? 'ok' : r.error)),
            remittances.map(() => 'ok'),
            `rodada ${String(round)}`,
          );
          assert.equal(deadlocks, 0, `rodada ${String(round)}: o InnoDB registrou deadlock`);
        }

        const gravadas = await handle.db.select({ id: finRemittances.id }).from(finRemittances);
        assert.equal(gravadas.length, CONCURRENT_EMISSIONS * ROUNDS);
      });
    });

    describe('PAY-01 — invariante: nenhum título preso por duas remessas vivas', () => {
      const titulosEmDuasRemessasVivas = async (): Promise<number> => {
        const rows = await handle.db
          .select({
            payableId: finRemittancePayables.payableId,
            remittanceId: finRemittancePayables.remittanceId,
          })
          .from(finRemittancePayables)
          .innerJoin(finRemittances, eq(finRemittances.id, finRemittancePayables.remittanceId))
          .where(inArray(finRemittances.status, [...HOLDING]));
        const porTitulo = new Map<string, Set<string>>();
        for (const r of rows) {
          const atual = porTitulo.get(r.payableId) ?? new Set<string>();
          atual.add(r.remittanceId);
          porTitulo.set(r.payableId, atual);
        }
        return [...porTitulo.values()].filter((remessas) => remessas.size > 1).length;
      };

      it('o caminho normal não produz o estado proibido', async () => {
        const disputado = await seedPayable();
        const a = build([disputado]);
        const b = build([disputado]);
        const repo = createDrizzleRemittanceRepository(handle);

        const [ra, rb] = await Promise.all([repo.createAll([a]), repo.createAll([b])]);
        assert.notEqual(ra.ok, rb.ok, 'exatamente uma das emissões deve gravar');
        assert.equal(await titulosEmDuasRemessasVivas(), 0);
      });

      const divergenciasEntreStatusEHold = async (): Promise<
        readonly Readonly<{ payableId: string; status: string; segurado: boolean }>[]
      > => {
        const titulos = await handle.db
          .select({ id: finPayables.id, status: finPayables.status })
          .from(finPayables);

        const seguros = new Set(
          (
            await handle.db
              .select({ payableId: finRemittancePayables.payableId })
              .from(finRemittancePayables)
              .innerJoin(finRemittances, eq(finRemittances.id, finRemittancePayables.remittanceId))
              .where(inArray(finRemittances.status, [...HOLDING]))
          ).map((r) => r.payableId),
        );

        return titulos
          .map((t) => ({ payableId: t.id, status: t.status, segurado: seguros.has(t.id) }))
          .filter((t) => (t.status === 'Transmitted') !== t.segurado);
      };

      it('emissão bem-sucedida deixa status e hold de acordo', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const um = await seedPayable();
        const outro = await seedPayable();

        assert.equal((await repo.createAll([build([um, outro])])).ok, true);

        assert.deepEqual(await divergenciasEntreStatusEHold(), []);
        assert.equal(await statusDoTitulo(um.payableId), 'Transmitted');
      });

      it('a invariante ACUSA título Transmitido sem remessa que o segure', async () => {
        const orfao = await seedPayable();
        await handle.db
          .update(finPayables)
          .set({ status: 'Transmitted' })
          .where(eq(finPayables.id, orfao.payableId));

        const divergencias = await divergenciasEntreStatusEHold();
        assert.equal(divergencias.length, 1);
        assert.equal(divergencias[0]?.payableId, orfao.payableId);
        assert.equal(divergencias[0]?.segurado, false);
      });

      it('a invariante ACUSA título seguro por remessa viva que ficou Aprovado', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const preso = await seedPayable();
        assert.equal((await repo.createAll([build([preso])])).ok, true);

        await handle.db
          .update(finPayables)
          .set({ status: 'Approved' })
          .where(eq(finPayables.id, preso.payableId));

        const divergencias = await divergenciasEntreStatusEHold();
        assert.equal(divergencias.length, 1);
        assert.equal(divergencias[0]?.payableId, preso.payableId);
        assert.equal(divergencias[0]?.segurado, true);
      });

      it('um título não-aprovado na seleção reverte a transação inteira', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const aprovado = await seedPayable();
        const naoAprovado = await seedPayable('Open');

        const r = await repo.createAll([build([aprovado, naoAprovado])]);

        assert.equal(
          isErr(r) ? r.error : null,
          'remittance-payable-not-approved',
          'erro de negócio com nome próprio, não falha de infraestrutura',
        );
        assert.equal(
          await statusDoTitulo(aprovado.payableId),
          'Approved',
          'o título que podia transicionar NÃO transicionou: a transação desfaz tudo',
        );
        assert.equal(await statusDoTitulo(naoAprovado.payableId), 'Open');
        assert.deepEqual(await divergenciasEntreStatusEHold(), []);
      });

      it('a invariante ACUSA o estado proibido (guarda contra verde por vacuidade)', async () => {
        const disputado = await seedPayable();
        const duas = [build([disputado]), build([disputado])];
        for (const r of duas) {
          await handle.db.insert(finRemittances).values({
            id: r.id,
            cedenteAccountId: r.cedenteAccountId,
            nsa: r.nsa,
            fileName: r.fileName,
            contentHash: r.contentHash,
            status: 'Queued',
            generatedAt: toMysqlDateTime(r.generatedAt),
          });
          await handle.db.insert(finRemittancePayables).values({
            remittanceId: r.id,
            payableId: disputado.payableId,
            documentId: disputado.documentId,
            yourNumber: `${r.nsa}`.padStart(20, '0'),
          });
        }

        assert.equal(
          await titulosEmDuasRemessasVivas(),
          1,
          'a invariante não enxergou um título plantado em duas remessas vivas',
        );
      });
    });

    describe('descarte devolve os títulos — o CAS visto do banco (#792, §4)', () => {
      const failAndDiscard = async (
        repo: ReturnType<typeof createDrizzleRemittanceRepository>,
        rem: ReturnType<typeof build>,
      ) => {
        const failed = markFailed(rem, '2026-08-11 15:00:00.000', 'sem confirmacao');
        assert.ok(isOk(failed));
        assert.equal((await repo.save(failed.value.remittance, failed.value.events)).ok, true);

        const discarded = discard({
          remittance: failed.value.remittance,
          at: '2026-08-11 16:00:00.000',
          reason: 'operador conferiu no banco: nao saiu',
          fileInBucket: true,
        });
        assert.ok(isOk(discarded));
        assert.equal(
          (await repo.save(discarded.value.remittance, discarded.value.events)).ok,
          true,
        );
        return discarded.value.remittance;
      };

      it('o título volta a Approved e o hold é liberado', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        const rem = build([titulo]);
        assert.equal((await repo.createAll([rem])).ok, true);
        assert.equal(await statusDoTitulo(titulo.payableId), 'Transmitted');

        await failAndDiscard(repo, rem);

        assert.equal(await statusDoTitulo(titulo.payableId), 'Approved');
        const held = await repo.findHeldPayables([titulo.payableId]);
        assert.ok(isOk(held));
        assert.deepEqual(held.value, [], 'remessa descartada não prende');
      });

      it('o título devolvido entra numa remessa nova', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();

        const primeira = build([titulo]);
        assert.equal((await repo.createAll([primeira])).ok, true);
        await failAndDiscard(repo, primeira);

        const segunda = await repo.createAll([build([titulo])]);
        assert.equal(
          segunda.ok,
          true,
          `esperava aceitar, veio ${isErr(segunda) ? segunda.error : '?'}`,
        );
        assert.equal(await statusDoTitulo(titulo.payableId), 'Transmitted');
      });

      it('título que já virou Paid NÃO é devolvido', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const pago = await seedPayable();
        const pendente = await seedPayable();
        const rem = build([pago, pendente]);
        assert.equal((await repo.createAll([rem])).ok, true);

        await handle.db
          .update(finPayables)
          .set({ status: 'Paid', paidAt: new Date('2026-08-11T00:00:00.000Z') })
          .where(eq(finPayables.id, pago.payableId));

        await failAndDiscard(repo, rem);

        assert.equal(
          await statusDoTitulo(pago.payableId),
          'Paid',
          'pagamento consumado não volta para a fila',
        );
        assert.equal(await statusDoTitulo(pendente.payableId), 'Approved');
      });

      it('título preso por OUTRA remessa viva não é tocado', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const meu = await seedPayable();
        const alheio = await seedPayable();

        const minha = build([meu]);
        const outra = build([alheio]);
        assert.equal((await repo.createAll([minha])).ok, true);
        assert.equal((await repo.createAll([outra])).ok, true);

        await failAndDiscard(repo, minha);

        assert.equal(await statusDoTitulo(meu.payableId), 'Approved');
        assert.equal(
          await statusDoTitulo(alheio.payableId),
          'Transmitted',
          'a outra remessa segue viva e segue prendendo o título dela',
        );

        const aindaPreso = await repo.findHeldPayables([alheio.payableId]);
        assert.ok(isOk(aindaPreso) && aindaPreso.value.length === 1);
      });

      it('grava RemittanceDiscarded no outbox, na mesma transação', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        const rem = build([titulo]);
        assert.equal((await repo.createAll([rem])).ok, true);

        await failAndDiscard(repo, rem);

        const eventos = await outboxRowsOf(rem.id);
        const tipos = eventos.map((e) => e.eventType);
        assert.ok(
          tipos.includes('RemittanceDiscarded'),
          `esperava RemittanceDiscarded no outbox, veio ${tipos.join(', ')}`,
        );
      });

      it('descartar duas vezes não devolve de novo nem duplica evento', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        const rem = build([titulo]);
        assert.equal((await repo.createAll([rem])).ok, true);

        const descartada = await failAndDiscard(repo, rem);
        const depoisDoPrimeiro = (await outboxRowsOf(rem.id)).filter(
          (e) => e.eventType === 'RemittanceDiscarded',
        ).length;

        const segunda = discard({
          remittance: descartada,
          at: '2026-08-11 17:00:00.000',
          reason: 'de novo',
          fileInBucket: true,
        });
        assert.ok(isOk(segunda));
        assert.deepEqual(segunda.value.events, [], 'o domínio não reemite');
        assert.equal((await repo.save(segunda.value.remittance, segunda.value.events)).ok, true);

        assert.equal(
          (await outboxRowsOf(rem.id)).filter((e) => e.eventType === 'RemittanceDiscarded').length,
          depoisDoPrimeiro,
          'o outbox não cresce a cada tentativa',
        );
        assert.equal(await statusDoTitulo(titulo.payableId), 'Approved');
      });
    });

    describe('trilha da transmissão (#823)', () => {
      const ACTOR = '7c2d9a51-3f4e-4b8a-9c1d-2e5f6a7b8c9d' as UserRef;

      const trailOf = (rem: ReturnType<typeof build>) => {
        const eventId = newUuid();
        return rem.payables.map((p) =>
          projectTransmission({
            eventId,
            documentId: p.documentId as unknown as DocumentId,
            payableId: p.payableId as unknown as PayableId,
            nsa: rem.nsa,
            yourNumber: p.yourNumber,
            actor: ACTOR,
            occurredAt: new Date('2026-08-11T14:00:00.000Z'),
          }),
        );
      };

      const trailRowsOf = async (documentId: string) => {
        const entries = await handle.db
          .select()
          .from(finDocumentTimeline)
          .where(eq(finDocumentTimeline.documentId, documentId));
        const ids = entries.map((e) => e.id);
        const changes =
          ids.length === 0
            ? []
            : await handle.db
                .select()
                .from(finTimelineFieldChanges)
                .where(inArray(finTimelineFieldChanges.timelineEntryId, ids));
        return { entries, changes };
      };

      it('grava PayableTransmitted no título, com autor, status, NSA e your_number', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();
        const rem = build([titulo]);

        const saved = await repo.createAll([rem], [], trailOf(rem));
        assert.equal(saved.ok, true, `esperava aceitar, veio ${isErr(saved) ? saved.error : '?'}`);

        const { entries, changes } = await trailRowsOf(titulo.documentId);
        assert.equal(entries.length, 1);
        const entry = entries[0];
        assert.ok(entry !== undefined);
        assert.equal(entry.eventType, 'PayableTransmitted');
        assert.equal(entry.targetKind, 'Payable');
        assert.equal(entry.targetId, titulo.payableId);
        assert.equal(entry.actorRef, ACTOR);
        assert.equal(entry.reason, null);

        const byField = new Map(changes.map((c) => [c.field, c]));
        assert.equal(byField.get('status')?.beforeValue, 'Approved');
        assert.equal(byField.get('status')?.afterValue, 'Transmitted');
        assert.equal(byField.get('remittanceNsa')?.afterValue, String(rem.nsa));
        assert.equal(byField.get('remittanceYourNumber')?.afterValue, rem.payables[0]?.yourNumber);
      });

      it('CAS recusado (título não aprovado) não deixa trilha — desfaz junto', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable('Open');
        const rem = build([titulo]);

        const saved = await repo.createAll([rem], [], trailOf(rem));
        assert.equal(isErr(saved) ? saved.error : null, 'remittance-payable-not-approved');
        assert.equal((await trailRowsOf(titulo.documentId)).entries.length, 0);
      });

      it('título em duas remessas ganha dois marcos, cada um com o NSA da sua', async () => {
        const repo = createDrizzleRemittanceRepository(handle);
        const titulo = await seedPayable();

        const primeira = build([titulo]);
        assert.equal((await repo.createAll([primeira], [], trailOf(primeira))).ok, true);
        const failed = markFailed(primeira, '2026-08-11 15:00:00.000', 'sem confirmacao');
        assert.ok(isOk(failed));
        assert.equal((await repo.save(failed.value.remittance, failed.value.events)).ok, true);
        const discarded = discard({
          remittance: failed.value.remittance,
          at: '2026-08-11 16:00:00.000',
          reason: 'operador conferiu no banco: nao saiu',
          fileInBucket: true,
        });
        assert.ok(isOk(discarded));
        assert.equal(
          (await repo.save(discarded.value.remittance, discarded.value.events)).ok,
          true,
        );

        const segunda = build([titulo]);
        assert.equal((await repo.createAll([segunda], [], trailOf(segunda))).ok, true);

        const { entries, changes } = await trailRowsOf(titulo.documentId);
        assert.equal(entries.length, 2);
        const nsas = changes
          .filter((c) => c.field === 'remittanceNsa')
          .map((c) => Number(c.afterValue))
          .sort((a, b) => a - b);
        assert.deepEqual(nsas, [primeira.nsa, segunda.nsa]);
      });
    });
  });
}
