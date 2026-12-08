use strict; use warnings; use utf8;

# Sondas de qualidade, lote 3. Cada hash: uma edição isolada (aplicada sozinha) num arquivo varrido pelo gate.
# Sensibilidade (S*): o gate DEVE falhar. Fragilidade (F*, expect => 'pass'): o gate DEVE passar.

return [

  # --- outbox-claim-per-consumer ------------------------------------------------------------
  # Afirma: consumidor de outbox decide pendência por consumidor (eventosProcessados), nunca apaga
  # a origem, e consumerId literais em src/workers são únicos. S1: DELETE óbvio. S2: tirar o filtro
  # por consumerId do NOT EXISTS (o arquivo segue citando eventosProcessados). S3: id por constante
  # (hoje só cai por acaso na guarda ">= 3 literais", que vai a 2; com um 4º literal no repo, escapa).
  # F1: comentário no fim de linha de código citando rows.splice(.
  { id => 'OCL-S1', smoke => 'outbox-claim-per-consumer',
    what => 'moveToDeadLetter do claim volta a apagar a linha de origem do ctr_outbox',
    file => 'src/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.ts',
    find => "              const target = rows.find((r) => r.eventId === eventId);\n              if (target === undefined) return;\n",
    replace => "              const target = rows.find((r) => r.eventId === eventId);\n              if (target === undefined) return;\n              await tx.delete(schema.ctrOutbox).where(eq(schema.ctrOutbox.eventId, eventId));\n" },
  { id => 'OCL-S2', smoke => 'outbox-claim-per-consumer',
    what => 'NOT EXISTS da pendência perde o filtro por consumerId: progresso de QUALQUER consumidor tira o evento da fila (defeito #824)',
    file => 'src/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.ts',
    find => "              eq(eventosProcessados.consumerId, consumerId),\n              eq(eventosProcessados.eventId, schema.ctrOutbox.eventId),\n",
    replace => "              eq(eventosProcessados.eventId, schema.ctrOutbox.eventId),\n" },
  { id => 'OCL-S3', smoke => 'outbox-claim-per-consumer',
    what => 'delivery de fornecedor passa a usar constante CONSUMER_ID copiada do payable-view (id duplicado)',
    file => 'src/workers/supplier-view-projection/delivery.ts',
    find => "export const createSupplierProjectionDelivery = (\n  store: SupplierViewStore,\n): EventDelivery<SupplierProjectionMessage> => ({\n  consumerId: 'financial-supplier-view',\n",
    replace => "const CONSUMER_ID = 'financial-payable-view';\n\nexport const createSupplierProjectionDelivery = (\n  store: SupplierViewStore,\n): EventDelivery<SupplierProjectionMessage> => ({\n  consumerId: CONSUMER_ID,\n" },
  { id => 'OCL-F1', smoke => 'outbox-claim-per-consumer', expect => 'pass',
    what => 'comentário no fim da linha (in-memory) documenta que não se usa rows.splice(',
    file => 'src/modules/contracts/adapters/outbox/outbox.in-memory.ts',
    find => "    progress.markDeadLettered(consumerId, eventId, now, errorMessage);\n",
    replace => "    progress.markDeadLettered(consumerId, eventId, now, errorMessage); // nunca rows.splice(i, 1) aqui\n" },

  # --- outbox-aggregate-types-in-check -------------------------------------------------------
  # Afirma: todo FIN_OUTBOX_AGGREGATE_TYPES está na ÚLTIMA definição do CHECK nas migrations .sql
  # versionadas. S1: agregado novo sem migration. S2: migration manual em minúsculas encolhe o CHECK
  # (regex só casa "ADD CONSTRAINT"). F1: comentário SQL de rollback é lido como definição vigente.
  { id => 'AGG-S1', smoke => 'outbox-aggregate-types-in-check',
    what => 'novo agregado Settlement na fonte única sem rodar db:generate',
    file => 'src/modules/financial/adapters/persistence/schemas/mysql.ts',
    find => "export const FIN_OUTBOX_AGGREGATE_TYPES = [\n  'Document',\n",
    replace => "export const FIN_OUTBOX_AGGREGATE_TYPES = [\n  'Document',\n  'Settlement',\n" },
  { id => 'AGG-S2', smoke => 'outbox-aggregate-types-in-check',
    what => 'migration escrita à mão, em minúsculas, recria o CHECK do fin_outbox sem Remittance/ExpectedCounterpart',
    file => 'src/modules/financial/adapters/persistence/migrations/mysql/0061_careless_moon_knight.sql',
    find => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);",
    replace => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);--> statement-breakpoint\nalter table `fin_outbox` drop constraint `fin_outbox_aggregate_type_chk`;--> statement-breakpoint\nalter table `fin_outbox` add constraint `fin_outbox_aggregate_type_chk` check (`aggregate_type` in ('Document', 'Reconciliation', 'Statement', 'ReconciliationPeriod'));" },
  { id => 'AGG-F1', smoke => 'outbox-aggregate-types-in-check', expect => 'pass',
    what => 'comentário SQL de rollback manual cita a definição antiga (sem Remittance) do CHECK',
    file => 'src/modules/financial/adapters/persistence/migrations/mysql/0061_careless_moon_knight.sql',
    find => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);",
    replace => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);\n-- rollback de referência (0028): ALTER TABLE `fin_outbox` ADD CONSTRAINT `fin_outbox_aggregate_type_chk` CHECK (`fin_outbox`.`aggregate_type` IN ('Document', 'Reconciliation', 'Statement'));" },

  # --- drain-closes-every-pool --------------------------------------------------------------
  # Afirma: o drain de run.ts não encadeia 2+ "await x.close()". S1: dois awaits. S2: laço for com
  # um único "await h.close()" textual. S3: tirar a anotação de retorno faz DRAIN_BODY não casar
  # (o arquivo é pulado; a guarda >3 continua satisfeita). F1: comentário dentro do corpo conta.
  { id => 'DRN-S1', smoke => 'drain-closes-every-pool',
    what => 'drain do contract-count fecha os dois pools com awaits em sequência',
    file => 'src/workers/contract-count-projection/run.ts',
    find => "    await Promise.allSettled([contractsHandle.close(), partnersHandle.close()]);\n",
    replace => "    await contractsHandle.close();\n    await partnersHandle.close();\n" },
  { id => 'DRN-S2', smoke => 'drain-closes-every-pool',
    what => 'drain sequencial escrito como laço for...of com await h.close()',
    file => 'src/workers/contract-count-projection/run.ts',
    find => "    await Promise.allSettled([contractsHandle.close(), partnersHandle.close()]);\n",
    replace => "    for (const h of [contractsHandle, partnersHandle]) await h.close();\n" },
  { id => 'DRN-S3', smoke => 'drain-closes-every-pool',
    what => 'drain do supplier-view sem anotação Promise<void> e com closes sequenciais',
    file => 'src/workers/supplier-view-projection/run.ts',
    find => "  const drain = async (): Promise<void> => {\n    controller.abort();\n    await Promise.allSettled([partnersHandle.close(), financialHandle.close()]);\n",
    replace => "  const drain = async () => {\n    controller.abort();\n    await partnersHandle.close();\n    await financialHandle.close();\n" },
  { id => 'DRN-F1', smoke => 'drain-closes-every-pool', expect => 'pass',
    what => 'comentário dentro do drain explica a forma proibida citando os dois awaits',
    file => 'src/workers/contract-count-projection/run.ts',
    find => "    await Promise.allSettled([contractsHandle.close(), partnersHandle.close()]);\n",
    replace => "    // Nunca `await contractsHandle.close(); await partnersHandle.close();` (curto-circuita, #632).\n    await Promise.allSettled([contractsHandle.close(), partnersHandle.close()]);\n" },

  # --- longrunning-drains-pool --------------------------------------------------------------
  # Afirma: todo run.ts long-running (e server.ts) tem uma linha de código com
  # installLastResortHandlers; nenhum job tem. S1: job instala o handler. S2: remover só a chamada
  # (a linha do import continua "usando" o nome). S3: passar shutdown (não drena) em vez de drain.
  # F1: comentário no fim de linha num job cita o nome.
  { id => 'LRD-S1', smoke => 'longrunning-drains-pool',
    what => 'job one-shot do sweeper copia o padrão do worker e instala installLastResortHandlers',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "  const handle = handleR.value;\n",
    replace => "  const handle = handleR.value;\n  installLastResortHandlers(() => handle.close(), processLastResortDeps());\n" },
  { id => 'LRD-S2', smoke => 'longrunning-drains-pool',
    what => 'payable-view worker perde a chamada installLastResortHandlers (import fica)',
    file => 'src/workers/payable-view-projection/run.ts',
    find => "  installLastResortHandlers(drain, processLastResortDeps());\n",
    replace => "" },
  { id => 'LRD-S3', smoke => 'longrunning-drains-pool',
    what => 'runner passa shutdown (só aborta) em vez de drain (fecha pools) ao handler',
    file => 'src/workers/runner/run.ts',
    find => "  installLastResortHandlers(drain, processLastResortDeps());\n",
    replace => "  installLastResortHandlers(async () => shutdown(), processLastResortDeps());\n" },
  { id => 'LRD-F1', smoke => 'longrunning-drains-pool', expect => 'pass',
    what => 'job documenta em comentário de fim de linha que não usa installLastResortHandlers',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "import process from 'node:process';\n",
    replace => "import process from 'node:process'; // one-shot: sem installLastResortHandlers (ADR-0041)\n" },

  # --- pool-builder-single-source -----------------------------------------------------------
  # Afirma: arquivo de src/ com createPool( importa mysql-pool-config.ts. S1: pool cru num job.
  # S2: driver que já importa o builder cria pool com opções cruas (import basta). S3: alias no
  # destructuring do import dinâmico some com o "createPool(". F1: "createPool()" numa string de log.
  { id => 'POOL-S1', smoke => 'pool-builder-single-source',
    what => 'job migrate abre pool mysql2 cru para checar conectividade',
    file => 'src/jobs/migrate/run.ts',
    find => "const EX_CONFIG = 78; // sysexits.h",
    replace => "const probePool = async (uri: string) => (await import('mysql2/promise')).createPool({ uri, connectionLimit: 1 });\n\nconst EX_CONFIG = 78; // sysexits.h" },
  { id => 'POOL-S2', smoke => 'pool-builder-single-source',
    what => 'driver programs ignora cfg.value do builder e passa PoolOptions cru ao createPool',
    file => 'src/modules/programs/adapters/persistence/drivers/mysql-driver.ts',
    find => "    return ok(createPool(cfg.value));\n",
    replace => "    return ok(createPool({ uri: opts.connectionString, connectionLimit: 10 }));\n" },
  { id => 'POOL-S3', smoke => 'pool-builder-single-source',
    what => 'job migrate cria pool cru via import dinâmico com alias (createPool: openPool)',
    file => 'src/jobs/migrate/run.ts',
    find => "const EX_CONFIG = 78; // sysexits.h",
    replace => "const probePool = async (uri: string) => {\n  const { createPool: openPool } = await import('mysql2/promise');\n  return openPool({ uri, connectionLimit: 1 });\n};\n\nconst EX_CONFIG = 78; // sysexits.h" },
  { id => 'POOL-F1', smoke => 'pool-builder-single-source', expect => 'pass',
    what => 'mensagem de erro do sweeper cita createPool() numa string',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "falha ao abrir MySQL: \${handleR.error}",
    replace => "falha ao abrir MySQL (createPool()): \${handleR.error}" },

  # --- immutable-facade-single-source -------------------------------------------------------
  # Afirma: "Object.freeze(" só aparece em linha de código da facade. S1: freeze direto.
  # S2: chamada genérica Object.freeze<T>( não contém "Object.freeze(". F1: comentário de fim de linha.
  { id => 'IMM-S1', smoke => 'immutable-facade-single-source',
    what => 'domínio de documento congela direto com Object.freeze',
    file => 'src/modules/contracts/domain/document/document.ts',
    find => "  const document: ActiveContractDocument = immutable({\n",
    replace => "  const document: ActiveContractDocument = Object.freeze({\n" },
  { id => 'IMM-S2', smoke => 'immutable-facade-single-source',
    what => 'domínio congela direto com argumento de tipo explícito Object.freeze<T>(',
    file => 'src/modules/contracts/domain/document/document.ts',
    find => "  const document: ActiveContractDocument = immutable({\n",
    replace => "  const document = Object.freeze<ActiveContractDocument>({\n" },
  { id => 'IMM-F1', smoke => 'immutable-facade-single-source', expect => 'pass',
    what => 'comentário no fim da linha lembra de não usar Object.freeze() direto',
    file => 'src/modules/contracts/domain/document/document.ts',
    find => "  const document: ActiveContractDocument = immutable({\n",
    replace => "  const document: ActiveContractDocument = immutable({ // não Object.freeze(): DON'T B§5\n" },

  # --- jobs-oneshot-discipline --------------------------------------------------------------
  # Afirma: nenhum job tem new AbortController( / process.on|once('SIG / setInterval(. S1: once
  # literal. S2: sinal vindo de variável num laço. S3: auto-agendamento com setTimeout.
  # F1: setInterval de heartbeat (não é loop de trabalho) num backfill.
  { id => 'JOB-S1', smoke => 'jobs-oneshot-discipline',
    what => 'sweeper instala listener de SIGTERM para fechar o pool',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "  const handle = handleR.value;\n",
    replace => "  const handle = handleR.value;\n  process.once('SIGTERM', () => void handle.close());\n" },
  { id => 'JOB-S2', smoke => 'jobs-oneshot-discipline',
    what => 'sweeper instala listeners de sinal num laço sobre uma lista de sinais',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "  const handle = handleR.value;\n",
    replace => "  const handle = handleR.value;\n  for (const signal of ['SIGTERM', 'SIGINT'] as const) {\n    process.once(signal, () => void handle.close());\n  }\n" },
  { id => 'JOB-S3', smoke => 'jobs-oneshot-discipline',
    what => 'sweeper se re-agenda com setTimeout após cada execução',
    file => 'src/jobs/contracts/sweeper/run.ts',
    find => "  .then((code) => {\n    process.exitCode = code;\n  })\n",
    replace => "  .then((code) => {\n    process.exitCode = code;\n    setTimeout(() => void main(), 24 * 60 * 60_000);\n  })\n" },
  { id => 'JOB-F1', smoke => 'jobs-oneshot-discipline', expect => 'pass',
    what => 'backfill emite heartbeat de progresso com setInterval (unref), sem loop de trabalho',
    file => 'src/jobs/financial/payable-view-backfill/run.ts',
    find => "    const result = await backfillPayableViews(source.value.records, store, clock.now());\n",
    replace => "    const heartbeat = setInterval(() => process.stderr.write('[payable-view-backfill] em andamento\\n'), 30_000);\n    heartbeat.unref();\n    const result = await backfillPayableViews(source.value.records, store, clock.now());\n    clearInterval(heartbeat);\n" },

  # --- partners-soft-delete-coherence -------------------------------------------------------
  # Afirma: tabela com boolean('active') tem deactivated_at e CHECK de coerência. S1: remover o CHECK.
  # S2: polaridade errada (IS NULL) passa porque o regex /s casa um IS NOT NULL de outro CHECK.
  # S3: coluna renomeada para is_active sai do escopo. F1: "false" minúsculo (SQL válido) reprova.
  { id => 'PSD-S1', smoke => 'partners-soft-delete-coherence',
    what => 'par_states perde o CHECK de coerência active/deactivated_at',
    file => 'src/modules/partners/adapters/persistence/schemas/mysql.ts',
    find => "    check(\n      'par_states_active_consistency_chk',\n      sql`(\${t.active} = FALSE) = (\${t.deactivatedAt} IS NOT NULL)`,\n    ),\n",
    replace => "" },
  { id => 'PSD-S2', smoke => 'partners-soft-delete-coherence',
    what => 'CHECK de par_suppliers com polaridade invertida (IS NULL em vez de IS NOT NULL)',
    file => 'src/modules/partners/adapters/persistence/schemas/mysql.ts',
    find => "      'par_suppliers_active_consistency_chk',\n      sql`(\${t.active} = FALSE) = (\${t.deactivatedAt} IS NOT NULL)`,\n",
    replace => "      'par_suppliers_active_consistency_chk',\n      sql`(\${t.active} = FALSE) = (\${t.deactivatedAt} IS NULL)`,\n" },
  { id => 'PSD-S3', smoke => 'partners-soft-delete-coherence',
    what => 'par_states com coluna is_active e sem o CHECK de coerência',
    file => 'src/modules/partners/adapters/persistence/schemas/mysql.ts',
    find => "    active: boolean('active').notNull().default(true),\n    // Preenchido sse inativo (coerência garantida pelo CHECK abaixo).\n    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),\n    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),\n    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),\n  },\n  (t) => [\n    // CHECK: active=false ⟺ deactivated_at preenchido.\n    check(\n      'par_states_active_consistency_chk',\n      sql`(\${t.active} = FALSE) = (\${t.deactivatedAt} IS NOT NULL)`,\n    ),\n",
    replace => "    active: boolean('is_active').notNull().default(true),\n    deactivatedAt: datetime('deactivated_at', { mode: 'date', fsp: 3 }),\n    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),\n    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),\n  },\n  (t) => [\n    check('par_states_uf_len_chk', sql`CHAR_LENGTH(\${t.uf}) = 2`),\n" },
  { id => 'PSD-F1', smoke => 'partners-soft-delete-coherence', expect => 'pass',
    what => 'CHECK de par_states escrito com false minúsculo (equivalente em MySQL)',
    file => 'src/modules/partners/adapters/persistence/schemas/mysql.ts',
    find => "      'par_states_active_consistency_chk',\n      sql`(\${t.active} = FALSE) = (\${t.deactivatedAt} IS NOT NULL)`,\n",
    replace => "      'par_states_active_consistency_chk',\n      sql`(\${t.active} = false) = (\${t.deactivatedAt} IS NOT NULL)`,\n" },

  # --- integration-rerun-safety -------------------------------------------------------------
  # Afirma: teste de integração com "let <x>(Seq|Sequence|Counter|Idx|Nth) = 0" tem delete( e
  # before(. S1: contador novo sem limpeza. S2: limpeza só na saída (before( de conexão satisfaz).
  # S3: contador com nome fora da lista de sufixos. F1: contador de spy (não é chave) reprova.
  { id => 'IRS-S1', smoke => 'integration-rerun-safety',
    what => 'teste de contrapartida deriva FITID de contador de processo e não limpa',
    file => 'tests/modules/financial/adapters/persistence/expected-counterpart-store.drizzle-mysql.test.ts',
    find => "const buildCounterpart = () => {\n",
    replace => "let fitidSeq = 0;\nconst nextFitid = (): string => `FITID-INT-\${String(++fitidSeq).padStart(6, '0')}`;\n\nconst buildCounterpart = () => {\n" },
  { id => 'IRS-S2', smoke => 'integration-rerun-safety',
    what => 'remittance-read perde a limpeza do beforeEach e fica só com a do after',
    file => 'tests/modules/financial/adapters/persistence/remittance-read.drizzle-mysql.test.ts',
    find => "    beforeEach(async () => {\n      await handle.db.delete(finRemittancePayables);\n      await handle.db.delete(finRemittances);\n      await handle.db.delete(finPayables);\n      await handle.db.delete(finDocuments);\n      await handle.db.delete(finOutbox);\n    });\n",
    replace => "" },
  { id => 'IRS-S3', smoke => 'integration-rerun-safety',
    what => 'contador de processo com nome fora dos sufixos (fitidNumber) compõe chave sem limpeza',
    file => 'tests/modules/financial/adapters/persistence/expected-counterpart-store.drizzle-mysql.test.ts',
    find => "const buildCounterpart = () => {\n",
    replace => "let fitidNumber = 0;\nconst nextFitid = (): string => `FITID-INT-\${String(++fitidNumber).padStart(6, '0')}`;\n\nconst buildCounterpart = () => {\n" },
  { id => 'IRS-F1', smoke => 'integration-rerun-safety', expect => 'pass',
    what => 'contador que só conta chamadas de um spy de publicação (não compõe chave)',
    file => 'tests/modules/financial/adapters/persistence/expected-counterpart-store.drizzle-mysql.test.ts',
    find => "const buildCounterpart = () => {\n",
    replace => "let publishCounter = 0;\nconst countingPublish = (): void => {\n  publishCounter += 1;\n};\n\nconst buildCounterpart = () => {\n" },
];
