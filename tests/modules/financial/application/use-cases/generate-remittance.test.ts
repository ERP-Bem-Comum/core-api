import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk, ok, err } from '#src/shared/index.ts';
import type { UserRef } from '#src/shared/kernel/user-ref.ts';
import type { FinancialTimelineEntry } from '#src/modules/financial/domain/timeline/types.ts';
import type { TimelineStore } from '#src/modules/financial/adapters/persistence/repos/timeline-repository.in-memory.ts';
import {
  generateRemittance,
  type GeneratedRemittanceFile,
} from '#src/modules/financial/application/use-cases/generate-remittance.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemoryRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.in-memory.ts';
import { createInMemoryVanStorage } from '#src/modules/financial/adapters/van/van-storage.in-memory.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import { create as createAccount } from '#src/modules/financial/domain/cedente/cedente-account.ts';
import { inspectRemittanceFile } from '#src/modules/financial/adapters/cnab/remittance-inspector.ts';
import { createBradescoMultipagTranslator } from '#src/modules/financial/adapters/cnab/bradesco-multipag-translator.ts';
import type { RemittancePaymentReader } from '#src/modules/financial/application/ports/remittance-payment-reader.ts';

const NOW = new Date(Date.UTC(2026, 7, 11, 14, 26, 5));

const payee = (n: number) => ({
  name: `FORNECEDOR ${n}`,
  documentType: '2' as const,
  document: `9876543200011${n}`,
  bankCode: '341',
  agency: '4321',
  agencyDigit: '0',
  accountNumber: `11223${n}`,
  accountDigit: '4',
  accountAgencyDigit: ' ',
});

const reader = (docs: readonly string[]): RemittancePaymentReader => ({
  loadPayments: async (ids) =>
    Promise.resolve(
      ok(
        ids
          .filter((id) => docs.includes(id))
          .map((id, i) => ({
            payableId: id,
            documentId: `doc-of-${id}`,
            route: 'transfer' as const,
            payee: payee(i + 1),
            valueCents: (i + 1) * 1000,
            paymentDate: new Date(Date.UTC(2026, 7, 12)),
          })),
      ),
    ),
});

const approved = (ids: readonly string[]): Readonly<Record<string, 'Approved'>> =>
  Object.fromEntries(ids.map((id) => [id, 'Approved' as const]));

const setup = async (
  over: Partial<{
    docs: readonly string[];
    account: Partial<{ agency: string; agencyDigit: string; document: string }>;
  }> = {},
) => {
  const docs = over.docs ?? ['doc-1', 'doc-2'];

  const accounts = createInMemoryCedenteAccountStore();
  const remittances = createInMemoryRemittanceRepository({ payableStatuses: approved(docs) });
  const storage = createInMemoryVanStorage();

  const id = CedenteAccountId.generate();
  const acc = createAccount({
    id,
    bankCode: '237',
    agency: '1234',
    accountNumber: '567890',
    accountDigit: '1',
    convenio: '000000',
    document: '12345678000199',
    bankName: 'BRADESCO',
    ...over.account,
  });
  assert.ok(isOk(acc));
  await accounts.create(acc.value);

  return {
    accounts,
    remittances,
    storage,
    cedenteAccountId: id,
    docs,
    deps: {
      cedenteAccounts: accounts,
      remittances,
      payments: reader(docs),
      translator: createBradescoMultipagTranslator(),
      storage,
      now: () => NOW,
      newRemittanceId: RemittanceId.generate,
      contentHasher: { sha256HexOfText: (c: string) => `h${String(c.length)}` },
    },
  };
};

const GENERATED_BY = '7c2d9a51-3f4e-4b8a-9c1d-2e5f6a7b8c9d' as UserRef;

const input = (
  cedenteAccountId: ReturnType<typeof CedenteAccountId.generate>,
  docs: readonly string[],
) => ({
  cedenteAccountId,
  payableIds: docs,
  generatedBy: GENERATED_BY,
});

const assertNoNsaBurned = async (
  s: Awaited<ReturnType<typeof setup>>,
  cedenteAccountId = s.cedenteAccountId,
) => {
  const allocated = await s.accounts.allocateNsa(cedenteAccountId);
  assert.ok(isOk(allocated), 'não foi possível alocar depois da recusa');
  assert.equal(allocated.value, 1, 'a recusa consumiu um número da sequência do convênio');
};

