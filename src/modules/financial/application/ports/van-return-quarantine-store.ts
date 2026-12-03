import type { Result } from '../../../../shared/primitives/result.ts';
import type { ReturnQuarantineReason } from '../van-return-triage.ts';

export type { ReturnQuarantineReason };

/** O que a varredura OBSERVOU nesta passagem sobre um objeto reprovado. */
export type QuarantineObservation = Readonly<{
  key: string;
  reason: ReturnQuarantineReason;
  /** O hash que NÓS calculamos sobre os bytes do objeto. */
  observedSha256: string;
  /** O hash que o envelope de recepção declarava. */
  expectedSha256?: string;
  /** Instante da varredura, do `Clock` — nunca `new Date()` dentro do adapter. */
  seenAt: string;
}>;

/** Um objeto preso, como a consulta o devolve. */
export type QuarantinedObject = Readonly<{
  key: string;
  reason: ReturnQuarantineReason;
  observedSha256: string;
  expectedSha256?: string;
  /** Quando entrou. */
  firstSeenAt: string;
  /** Última varredura que ainda o viu preso. */
  lastSeenAt: string;
  /** Preenchido quando o objeto deixou a quarentena. */
  releasedAt?: string;
}>;

export type VanReturnQuarantineError = 'van-quarantine-unavailable';

export type VanReturnQuarantineStore = Readonly<{
  /** Registra as observações desta varredura. */
  record: (
    observations: readonly QuarantineObservation[],
  ) => Promise<Result<void, VanReturnQuarantineError>>;

  /** Marca como liberado o que passou a ter proveniência válida. */
  release: (keys: readonly string[], at: string) => Promise<Result<void, VanReturnQuarantineError>>;

  /** A consulta. */
  list: (
    filter?: Readonly<{ includeReleased?: boolean }>,
  ) => Promise<Result<readonly QuarantinedObject[], VanReturnQuarantineError>>;
}>;
