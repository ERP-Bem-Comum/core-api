import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import { type Money, ZERO } from '../../../../shared/kernel/money.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as PayableId from '../shared/payable-id.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { Competencia } from './competencia.ts';
import type {
  ContractRef,
  BudgetPlanRef,
  CategoryRef,
  SubcategoryRef,
  CostCenterRef,
  ProgramRef,
} from '../shared/refs.ts';
import type { Retention } from '../shared/retention.ts';
import type { RegisteredTax } from '../shared/registered-tax.ts';
import type { SourceFileRef } from './source-file-ref.ts';
import type {
  DocumentType,
  PaymentMethod,
  PayeeKind,
  DocumentCore,
  OpenDocument,
  ApprovedDocument,
  DraftDocument,
  Document,
  DocumentStatus,
} from './types.ts';
import type { Payable, Payables } from '../payable/types.ts';
import type { DocumentEvent, PayableSnapshot, PaymentOrigin } from './events.ts';
import type { DocumentError } from './errors.ts';
import { computeNetValue } from './financial-data.ts';
import { allowedRetentionsFor } from './document-type-metadata.ts';
import { normalizeAccessKey } from './document-identity.ts';
// A MESMA régua que o pré-voo e o gerador da remessa usam (#708). Uma segunda definição de "este
// título paga?" divergiria da primeira, e a divergência apareceria como título que uma camada
// aprova e a outra recusa.
import { checkPayoutReadiness } from '../payout/payout-readiness.ts';

// Padrão D (module-as-namespace): consumir com `import * as Document from './document.ts'`.

export type CreateDocumentInput = Readonly<{
  id: DocumentId;
  documentNumber: string;
  series?: string | null;
  type: DocumentType;
  supplier: SupplierRef;
  payeeKind?: PayeeKind;
  contractRef?: ContractRef | null;
  budgetPlanRef?: BudgetPlanRef | null;
  categoryRef?: CategoryRef | null;
  subcategoryRef?: SubcategoryRef | null; // #502: folha da árvore do plano
  costCenterRef?: CostCenterRef | null;
  programRef?: ProgramRef | null;
  paymentMethod: PaymentMethod;
  grossValue: Money;
  sourceDiscounts: Money;
  discounts: Money;
  penalty: Money;
  interest: Money;
  retentions: readonly Retention[];
  registeredTaxes: readonly RegisteredTax[];
  dueDate: Date;
  description?: string | null;
  issueDate?: Date | null; // #163: data de emissão (opcional no create)
  approverRef?: UserRef | null; // #148: aprovador pretendido (opcional)
  accessKey?: string | null; // #115: chave de acesso (DANFE); já normalizada na borda
  competencia?: Competencia | null; // #197: mês contábil (VO já validado)
  debitAccountRef?: string | null; // #197: conta-débito (validada by-identity no use-case)
  paymentDetail?: string | null; // #273: complemento da forma de pagamento
  sourceFileRef?: SourceFileRef | null; // #62: comprovante-fonte guardado no storage
}>;

