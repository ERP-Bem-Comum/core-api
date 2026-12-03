import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as Money from '#src/shared/kernel/money.ts';
import type {
  ApproverAuthorityReadPort,
  ApproverAuthorityView,
} from '#src/modules/auth/public-api/read.ts';
import type { ApproverAuthority } from '../../domain/document/approval-policy.ts';
import type {
  ApproverAuthorityReader,
  ApproverAuthorityReadError,
} from '../../application/ports/approver-authority-reader.ts';

const toAuthority = (
  view: ApproverAuthorityView,
): Result<ApproverAuthority, ApproverAuthorityReadError> => {
  if (view.limitCents === null) {
    return ok({ userId: view.userId, canApprove: view.canApprove, limit: null });
  }
  const limit = Money.fromCents(view.limitCents);
  if (!limit.ok) return err('approver-authority-unavailable');
  return ok({ userId: view.userId, canApprove: view.canApprove, limit: limit.value });
};

export const createAuthApproverAuthorityReader = (
  authPort: ApproverAuthorityReadPort,
): ApproverAuthorityReader => ({
  get: async (userId) => {
    const r = await authPort.getApproverAuthority(userId);
    if (!r.ok) return err('approver-authority-unavailable');
    if (r.value === null) return ok(null);
    return toAuthority(r.value);
  },
  list: async () => {
    const r = await authPort.listApproversWithAuthority();
    if (!r.ok) return err('approver-authority-unavailable');
    const out: ApproverAuthority[] = [];
    for (const view of r.value) {
      const mapped = toAuthority(view);
      if (!mapped.ok) return mapped;
      out.push(mapped.value);
    }
    return ok(out);
  },
});
