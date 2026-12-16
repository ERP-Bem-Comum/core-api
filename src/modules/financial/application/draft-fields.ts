import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import * as Money from '../../../shared/kernel/money.ts';
import * as UserRef from '../../../shared/kernel/user-ref.ts';
import { SupplierRef, type PartnerRefError } from '#src/modules/partners/public-api/refs.ts';
import {
  ContractRef,
  BudgetPlanRef,
  CategoryRef,
  SubcategoryRef,
  CostCenterRef,
  ProgramRef,
  type FinancialRefError,
} from '../domain/shared/refs.ts';
import type { DocumentId } from '../domain/shared/document-id.ts';
import type { SourceFileRef } from '../domain/document/source-file-ref.ts';
import * as Retention from '../domain/shared/retention.ts';
import * as RegisteredTax from '../domain/shared/registered-tax.ts';
import * as Document from '../domain/document/document.ts';
import * as Competencia from '../domain/document/competencia.ts';
import type { DocumentType, PaymentMethod, PayeeKind } from '../domain/document/types.ts';
import type { DocumentError } from '../domain/document/errors.ts';

/** O formulário do rascunho: campo ausente ou nulo fica vazio. */
export type DraftFields = Readonly<{
  documentNumber?: string | null;
  series?: string | null;
  type?: DocumentType | null;
  supplierRef?: string | null;
  payeeKind?: PayeeKind | null;
  contractRef?: string | null;
  budgetPlanRef?: string | null;
  categoryRef?: string | null;
  subcategoryRef?: string | null;
  costCenterRef?: string | null;
  programRef?: string | null;
  paymentMethod?: PaymentMethod | null;
  grossValueCents?: number | null;
  sourceDiscountsCents?: number | null;
  discountsCents?: number | null;
  penaltyCents?: number | null;
  interestCents?: number | null;
  retentions?: readonly Retention.RetentionInput[];
  registeredTaxes?: readonly RegisteredTax.RegisteredTaxInput[];
  dueDate?: Date | null;
  issueDate?: Date | null;
  description?: string | null;
  approverRef?: string | null;
  accessKey?: string | null;
  competencia?: string | null;
  contaDebitoRef?: string | null;
  paymentDetail?: string | null;
}>;

/** Um valor do formulário que não pode ser guardado nem em rascunho. */
export type DraftFieldsError =
  | DocumentError
  | PartnerRefError
  | FinancialRefError
  | Money.MoneyError
  | Retention.RetentionError
  | RegisteredTax.RegisteredTaxError
  | UserRef.UserRefError;

const optional = <I, O, E>(
  raw: I | null | undefined,
  parse: (raw: I) => Result<O, E>,
): Result<O | null, E> => (raw == null ? ok(null) : parse(raw));

const buildAll = <I, O, E>(
  inputs: readonly I[] | undefined,
  build: (input: I) => Result<O, E>,
): Result<readonly O[], E> => {
  const built: O[] = [];
  for (const input of inputs ?? []) {
    const one = build(input);
    if (!one.ok) return err(one.error);
    built.push(one.value);
  }
  return ok(built);
};

/**
 * Monta o rascunho a partir do formulário inteiro.
 *
 * @param id - identidade do rascunho
 * @param fields - formulário como recebido
 * @param sourceFileRef - comprovante do rascunho, ou `null`
 * @returns o rascunho com o evento de gravação, ou o erro do primeiro valor inválido
 */
export const buildDraft = (
  id: DocumentId,
  fields: DraftFields,
  sourceFileRef: SourceFileRef | null,
): Result<Document.SaveDraftOutput, DraftFieldsError> => {
  const supplier = optional(fields.supplierRef, SupplierRef.rehydrate);
  if (!supplier.ok) return err(supplier.error);
  const contractRef = optional(fields.contractRef, ContractRef.rehydrate);
  if (!contractRef.ok) return err(contractRef.error);
  const budgetPlanRef = optional(fields.budgetPlanRef, BudgetPlanRef.rehydrate);
  if (!budgetPlanRef.ok) return err(budgetPlanRef.error);
  const categoryRef = optional(fields.categoryRef, CategoryRef.rehydrate);
  if (!categoryRef.ok) return err(categoryRef.error);
  const subcategoryRef = optional(fields.subcategoryRef, SubcategoryRef.rehydrate);
  if (!subcategoryRef.ok) return err(subcategoryRef.error);
  const costCenterRef = optional(fields.costCenterRef, CostCenterRef.rehydrate);
  if (!costCenterRef.ok) return err(costCenterRef.error);
  const programRef = optional(fields.programRef, ProgramRef.rehydrate);
  if (!programRef.ok) return err(programRef.error);
  const approverRef = optional(fields.approverRef, UserRef.rehydrate);
  if (!approverRef.ok) return err(approverRef.error);

  const grossValue = optional(fields.grossValueCents, Money.fromCents);
  if (!grossValue.ok) return err(grossValue.error);
  const sourceDiscounts = optional(fields.sourceDiscountsCents, Money.fromCents);
  if (!sourceDiscounts.ok) return err(sourceDiscounts.error);
  const discounts = optional(fields.discountsCents, Money.fromCents);
  if (!discounts.ok) return err(discounts.error);
  const penalty = optional(fields.penaltyCents, Money.fromCents);
  if (!penalty.ok) return err(penalty.error);
  const interest = optional(fields.interestCents, Money.fromCents);
  if (!interest.ok) return err(interest.error);

  const retentions = buildAll(fields.retentions, Retention.create);
  if (!retentions.ok) return err(retentions.error);
  const registeredTaxes = buildAll(fields.registeredTaxes, RegisteredTax.create);
  if (!registeredTaxes.ok) return err(registeredTaxes.error);
  const competencia = optional(fields.competencia, Competencia.fromString);
  if (!competencia.ok) return err(competencia.error);

  return Document.saveDraft({
    id,
    documentNumber: fields.documentNumber ?? null,
    series: fields.series ?? null,
    type: fields.type ?? null,
    supplier: supplier.value,
    payeeKind: fields.payeeKind ?? null,
    contractRef: contractRef.value,
    budgetPlanRef: budgetPlanRef.value,
    categoryRef: categoryRef.value,
    subcategoryRef: subcategoryRef.value,
    costCenterRef: costCenterRef.value,
    programRef: programRef.value,
    paymentMethod: fields.paymentMethod ?? null,
    grossValue: grossValue.value,
    sourceDiscounts: sourceDiscounts.value,
    discounts: discounts.value,
    penalty: penalty.value,
    interest: interest.value,
    retentions: retentions.value,
    registeredTaxes: registeredTaxes.value,
    dueDate: fields.dueDate ?? null,
    issueDate: fields.issueDate ?? null,
    description: fields.description ?? null,
    approverRef: approverRef.value,
    accessKey: fields.accessKey ?? null,
    competencia: competencia.value,
    debitAccountRef: fields.contaDebitoRef ?? null,
    paymentDetail: fields.paymentDetail ?? null,
    sourceFileRef,
  });
};