export type CreateDocumentOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Retenções permitidas por tipo (R8): fonte única em document-type-metadata.ts (#292).
const retentionsAllowed = (type: DocumentType, retentions: readonly Retention[]): boolean => {
  const allowed = allowedRetentionsFor(type);
  return retentions.every((r) => allowed.includes(r.type));
};

// O id do filho de `type` na `occurrence`-ésima aparição, entre os títulos ANTERIORES — ou `null`
// quando não havia um equivalente (retenção nova). Casar por `(kind, retentionType)` e consumir cada
// anterior uma única vez dá bijeção determinística mesmo com duas retenções do mesmo tipo: a n-ésima
// casa com a n-ésima. Retenção removida simplesmente não é procurada; o título dela deixa de existir.
const priorChildId = (
  prior: Payables | null,
  type: Retention['type'],
  occurrence: number,
): Payable['id'] | null => {
  if (prior === null) return null;
  return prior.children.filter((c) => c.retentionType === type)[occurrence]?.id ?? null;
};

// Gera os títulos em `Open`: 1 pai (valor líquido) + 1 filho por retenção.
//
// ⚠️ `prior` é o que separa CRIAR de REAJUSTAR. Com `prior`, o título que continua existindo mantém
// o `PayableId` — porque a identidade de uma entidade não é atributo dela, e sim o fio de
// continuidade que a torna referenciável de fora (Evans, DDD p.49). E `fin_remittance_payables`
// referencia exatamente esse id: regenerá-lo transformava toda remessa emitida num vínculo órfão, e
// fazia a trava anti-dupla-emissão (`findHeldPayableIds`) deixar de reconhecer o título — pagamento
// em duplicidade, que é o que aquela tabela existe para impedir (`schemas/mysql.ts:1199-1201`).
//
// Isto REVISA a R8.1: o ajuste continua regenerando VALOR, forma e complemento; deixa de regenerar
// IDENTIDADE. A premissa original da R8.1 — nada fora do agregado referencia `Payable.id` — deixou
// de valer quando a migration 0050 passou a apontar para dentro.
const buildOpenPayables = (params: {
  readonly documentId: DocumentId;
  readonly retentions: readonly Retention[];
  readonly netValue: Money;
  readonly dueDate: Date;
  readonly paymentMethod: PaymentMethod;
  readonly paymentDetail: string | null;
  readonly prior: Payables | null;
}): Payables => {
  const parent: Payable = immutable<Payable>({
    // O pai é único por documento: se havia um, é o mesmo título economicamente — mudou quanto, não o quê.
    id: params.prior?.parent.id ?? PayableId.generate(),
    origin: params.documentId,
    kind: 'Parent',
    retentionType: null,
    status: 'Open',
    value: params.netValue,
    dueDate: params.dueDate,
    paymentMethod: params.paymentMethod,
    paymentDetail: params.paymentDetail,
    paidAt: null,
    // Em `Open` a forma é livre — a marca só existe depois da aprovação.
    paymentMethodChangedAt: null,
  });
  const children: readonly Payable[] = params.retentions.map((r, index) => {
    const occurrence = params.retentions.slice(0, index).filter((x) => x.type === r.type).length;
    return immutable<Payable>({
      id: priorChildId(params.prior, r.type, occurrence) ?? PayableId.generate(),
      origin: params.documentId,
      kind: 'Child',
      retentionType: r.type,
      status: 'Open',
      value: r.value,
      dueDate: params.dueDate,
      // O filho nasce herdando a forma e o complemento da nota — e é só uma SEMENTE. A guia de
      // recolhimento do imposto tem código de barras próprio, que chega por `updatePayablePayment`.
      // Herdar mantém a compatibilidade de quem já lançava sem distinguir; divergir é o caso novo.
      paymentMethod: params.paymentMethod,
      paymentDetail: params.paymentDetail,
      paidAt: null,
      paymentMethodChangedAt: null,
    });
  });
  return immutable<Payables>({ parent, children });
};

// #235: refs necessárias ao snapshot de projeção — subset estrutural de Open/ApprovedDocument.
type DocumentRefsSource = Readonly<{
  id: DocumentId;
  supplier: SupplierRef;
  contractRef: ContractRef | null;
  categoryRef: CategoryRef | null;
  budgetPlanRef: BudgetPlanRef | null;
  // M2/RN-M2-12: a subcategoria entra no snapshot de projeção junto com as outras quatro.
  subcategoryRef: SubcategoryRef | null;
  costCenterRef: CostCenterRef | null;
  programRef: ProgramRef | null;
  debitAccountRef: string | null;
}>;

const payableSnapshot = (p: Payable): PayableSnapshot => ({
  payableId: p.id,
  kind: p.kind,
  retentionType: p.retentionType,
  valueCents: String(p.value.cents),
  dueDate: p.dueDate.toISOString().slice(0, 10),
  status: p.status,
});

const documentSavedEvents = (
  document: DocumentRefsSource,
  payables: Payables,
): readonly DocumentEvent[] => {
  const all = [payables.parent, ...payables.children];
  return [
    {
      type: 'DocumentSaved',
      documentId: document.id,
      payableIds: all.map((p) => p.id),
      supplierRef: document.supplier,
      contractRef: document.contractRef,
      categoryRef: document.categoryRef,
      budgetPlanRef: document.budgetPlanRef,
      subcategoryRef: document.subcategoryRef,
      costCenterRef: document.costCenterRef,
      programRef: document.programRef,
      debitAccountRef: document.debitAccountRef,
      payables: all.map(payableSnapshot),
    },
  ];
};

// Salva o documento (Fato Gerador) e gera os títulos em `Open`: 1 pai (líquido) + 1 filho por retenção
// (apenas NFS-e/RPA — R8). Retenção em tipo não permitido é rejeitada.
export const create = (input: CreateDocumentInput): Result<CreateDocumentOutput, DocumentError> => {
  if (!retentionsAllowed(input.type, input.retentions))
    return err('retention-not-allowed-for-type');

  const net = computeNetValue({
    grossValue: input.grossValue,
    sourceDiscounts: input.sourceDiscounts,
    discounts: input.discounts,
    penalty: input.penalty,
    interest: input.interest,
    retentions: input.retentions,
  });
  if (!net.ok) return err(net.error);

  const payables = buildOpenPayables({
    documentId: input.id,
    retentions: input.retentions,
    netValue: net.value,
    dueDate: input.dueDate,
    paymentMethod: input.paymentMethod,
    paymentDetail: input.paymentDetail ?? null,
    // Criação: não há título anterior de quem herdar identidade.
    prior: null,
  });

  // #115: formato (44 dígitos) e obrigatoriedade na DANFE são invariantes do documento submetido.
  if (input.accessKey != null && !/^\d{44}$/.test(input.accessKey))
    return err('invalid-access-key');
  if (input.type === 'DANFE' && (input.accessKey == null || input.accessKey === ''))
    return err('access-key-required-for-danfe');

  const document: OpenDocument = immutable<OpenDocument>({
    id: input.id,
    documentNumber: input.documentNumber,
    series: input.series ?? null,
    type: input.type,
    supplier: input.supplier,
    payeeKind: input.payeeKind ?? 'supplier',
    contractRef: input.contractRef ?? null,
    budgetPlanRef: input.budgetPlanRef ?? null,
    categoryRef: input.categoryRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
    costCenterRef: input.costCenterRef ?? null,
    programRef: input.programRef ?? null,
    paymentMethod: input.paymentMethod,
    grossValue: input.grossValue,
    sourceDiscounts: input.sourceDiscounts,
    retentions: input.retentions,
    registeredTaxes: input.registeredTaxes,
    discounts: input.discounts,
    penalty: input.penalty,
    interest: input.interest,
    netValue: net.value,
    description: input.description ?? null,
    dueDate: input.dueDate,
    issueDate: input.issueDate ?? null,
    approverRef: input.approverRef ?? null,
    accessKey: input.accessKey ?? null,
    competencia: input.competencia ?? null,
    debitAccountRef: input.debitAccountRef ?? null,
    paymentDetail: input.paymentDetail ?? null,
    sourceFileRef: input.sourceFileRef ?? null,
    status: 'Open',
  });

  return ok(
    immutable<CreateDocumentOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type ApproveDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  by: UserRef;
  at: Date;
}>;

export type ApproveDocumentOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Aprovação (Open → Approved): herança ao(s) filho(s); campos vitais imutáveis (garantido pelo tipo refinado).
// Separação de funções (Operador ≠ Aprovador) é imposta na borda HTTP (permissão `payable:approve`), não no domínio.
export const approve = (
  input: ApproveDocumentInput,
): Result<ApproveDocumentOutput, DocumentError> => {
  const toApproved = (p: Payable): Payable => immutable<Payable>({ ...p, status: 'Approved' });
  const parent = toApproved(input.payables.parent);
  const children = input.payables.children.map(toApproved);

  const document: ApprovedDocument = immutable<ApprovedDocument>({
    ...input.document,
    status: 'Approved',
    approvedAt: input.at,
    approvedBy: input.by,
  });

  const events: readonly DocumentEvent[] = [parent, ...children].map(
    (p): DocumentEvent => ({
      type: 'PayableApproved',
      documentId: input.document.id,
      payableId: p.id,
      approvedBy: input.by,
      approvedAt: input.at,
    }),
  );

  return ok(
    immutable<ApproveDocumentOutput>({
      document,
      payables: immutable<Payables>({ parent, children }),
      events,
    }),
  );
};

export type PayPayableManuallyInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  by: UserRef;
  at: Date;
  reason?: string;
}>;

export type PayPayableManuallyOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// As DUAS origens de uma baixa manual (ADR-0065 §6), e a fonte única da pré-condição.
//
//  - `Approved`    — pagamento feito FORA da VAN: cheque, caixa, boleto avulso. O caminho de sempre.
//  - `Transmitted` — pagamento que saiu pela VAN e que o operador conferiu no site do banco. A P.O.
//    decidiu na #59 que `Pago` continua manual: o retorno do banco (#690) não existe, então quem
//    afirma que o dinheiro saiu é a pessoa que olhou o extrato.
//
// É a MESMA ação humana, e por isso não há slug distinto por origem — inventar um obrigaria a tela a
// explicar uma diferença que não muda o que ninguém faz.
//
// ⚠️ Exportada porque o CAS do adapter (`payable-repository.drizzle.ts`) precisa da mesma lista: lá a
// pré-condição vale no INSTANTE da escrita, aqui vale sobre o agregado que se leu. Duas listas
// divergiriam em silêncio, e a divergência apareceria como baixa aceita em memória e recusada no
// banco — ou pior, o contrário.
export const MANUALLY_PAYABLE_STATUSES: readonly DocumentStatus[] = ['Approved', 'Transmitted'];

// #223: baixa manual de UM título (→Pago), por título (#201). Relaxa a invariante "payable espelha
// documento": um título pode ficar Pago enquanto os irmãos seguem Aprovados. O documento permanece
// Approved (rollup do documento p/ Pago é fatia futura).
export const payPayableManually = (
  input: PayPayableManuallyInput,
): Result<PayPayableManuallyOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');
  // O slug continua `payable-not-approved` mesmo agora que `Transmitted` também serve: ele nomeia o
  // que o operador precisa fazer (aprovar), e `Draft`/`Open` — os únicos que chegam aqui recusados —
  // são exatamente os que ainda não passaram pela aprovação.
  if (!MANUALLY_PAYABLE_STATUSES.includes(target.status)) return err('payable-not-approved');

  const pay = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, status: 'Paid', paidAt: input.at }) : p;

  const event: DocumentEvent = {
    type: 'PayableManuallyPaid',
    documentId: input.document.id,
    payableId: input.payableId,
    paidBy: input.by,
    paidAt: input.at,
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
  };

  return ok(
    immutable<PayPayableManuallyOutput>({
      document: input.document,
      payables: immutable<Payables>({
        parent: pay(input.payables.parent),
        children: input.payables.children.map(pay),
      }),
      events: [event],
    }),
  );
};

