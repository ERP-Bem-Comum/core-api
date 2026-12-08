import * as PlainDate from '#src/shared/kernel/plain-date.ts';

import type { Amendment } from '../../domain/amendment/types.ts';
import type { AmendmentDto } from './schemas.ts';

export const amendmentToDto = (a: Amendment): AmendmentDto => {
  const base = {
    id: a.id,
    contractId: a.contractId,
    amendmentNumber: a.amendmentNumber,
    description: a.description,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    signedAt: a.signedDocumentRef === null ? null : a.signedAt.toISOString(),
  };

  switch (a.kind) {
    case 'Addition':
      return { ...base, kind: 'Addition', impactValueCents: a.impactValue.cents };
    case 'Suppression':
      return { ...base, kind: 'Suppression', impactValueCents: a.impactValue.cents };
    case 'TermChange':
      return { ...base, kind: 'TermChange', newEndDate: PlainDate.toISOString(a.newEndDate) };
    case 'Misc':
      return { ...base, kind: 'Misc' };
  }
};