const onlyFile = (out: Readonly<{ files: readonly GeneratedRemittanceFile[] }>) => {
  assert.equal(out.files.length, 1, 'esperava uma geração de arquivo único');
  const file = out.files[0];
  assert.ok(file !== undefined);
  return file;
};

describe('generateRemittance — caminho feliz', () => {
  it('gera o arquivo, registra a remessa e o deposita na fila de saída', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));

    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
    const file = onlyFile(r.value);
    assert.equal(file.nsa, 1);
    assert.equal(file.objectKey, `saida/${file.fileName}`);
    assert.equal(file.totalCents, 3000);
    assert.equal(file.lineCount, 8);

    const stored = await s.storage.getText(file.objectKey);
    assert.ok(isOk(stored));
    assert.deepEqual(inspectRemittanceFile(stored.value), [], 'arquivo depositado é bem formado');
  });

  it('a remessa fica registrada como Queued, prendendo os documentos', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r));

    const saved = await s.remittances.findById(onlyFile(r.value).remittanceId);
    assert.ok(isOk(saved) && saved.value !== null);
    assert.equal(saved.value.status, 'Queued');

    const held = await s.remittances.findHeldPayables(s.docs);
    assert.ok(isOk(held));
    assert.deepEqual(
      held.value.map((h) => h.payableId),
      [...s.docs].sort(),
    );
  });

  it('consome o NSA — a geração seguinte recebe o número seguinte', async () => {
    const s = await setup();

    const first = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(first));
    assert.equal(onlyFile(first.value).nsa, 1);

    const other = await setup({ docs: ['doc-3', 'doc-4'] });
    const second = await generateRemittance({
      ...other.deps,
      cedenteAccounts: s.accounts,
    })(input(s.cedenteAccountId, other.docs));

    assert.ok(isOk(second), `esperava ok, veio ${isErr(second) ? second.error : '?'}`);
    assert.equal(onlyFile(second.value).nsa, 2, 'o NSA não avançou entre duas gerações');
  });
});

describe('generateRemittance — os campos do cedente no header (#856)', () => {
  const at = (line: string, from: number, to: number) => line.slice(from - 1, to);

  const headersOf = async (
    over: Parameters<typeof setup>[0] = {},
  ): Promise<readonly [string, string]> => {
    const s = await setup(over);
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);

    const stored = await s.storage.getText(onlyFile(r.value).objectKey);
    assert.ok(isOk(stored));
    const lines = stored.value.split('\n').filter((l) => l.length > 0);

    const fileHeader = lines[0];
    const batchHeader = lines[1];
    assert.ok(fileHeader !== undefined && batchHeader !== undefined);
    assert.equal(at(fileHeader, 8, 8), '0', 'primeira linha deve ser o header de arquivo');
    assert.equal(at(batchHeader, 8, 8), '1', 'segunda linha deve ser o header de lote');
    return [fileHeader, batchHeader];
  };

  it('CA2: o DV da agência do cadastro chega às posições 058 dos dois headers', async () => {
    const [fileHeader, batchHeader] = await headersOf({ account: { agencyDigit: '5' } });

    assert.equal(at(fileHeader, 53, 57), '01234', 'a agência ocupa 053-057, e só ela');
    assert.equal(at(fileHeader, 58, 58), '5', 'header de arquivo: 058');
    assert.equal(at(batchHeader, 58, 58), '5', 'header de lote: 058');
  });

  it('CA2: conta sem DV cadastrado sai com BRANCO na 058 — nunca zero por omissão', async () => {
    const [fileHeader, batchHeader] = await headersOf();

    assert.equal(at(fileHeader, 58, 58), ' ');
    assert.equal(at(batchHeader, 58, 58), ' ');
  });

  it('CA2: a 072 fica em BRANCO — o Bradesco não tem 2ª posição de DV de conta', async () => {
    const [fileHeader, batchHeader] = await headersOf({ account: { agencyDigit: '5' } });

    assert.equal(at(fileHeader, 71, 71), '1', 'a 071 leva o DV da conta, que existe');
    assert.equal(at(fileHeader, 72, 72), ' ');
    assert.equal(at(batchHeader, 72, 72), ' ');
  });

  it('CA4: cedente com CNPJ sai com tipo de inscrição 2', async () => {
    const [fileHeader, batchHeader] = await headersOf({
      account: { document: '12345678000199' },
    });

    assert.equal(at(fileHeader, 18, 18), '2');
    assert.equal(at(batchHeader, 18, 18), '2');
  });

  it('CA4: cedente com CPF sai com tipo de inscrição 1 — era onde o literal mentia', async () => {
    const [fileHeader, batchHeader] = await headersOf({ account: { document: '12345678909' } });

    assert.equal(at(fileHeader, 18, 18), '1');
    assert.equal(at(batchHeader, 18, 18), '1');
  });

  it('CA4: o CPF ocupa 019-032 com zeros à esquerda, ao lado do tipo 1', async () => {
    const [fileHeader] = await headersOf({ account: { document: '12345678909' } });

    assert.equal(at(fileHeader, 19, 32), '00012345678909');
  });

  it('CA4: CPF com máscara no cadastro ainda é tipo 1', async () => {
    const [fileHeader] = await headersOf({ account: { document: '123.456.789-09' } });

    assert.equal(at(fileHeader, 18, 18), '1');
  });

  it('CA2: agência com separador RECUSA a geração, e antes de queimar NSA', async () => {
    const s = await setup({ account: { agency: '01234-5' } });
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));

    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-agency-malformed');
    await assertNoNsaBurned(s);
  });

  it('CA3: cedente com CNPJ alfanumérico RECUSA com slug próprio, sem zero-padding e sem NSA', async () => {
    const s = await setup({ account: { document: '12ABC34501DE35' } });
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));

    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-inscription-alphanumeric');
    await assertNoNsaBurned(s);
  });
});