// ─── #61: desfazer a baixa (decisões da P.O., 02/10, 03/10 e 19/10) ──────────────────────────────
//
//   Aprovado/Transmitido ──baixa──▶ Pago ──conciliação──▶ Conciliado
//          ◀── undoManualPayment ──    ◀── undo da conciliação (já existe)
//
// Por TÍTULO, como a baixa: o documento segue `Approved`, os irmãos não mudam. (O desfazer da
// transmissão foi abortado pela P.O. em 19/10 — o título transmitido segue o seu ciclo.)

const isBlankReason = (s: string): boolean => s.trim().length === 0;

export type UndoManualPaymentInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  /**
   * O status em que o título estava ANTES da baixa. O domínio não o deduz — a origem está na trilha
   * (ou, para baixa antiga, na remessa), e quem a lê é o use case. Aqui só se aplica.
   */
  restoreTo: PaymentOrigin;
  by: UserRef;
  reason: string;
}>;

export type UndoPayableOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

const replacePayable = (
  payables: Payables,
  payableId: PayableId.PayableId,
  change: (p: Payable) => Payable,
): Payables => {
  const apply = (p: Payable): Payable => (p.id === payableId ? change(p) : p);
  return immutable<Payables>({
    parent: apply(payables.parent),
    children: payables.children.map(apply),
  });
};

const findPayable = (payables: Payables, payableId: PayableId.PayableId): Payable | undefined =>
  [payables.parent, ...payables.children].find((p) => p.id === payableId);

// `Paid` → status anterior à baixa; a data de pagamento SOME (o título deixa de ser realizado).
// Só `Paid`: conciliado não está `Paid` e cai em `payable-not-paid` — desfaz-se a conciliação antes.
export const undoManualPayment = (
  input: UndoManualPaymentInput,
): Result<UndoPayableOutput, DocumentError> => {
  const target = findPayable(input.payables, input.payableId);
  if (target === undefined) return err('payable-not-found');
  if (target.status !== 'Paid') return err('payable-not-paid');
  if (isBlankReason(input.reason)) return err('undo-requires-reason');

  const reason = input.reason.trim();
  return ok(
    immutable<UndoPayableOutput>({
      document: input.document,
      payables: replacePayable(input.payables, input.payableId, (p) =>
        immutable<Payable>({ ...p, status: input.restoreTo, paidAt: null }),
      ),
      events: [
        {
          type: 'ManualPaymentUndone',
          documentId: input.document.id,
          payableId: input.payableId,
          restoredStatus: input.restoreTo,
          undoneBy: input.by,
          reason,
        },
      ],
    }),
  );
};

export type UpdatePayableDueDateInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  dueDate: Date;
}>;

export type UpdatePayableDueDateOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// #270: altera o vencimento de UM título isolado — sem propagar ao documento-pai nem aos irmãos
// (contrasta com `editMetadata`, que leva o dueDate a TODOS os payables). O documento permanece
// intacto; só o título alvo recebe o novo `dueDate`. Reemite `DocumentSaved` (reprojeta o read-model
// com o snapshot atualizado), como `editMetadata`/`adjust` — sem evento novo nem migration.
export const updatePayableDueDate = (
  input: UpdatePayableDueDateInput,
): Result<UpdatePayableDueDateOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');

  const retime = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, dueDate: input.dueDate }) : p;

  const payables = immutable<Payables>({
    parent: retime(input.payables.parent),
    children: input.payables.children.map(retime),
  });

  return ok(
    immutable<UpdatePayableDueDateOutput>({
      document: input.document,
      payables,
      events: documentSavedEvents(input.document, payables),
    }),
  );
};

