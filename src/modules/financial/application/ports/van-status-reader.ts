import type { Result } from '../../../../shared/primitives/result.ts';

/**
 * Teto do `detalhe`, em CARACTERES — cláusula do contrato do envelope, acordada com o produtor
 *.
 */
export const VAN_STATUS_DETAIL_MAX_LENGTH = 512;

export type VanStatusSituation = 'transmitido' | 'falha' | 'revisao' | 'recepcao';

export type VanStatusKind = 'remittance' | 'duplicate' | 'reception';

/** Proveniência de um arquivo RECEBIDO — presente apenas quando `kind === 'reception'`. */
export type VanReceptionProvenance = Readonly<{
  /** SHA-256 do CONTEÚDO, hex minúsculo. */
  sha256: string;
  /** Onde o objeto foi depositado. */
  key: string;
  /** O arquivo casou com linha de recepção do log daquele ciclo. */
  correlated: boolean;
  /** O log do ciclo foi lido. */
  cycleLogRead: boolean;
  /** Conteúdo já recebido antes. */
  duplicate?: boolean;
  /** Chave da recepção anterior com o mesmo conteúdo. */
  duplicateOf?: string;
}>;

export type VanStatus = Readonly<{
  kind: VanStatusKind;
  fileName: string;
  executedAt: string;
  situation: VanStatusSituation;
  detail: string;
  exitCode: number | null;
  logLines: readonly string[];
  /** Só em `kind === 'reception'`, e nem sempre: envelope antigo não o traz. */
  reception?: VanReceptionProvenance;
}>;

export type VanStatusError =
  | 'van-status-unknown-key'
  | 'van-status-invalid-json'
  | 'van-status-missing-field'
  | 'van-status-unknown-situation';

export type VanStatusReader = Readonly<{
  parse: (key: string, content: string) => Result<VanStatus, VanStatusError>;

  wasTransmitted: (status: VanStatus) => boolean;
}>;
