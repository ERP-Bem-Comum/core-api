import { ok } from '#src/shared/primitives/result.ts';
import type { ApproverAuthorityReader } from '../../application/ports/approver-authority-reader.ts';

export const withRbacBypass = (reader: ApproverAuthorityReader): ApproverAuthorityReader => ({
  get: async (userId) => {
    const authority = await reader.get(userId);
    if (!authority.ok) return authority;
    if (authority.value === null) return authority;
    return ok({ ...authority.value, canApprove: true });
  },
  list: reader.list,
});