// ─── M2: reclassificação da taxonomia (5 níveis) ─────────────────────────────

// Os cinco níveis, sempre juntos. Nunca um subconjunto: o que o plano define é um CAMINHO
// (Programa → Plano → Centro → Categoria → Subcategoria), e meio caminho não identifica nó
// nenhum na árvore do ADR-0051. Ou se reclassifica para um caminho inteiro, ou não se reclassifica.
export type DocumentTaxonomy = Readonly<{
  programRef: ProgramRef | null;
  budgetPlanRef: BudgetPlanRef | null;
  costCenterRef: CostCenterRef | null;
  categoryRef: CategoryRef | null;
  subcategoryRef: SubcategoryRef | null;
}>;

export const taxonomyOf = (d: DocumentCore): DocumentTaxonomy => ({
  programRef: d.programRef,
  budgetPlanRef: d.budgetPlanRef,
  costCenterRef: d.costCenterRef,
  categoryRef: d.categoryRef,
  subcategoryRef: d.subcategoryRef,
});

export const sameTaxonomy = (a: DocumentTaxonomy, b: DocumentTaxonomy): boolean =>
  a.programRef === b.programRef &&
  a.budgetPlanRef === b.budgetPlanRef &&
  a.costCenterRef === b.costCenterRef &&
  a.categoryRef === b.categoryRef &&
  a.subcategoryRef === b.subcategoryRef;

export type ReclassifyTaxonomyInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  // O título por onde a reclassificação entrou. Existe para ser CONFERIDO, não para ser usado: a
  // taxonomia é do documento, e quem a edita tem de ser o líquido (RN-M2-11).
  sourcePayableId: PayableId.PayableId;
  taxonomy: DocumentTaxonomy;
}>;

export type ReclassifyTaxonomyOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// M2 (RN-M2-03/04): reclassifica os 5 níveis do documento a partir do TÍTULO LÍQUIDO, e com isso
// leva a mesma categorização aos títulos de retenção — que é o que a P.O. decidiu na decisão A (o
// imposto figura sob o projeto do gasto original).
//
// ⚠️ Por que os `payables` saem daqui INTOCADOS, e por que isso É a cascata. A taxonomia nunca foi
// atributo do título: `fin_payables` não tem coluna de taxonomia nenhuma, e os 5 refs vivem no
// documento. Quem carrega a classificação POR TÍTULO é o read-model `fin_payable_view`, e ele é
// alimentado por `DocumentSaved` — cujo snapshot cobre o pai E cada filho. Reemitir o evento com os
// refs novos faz a projeção reescrever todas as linhas daquele documento de uma vez.
//
// A consequência que não se enxerga lendo só esta função: a invariante 2 da spec ("todo título de
// retenção tem a mesma categorização do pai") passa a valer POR CONSTRUÇÃO. Não há estado em que
// pai e filho divirjam, porque não há dois lugares onde a classificação possa ser escrita. Uma
// modelagem por título — 5 colunas em `fin_payables` — daria à cascata um passo de escrita real, e
// junto o estado que a spec proíbe: filho classificado diferente do pai, esperando alguém reparar.
//
// Só CATEGORIZAÇÃO cascateia. `dueDate` não é tocado aqui, e a diferença é deliberada: `editMetadata`
// propaga vencimento a todos os títulos, mas o vencimento do imposto é independente por decisão
// anterior (a guia de recolhimento vence quando o fisco manda, não quando o líquido vence).
export const reclassifyTaxonomy = (
  input: ReclassifyTaxonomyInput,
): Result<ReclassifyTaxonomyOutput, DocumentError> => {
  // RN-M2-11: o imposto retido é ALVO da cascata, nunca fonte. Reclassificar por um filho inverteria
  // o sentido — o imposto passaria a ditar sob qual projeto o gasto original aparece.
  if (input.payables.parent.id !== input.sourcePayableId) {
    const isChild = input.payables.children.some((c) => c.id === input.sourcePayableId);
    return err(isChild ? 'reclassification-source-not-parent' : 'payable-not-found');
  }

  const document = immutable<OpenDocument | ApprovedDocument>({
    ...input.document,
    programRef: input.taxonomy.programRef,
    budgetPlanRef: input.taxonomy.budgetPlanRef,
    costCenterRef: input.taxonomy.costCenterRef,
    categoryRef: input.taxonomy.categoryRef,
    subcategoryRef: input.taxonomy.subcategoryRef,
  });

  return ok(
    immutable<ReclassifyTaxonomyOutput>({
      document,
      payables: input.payables,
      events: documentSavedEvents(document, input.payables),
    }),
  );
};

export type UpdatePayablePaymentInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  // Ambos opcionais e independentes: `undefined` preserva, e em `paymentDetail` o `null` APAGA —
  // mesma semântica de `editMetadata`/`adjust`, para não haver duas convenções no mesmo agregado.
  paymentMethod?: PaymentMethod;
  paymentDetail?: string | null;
}>;