describe('generateRemittance — a chave de casamento do retorno (#752)', () => {
  it('persiste uma referência não vazia para cada documento da remessa', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r));

    const saved = await s.remittances.findById(onlyFile(r.value).remittanceId);
    assert.ok(isOk(saved) && saved.value !== null);

    assert.equal(saved.value.payables.length, s.docs.length);
    for (const d of saved.value.payables) {
      assert.notEqual(d.yourNumber.trim(), '', `título ${d.payableId} sem chave de casamento`);
    }
  });

  it('a referência gravada é a MESMA que saiu no arquivo, para aquele documento', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r));

    const saved = await s.remittances.findById(onlyFile(r.value).remittanceId);
    assert.ok(isOk(saved) && saved.value !== null);

    const stored = await s.storage.getText(onlyFile(r.value).objectKey);
    assert.ok(isOk(stored));

    for (const d of saved.value.payables) {
      assert.ok(
        stored.value.includes(d.yourNumber),
        `referência ${d.yourNumber} não está no arquivo emitido`,
      );
    }
  });

  it('não repete referência entre documentos da mesma remessa', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r));

    const saved = await s.remittances.findById(onlyFile(r.value).remittanceId);
    assert.ok(isOk(saved) && saved.value !== null);

    const refs = saved.value.payables.map((d) => d.yourNumber);
    assert.equal(new Set(refs).size, refs.length);
  });
});

describe('generateRemittance — o que ele recusa', () => {
  it('recusa seleção vazia', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, []));
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-empty-selection');
  });

  it('recusa título já preso em remessa viva', async () => {
    const s = await setup();
    const first = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(first));

    const second = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(second));
    assert.equal(second.error, 'remittance-payables-already-held');
  });

  it('recusa quando falta dado de pagamento de algum documento selecionado', async () => {
    const s = await setup({ docs: ['doc-1'] });
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, ['doc-1', 'doc-ausente']));
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-payments-unavailable');
  });
});

