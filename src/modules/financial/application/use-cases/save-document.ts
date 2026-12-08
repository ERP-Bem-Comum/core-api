import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as UserRef from '../../../../shared/kernel/user-ref.ts';
import { SupplierRef, type PartnerRefError } from '#src/modules/partners/public-api/refs.ts';
import {
  ContractRef,
  BudgetPlanRef,
  CategoryRef,
  SubcategoryRef,
  CostCenterRef,
  ProgramRef,
  type FinancialRefError,
} from '../../domain/shared/refs.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import * as Retention from '../../domain/shared/retention.ts';
import * as RegisteredTax from '../../domain/shared/registered-tax.ts';
import * as Document from '../../domain/document/document.ts';
import * as SourceFileRef from '../../domain/document/source-file-ref.ts';
import * as Competencia from '../../domain/document/competencia.ts';
import {
  checkApprover,
  escalate,
  type ApprovalError,
} from '../../domain/document/approval-policy.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { isActive } from '../../domain/cedente/cedente-account.ts';
import type { DocumentType, PaymentMethod, PayeeKind } from '../../domain/document/types.ts';
import type { PayableId } from '../../domain/shared/payable-id.ts';
import type { DocumentEvent } from '../../domain/document/events.ts';
import type { DocumentError } from '../../domain/document/errors.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import type {
  ContractCategorizationReadPort,
  ContractCategorizationReadError,
} from '#src/modules/contracts/public-api/index.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';
import type {
  ApproverAuthorityReader,
  ApproverAuthorityReadError,
} from '../ports/approver-authority-reader.ts';
import type { DuplicateDocumentError } from '../../domain/document/document-identity.ts';
import type {
  DocumentIdentityReader,
  DocumentIdentityReadError,
} from '../ports/document-identity-reader.ts';
import { ensureNotDuplicate } from '../duplicate-document-guard.ts';
import { buildTimelineEntries } from '../timeline-recording.ts';

export type SaveDocumentDeps = Readonly<{
  documentIdentityReader: DocumentIdentityReader;
  repo: DocumentRepository;
  clock: Clock;
  contractCategorizationReader: ContractCategorizationReadPort;
  cedenteAccountStore: CedenteAccountStore;
  approverAuthorityReader?: ApproverAuthorityReader;
}>;

export type SaveDocumentCommand = Readonly<{
  id?: DocumentId.DocumentId;
  sourceFile?: SourceFileRef.SourceFileRefInput | null;
  documentNumber: string;
  series?: string | null;
  type: DocumentType;
  supplierRef: string;
  payeeKind?: PayeeKind;
  contractRef?: string | null;
  budgetPlanRef?: string | null;
  categoryRef?: string | null;
  subcategoryRef?: string | null;
  costCenterRef?: string | null;
  programRef?: string | null;
  paymentMethod: PaymentMethod;
  grossValueCents: number;
  sourceDiscountsCents?: number;
  discountsCents?: number;
  penaltyCents?: number;
  interestCents?: number;
  retentions?: readonly Retention.RetentionInput[];
  registeredTaxes?: readonly RegisteredTax.RegisteredTaxInput[];
  dueDate: Date;
  issueDate?: Date | null;
  description?: string | null;
  approverRef?: string | null;
  accessKey?: string | null;
  competencia?: string | null;
  contaDebitoRef?: string | null;
  paymentDetail?: string | null;
}>;

export type SaveDocumentOutput = Readonly<{
  documentId: DocumentId.DocumentId;
  payableIds: readonly PayableId[];
}>;

export type SaveDocumentError =
  | DocumentError
  | DocumentRepositoryError
  | PartnerRefError
  | FinancialRefError
  | ContractCategorizationReadError
  | Money.MoneyError
  | Retention.RetentionError
  | RegisteredTax.RegisteredTaxError
  | UserRef.UserRefError
  | CedenteAccountStoreError
  | 'cedente-account-not-found'
  | 'cedente-account-closed'
  | ApprovalError
  | ApproverAuthorityReadError
  | SourceFileRef.SourceFileRefError
  | DuplicateDocumentError
  | DocumentIdentityReadError;

