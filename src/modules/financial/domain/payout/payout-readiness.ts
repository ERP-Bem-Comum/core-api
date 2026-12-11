import { immutable } from '../../../../shared/primitives/immutable.ts';
import type { PaymentMethod } from '../document/types.ts';
import { type DigitableLineError, resolveBarcode } from './digitable-line.ts';
import { hasInscription, isCnabEmittableInscription } from './inscription.ts';
import { decomposePayeeAccount } from './payee-account.ts';
import { isPayablePixKeyType, pixKeyFitsField, pixKeyForTransmission } from './pix-key.ts';
import { hasRemittanceIssuer } from './van-routes.ts';
import type {
  PayoutCandidate,
  PayoutGap,
  PayoutGapReason,
  PayoutReadiness,
  VanRoute,
} from './types.ts';

const routeOf = (method: PaymentMethod): VanRoute | null => {
  switch (method) {
    case 'PIX':
      return 'pix';
    case 'TED':
    case 'TransferenciaBancaria':
      return 'transfer';
    case 'Boleto':
      return 'billet';
    case 'GuiaRecolhimento':
      return 'tax-guide';
    case 'CartaoCorporativo':
    case 'Cambio':
    case 'Outro':
      return null;
  }
};

const isBlank = (value: string | null): boolean => (value?.trim() ?? '') === '';

type RouteDataCheck = Extract<PayoutReadiness, { status: 'ready' | 'incomplete' }>;

const ready = (route: VanRoute): Extract<RouteDataCheck, { status: 'ready' }> =>
  immutable({ status: 'ready' as const, route });

const incomplete = (
  route: VanRoute,
  gaps: readonly PayoutGap[],
): Extract<RouteDataCheck, { status: 'incomplete' }> =>
  immutable({ status: 'incomplete' as const, route, gaps });

const missingField = (
  route: VanRoute,
  field: PayoutGap['field'],
): Extract<RouteDataCheck, { status: 'incomplete' }> =>
  incomplete(route, immutable([immutable({ field, reason: 'missing' as const })]));

const reasonForConversionError = (error: DigitableLineError): PayoutGapReason => {
  switch (error) {
    case 'unknown-length':
      return 'malformed';
    case 'field-check-digit-mismatch':
      return 'check-digit-mismatch';
  }
};

const readBarcode = (raw: string | null, route: VanRoute): RouteDataCheck => {
  if (isBlank(raw)) return missingField(route, 'payment-detail');

  const barcode = resolveBarcode((raw ?? '').replace(/\D/g, ''));
  if (barcode.ok) return ready(route);

  const reason = reasonForConversionError(barcode.error);
  return incomplete(route, immutable([immutable({ field: 'payment-detail' as const, reason })]));
};

const readBilletPayee = (
  candidate: PayoutCandidate,
): Extract<RouteDataCheck, { status: 'incomplete' }> | null =>
  isBlank(candidate.payee?.document ?? null) ? missingField('billet', 'payee-document') : null;

const checkRouteData = (candidate: PayoutCandidate, route: VanRoute): RouteDataCheck => {
  switch (route) {
    case 'pix': {
      const key = candidate.payee?.pixKey?.key ?? null;
      const keyType = candidate.payee?.pixKey?.keyType ?? null;

      if (isBlank(key)) return incomplete(route, missingField(route, 'pix-key').gaps);

      const gaps: PayoutGap[] = [];

      if (!pixKeyFitsField(key ?? '') || !pixKeyForTransmission(keyType ?? '', key ?? '').ok)
        gaps.push({ field: 'pix-key', reason: 'malformed' });

      if (!isPayablePixKeyType(keyType ?? ''))
        gaps.push({ field: 'pix-key', reason: 'unmappable' });

      return gaps.length === 0 ? ready(route) : incomplete(route, immutable(gaps));
    }

    case 'transfer': {
      const parts = decomposePayeeAccount(candidate.payee);
      return parts.ok ? ready(route) : incomplete(route, parts.error);
    }

    case 'billet': {
      const barcode = readBarcode(candidate.paymentDetail, route);
      const payeeGap = readBilletPayee(candidate);
      if (payeeGap === null) return barcode;

      const barcodeGaps = barcode.status === 'incomplete' ? barcode.gaps : [];
      return incomplete(route, immutable([...barcodeGaps, ...payeeGap.gaps]));
    }

    case 'tax-guide':
      return readBarcode(candidate.paymentDetail, route);
  }
};

const readAlphanumericInscription = (
  candidate: PayoutCandidate,
  route: VanRoute,
): Extract<RouteDataCheck, { status: 'incomplete' }> | null => {
  const document = candidate.payee?.document ?? '';

  if (document.trim() === '') return null;

  if (!hasInscription(document)) return missingField(route, 'payee-document');

  if (isCnabEmittableInscription(document)) return null;

  return incomplete(
    route,
    immutable([immutable({ field: 'payee-document' as const, reason: 'unmappable' as const })]),
  );
};

export const checkPayoutReadiness = (candidate: PayoutCandidate): PayoutReadiness => {
  const route = routeOf(candidate.paymentMethod);
  if (route === null) {
    return immutable({ status: 'out-of-van' as const, paymentMethod: candidate.paymentMethod });
  }

  const data = checkRouteData(candidate, route);

  const inscriptionGap = readAlphanumericInscription(candidate, route);
  if (inscriptionGap !== null) {
    const routeGaps = data.status === 'incomplete' ? data.gaps : [];
    return incomplete(route, immutable([...routeGaps, ...inscriptionGap.gaps]));
  }

  if (data.status !== 'ready') return data;

  return hasRemittanceIssuer(route) ? data : immutable({ status: 'no-issuer' as const, route });
};