describe('generateRemittance — o título sai da nossa alçada (#792, ADR-0065 §2)', () => {
  it('cada título da remessa fica Transmitido depois da geração', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);

    for (const id of s.docs) {
      assert.equal(s.remittances.payableStatus(id), 'Transmitted', `título ${id}`);
    }
  });

  it('emite um PayableTransmitted por título, com a remessa em que ele foi', async () => {
    const s = await setup();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r));

    const eventos = s.remittances.published().filter((e) => e.type === 'PayableTransmitted');
    assert.equal(eventos.length, s.docs.length, 'um evento por título, nem mais nem menos');
    assert.deepEqual(
      eventos.map((e) => e.payableId).sort(),
      [...s.docs].sort(),
      'os títulos anunciados são os que saíram',
    );

    const file = onlyFile(r.value);
    for (const e of eventos) {
      assert.equal(e.remittanceId, file.remittanceId);
      assert.equal(e.nsa, file.nsa);
      assert.equal(e.fileName, file.fileName);
      assert.ok(e.documentId.length > 0, 'a nota de origem viaja junto: é ela que exibe a trilha');
    }
  });

  it('a falha no upload NÃO desfaz a transição — erra-se para menos', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      storage: {
        ...s.storage,
        putRemittance: async () => Promise.resolve(err('van-storage-unavailable' as const)),
      },
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(r) && r.error === 'remittance-upload-failed');

    for (const id of s.docs) {
      assert.equal(
        s.remittances.payableStatus(id),
        'Transmitted',
        `título ${id} segue transmitido`,
      );
    }
  });

  it('título que deixou de ser Approved recusa a remessa inteira, com o slug do #736', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      remittances: createInMemoryRemittanceRepository({ payableStatuses: approved(['doc-1']) }),
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.equal(isErr(r) ? r.error : null, 'document-not-approved');

    const anySaida = await s.storage.getText('saida/PAG_000000.11082026142605_000001.REM');
    assert.ok(isErr(anySaida), 'remessa recusada não deposita arquivo');
  });
});

describe('generateRemittance — a ordem importa mais que o resultado', () => {
  it('NÃO deposita no bucket quando a persistência da remessa falha', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      remittances: {
        ...s.remittances,
        createAll: async () => Promise.resolve(err('remittance-repository-unavailable' as const)),
      },
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-persist-failed');

    const returns = await s.storage.listReturns();
    assert.ok(isOk(returns));
    const anySaida = await s.storage.getText('saida/PAG_000000.11082026142605_000001.REM');
    assert.ok(isErr(anySaida), 'nenhum arquivo deveria ter sido depositado');
  });

  it('quando o upload falha, a remessa continua registrada e prendendo', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      storage: {
        ...s.storage,
        putRemittance: async () => Promise.resolve(err('van-storage-unavailable' as const)),
      },
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-upload-failed');

    const held = await s.remittances.findHeldPayables(s.docs);
    assert.ok(isOk(held));
    assert.equal(held.value.length, 2, 'documentos seguem presos, não voltam para a fila');
  });
});

describe('generateRemittance — um arquivo, um dia (#712)', () => {
  const readerWithDates = (dates: readonly Date[]): RemittancePaymentReader => ({
    loadPayments: async (ids) =>
      Promise.resolve(
        ok(
          ids.map((id, i) => ({
            payableId: id,
            documentId: `doc-of-${id}`,
            route: 'transfer' as const,
            payee: payee(i + 1),
            valueCents: (i + 1) * 1000,
            paymentDate: dates[i] ?? dates[0] ?? new Date(Date.UTC(2026, 7, 12)),
          })),
        ),
      ),
  });

  it('recusa a seleção com datas de pagamento distintas', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      payments: readerWithDates([new Date(Date.UTC(2026, 7, 12)), new Date(Date.UTC(2026, 7, 13))]),
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-mixed-payment-dates');
  });

  it('não consome NSA nem persiste remessa quando as datas divergem', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      payments: readerWithDates([new Date(Date.UTC(2026, 7, 12)), new Date(Date.UTC(2026, 7, 13))]),
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isErr(r));

    const ok2 = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(ok2), `esperava ok, veio ${isErr(ok2) ? ok2.error : '?'}`);
    assert.equal(onlyFile(ok2.value).nsa, 1);
  });

  it('aceita horários diferentes dentro do mesmo dia', async () => {
    const s = await setup();
    const deps = {
      ...s.deps,
      payments: readerWithDates([
        new Date(Date.UTC(2026, 7, 12, 3, 0)),
        new Date(Date.UTC(2026, 7, 12, 21, 30)),
      ]),
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  });

  it('aceita seleção de um único título', async () => {
    const s = await setup({ docs: ['doc-1'] });
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  });
});

