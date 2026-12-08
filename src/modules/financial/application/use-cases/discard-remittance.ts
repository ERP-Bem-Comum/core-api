import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as RemittanceId from '../../domain/remittance/remittance-id.ts';
import { discard, payableIdsOf } from '../../domain/remittance/remittance.ts';
import type { Remittance } from '../../domain/remittance/types.ts';
import type { PayableTransmissionDiscarded } from '../../domain/document/events.ts';
import type { RemittanceRepository, RemittanceSaveEvent } from '../ports/remittance-repository.ts';
import type { VanStoragePort } from '../ports/van-storage.ts';

/** Descarta uma remessa e DEVOLVE os títulos dela à fila. */
export type DiscardRemittanceDeps = Readonly<{
  remittances: RemittanceRepository;
  storage: VanStoragePort;
  now: () => Date;
}>;

export type DiscardRemittanceInput = Readonly<{
  remittanceId: string;
  reason: string;
}>;

export type DiscardRemittanceOutput = Readonly<{
  remittanceId: string;
  /** Os títulos que voltaram à fila — o que o operador precisa ver para seguir para o passo 4. */
  releasedPayableIds: readonly string[];
}>;

export type DiscardRemittanceError =
  | 'remittance-id-invalid'
  | 'remittance-not-found'
  | 'remittance-already-transmitted'
  | 'remittance-discard-requires-failure'
  | 'remittance-discard-requires-reason'
  | 'remittance-persist-failed'
  | 'van-storage-unavailable';

/** O objeto desta remessa está em ALGUM prefixo do bucket? */
const isFileInBucket = async (
  storage: VanStoragePort,
  fileName: string,
): Promise<Result<boolean, 'van-storage-unavailable'>> => {
  const object = await storage.findRemittance(fileName);
  if (object.ok) return ok(true);

  switch (object.error) {
    case 'van-storage-object-not-found':
      return ok(false);
    case 'van-storage-prefix-drift':
      return ok(true);
    case 'van-storage-invalid-file-name':
    case 'van-storage-unavailable':
      return err('van-storage-unavailable');
  }
};

const transmissionDiscardedEvents = (
  remittance: Remittance,
  reason: string,
  occurredAt: Date,
): readonly PayableTransmissionDiscarded[] =>
  remittance.payables.map((p) => ({
    type: 'PayableTransmissionDiscarded' as const,
    documentId: p.documentId,
    payableId: p.payableId,
    remittanceId: remittance.id,
    reason,
    occurredAt,
  }));

export const discardRemittance =
  (deps: DiscardRemittanceDeps) =>
  async (
    input: DiscardRemittanceInput,
  ): Promise<Result<DiscardRemittanceOutput, DiscardRemittanceError>> => {
    const rehydrated = RemittanceId.rehydrate(input.remittanceId);
    if (!rehydrated.ok) return err('remittance-id-invalid');

    const found = await deps.remittances.findById(rehydrated.value);
    if (!found.ok) return err('remittance-persist-failed');
    if (found.value === null) return err('remittance-not-found');

    const fileInBucket = await isFileInBucket(deps.storage, found.value.fileName);
    if (!fileInBucket.ok) return err('van-storage-unavailable');

    const at = deps.now();
    const decided = discard({
      remittance: found.value,
      at: at.toISOString(),
      reason: input.reason,
      fileInBucket: fileInBucket.value,
    });
    if (!decided.ok) {
      if (decided.error === 'remittance-already-transmitted') {
        return err('remittance-already-transmitted');
      }
      if (decided.error === 'remittance-discard-requires-reason') {
        return err('remittance-discard-requires-reason');
      }
      return err('remittance-discard-requires-failure');
    }

    const events: readonly RemittanceSaveEvent[] =
      decided.value.events.length === 0
        ? []
        : [...decided.value.events, ...transmissionDiscardedEvents(found.value, input.reason, at)];

    const persisted = await deps.remittances.save(decided.value.remittance, events);
    if (!persisted.ok) return err('remittance-persist-failed');

    return ok({
      remittanceId: String(decided.value.remittance.id),
      releasedPayableIds: payableIdsOf(decided.value.remittance),
    });
  };
