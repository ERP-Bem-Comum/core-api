import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { is } from 'drizzle-orm';
import { MySqlTable, getTableConfig } from 'drizzle-orm/mysql-core';

import { PROJECT_ROOT } from '../support/source-scan.ts';

const SCHEMA_FILES = [
  'src/modules/auth/adapters/persistence/schemas/mysql.ts',
  'src/modules/budget-plans/adapters/persistence/schemas/mysql.ts',
  'src/modules/contracts/adapters/persistence/schemas/mysql.ts',
  'src/modules/financial/adapters/persistence/schemas/mysql.ts',
  'src/modules/notifications/adapters/persistence/schemas/mysql.ts',
  'src/modules/partners/adapters/persistence/schemas/mysql.ts',
  'src/modules/programs/adapters/persistence/schemas/mysql.ts',
  'src/shared/persistence/schemas/eventos-processados.ts',
];

const REFERENCE_COLUMN = /(_id|_ref)$/;

const CROSS_MODULE =
  'referência a outro módulo: o ADR-0014 proíbe FK entre módulos, que precisam poder ser extraídos';
const BY_IDENTITY =
  'referência a outro agregado do mesmo módulo, por identidade: FK cross-aggregate é proibida (Evans, ADR-0014)';
const OUTBOX =
  'outbox é log append-only (ADR-0015, ADR-0022): o evento sobrevive ao agregado e não depende de linha viva';
const DEAD_LETTER =
  'dead-letter guarda a desistência de um consumidor sem apagar a linha de origem (ADR-0064)';
const PROCESSED =
  'registro de idempotência por consumidor, compartilhado entre módulos (ADR-0015, ADR-0064)';
const READ_MODEL =
  'read-model é projeção derivada, truncável e reconstruível a partir do outbox (ADR-0022)';
const STORAGE_KEY = 'chave de objeto no storage S3 (ADR-0019), não linha de tabela';
const POLYMORPHIC = 'pai polimórfico (contrato ou aditivo): uma FK só não alcança as duas tabelas';
const SEQUENCE = 'contador interno por contrato; contrato nunca é apagado, então não há órfão';
const DEPRECATED =
  'tabela deprecada do expand/contract da remessa por título: o DROP só acontece depois de conferida a cópia para fin_remittance_payables';

