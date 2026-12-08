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
  /** A referência lida, quando houve alguma. */
  yourNumber: string;
  /** A referência do BANCO. */
  bankNumber: string;
}>;

export type ReturnMatching = Readonly<{
  /** Casaram com remessa nossa. */
  matched: readonly MatchedReturn[];
  /** Não casaram — cada um com o motivo que distingue a ação. */
  segregated: readonly SegregatedReturn[];
  /** O lote FALHOU? */
  batchFailed: false;
}>;

/** A chave de negócio de um registro do retorno. */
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

/** Casa os pagamentos lidos com os vínculos conhecidos. */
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
