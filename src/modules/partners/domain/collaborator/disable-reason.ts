import { type Result, ok, err } from '#src/shared/primitives/result.ts';

export type DisableReason =
  | 'DESLIGAMENTO_ABC'
  | 'FALECIMENTO'
  | 'TEMPO_CONTRATO_FINALIZADO'
  | 'SOLICITACAO_RESCISAO_CONTRATUAL'
  | 'LEGACY_MIGRATION';
export type DisableReasonError = 'invalid-disable-reason';

const VALUES: ReadonlySet<string> = new Set<DisableReason>([
  'DESLIGAMENTO_ABC',
  'FALECIMENTO',
  'TEMPO_CONTRATO_FINALIZADO',
  'SOLICITACAO_RESCISAO_CONTRATUAL',
  'LEGACY_MIGRATION',
]);

export const parse = (raw: string): Result<DisableReason, DisableReasonError> =>
  VALUES.has(raw) ? ok(raw as DisableReason) : err('invalid-disable-reason');
