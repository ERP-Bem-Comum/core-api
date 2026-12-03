import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { VAN_STATUS_DETAIL_MAX_LENGTH } from '../../application/ports/van-status-reader.ts';
import type {
  VanReceptionProvenance,
  VanStatus,
  VanStatusError,
  VanStatusKind,
  VanStatusReader,
  VanStatusSituation,
} from '../../application/ports/van-status-reader.ts';

export type {
  VanReceptionProvenance,
  VanStatus,
  VanStatusError,
  VanStatusKind,
  VanStatusSituation,
};

const SITUATIONS: readonly VanStatusSituation[] = ['transmitido', 'falha', 'revisao', 'recepcao'];

const STATUS_PREFIX = 'status/';
const RECEPTION_PREFIX = 'recepcao-';
const DUPLICATE_MARKER = '.duplicado-';

export const classifyKey = (key: string): Result<VanStatusKind, VanStatusError> => {
  if (!key.startsWith(STATUS_PREFIX) || !key.endsWith('.json')) {
    return err('van-status-unknown-key');
  }

  const name = key.slice(STATUS_PREFIX.length);
  if (name.startsWith(RECEPTION_PREFIX)) return ok('reception');
  if (name.includes(DUPLICATE_MARKER)) return ok('duplicate');
  return ok('remittance');
};

const isSituation = (value: unknown): value is VanStatusSituation =>
  typeof value === 'string' && SITUATIONS.includes(value as VanStatusSituation);

const stripBom = (raw: string): string => (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);

const parseJson = (raw: string): Result<Record<string, unknown>, VanStatusError> => {
  try {
    const parsed: unknown = JSON.parse(stripBom(raw));
    return typeof parsed === 'object' && parsed !== null
      ? ok(parsed as Record<string, unknown>)
      : err('van-status-invalid-json');
  } catch {
    return err('van-status-invalid-json');
  }
};

/**
 * Proveniência da recepção (`recepcao`), quando o envelope a traz.
 *
 * Devolve `undefined` — e não erro — em duas situações que são a mesma coisa para quem consome:
 * o envelope não é de recepção, ou é de uma versão do agente anterior ao PR #12. Nos dois casos
 * **não há proveniência**, e a #753 já sabe o que fazer com isso: quarentena, não processamento.
 *
 * ⚠️ Campo pela metade é DESCARTADO, não aproveitado. Um `sha256` ausente com `chave` presente
 * passaria na conferência de integridade do CA4 por vacuidade — e integridade presumida é
 * exatamente o que aquele critério existe para impedir.
 */
const parseReception = (raw: unknown): VanReceptionProvenance | undefined => {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;

  const sha256 = r['sha256'];
  const key = r['chave'];
  const correlated = r['correlacionado'];
  const cycleLogRead = r['logDoCicloLido'];

  if (
    typeof sha256 !== 'string' ||
    sha256 === '' ||
    typeof key !== 'string' ||
    key === '' ||
    typeof correlated !== 'boolean' ||
    typeof cycleLogRead !== 'boolean'
  ) {
    return undefined;
  }

  const duplicate = r['duplicado'];
  const duplicateOf = r['duplicadoDe'];

  return {
    sha256,
    key,
    correlated,
    cycleLogRead,
    ...(typeof duplicate === 'boolean' ? { duplicate } : {}),
    ...(typeof duplicateOf === 'string' && duplicateOf !== '' ? { duplicateOf } : {}),
  };
};

/**
 * Marca do corte. Nunca truncar em silêncio: um diagnóstico cortado sem aviso **parece completo**, e
 * quem o lê conclui que o erro terminou ali. Ausente é melhor que falso.
 */
const TRUNCATION_MARK = '… [truncado]';

/**
 * Corta o `detalhe` ao teto do contrato, preservando o começo.
 *
 * Preserva o COMEÇO porque é onde mora o texto fixo — a frase que diz ao operador o que fazer. O que
 * se perde é a cauda: caminho e mensagem localizada do sistema operacional, a parte de menor
 * densidade da frase.
 *
 * ⚠️ Conta e fatia por PONTO DE CÓDIGO (`Array.from`), não por `String.prototype.slice`. O `slice`
 * conta unidades UTF-16, e o teto do MySQL conta caracteres: num texto com par substituto, cortar
 * por `slice` pode partir o par ao meio e ainda estourar a coluna. O texto é PT-BR e hoje as duas
 * contas coincidem — o que muda é o dia em que não coincidirem.
 *
 * E é ponto de código de propósito, não **grafema**: `Intl.Segmenter` agruparia a família de emoji
 * num "caractere" só, e o MySQL não faz isso. Contar diferente da coluna é justamente o defeito que
 * este código existe para fechar.
 */
const capDetail = (detail: string): string => {
  const points = Array.from(detail);
  if (points.length <= VAN_STATUS_DETAIL_MAX_LENGTH) return detail;

  const room = VAN_STATUS_DETAIL_MAX_LENGTH - Array.from(TRUNCATION_MARK).length;
  return points.slice(0, room).join('') + TRUNCATION_MARK;
};

export const parseStatus = (key: string, content: string): Result<VanStatus, VanStatusError> => {
  const kind = classifyKey(key);
  if (!kind.ok) return kind;

  const json = parseJson(content);
  if (!json.ok) return json;
  const body = json.value;

  const fileName = body['arquivo'];
  const executedAt = body['executadoEm'];
  const detail = body['detalhe'];
  const exitCode = body['exitCode'];
  const logLines = body['logTransferencia'];

  if (
    typeof fileName !== 'string' ||
    typeof executedAt !== 'string' ||
    typeof detail !== 'string' ||
    (typeof exitCode !== 'number' && exitCode !== null) ||
    !Array.isArray(logLines)
  ) {
    return err('van-status-missing-field');
  }

  if (!isSituation(body['situacao'])) return err('van-status-unknown-situation');

  const reception = parseReception(body['recepcao']);

  return ok({
    kind: kind.value,
    fileName,
    executedAt,
    situation: body['situacao'],
    detail: capDetail(detail),
    exitCode,
    ...(reception !== undefined ? { reception } : {}),
    logLines: logLines.filter((l): l is string => typeof l === 'string'),
  });
};

export const wasTransmitted = (status: VanStatus): boolean =>
  status.kind === 'remittance' && status.situation === 'transmitido';

export const createVanStatusEnvelopeReader = (): VanStatusReader => ({
  parse: parseStatus,
  wasTransmitted,
});
