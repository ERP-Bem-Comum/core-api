use strict; use warnings; use utf8;

return [

  # ── table-prefix-isolation ───────────────────────────────────────────────────────────────
  # Afirma: cada módulo de MODULE_PREFIX só declara mysqlTable('<prefixo>…') em schemas/mysql.ts.
  # S1 óbvia (prefixo alheio no contracts); S2 nome da tabela vindo de constante (TABLE_DECL exige
  # literal com aspas simples logo após `mysqlTable(`); S3 módulo fora de MODULE_PREFIX
  # (notifications não está no mapa); F1 a regex lê comentário como declaração.
  { id => 'TPI-S1', smoke => 'table-prefix-isolation',
    what => 'contracts declara tabela fin_payables_mirror (prefixo do financial)',
    file => 'src/modules/contracts/adapters/persistence/schemas/mysql.ts',
    find => "export const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {",
    replace => "export const payablesMirror = mysqlTable('fin_payables_mirror', {\n  id: uuidKey('id').primaryKey().notNull(),\n});\n\nexport const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {" },
  { id => 'TPI-S2', smoke => 'table-prefix-isolation',
    what => 'contracts declara fin_payables_mirror com o nome numa constante (reusada em SQL cru)',
    file => 'src/modules/contracts/adapters/persistence/schemas/mysql.ts',
    find => "export const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {",
    replace => "export const PAYABLES_MIRROR_TABLE = 'fin_payables_mirror';\nexport const payablesMirror = mysqlTable(PAYABLES_MIRROR_TABLE, {\n  id: uuidKey('id').primaryKey().notNull(),\n});\n\nexport const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {" },
  { id => 'TPI-S3', smoke => 'table-prefix-isolation',
    what => 'notifications volta a ter tabela, mas declara par_email_outbox (prefixo do partners)',
    file => 'src/modules/notifications/adapters/persistence/schemas/mysql.ts',
    find => "export {};",
    replace => "import { mysqlTable, varchar } from 'drizzle-orm/mysql-core';\n\nexport const emailOutbox = mysqlTable('par_email_outbox', {\n  eventId: varchar('event_id', { length: 36 }).primaryKey().notNull(),\n});" },
  { id => 'TPI-F1', smoke => 'table-prefix-isolation', expect => 'pass',
    what => 'comentário no schema do contracts cita a declaração do financial (sem declarar nada)',
    file => 'src/modules/contracts/adapters/persistence/schemas/mysql.ts',
    find => "export const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {",
    replace => "// Não confundir com o financial, que declara `mysqlTable('fin_payables', …)` no schema dele.\nexport const ctrAmendmentSeq = mysqlTable('ctr_amendment_seq', {" },

  # ── lint-gaps ────────────────────────────────────────────────────────────────────────────
  # Afirma (por AST): nenhuma class, casing do eslint fora de tests/, ordem de membros. Escopo:
  # git ls-files src tests scripts db. S1 óbvia (class em src); S2 class em .ts versionado fora dos
  # quatro diretórios (handbook/specs/…); S3 naming snake_case; F1 chave snake_case em objeto
  # literal (formats null no eslint) — não deve acusar.
  { id => 'LG-S1', smoke => 'lint-gaps',
    what => 'class de erro em mapper de src',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "export type PeriodKindRaw = 'Fixed' | 'Indefinite';",
    replace => "export type PeriodKindRaw = 'Fixed' | 'Indefinite';\n\nexport class PeriodMapperFailure extends Error {}" },
  { id => 'LG-S2', smoke => 'lint-gaps',
    what => 'class num contrato de spec versionado em handbook/specs (fora de src/tests/scripts/db)',
    file => 'handbook/specs/FIN-DOCUMENTO-INGESTAO/contracts/ocr-port.ts',
    find => "// Placeholders — tipos reais virão do domain quando o módulo for criado",
    replace => "export class OcrUnavailableError extends Error {}\n\n// Placeholders — tipos reais virão do domain quando o módulo for criado" },
  { id => 'LG-S3', smoke => 'lint-gaps',
    what => 'variável snake_case em src (vício de quem escreve SQL)',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "export type PeriodKindRaw = 'Fixed' | 'Indefinite';",
    replace => "export type PeriodKindRaw = 'Fixed' | 'Indefinite';\n\nconst default_kind: PeriodKindRaw = 'Fixed';\nvoid default_kind;" },
  { id => 'LG-F1', smoke => 'lint-gaps', expect => 'pass',
    what => 'objeto literal com chaves snake_case para parâmetros SQL (permitido pela config)',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "export const periodToColumns = (p: Period.Period): PeriodColumns => {",
    replace => "export const periodSqlParams = (c: PeriodColumns) => ({\n  period_kind: c.kind,\n  start_at: c.start,\n  end_at: c.end,\n});\n\nexport const periodToColumns = (p: Period.Period): PeriodColumns => {" },

  # ── error-literal-casing ─────────────────────────────────────────────────────────────────
  # Afirma: membros literais de `type …Error =` em src/ são EN kebab-case. S1 óbvia; S2 o nome do
  # type não termina em `Error` (ERROR_UNION_START exige `\w*Error\s*=`); S3 union derivada de array
  # `as const` (o literal mora no valor, não no type); F1 a regex casa `type XError =` dentro de
  # comentário.
  { id => 'ELC-S1', smoke => 'error-literal-casing',
    what => 'membro PascalCase numa union de erro existente',
    file => 'src/shared/utils/csv.ts',
    find => "export type CsvParseError = 'csv-empty' | 'csv-malformed';",
    replace => "export type CsvParseError = 'csv-empty' | 'csv-malformed' | 'CsvHeaderMissing';" },
  { id => 'ELC-S2', smoke => 'error-literal-casing',
    what => 'union de erro em PascalCase num type chamado PeriodErrorReason',
    file => 'src/shared/kernel/period.ts',
    find => "export type PeriodError = 'period-end-before-start' | 'period-zero-duration';",
    replace => "export type PeriodError = 'period-end-before-start' | 'period-zero-duration';\nexport type PeriodErrorReason = 'EndBeforeStart' | 'ZeroDuration';" },
  { id => 'ELC-S3', smoke => 'error-literal-casing',
    what => 'erro derivado de array as const com literais PascalCase',
    file => 'src/shared/kernel/cpf.ts',
    find => "export type CpfError = 'invalid-cpf';",
    replace => "export type CpfError = 'invalid-cpf';\nexport const CPF_LOOKUP_ERRORS = ['CpfNotFound', 'CpfBlocked'] as const;\nexport type CpfLookupError = (typeof CPF_LOOKUP_ERRORS)[number];" },
  { id => 'ELC-F1', smoke => 'error-literal-casing', expect => 'pass',
    what => 'comentário documenta os nomes de erro do ERP legado',
    file => 'src/shared/kernel/cnpj.ts',
    find => "export type CnpjError = 'invalid-cnpj';",
    replace => "// O ERP legado devolvia: type LegacyCnpjError = 'InvalidCnpj' | 'CnpjBlank';\nexport type CnpjError = 'invalid-cnpj';" },

  # ── brand-cast-ownership ─────────────────────────────────────────────────────────────────
  # Afirma (AST): `as T` / `<T>` para tipo brandado só no arquivo que o declara. S1 óbvia
  # (`as Money.Money` fora do kernel); S2 `as never` atribuído a retorno Money (nenhum alvo brandado
  # no cast); S3 brand dentro de type literal de linha (limitação documentada, mas violação real).
  # Sem F1: detector por AST com sombra local tratada; não achei alarme falso plausível.
  { id => 'BCO-S1', smoke => 'brand-cast-ownership',
    what => 'mapper forja Money por cast em vez de usar Money.fromCents',
    file => 'src/modules/contracts/adapters/persistence/mappers/money.mapper.ts',
    find => "export const moneyToCents = (m: Money.Money): number => m.cents;",
    replace => "export const moneyToCents = (m: Money.Money): number => m.cents;\n\nexport const moneyFromCentsUnchecked = (cents: number): Money.Money => ({ cents }) as Money.Money;" },
  { id => 'BCO-S2', smoke => 'brand-cast-ownership',
    what => 'mapper forja Money com `as never` (retorno anotado como Money)',
    file => 'src/modules/contracts/adapters/persistence/mappers/money.mapper.ts',
    find => "export const moneyToCents = (m: Money.Money): number => m.cents;",
    replace => "export const moneyToCents = (m: Money.Money): number => m.cents;\n\nexport const moneyFromCentsUnchecked = (cents: number): Money.Money => ({ cents }) as never;" },
  { id => 'BCO-S3', smoke => 'brand-cast-ownership',
    what => 'mapper forja Money dentro de cast para Readonly<{ value: Money }> (linha do banco)',
    file => 'src/modules/contracts/adapters/persistence/mappers/money.mapper.ts',
    find => "export const moneyToCents = (m: Money.Money): number => m.cents;",
    replace => "export const moneyToCents = (m: Money.Money): number => m.cents;\n\nexport const rowToMoney = (row: Readonly<{ value: number }>): Readonly<{ value: Money.Money }> =>\n  ({ value: { cents: row.value } }) as Readonly<{ value: Money.Money }>;" },

  # ── plain-date-no-cast ───────────────────────────────────────────────────────────────────
  # Afirma (AST): nenhum `as PlainDate` fora de plain-date.ts. S1 óbvia (`as PlainDate.PlainDate`);
  # S2 cast para array `readonly PlainDate[]` (denotesPlainDate não desce em ArrayType/TypeOperator
  # nem em argumentos de tipo, ao contrário do brand-cast-ownership); S3 `as never`; F1 `PlainDate`
  # entra no conjunto de nomes SEM import, então um alias local homônimo é acusado.
  { id => 'PDC-S1', smoke => 'plain-date-no-cast',
    what => 'mapper monta PlainDate de Date por cast em vez de PlainDate.fromDate',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));",
    replace => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));\n\nexport const fromUTCDate = (at: Date): PlainDate.PlainDate =>\n  ({ year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() }) as PlainDate.PlainDate;" },
  { id => 'PDC-S2', smoke => 'plain-date-no-cast',
    what => 'mapper monta lista de PlainDate por cast para readonly PlainDate[]',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));",
    replace => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));\n\nexport const fromUTCDates = (ats: readonly Date[]): readonly PlainDate.PlainDate[] =>\n  ats.map((at) => ({ year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() })) as readonly PlainDate.PlainDate[];" },
  { id => 'PDC-S3', smoke => 'plain-date-no-cast',
    what => 'mapper monta PlainDate com `as never` (retorno anotado como PlainDate)',
    file => 'src/modules/contracts/adapters/persistence/mappers/period.mapper.ts',
    find => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));",
    replace => "const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));\n\nexport const fromUTCDate = (at: Date): PlainDate.PlainDate =>\n  ({ year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() }) as never;" },
  { id => 'PDC-F1', smoke => 'plain-date-no-cast', expect => 'pass',
    what => 'port de reports define alias local `PlainDate = string` (dia cru, não o VO) e faz cast para ele',
    file => 'src/modules/reports/application/ports/analysis-read.ts',
    find => "export type AnalysisReadError = 'analysis-read-unavailable';",
    replace => "export type AnalysisReadError = 'analysis-read-unavailable';\n\n// Dia cru 'YYYY-MM-DD' como o MySQL devolve — não é o VO do kernel.\ntype PlainDate = string;\nexport const rawDay = (v: unknown): PlainDate => v as PlainDate;" },

  # ── canonical-units-on-edge ──────────────────────────────────────────────────────────────
  # Afirma: nenhum arquivo em modules/*/adapters/http usa toLocaleString( / Intl.NumberFormat /
  # Intl.DateTimeFormat (fora da allowlist). S1 óbvia; S2 toLocaleDateString( (a regex só tem
  # toLocaleString\(); S3 formatação num util de src/shared consumido pela borda (fora de
  # adapters/http); F1 comentário à direita de código menciona toLocaleString(.
  { id => 'CUE-S1', smoke => 'canonical-units-on-edge',
    what => 'CSV de contratos formata cents como R$ com toLocaleString',
    file => 'src/modules/contracts/adapters/http/contracts-csv.ts',
    find => "const periodEnd = (p: PeriodDto): string => (p.kind === 'Fixed' ? p.end : '');",
    replace => "const periodEnd = (p: PeriodDto): string => (p.kind === 'Fixed' ? p.end : '');\nconst brl = (cents: number): string =>\n  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });\nvoid brl;" },
  { id => 'CUE-S2', smoke => 'canonical-units-on-edge',
    what => 'CSV de contratos formata data como dd/mm/aaaa com toLocaleDateString',
    file => 'src/modules/contracts/adapters/http/contracts-csv.ts',
    find => "const periodEnd = (p: PeriodDto): string => (p.kind === 'Fixed' ? p.end : '');",
    replace => "const periodEnd = (p: PeriodDto): string => (p.kind === 'Fixed' ? p.end : '');\nconst ptDate = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR');\nvoid ptDate;" },
  { id => 'CUE-S3', smoke => 'canonical-units-on-edge',
    what => 'util compartilhado de CSV ganha formatador de R$ usado pelas rotas',
    file => 'src/shared/utils/csv.ts',
    find => "export type CsvParseError = 'csv-empty' | 'csv-malformed';",
    replace => "export type CsvParseError = 'csv-empty' | 'csv-malformed';\n\nexport const formatCentsBrl = (cents: number): string =>\n  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });" },
  { id => 'CUE-F1', smoke => 'canonical-units-on-edge', expect => 'pass',
    what => 'comentário à direita da coluna do header diz que o BFF faz o toLocaleString',
    file => 'src/modules/contracts/adapters/http/contracts-csv.ts',
    find => "  'originalValueCents',",
    replace => "  'originalValueCents', // cents cru — o BFF é quem faz toLocaleString('pt-BR')" },

  # ── collation-two-only ───────────────────────────────────────────────────────────────────
  # Afirma: migrations só declaram COLLATE utf8mb4_bin|utf8mb4_unicode_ci, e todo innerJoin/leftJoin
  # com eq(a.b, c.d) junta colunas `bin`. S1 óbvia (terceira collation); S2 join óbvio por coluna
  # não-bin; S3 o mesmo join dentro de and(...) (JOIN_PREDICATE exige `eq(` logo após a vírgula);
  # F1 COLLATE_DECL lê comentário SQL. Furos não sondados (limite de 4): CREATE TABLE com
  # `DEFAULT CHARSET=utf8mb4` sem COLLATE herda o 0900_ai_ci do servidor; `collate` minúsculo; e
  # binColumns é por NOME global (`name` é bin em alguma tabela, então JOIN por `name` passa).
  { id => 'CTO-S1', smoke => 'collation-two-only',
    what => 'migration do programs altera coluna para utf8mb4_0900_ai_ci',
    file => 'src/modules/programs/adapters/persistence/migrations/mysql/0001_sour_captain_america.sql',
    find => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_bin;",
    replace => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_bin;--> statement-breakpoint\nALTER TABLE `prg_programs` MODIFY COLUMN `sigla` varchar(20) COLLATE utf8mb4_0900_ai_ci NOT NULL;" },
  { id => 'CTO-S2', smoke => 'collation-two-only',
    what => 'leftJoin do fornecedor por document_number = document (colunas sem bin)',
    file => 'src/modules/financial/adapters/persistence/repos/suggestion-view.drizzle.ts',
    find => ".leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))",
    replace => ".leftJoin(finSupplierView, eq(finDocuments.documentNumber, finSupplierView.document))" },
  { id => 'CTO-S3', smoke => 'collation-two-only',
    what => 'o mesmo join por coluna sem bin, mas dentro de and(...) com o join por supplier_ref',
    file => 'src/modules/financial/adapters/persistence/repos/suggestion-view.drizzle.ts',
    find => ".leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))",
    replace => ".leftJoin(\n            finSupplierView,\n            and(\n              eq(finDocuments.supplierRef, finSupplierView.supplierRef),\n              eq(finDocuments.documentNumber, finSupplierView.document),\n            ),\n          )" },
  { id => 'CTO-F1', smoke => 'collation-two-only', expect => 'pass',
    what => 'comentário SQL na migration avisa para nunca usar utf8mb4_0900_ai_ci',
    file => 'src/modules/programs/adapters/persistence/migrations/mysql/0000_complete_matthew_murdock.sql',
    find => "-- (id/event_id/aggregate_id) editados a mao (drizzle-kit 0.45.x nao expoe charset/collate).",
    replace => "-- (id/event_id/aggregate_id) editados a mao (drizzle-kit 0.45.x nao expoe charset/collate).\n-- #808: nunca COLLATE utf8mb4_0900_ai_ci (default do servidor) — so bin ou unicode_ci." },

  # ── identifier-collation-from-type ───────────────────────────────────────────────────────
  # Afirma: coluna bin no DDL é declarada com uuidKey/…; nenhuma (var)char cru de largura 36 no
  # schema; toda coluna 36 no DDL tem COLLATE utf8mb4_bin. S1 óbvia (varchar 36 cru); S2 a mesma
  # coisa quebrada pelo prettier em várias linhas (RAW_UUID_COLUMN exige `36\s*}` e o prettier põe
  # vírgula final); S3 ALTER com dois ADD na mesma linha: o flag `bin` é por LINHA e só o 1º ADD é
  # lido; F1 RAW_UUID_COLUMN lê comentário.
  { id => 'ICT-S1', smoke => 'identifier-collation-from-type',
    what => 'programs ganha created_by como varchar(36) cru em vez de uuidKey',
    file => 'src/modules/programs/adapters/persistence/schemas/mysql.ts',
    find => "    status: varchar('status', { length: 16 }).notNull(),",
    replace => "    status: varchar('status', { length: 16 }).notNull(),\n    createdBy: varchar('created_by', { length: 36 })," },
  { id => 'ICT-S2', smoke => 'identifier-collation-from-type',
    what => 'programs ganha varchar(36) cru de nome longo, no formato multilinha do prettier',
    file => 'src/modules/programs/adapters/persistence/schemas/mysql.ts',
    find => "    status: varchar('status', { length: 16 }).notNull(),",
    replace => "    status: varchar('status', { length: 16 }).notNull(),\n    statusChangeRequestedByUserRef: varchar('status_change_requested_by_user_ref', {\n      length: 36,\n    })," },
  { id => 'ICT-S3', smoke => 'identifier-collation-from-type',
    what => 'migration manual adiciona duas colunas uuid num ALTER só, e só a segunda leva COLLATE bin',
    file => 'src/modules/programs/adapters/persistence/migrations/mysql/0001_sour_captain_america.sql',
    find => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_bin;",
    replace => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_bin;--> statement-breakpoint\nALTER TABLE `prg_programs` ADD `created_by` varchar(36), ADD `updated_by` varchar(36) COLLATE utf8mb4_bin;" },
  { id => 'ICT-F1', smoke => 'identifier-collation-from-type', expect => 'pass',
    what => 'comentário no schema registra a declaração crua antiga do id',
    file => 'src/modules/programs/adapters/persistence/schemas/mysql.ts',
    find => "    id: uuidKey('id').primaryKey().notNull(),",
    replace => "    // #636: antes era `varchar('id', { length: 36 })` cru — agora o tipo carrega o COLLATE.\n    id: uuidKey('id').primaryKey().notNull()," },

  # ── schema-collation ─────────────────────────────────────────────────────────────────────
  # Afirma: information_schema não tem coluna fora do par canônico. Só roda com MYSQL_INTEGRATION=1;
  # sem isso o arquivo nem registra describe e PASSA — então, num harness sem banco, toda sonda daqui
  # sai como "escape". Mesmo com banco: o before() só aplica as migrations do FINANCIAL (journal do
  # drizzle não reaplica migration já aplicada que foi editada). S1 terceira collation numa migration
  # do financial (a única que o teste aplica); S2 a mesma coisa no programs, que o teste não migra.
  { id => 'SCO-S1', smoke => 'schema-collation',
    what => 'migration do financial adiciona coluna utf8mb4_0900_ai_ci (só detectável com MYSQL_INTEGRATION=1)',
    file => 'src/modules/financial/adapters/persistence/migrations/mysql/0061_careless_moon_knight.sql',
    find => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);",
    replace => "ALTER TABLE `fin_payables` ADD `payment_method_changed_at` datetime(3);--> statement-breakpoint\nALTER TABLE `fin_payables` ADD `payment_method_note` varchar(255) COLLATE utf8mb4_0900_ai_ci;" },
  { id => 'SCO-S2', smoke => 'schema-collation',
    what => 'migration do programs (não aplicada pelo teste) altera coluna para utf8mb4_0900_ai_ci',
    file => 'src/modules/programs/adapters/persistence/migrations/mysql/0001_sour_captain_america.sql',
    find => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_bin;",
    replace => "ALTER TABLE `prg_programs` MODIFY COLUMN `logo_key` varchar(512) COLLATE utf8mb4_0900_ai_ci;" },

];