describe('generateRemittance — rota sem emissor (#711, CA3)', () => {
  const readerWithRoute = (route: 'tax-guide'): RemittancePaymentReader => ({
    loadPayments: async (ids) =>
      Promise.resolve(
        ok(
          ids.map((id, i) => ({
            payableId: id,
            documentId: `doc-of-${id}`,
            route,
            valueCents: (i + 1) * 1000,
            paymentDate: new Date(Date.UTC(2026, 7, 12)),
          })),
        ),
      ),
  });

  it('recusa com erro próprio, distinto de dado faltando', async () => {
    for (const route of ['tax-guide'] as const) {
      const s = await setup();
      const r = await generateRemittance({ ...s.deps, payments: readerWithRoute(route) })(
        input(s.cedenteAccountId, s.docs),
      );

      assert.ok(isErr(r), route);
      assert.equal(r.error, 'remittance-launch-form-unsupported');
    }
  });

  it('não deposita nada na fila de saída', async () => {
    const s = await setup();
    let uploads = 0;
    const deps = {
      ...s.deps,
      payments: readerWithRoute('tax-guide'),
      storage: {
        ...s.storage,
        putRemittance: async (name: string, content: string) => {
          uploads += 1;
          return s.storage.putRemittance(name, content);
        },
      },
    };

    await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));

    assert.equal(uploads, 0, 'gravar em saida/ é enfileirar pagamento — não pode acontecer aqui');
  });
});

describe('generateRemittance — trilha da transmissão (#823)', () => {
  const withTimeline = async () => {
    const s = await setup();
    const timeline: TimelineStore = new Map<string, FinancialTimelineEntry[]>();
    const remittances = createInMemoryRemittanceRepository({
      payableStatuses: approved(s.docs),
      timeline,
    });
    return { ...s, timeline, deps: { ...s.deps, remittances } };
  };

  it('uma entry por título, alvo o título, com autor, NSA e your_number', async () => {
    const s = await withTimeline();
    const r = await generateRemittance(s.deps)(input(s.cedenteAccountId, s.docs));
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
    const file = onlyFile(r.value);

    const saved = await s.deps.remittances.findById(file.remittanceId);
    assert.ok(isOk(saved) && saved.value !== null);
    const yourNumberOf = new Map(saved.value.payables.map((p) => [p.payableId, p.yourNumber]));

    for (const payableId of s.docs) {
      const entries = s.timeline.get(`doc-of-${payableId}`) ?? [];
      assert.equal(entries.length, 1, `título ${payableId}: esperava um marco`);
      const entry = entries[0];
      assert.ok(entry !== undefined);
      assert.equal(entry.eventType, 'PayableTransmitted');
      assert.deepEqual(entry.target, { kind: 'Payable', id: payableId });
      assert.equal(entry.actor, GENERATED_BY);
      assert.equal(entry.reason, null);
      assert.equal(entry.occurredAt.getTime(), NOW.getTime());
      assert.deepEqual(entry.changes, [
        { field: 'status', before: 'Approved', after: 'Transmitted' },
        { field: 'remittanceNsa', before: null, after: String(file.nsa) },
        { field: 'remittanceYourNumber', before: null, after: yourNumberOf.get(payableId) },
      ]);
    }
  });

  it('remessa recusada pelo CAS não deixa marco nenhum', async () => {
    const s = await setup();
    const timeline: TimelineStore = new Map<string, FinancialTimelineEntry[]>();
    const deps = {
      ...s.deps,
      remittances: createInMemoryRemittanceRepository({
        payableStatuses: approved(['doc-1']),
        timeline,
      }),
    };

    const r = await generateRemittance(deps)(input(s.cedenteAccountId, s.docs));
    assert.equal(isErr(r) ? r.error : null, 'document-not-approved');
    assert.equal(timeline.size, 0, 'a trilha não pode narrar uma transmissão que não houve');
  });
});