export type UpdatePayablePaymentOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Altera a FORMA DE PAGAMENTO e o COMPLEMENTO de UM título isolado, sem propagar ao documento-pai
// nem aos irmãos — irmã de `updatePayableDueDate` (#270), mesma natureza e mesmo contrato de erro.
//
// A premissa que a justifica: retenção É título a pagar. O pai pode sair em boleto e o filho de ISS
// em guia de recolhimento, cada um com o seu código de barras — e o pai pode ser pago sem que o
// filho seja. Enquanto forma e complemento vivessem só na nota, esse arranjo não tinha onde existir.
export const updatePayablePayment = (
  input: UpdatePayablePaymentInput,
): Result<UpdatePayablePaymentOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');

  const paymentMethod = input.paymentMethod ?? target.paymentMethod;
  const paymentDetail =
    input.paymentDetail !== undefined ? input.paymentDetail : target.paymentDetail;

  // Decisão do P.O.: o dado entra limpo ou não entra. Complemento ausente e complemento torto são
  // recusados igualmente — os dois terminam no mesmo lugar, um arquivo que o banco não processa, e
  // o momento barato de descobrir é agora, com o operador ainda na tela do título.
  //
  // ⚠️ A régua vale só onde o dinheiro segue o CÓDIGO DE BARRAS. PIX e transferência pagam por
  // chave e por conta do favorecido — dado do cadastro, que este agregado não alcança (o `payee`
  // chega por composição na borda, ADR-0032). Julgá-las aqui com `payee: null` reprovaria toda
  // troca para PIX, recusando por ignorância em vez de por dado sujo. Quem as julga é o pré-voo,
  // que tem o favorecido em mãos.
  //
  // ⚠️ O QUE SE JULGA AQUI É A LACUNA DE `payment-detail`, e não "a régua não devolveu `ready`". A
  // diferença decide se o operador consegue selecionar a forma de pagamento, e ela foi violada por
  // duas mudanças independentes:
  //
  //   · a #837 fez a régua devolver `no-issuer` para rota sem emissor no arquivo — a Guia de
  //     Recolhimento é exatamente esse caso, e um `!== 'ready'` recusaria o código de barras VÁLIDO
  //     dela como se estivesse torto;
  //   · a #891 fez o boleto exigir a INSCRIÇÃO do favorecido (Segmento J-52) — e como este agregado
  //     chama com `payee: null` por não alcançar o cadastro, todo boleto viria `incomplete` por um
  //     campo que ninguém aqui tem como preencher.
  //
  // Filtrar pelo campo é o que sobrevive às duas: esta operação valida o dado DO TÍTULO, que é o
  // código de barras. Se a rota sai ou não na remessa, e se o cadastro do favorecido está completo,
  // são perguntas do pré-voo — que tem o favorecido em mãos e não recusa o cadastro por elas.
  const paysByBarcode = paymentMethod === 'Boleto' || paymentMethod === 'GuiaRecolhimento';
  if (paysByBarcode) {
    const readiness = checkPayoutReadiness({ paymentMethod, paymentDetail, payee: null });
    const barcodeIsBad =
      readiness.status === 'incomplete' && readiness.gaps.some((g) => g.field === 'payment-detail');
    if (barcodeIsBad) return err('payable-payment-detail-invalid');
  }

  const repay = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, paymentMethod, paymentDetail }) : p;

  const payables = immutable<Payables>({
    parent: repay(input.payables.parent),
    children: input.payables.children.map(repay),
  });

  return ok(
    immutable<UpdatePayablePaymentOutput>({
      document: input.document,
      payables,
      events: documentSavedEvents(input.document, payables),
    }),
  );
};

export type AdjustDocumentChanges = Readonly<{
  grossValue?: Money;
  sourceDiscounts?: Money;
  discounts?: Money;
  penalty?: Money;
  interest?: Money;
  retentions?: readonly Retention[];
  dueDate?: Date;
  description?: string | null;
  paymentDetail?: string | null;
}>;

export type AdjustDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  changes: AdjustDocumentChanges;
  // Títulos presos numa remessa viva, resolvidos pela aplicação (`findHeldPayableIds`). O domínio
  // não conhece remessa — recebe o fato pronto e decide sobre ele, que é o que mantém a regra aqui
  // em vez de virar um `if` de orquestração (`.claude/rules/application.md`).
  //
  // `string` e não `PayableId`: são ids apurados por OUTRA parte do sistema, e o que se faz com eles
  // aqui é comparar. Marcá-los como branded exigiria um cast — que produz um tipo que mente sobre
  // uma validação que não aconteceu (`.claude/rules/domain.md`). Comparar string com string é o que
  // a operação de fato é.
  heldPayableIds: readonly string[];
}>;

