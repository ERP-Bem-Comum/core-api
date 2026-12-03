import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import type { CreateRemittanceInput, Remittance, RemittanceError } from './types.ts';
import type { RemittanceEvent } from './events.ts';

export const payableIdsOf = (remittance: Remittance): readonly string[] =>
  remittance.payables.map((p) => p.payableId);

export const documentIdsOf = (remittance: Remittance): readonly string[] => [
  ...new Set(remittance.payables.map((p) => p.documentId)),
];

/** O que uma transição devolve: o agregado no estado novo mais o que houve de contar ao mundo. */
export type RemittanceOutcome = Readonly<{
  remittance: Remittance;
  events: readonly RemittanceEvent[];
}>;

const settled = (
  remittance: Remittance,
  type: RemittanceEvent['type'],
  at: string,
  detail: string,
): RemittanceEvent => ({
  type,
  remittanceId: remittance.id,
  nsa: remittance.nsa,
  fileName: remittance.fileName,
  payableIds: payableIdsOf(remittance),
  settledAt: at,
  detail,
});

const isBlank = (value: string): boolean => value.trim().length === 0;

export const create = (input: CreateRemittanceInput): Result<Remittance, RemittanceError> => {
  if (input.payables.length === 0) return err('remittance-without-payables');

  const payableIds = input.payables.map((p) => p.payableId);
  if (new Set(payableIds).size !== payableIds.length) {
    return err('remittance-duplicated-payable');
  }

  if (input.payables.some((p) => isBlank(p.yourNumber))) {
    return err('remittance-payable-without-reference');
  }

  const references = input.payables.map((p) => p.yourNumber);
  if (new Set(references).size !== references.length) {
    return err('remittance-duplicated-reference');
  }

  if (isBlank(input.fileName)) return err('remittance-file-name-required');
  if (isBlank(input.contentHash)) return err('remittance-content-hash-required');

  return ok(
    immutable<Remittance>({
      id: input.id,
      cedenteAccountId: input.cedenteAccountId,
      nsa: input.nsa,
      fileName: input.fileName,
      contentHash: input.contentHash,
      payables: input.payables.map((p) => immutable({ ...p })),
      status: 'Queued',
      generatedAt: input.generatedAt,
    }),
  );
};

export const includes = (remittance: Remittance, payableId: string): boolean =>
  remittance.payables.some((p) => p.payableId === payableId);

export const holdsPayables = (remittance: Remittance): boolean => remittance.status !== 'Discarded';

export const confirmTransmitted = (
  remittance: Remittance,
  at: string,
  detail: string,
): Result<RemittanceOutcome, RemittanceError> => {
  if (remittance.status === 'Transmitted') return ok({ remittance, events: [] });
  if (remittance.status !== 'Queued') return err('remittance-not-settleable');

  const confirmed = immutable<Remittance>({
    ...remittance,
    status: 'Transmitted',
    settledAt: at,
    detail,
  });
  return ok({
    remittance: confirmed,
    events: [settled(confirmed, 'RemittanceTransmitted', at, detail)],
  });
};

export const markFailed = (
  remittance: Remittance,
  at: string,
  detail: string,
): Result<RemittanceOutcome, RemittanceError> => {
  if (remittance.status === 'Transmitted') return err('remittance-already-transmitted');
  if (remittance.status === 'Failed') return ok({ remittance, events: [] });
  if (remittance.status !== 'Queued') return err('remittance-not-settleable');

  const failed = immutable<Remittance>({
    ...remittance,
    status: 'Failed',
    settledAt: at,
    detail,
  });
  return ok({ remittance: failed, events: [settled(failed, 'RemittanceFailed', at, detail)] });
};

/** Único caminho que devolve os títulos para a fila. */
export type DiscardInput = Readonly<{
  remittance: Remittance;
  at: string;
  reason: string;
  /** O objeto existe em ALGUM prefixo do bucket (`saida/`, `processados/`, `falhas/`)? */
  fileInBucket: boolean;
}>;

export const discard = (input: DiscardInput): Result<RemittanceOutcome, RemittanceError> => {
  const { remittance, at, reason, fileInBucket } = input;

  if (remittance.status === 'Transmitted') return err('remittance-already-transmitted');
  if (remittance.status === 'Discarded') return ok({ remittance, events: [] });
  if (remittance.status === 'Queued' && fileInBucket) {
    return err('remittance-discard-requires-failure');
  }
  if (isBlank(reason)) return err('remittance-discard-requires-reason');

  const discarded = immutable<Remittance>({
    ...remittance,
    status: 'Discarded',
    settledAt: at,
    detail: reason,
  });

  return ok({
    remittance: discarded,
    events: [settled(discarded, 'RemittanceDiscarded', at, reason)],
  });
};