const REGISTRY: Readonly<Record<string, string>> = {
  'auth_outbox.event_id': OUTBOX,
  'auth_outbox.aggregate_id': OUTBOX,
  'auth_user.collaborator_id': CROSS_MODULE,
  'bgp_outbox.event_id': OUTBOX,
  'bgp_outbox.aggregate_id': OUTBOX,
  'bgp_budget_plans.program_ref': CROSS_MODULE,
  'bgp_budget_results.budget_id': BY_IDENTITY,
  'bgp_budget_results.subcategory_id': BY_IDENTITY,
  'bgp_budgets.partner_ref': CROSS_MODULE,
  'ctr_amendments.signed_document_ref': STORAGE_KEY,
  'ctr_contracts.contractor_id': CROSS_MODULE,
  'ctr_contracts.program_id': CROSS_MODULE,
  'ctr_contracts.budget_plan_id': CROSS_MODULE,
  'ctr_contracts.cost_center_ref': CROSS_MODULE,
  'ctr_contracts.category_ref': CROSS_MODULE,
  'ctr_contracts.subcategory_ref': CROSS_MODULE,
  'ctr_amendment_seq.contract_id': SEQUENCE,
  'ctr_documents.parent_id': POLYMORPHIC,
  'ctr_documents.superseded_by_document_id': BY_IDENTITY,
  'ctr_outbox.event_id': OUTBOX,
  'ctr_outbox.aggregate_id': OUTBOX,
  'ctr_outbox_dead_letter.consumer_id': DEAD_LETTER,
  'ctr_outbox_dead_letter.event_id': DEAD_LETTER,
  'ctr_outbox_dead_letter.aggregate_id': DEAD_LETTER,
  'eventos_processados.consumer_id': PROCESSED,
  'eventos_processados.event_id': PROCESSED,
  'fin_bank_statements.debit_account_ref': BY_IDENTITY,
  'fin_categories.parent_id': BY_IDENTITY,
  'fin_categories.cost_center_id': BY_IDENTITY,
  'fin_document_timeline.event_id': BY_IDENTITY,
  'fin_document_timeline.target_id': BY_IDENTITY,
  'fin_document_timeline.actor_ref': CROSS_MODULE,
  'fin_documents.supplier_ref': CROSS_MODULE,
  'fin_documents.contract_ref': CROSS_MODULE,
  'fin_documents.budget_plan_ref': CROSS_MODULE,
  'fin_documents.category_ref': BY_IDENTITY,
  'fin_documents.subcategory_ref': CROSS_MODULE,
  'fin_documents.cost_center_ref': BY_IDENTITY,
  'fin_documents.program_ref': CROSS_MODULE,
  'fin_documents.debit_account_ref': BY_IDENTITY,
  'fin_documents.approver_ref': CROSS_MODULE,
  'fin_expected_counterpart.destination_account_ref': BY_IDENTITY,
  'fin_expected_counterpart.origin_account_ref': BY_IDENTITY,
  'fin_expected_counterpart.origin_reconciliation_ref': BY_IDENTITY,
  'fin_expected_counterpart.origin_transaction_ref': BY_IDENTITY,
  'fin_expected_counterpart.matched_transaction_ref': BY_IDENTITY,
  'fin_manual_entries.supplier_ref': CROSS_MODULE,
  'fin_manual_entries.budget_plan_ref': CROSS_MODULE,
  'fin_manual_entries.subcategory_ref': CROSS_MODULE,
  'fin_manual_entries.category_ref': BY_IDENTITY,
  'fin_manual_entries.cost_center_ref': BY_IDENTITY,
  'fin_manual_entries.program_ref': CROSS_MODULE,
  'fin_manual_entries.destination_account_ref': BY_IDENTITY,
  'fin_outbox.event_id': OUTBOX,
  'fin_outbox.aggregate_id': OUTBOX,
  'fin_outbox_dead_letter.consumer_id': DEAD_LETTER,
  'fin_outbox_dead_letter.event_id': DEAD_LETTER,
  'fin_outbox_dead_letter.aggregate_id': DEAD_LETTER,
  'fin_payable_view.payable_id': READ_MODEL,
  'fin_payable_view.document_id': READ_MODEL,
  'fin_payable_view.supplier_ref': READ_MODEL,
  'fin_payable_view.contract_ref': READ_MODEL,
  'fin_payable_view.category_ref': READ_MODEL,
  'fin_payable_view.budget_plan_ref': READ_MODEL,
  'fin_payable_view.subcategory_ref': READ_MODEL,
  'fin_payable_view.cost_center_ref': READ_MODEL,
  'fin_payable_view.program_ref': READ_MODEL,
  'fin_payable_view.debit_account_ref': READ_MODEL,
  'fin_reconciliation_items.payable_id': BY_IDENTITY,
  'fin_reconciliation_periods.debit_account_ref': BY_IDENTITY,
  'fin_reconciliations.transaction_id': BY_IDENTITY,
  'fin_rejected_suggestions.transaction_id': BY_IDENTITY,
  'fin_rejected_suggestions.payable_id': BY_IDENTITY,
  'fin_remittance_documents.remittance_id': DEPRECATED,
  'fin_remittance_documents.document_id': DEPRECATED,
  'fin_remittances.cedente_account_id': BY_IDENTITY,
  'fin_statement_transactions.debit_account_ref': BY_IDENTITY,
  'fin_supplier_view.supplier_ref': READ_MODEL,
  'par_collaborator_history.collaborator_id': BY_IDENTITY,
  'par_collaborator_history.changed_by_user_id': CROSS_MODULE,
  'par_contract_count_processed.event_id': PROCESSED,
  'par_contract_count_view.contractor_ref': READ_MODEL,
  'par_email_outbox.event_id': OUTBOX,
  'par_email_outbox.aggregate_id': OUTBOX,
  'par_invite_tokens.collaborator_id': BY_IDENTITY,
  'par_outbox.event_id': OUTBOX,
  'par_outbox.aggregate_id': OUTBOX,
  'par_outbox_dead_letter.consumer_id': DEAD_LETTER,
  'par_outbox_dead_letter.event_id': DEAD_LETTER,
  'par_outbox_dead_letter.aggregate_id': DEAD_LETTER,
  'par_user_profiles.user_ref': CROSS_MODULE,
  'par_user_profiles.collaborator_ref': BY_IDENTITY,
  'prg_outbox.event_id': OUTBOX,
  'prg_outbox.aggregate_id': OUTBOX,
};

const tablesOf = async (relPath: string): Promise<readonly MySqlTable[]> => {
  const mod = (await import(pathToFileURL(join(PROJECT_ROOT, relPath)).href)) as Record<
    string,
    unknown
  >;
  return Object.values(mod).filter((value): value is MySqlTable => is(value, MySqlTable));
};

const referenceColumnsWithoutFk = async (): Promise<readonly string[]> => {
  const found = new Set<string>();
  for (const file of SCHEMA_FILES) {
    for (const table of await tablesOf(file)) {
      const config = getTableConfig(table);
      const withFk = new Set(
        config.foreignKeys.flatMap((fk) => fk.reference().columns.map((c) => c.name)),
      );
      for (const column of config.columns) {
        if (REFERENCE_COLUMN.test(column.name) && !withFk.has(column.name)) {
          found.add(`${config.name}.${column.name}`);
        }
      }
    }
  }
  return [...found].sort();
};

describe('FK omitida — toda coluna de referência sem FK tem o motivo registrado', () => {
  it('nenhuma coluna *_id/*_ref sem FK fica fora do registro, e nenhuma registrada ganhou FK', async () => {
    const actual = await referenceColumnsWithoutFk();
    const registered = Object.keys(REGISTRY).sort();
    const unregistered = actual.filter((c) => !(c in REGISTRY));
    const stale = registered.filter((c) => !actual.includes(c));
    assert.deepEqual(
      { unregistered, stale },
      { unregistered: [], stale: [] },
      'Coluna de referência sem FK precisa de motivo no REGISTRY deste teste (unregistered). ' +
        'Coluna registrada que ganhou FK ou deixou de existir sai do REGISTRY (stale).',
    );
  });

  it('todo motivo registrado cita a decisão que autoriza a omissão', () => {
    const vague = Object.entries(REGISTRY).filter(([, reason]) => reason.trim().length < 40);
    assert.deepEqual(vague, []);
  });
});