export type AdjustDocumentOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Ajuste em `Open` (US4): recalcula o líquido e REGENERA os filhos a partir das retenções atuais.
export const adjust = (input: AdjustDocumentInput): Result<AdjustDocumentOutput, DocumentError> => {
  const d = input.document;
  const c = input.changes;

  // Guarda ANTES de qualquer cálculo: se há dinheiro em trânsito por esta nota, o ajuste de valor
  // não acontece. A comparação é contra os títulos DESTA nota — hold de outra não trava esta.
  const ownIds: readonly string[] = [
    input.payables.parent.id,
    ...input.payables.children.map((child) => child.id),
  ];
  if (input.heldPayableIds.some((heldId) => ownIds.includes(heldId))) {
    return err('document-has-held-payable');
  }

  const retentions = c.retentions ?? d.retentions;
  if (!retentionsAllowed(d.type, retentions)) return err('retention-not-allowed-for-type');

  const grossValue = c.grossValue ?? d.grossValue;
  const sourceDiscounts = c.sourceDiscounts ?? d.sourceDiscounts;
  const discounts = c.discounts ?? d.discounts;
  const penalty = c.penalty ?? d.penalty;
  const interest = c.interest ?? d.interest;
  const dueDate = c.dueDate ?? d.dueDate;
  // null apaga (undefined preserva) — calculado ANTES dos payables porque a semente dos títulos usa
  // o mesmo valor que o documento vai guardar; lê-lo em dois lugares abriria a porta para divergirem.
  const paymentDetail = c.paymentDetail !== undefined ? c.paymentDetail : d.paymentDetail;

  const net = computeNetValue({
    grossValue,
    sourceDiscounts,
    discounts,
    penalty,
    interest,
    retentions,
  });
  if (!net.ok) return err(net.error);

  // ⚠️ `adjust` REGENERA os títulos (R8.1): forma e complemento próprios de um título são perdidos
  // aqui. É o contrato do ajuste completo, não um descuido — quem quer preservar o complemento usa
  // `editMetadata` ou `updatePayablePayment`.
  //
  // O que NÃO se perde mais é a IDENTIDADE: `prior` faz o título que continua existindo manter o
  // `PayableId`. A R8.1 original também descartava o id, sob a premissa de que nada fora do agregado
  // o referenciava — premissa que a migration 0050 (`fin_remittance_payables`) revogou.
  const payables = buildOpenPayables({
    documentId: d.id,
    retentions,
    netValue: net.value,
    dueDate,
    paymentMethod: d.paymentMethod,
    paymentDetail,
    prior: input.payables,
  });

  const document: OpenDocument = immutable<OpenDocument>({
    ...d,
    grossValue,
    sourceDiscounts,
    discounts,
    penalty,
    interest,
    retentions,
    netValue: net.value,
    dueDate,
    description: c.description ?? d.description,
    paymentDetail,
    status: 'Open',
  });

  return ok(
    immutable<AdjustDocumentOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type EditMetadataInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  dueDate?: Date;
  description?: string | null;
  paymentDetail?: string | null;
}>;

export type EditMetadataOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Ajuste leve (#165): edita só dueDate/description, válido em Open E Approved. NÃO regenera os
// títulos-filho — preserva ids e status; apenas propaga o novo dueDate aos payables in-place
// (mesma semântica do adjust completo, que leva o dueDate aos filhos). O status é preservado.
export const editMetadata = (
  input: EditMetadataInput,
): Result<EditMetadataOutput, DocumentError> => {
  const d = input.document;
  const dueDate = input.dueDate ?? d.dueDate;
  const description = input.description !== undefined ? input.description : d.description;
  // null apaga (undefined preserva) — mesma semântica que description neste caminho.
  const paymentDetail = input.paymentDetail !== undefined ? input.paymentDetail : d.paymentDetail;

  const propagate = (p: Payable): Payable => immutable<Payable>({ ...p, dueDate });
  const payables = immutable<Payables>({
    parent: propagate(input.payables.parent),
    children: input.payables.children.map(propagate),
  });

  const document = immutable<OpenDocument | ApprovedDocument>({
    ...d,
    dueDate,
    description,
    paymentDetail,
  });
  const events = documentSavedEvents(document, payables);

  return ok(immutable<EditMetadataOutput>({ document, payables, events }));
};

// ─── #1057: edição do documento Aprovado (decisões da P.O., 14/10) ───────────────────────────────

export type EditApprovedInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  // `undefined` preserva; em `description`/`paymentDetail` o `null` apaga — a convenção do agregado.
  description?: string | null;
  // Forma e complemento do título PAI. Os impostos (filhos) mantêm os deles.
  paymentMethod?: PaymentMethod;
  paymentDetail?: string | null;
  // Caminho INTEIRO, já validado contra a árvore do plano pela aplicação (ver `DocumentTaxonomy`).
  taxonomy?: DocumentTaxonomy;
  at: Date;
}>;

export type EditApprovedOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

const paysByBarcode = (m: PaymentMethod): boolean => m === 'Boleto' || m === 'GuiaRecolhimento';
const isBlankDetail = (s: string | null): boolean => s === null || s.trim().length === 0;

// Corrige descrição, categorização e forma de pagamento de um documento Aprovado SEM desfazer a
// aprovação. Fornecedor, emissão e valor seguem imutáveis — o que muda aqui não altera o QUANTO nem o
// A QUEM se paga, só o COMO e o SOB QUAL projeto.
//
// Regras da forma de pagamento (só o título pai):
//   · muda UMA vez depois de aprovado (`paymentMethodChangedAt` marca a troca);
//   · não vai PARA Boleto/Guia — pediria um código de barras novo;
//   · depois de gravado, o código de barras não se edita; só a Guia lançada sem código o recebe.
// O código antigo não se perde: fica na trilha como "antes".
//
// Tudo isto é só de título Aprovado (P.O., 23/10). Transmitido não se edita — e o título preso em
// remessa É transmitido, desde a geração (ADR-0065 §2), por isso não há consulta à remessa aqui.
// Forma e complemento tocam só o pai; descrição e categorização são do documento e chegam a todos os
// títulos, por isso pedem todos em Aprovado.
//
// A categorização cascateia aos impostos pelo snapshot do `DocumentSaved`, exatamente como em
// `reclassifyTaxonomy` — a taxonomia é do documento, e o read-model reescreve todos os títulos dele.
type ApprovedPayment = Readonly<{
  payables: Payables;
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
}>;

const isApprovedPayable = (p: Payable): boolean => p.status === 'Approved';

const editableAfterApproval = (input: EditApprovedInput): boolean => {
  const { parent, children } = input.payables;
  const touchesPayment = input.paymentMethod !== undefined || input.paymentDetail !== undefined;
  const touchesDocument = input.description !== undefined || input.taxonomy !== undefined;
  if (touchesPayment && !isApprovedPayable(parent)) return false;
  if (touchesDocument && ![parent, ...children].every(isApprovedPayable)) return false;
  return true;
};

// A troca de forma/complemento do pai, isolada para `editApproved` ler como composição. Sem pedido de
// troca, ou pedido igual ao gravado, devolve o estado atual.
const changeApprovedPayment = (
  input: EditApprovedInput,
): Result<ApprovedPayment, DocumentError> => {
  const parent = input.payables.parent;
  const current: ApprovedPayment = {
    payables: input.payables,
    paymentMethod: input.document.paymentMethod,
    paymentDetail: input.document.paymentDetail,
  };
  if (input.paymentMethod === undefined && input.paymentDetail === undefined) return ok(current);

  const method = input.paymentMethod ?? parent.paymentMethod;
  const methodChanges = method !== parent.paymentMethod;
  // Forma nova sem complemento informado → o complemento da forma antiga não serve à nova.
  const fallbackDetail = methodChanges ? null : parent.paymentDetail;
  const detail = input.paymentDetail !== undefined ? input.paymentDetail : fallbackDetail;
  if (!methodChanges && detail === parent.paymentDetail) return ok(current);

  if (methodChanges) {
    if (parent.paymentMethodChangedAt !== null) return err('payment-method-already-changed');
    if (paysByBarcode(method)) return err('payment-method-not-allowed-after-approval');
  } else if (paysByBarcode(method)) {
    const fillsEmptyGuia = method === 'GuiaRecolhimento' && isBlankDetail(parent.paymentDetail);
    if (!fillsEmptyGuia) return err('payment-barcode-not-editable');
  }

  // A régua do complemento é a de `updatePayablePayment` — uma só definição de "código válido".
  const repaid = updatePayablePayment({
    document: input.document,
    payables: input.payables,
    payableId: parent.id,
    paymentMethod: method,
    paymentDetail: detail,
  });
  if (!repaid.ok) return err(repaid.error);

  const payables = methodChanges
    ? immutable<Payables>({
        parent: immutable<Payable>({
          ...repaid.value.payables.parent,
          paymentMethodChangedAt: input.at,
        }),
        children: repaid.value.payables.children,
      })
    : repaid.value.payables;

  // O documento espelha a forma do pai: é dela que o detalhe lê, e é a semente dos títulos.
  return ok({ payables, paymentMethod: method, paymentDetail: detail });
};

export const editApproved = (
  input: EditApprovedInput,
): Result<EditApprovedOutput, DocumentError> => {
  const d = input.document;
  if (!editableAfterApproval(input)) return err('document-edit-requires-approved-payables');
  const payment = changeApprovedPayment(input);
  if (!payment.ok) return err(payment.error);
  const { payables } = payment.value;

  const document = immutable<ApprovedDocument>({
    ...d,
    description: input.description !== undefined ? input.description : d.description,
    paymentMethod: payment.value.paymentMethod,
    paymentDetail: payment.value.paymentDetail,
    ...(input.taxonomy !== undefined
      ? {
          programRef: input.taxonomy.programRef,
          budgetPlanRef: input.taxonomy.budgetPlanRef,
          costCenterRef: input.taxonomy.costCenterRef,
          categoryRef: input.taxonomy.categoryRef,
          subcategoryRef: input.taxonomy.subcategoryRef,
        }
      : {}),
  });

  return ok(
    immutable<EditApprovedOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type UndoApprovalInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
}>;

export type UndoApprovalOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

// Desfazer aprovação (US5): Approved → Open; filhos voltam a `Open` (reaproveitados). A alteração de valores
// — que dispara hard delete + recriação dos filhos (R8.1) — ocorre no `adjust` subsequente.
//
// #61 (P.O., 19/10): só com TODOS os títulos em `Approved` — antes, "voltar para edição" levava a
// `Open` até título transmitido ou pago, passando por cima do desfazer baixa (sem motivo) e da
// conciliação. Conciliado e pago se desfazem antes, em sequência, cada um com a sua trava; transmitido
// não volta para edição.
export const undoApproval = (
  input: UndoApprovalInput,
): Result<UndoApprovalOutput, DocumentError> => {
  const progressed = [input.payables.parent, ...input.payables.children].some(
    (p) => p.status !== 'Approved',
  );
  if (progressed) return err('document-has-progressed-payable');

  const d = input.document;
  // #1057: a marca de "forma já trocada" sai junto — de volta à edição, a forma é livre, e uma nova
  // aprovação é um novo ciclo, com direito à sua troca.
  const toOpen = (p: Payable): Payable =>
    immutable<Payable>({ ...p, status: 'Open', paymentMethodChangedAt: null });
  const payables = immutable<Payables>({
    parent: toOpen(input.payables.parent),
    children: input.payables.children.map(toOpen),
  });

  const document: OpenDocument = immutable<OpenDocument>({
    id: d.id,
    documentNumber: d.documentNumber,
    series: d.series,
    type: d.type,
    supplier: d.supplier,
    payeeKind: d.payeeKind,
    contractRef: d.contractRef,
    budgetPlanRef: d.budgetPlanRef,
    categoryRef: d.categoryRef,
    subcategoryRef: d.subcategoryRef,
    costCenterRef: d.costCenterRef,
    programRef: d.programRef,
    paymentMethod: d.paymentMethod,
    grossValue: d.grossValue,
    sourceDiscounts: d.sourceDiscounts,
    retentions: d.retentions,
    registeredTaxes: d.registeredTaxes,
    discounts: d.discounts,
    penalty: d.penalty,
    interest: d.interest,
    netValue: d.netValue,
    description: d.description,
    dueDate: d.dueDate,
    issueDate: d.issueDate,
    approverRef: d.approverRef,
    accessKey: d.accessKey,
    competencia: d.competencia,
    debitAccountRef: d.debitAccountRef,
    paymentDetail: d.paymentDetail,
    sourceFileRef: d.sourceFileRef,
    status: 'Open',
  });

  const events: readonly DocumentEvent[] = [
    {
      type: 'ApprovalUndone',
      documentId: d.id,
      payableIds: [payables.parent.id, ...payables.children.map((c) => c.id)],
    },
  ];

  return ok(immutable<UndoApprovalOutput>({ document, payables, events }));
};

export type CancelDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
}>;

export type CancelDocumentOutput = Readonly<{
  events: readonly DocumentEvent[];
}>;

// Cancelamento (US6): só em `Open` (garantido pelo tipo refinado). O hard delete físico dos títulos é do
// repositório; o domínio autoriza e emite `DocumentCancelled` com os ids removidos (pai + filhos).
export const cancel = (input: CancelDocumentInput): Result<CancelDocumentOutput, DocumentError> => {
  const payableIds = [input.payables.parent.id, ...input.payables.children.map((c) => c.id)];
  const events: readonly DocumentEvent[] = [
    { type: 'DocumentCancelled', documentId: input.document.id, payableIds },
  ];
  return ok(immutable<CancelDocumentOutput>({ events }));
};

// Descarte de rascunho (#166): Draft não gera títulos-filho, então o cancelamento emite
// `DocumentCancelled` com `payableIds` vazio. Hard delete físico é do repositório.
export const cancelDraft = (draft: DraftDocument): Result<CancelDocumentOutput, DocumentError> => {
  const events: readonly DocumentEvent[] = [
    { type: 'DocumentCancelled', documentId: draft.id, payableIds: [] },
  ];
  return ok(immutable<CancelDocumentOutput>({ events }));
};

export type SaveDraftInput = Readonly<{
  id: DocumentId;
  documentNumber?: string | null;
  series?: string | null;
  type?: DocumentType | null;
  supplier?: SupplierRef | null;
  payeeKind?: PayeeKind | null;
  contractRef?: ContractRef | null;
  budgetPlanRef?: BudgetPlanRef | null;
  categoryRef?: CategoryRef | null;
  subcategoryRef?: SubcategoryRef | null; // #502: folha da árvore do plano (opcional no rascunho)
  costCenterRef?: CostCenterRef | null;
  programRef?: ProgramRef | null;
  paymentMethod?: PaymentMethod | null;
  grossValue?: Money | null;
  sourceDiscounts?: Money | null;
  discounts?: Money | null;
  penalty?: Money | null;
  interest?: Money | null;
  retentions?: readonly Retention[];
  registeredTaxes?: readonly RegisteredTax[];
  dueDate?: Date | null;
  description?: string | null;
  issueDate?: Date | null; // #163
  approverRef?: UserRef | null; // #148
  accessKey?: string | null; // #115
  competencia?: Competencia | null; // #197
  debitAccountRef?: string | null; // #197
  paymentDetail?: string | null; // #273
  sourceFileRef?: SourceFileRef | null; // #62
}>;

export type SaveDraftOutput = Readonly<{
  document: DraftDocument;
  events: readonly DocumentEvent[];
}>;

/** Quantidade de dígitos da chave de acesso da DANFE. */
const ACCESS_KEY_LENGTH = 44;

/**
 * A chave de acesso do rascunho: vazia ou ausente passa como veio; preenchida, é guardada só com os
 * dígitos e precisa ter 44.
 *
 * @param raw - chave como informada
 * @returns a chave a guardar, ou `invalid-access-key`
 * @see tests/modules/financial/domain/document/draft.test.ts
 */
const draftAccessKey = (raw: string | null): Result<string | null, 'invalid-access-key'> => {
  if (raw === null || raw === '') return ok(raw);
  const digits = normalizeAccessKey(raw);
  return digits.length === ACCESS_KEY_LENGTH ? ok(digits) : err('invalid-access-key');
};

// Rascunho (US7): persistência parcial, sem validação plena (autosave é responsabilidade do cliente). Não gera títulos.
export const saveDraft = (input: SaveDraftInput): Result<SaveDraftOutput, DocumentError> => {
  const accessKey = draftAccessKey(input.accessKey ?? null);
  if (!accessKey.ok) return err(accessKey.error);
  const document: DraftDocument = immutable<DraftDocument>({
    id: input.id,
    status: 'Draft',
    documentNumber: input.documentNumber ?? null,
    series: input.series ?? null,
    type: input.type ?? null,
    supplier: input.supplier ?? null,
    payeeKind: input.payeeKind ?? null,
    contractRef: input.contractRef ?? null,
    budgetPlanRef: input.budgetPlanRef ?? null,
    categoryRef: input.categoryRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
    costCenterRef: input.costCenterRef ?? null,
    programRef: input.programRef ?? null,
    paymentMethod: input.paymentMethod ?? null,
    grossValue: input.grossValue ?? null,
    sourceDiscounts: input.sourceDiscounts ?? null,
    discounts: input.discounts ?? null,
    penalty: input.penalty ?? null,
    interest: input.interest ?? null,
    retentions: input.retentions ?? [],
    registeredTaxes: input.registeredTaxes ?? [],
    dueDate: input.dueDate ?? null,
    description: input.description ?? null,
    issueDate: input.issueDate ?? null,
    approverRef: input.approverRef ?? null,
    accessKey: accessKey.value,
    competencia: input.competencia ?? null,
    debitAccountRef: input.debitAccountRef ?? null,
    paymentDetail: input.paymentDetail ?? null,
    sourceFileRef: input.sourceFileRef ?? null,
  });
  const events: readonly DocumentEvent[] = [{ type: 'DocumentDraftSaved', documentId: input.id }];
  return ok(immutable<SaveDraftOutput>({ document, events }));
};

// Submissão (US7): Draft → Open. Exige os campos obrigatórios preenchidos; delega a geração de títulos a `create`.
// `approverRefOverride` (#297): quando presente, substitui o aprovador do rascunho — usado pela
// cascata de alçada no submit para reencaminhar ao próximo aprovador apto (paridade com o create).
export const submit = (
  draft: DraftDocument,
  approverRefOverride?: UserRef,
): Result<CreateDocumentOutput, DocumentError> => {
  const { documentNumber, type, supplier, paymentMethod, grossValue, dueDate } = draft;
  if (
    documentNumber === null ||
    type === null ||
    supplier === null ||
    paymentMethod === null ||
    grossValue === null ||
    dueDate === null
  ) {
    return err('document-incomplete');
  }
  return create({
    id: draft.id,
    documentNumber,
    series: draft.series,
    type,
    supplier,
    payeeKind: draft.payeeKind ?? 'supplier',
    contractRef: draft.contractRef,
    budgetPlanRef: draft.budgetPlanRef,
    categoryRef: draft.categoryRef,
    subcategoryRef: draft.subcategoryRef,
    costCenterRef: draft.costCenterRef,
    programRef: draft.programRef,
    paymentMethod,
    grossValue,
    sourceDiscounts: draft.sourceDiscounts ?? ZERO,
    discounts: draft.discounts ?? ZERO,
    penalty: draft.penalty ?? ZERO,
    interest: draft.interest ?? ZERO,
    retentions: draft.retentions,
    registeredTaxes: draft.registeredTaxes,
    dueDate,
    description: draft.description,
    approverRef: approverRefOverride ?? draft.approverRef,
    accessKey: draft.accessKey,
    paymentDetail: draft.paymentDetail,
    sourceFileRef: draft.sourceFileRef, // #62: o documento submetido mantém o comprovante-fonte
  });
};

// Refinement constructors (ts-domain-modeler §3.D.2): estreitam o estado lido do repositório (union `Document`).
// É aqui que "transição inválida" vira erro runtime — o use case carrega o agregado e refina antes da operação.
export const parseOpen = (d: Document): Result<OpenDocument, DocumentError> =>
  d.status === 'Open' ? ok(d) : err('invalid-state-transition');

export const parseApproved = (d: Document): Result<ApprovedDocument, DocumentError> =>
  d.status === 'Approved' ? ok(d) : err('invalid-state-transition');

export const parseDraft = (d: Document): Result<DraftDocument, DocumentError> =>
  d.status === 'Draft' ? ok(d) : err('invalid-state-transition');
