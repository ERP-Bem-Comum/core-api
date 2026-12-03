import type { ContractorType } from '../../domain/shared/contractor.ts';
import type {
  BankAccount,
  ContractorReadPort,
  ContractorView,
  PixKey,
} from '#src/modules/partners/public-api/index.ts';

const DEFAULT_TIMEOUT_MS = 2_000;

type ContractorRefLike = Readonly<{ type: ContractorType; id: string }>;

export type ContractorSnapshot = Readonly<{
  name: string;
  document: string;
  updatedAt: string;
  bankAccount?: BankAccount | null;
  pixKey?: PixKey | null;
}>;

export type ContractorBlock = Readonly<{
  type: ContractorType;
  id: string;
  snapshot: ContractorSnapshot | null;
}>;

export type ComposeOptions = Readonly<{ timeoutMs?: number }>;

const viewToSnapshot = (view: ContractorView): ContractorSnapshot =>
  view.type === 'supplier'
    ? {
        name: view.name,
        document: view.document,
        updatedAt: view.updatedAt.toISOString(),
        bankAccount: view.bankAccount,
        pixKey: view.pixKey,
      }
    : view.type === 'act'
      ? {
          name: view.corporateName,
          document: view.document,
          updatedAt: view.updatedAt.toISOString(),
        }
      : { name: view.name, document: view.document, updatedAt: view.updatedAt.toISOString() };

const readByType = (
  port: ContractorReadPort,
  ref: ContractorRefLike,
): Promise<{ ok: true; value: ContractorView | null } | { ok: false; error: unknown }> => {
  switch (ref.type) {
    case 'supplier':
      return port.getSupplierView(ref.id);
    case 'financier':
      return port.getFinancierView(ref.id);
    case 'collaborator':
      return port.getCollaboratorView(ref.id);
    case 'act':
      return port.getActView(ref.id);
  }
};

const withTimeout = async <T>(p: Promise<T>, ms: number, onTimeout: T): Promise<T> => {
  const { promise: timeout, resolve: fire } = Promise.withResolvers<T>();
  const timer = setTimeout(() => {
    fire(onTimeout);
  }, ms);
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Compõe o bloco `contractor` do detalhe. Sempre devolve `{ type, id }`; `snapshot` é
 * `null` em qualquer falha (degradação graciosa, FR-006). `port` ausente (ex.: driver
 * memory sem Parceiros) também produz `snapshot: null`.
 */
export const composeContractor = async (
  port: ContractorReadPort | null,
  ref: ContractorRefLike,
  opts: ComposeOptions = {},
): Promise<ContractorBlock> => {
  const { id } = ref;
  if (port === null) return { type: ref.type, id, snapshot: null };

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const result = await withTimeout(readByType(port, ref), timeoutMs, {
    ok: false as const,
    error: 'timeout',
  });

  if (!result.ok || result.value === null) return { type: ref.type, id, snapshot: null };
  return { type: ref.type, id, snapshot: viewToSnapshot(result.value) };
};
