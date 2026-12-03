import { immutable } from '../../../shared/primitives/immutable.ts';
import type { ReturnPayment } from './ports/van-return-reader.ts';
import type { RemittanceDocumentRef } from './ports/van-return-match-reader.ts';

/** Erro interno em EN kebab-case, como manda a tabela de idioma do CLAUDE.md. */
export type SegregationReason = 'no-reference' | 'unknown-reference' | 'unreadable';

export type MatchedReturn = Readonly<{
  payment: ReturnPayment;
  ref: RemittanceDocumentRef;
}>;

export type SegregatedReturn = Readonly<{
  reason: SegregationReason;
  /** 1-indexed — como o operador conta linha ao abrir o arquivo. */
  line: number;
  /** A referência lida, quando houve alguma. Vazia em `no-reference` e `unreadable`. */
  yourNumber: string;
  /** A referência do BANCO. É o que permite falar do registro quando a nossa falta. */
  bankNumber: string;
}>;

export type ReturnMatching = Readonly<{
  /** Casaram com remessa nossa. */
  matched: readonly MatchedReturn[];
  /** Não casaram — cada um com o motivo que distingue a ação. */
  segregated: readonly SegregatedReturn[];
  /**
   * O lote FALHOU? Sempre `false`, e o campo existe para dizer isso explicitamente.
   *
   * Não é adorno: a issue nasceu de um modo de falha em que "nenhum casou" era tratado como erro do
   * lote. Um campo que sempre responde `false` é mais difícil de reintroduzir por engano do que uma
   * ausência — quem for mudar isso tem de apagar uma linha que declara o contrário.
   */
  batchFailed: false;
}>;

/**
 * A chave de negócio de um registro do retorno.
 *
 * Preferimos o `yourNumber` (nosso, único por construção — `fin_remittance_documents` tem UNIQUE
 * nele). Sem ele, cai para a referência do banco, que também identifica o registro. Sem as duas,
 * usa a linha: pior chave das três, mas melhor que colapsar registros distintos num só.
 *
 * ⚠️ É o que sustenta a idempotência do CA6 no nível desta função: reprocessar o MESMO arquivo
 * produz exatamente os mesmos baldes, com as mesmas chaves. A idempotência do EFEITO — não pagar
 * duas vezes um título já baixado — depende de persistir essa chave, e é a fatia seguinte.
 */
export const returnPaymentKey = (payment: ReturnPayment): string =>
  payment.yourNumber !== ''
    ? `your:${payment.yourNumber}`
    : payment.bankNumber !== ''
      ? `bank:${payment.bankNumber}`
      : `line:${String(payment.line)}`;

const segregate = (payment: ReturnPayment, reason: SegregationReason): SegregatedReturn =>
  immutable({
    reason,
    line: payment.line,
    yourNumber: payment.yourNumber,
    bankNumber: payment.bankNumber,
  });

/**
 * Casa os pagamentos lidos com os vínculos conhecidos.
 *
 * `known` é o que o `VanReturnMatchReader` devolveu para as chaves pedidas — ausência ali significa
 * "não é nossa", nunca "falhou a consulta". Quem distingue as duas coisas é o chamador, antes de
 * chegar aqui: uma consulta que falhou não pode virar duzentos registros segregados como
 * desconhecidos, porque isso pareceria um incidente do banco quando é indisponibilidade nossa.
 */
export const matchReturnPayments = (
  payments: readonly ReturnPayment[],
  known: readonly RemittanceDocumentRef[],
  unreadableLines: readonly number[] = [],
): ReturnMatching => {
  const byYourNumber = new Map(known.map((ref) => [ref.yourNumber, ref]));

  const matched: MatchedReturn[] = [];
  const segregated: SegregatedReturn[] = [];

  for (const payment of payments) {
    if (payment.yourNumber === '') {
      segregated.push(segregate(payment, 'no-reference'));
      continue;
    }

    const ref = byYourNumber.get(payment.yourNumber);
    if (ref === undefined) {
      segregated.push(segregate(payment, 'unknown-reference'));
      continue;
    }

    matched.push(immutable({ payment, ref }));
  }

  for (const line of unreadableLines) {
    segregated.push(
      immutable({ reason: 'unreadable' as const, line, yourNumber: '', bankNumber: '' }),
    );
  }

  return immutable({
    matched: immutable(matched),
    segregated: immutable(segregated),
    batchFailed: false as const,
  });
};