export const saveDocument =
  (deps: SaveDocumentDeps) =>
  async (cmd: SaveDocumentCommand): Promise<Result<SaveDocumentOutput, SaveDocumentError>> => {
    const supplier = SupplierRef.rehydrate(cmd.supplierRef);
    if (!supplier.ok) return err(supplier.error);

    const contractRef = cmd.contractRef == null ? null : ContractRef.rehydrate(cmd.contractRef);
    if (contractRef !== null && !contractRef.ok) return err(contractRef.error);
    const budgetPlanRef =
      cmd.budgetPlanRef == null ? null : BudgetPlanRef.rehydrate(cmd.budgetPlanRef);
    if (budgetPlanRef !== null && !budgetPlanRef.ok) return err(budgetPlanRef.error);
    const categoryRef = cmd.categoryRef == null ? null : CategoryRef.rehydrate(cmd.categoryRef);
    if (categoryRef !== null && !categoryRef.ok) return err(categoryRef.error);
    const subcategoryRef =
      cmd.subcategoryRef == null ? null : SubcategoryRef.rehydrate(cmd.subcategoryRef);
    if (subcategoryRef !== null && !subcategoryRef.ok) return err(subcategoryRef.error);
    const costCenterRef =
      cmd.costCenterRef == null ? null : CostCenterRef.rehydrate(cmd.costCenterRef);
    if (costCenterRef !== null && !costCenterRef.ok) return err(costCenterRef.error);
    const programRef = cmd.programRef == null ? null : ProgramRef.rehydrate(cmd.programRef);
    if (programRef !== null && !programRef.ok) return err(programRef.error);
    const approverRef = cmd.approverRef == null ? null : UserRef.rehydrate(cmd.approverRef);
    if (approverRef !== null && !approverRef.ok) return err(approverRef.error);

    let competencia: Competencia.Competencia | null = null;
    if (cmd.competencia != null) {
      const c = Competencia.fromString(cmd.competencia);
      if (!c.ok) return err(c.error);
      competencia = c.value;
    }
    if (cmd.contaDebitoRef != null) {
      const accId = CedenteAccountId.rehydrate(cmd.contaDebitoRef);
      if (!accId.ok) return err('cedente-account-not-found');
      const found = await deps.cedenteAccountStore.findById(accId.value);
      if (!found.ok) return err(found.error);
      if (found.value === null) return err('cedente-account-not-found');
      if (!isActive(found.value)) return err('cedente-account-closed');
    }

    let resolvedProgramRef = programRef?.value ?? null;
    let resolvedBudgetPlanRef = budgetPlanRef?.value ?? null;
    if (
      contractRef?.value != null &&
      (resolvedProgramRef === null || resolvedBudgetPlanRef === null)
    ) {
      const cat = await deps.contractCategorizationReader.getCategorization(
        String(contractRef.value),
      );
      if (!cat.ok) return err(cat.error);
      if (cat.value !== null) {
        if (resolvedProgramRef === null && cat.value.programId !== null) {
          const r = ProgramRef.rehydrate(cat.value.programId);
          if (r.ok) resolvedProgramRef = r.value;
        }
        if (resolvedBudgetPlanRef === null && cat.value.budgetPlanId !== null) {
          const r = BudgetPlanRef.rehydrate(cat.value.budgetPlanId);
          if (r.ok) resolvedBudgetPlanRef = r.value;
        }
      }
    }

    const grossValue = Money.fromCents(cmd.grossValueCents);
    if (!grossValue.ok) return err(grossValue.error);
    const sourceDiscounts = Money.fromCents(cmd.sourceDiscountsCents ?? 0);
    if (!sourceDiscounts.ok) return err(sourceDiscounts.error);
    const discounts = Money.fromCents(cmd.discountsCents ?? 0);
    if (!discounts.ok) return err(discounts.error);
    const penalty = Money.fromCents(cmd.penaltyCents ?? 0);
    if (!penalty.ok) return err(penalty.error);
    const interest = Money.fromCents(cmd.interestCents ?? 0);
    if (!interest.ok) return err(interest.error);

    const retentions: Retention.Retention[] = [];
    for (const r of cmd.retentions ?? []) {
      const built = Retention.create(r);
      if (!built.ok) return err(built.error);
      retentions.push(built.value);
    }
    const registeredTaxes: RegisteredTax.RegisteredTax[] = [];
    for (const t of cmd.registeredTaxes ?? []) {
      const built = RegisteredTax.create(t);
      if (!built.ok) return err(built.error);
      registeredTaxes.push(built.value);
    }

    let sourceFileRef: SourceFileRef.SourceFileRef | null = null;
    if (cmd.sourceFile != null) {
      const sf = SourceFileRef.create(cmd.sourceFile);
      if (!sf.ok) return err(sf.error);
      sourceFileRef = sf.value;
    }

    const createInput = {
      id: cmd.id ?? DocumentId.generate(),
      sourceFileRef,
      documentNumber: cmd.documentNumber,
      series: cmd.series ?? null,
      type: cmd.type,
      supplier: supplier.value,
      payeeKind: cmd.payeeKind ?? 'supplier',
      contractRef: contractRef?.value ?? null,
      budgetPlanRef: resolvedBudgetPlanRef,
      categoryRef: categoryRef?.value ?? null,
      subcategoryRef: subcategoryRef?.value ?? null,
      costCenterRef: costCenterRef?.value ?? null,
      programRef: resolvedProgramRef,
      paymentMethod: cmd.paymentMethod,
      grossValue: grossValue.value,
      sourceDiscounts: sourceDiscounts.value,
      discounts: discounts.value,
      penalty: penalty.value,
      interest: interest.value,
      retentions,
      registeredTaxes,
      dueDate: cmd.dueDate,
      issueDate: cmd.issueDate ?? null,
      description: cmd.description ?? null,
      approverRef: approverRef?.value ?? null,
      accessKey: cmd.accessKey ?? null,
      competencia,
      debitAccountRef: cmd.contaDebitoRef ?? null,
      paymentDetail: cmd.paymentDetail ?? null,
    } satisfies Parameters<typeof Document.create>[0];

    const created = Document.create(createInput);
    if (!created.ok) return err(created.error);

    const unique = await ensureNotDuplicate(deps.documentIdentityReader, created.value.document);
    if (!unique.ok) return err(unique.error);

    let outcome = created.value;
    const cascadeEvents: DocumentEvent[] = [];

    if (approverRef !== null && deps.approverAuthorityReader !== undefined) {
      const authority = await deps.approverAuthorityReader.get(String(approverRef.value));
      if (!authority.ok) return err(authority.error);
      const check = checkApprover(outcome.document.netValue, authority.value);
      if (!check.ok) {
        if (check.error !== 'approver-limit-exceeded') return err(check.error);

        const candidates = await deps.approverAuthorityReader.list();
        if (!candidates.ok) return err(candidates.error);
        const escalated = escalate(outcome.document.netValue, candidates.value);
        if (!escalated.ok) return err(escalated.error);

        const effectiveApproverRef = UserRef.rehydrate(escalated.value.userId);
        if (!effectiveApproverRef.ok) return err(effectiveApproverRef.error);

        const reCreated = Document.create({
          ...createInput,
          approverRef: effectiveApproverRef.value,
        });
        if (!reCreated.ok) return err(reCreated.error);
        outcome = reCreated.value;

        cascadeEvents.push({
          type: 'ApproverEscalated',
          documentId: String(outcome.document.id),
          indicatedApproverRef: approverRef.value,
          effectiveApproverRef: effectiveApproverRef.value,
        });
      }
    }

    const event = outcome.events[0];
    if (event === undefined) return err('document-repository-failure');
    const entries = buildTimelineEntries(deps.clock, {
      event,
      before: null,
      after: outcome.document,
      payablesBefore: null,
      payablesAfter: outcome.payables,
      actor: null,
    });

    const saved = await deps.repo.save(
      {
        document: outcome.document,
        payables: outcome.payables,
      },
      entries,
      undefined,
      [...outcome.events, ...cascadeEvents],
    );
    if (!saved.ok) return err(saved.error);

    return ok({
      documentId: outcome.document.id,
      payableIds: [outcome.payables.parent.id, ...outcome.payables.children.map((c) => c.id)],
    });
  };
