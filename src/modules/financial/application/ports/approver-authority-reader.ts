import type { Result } from '../../../../shared/primitives/result.ts';
import type { ApproverAuthority } from '../../domain/document/approval-policy.ts';

export type ApproverAuthorityReadError = 'approver-authority-unavailable';

export type ApproverAuthorityReader = Readonly<{
  get: (userId: string) => Promise<Result<ApproverAuthority | null, ApproverAuthorityReadError>>;
  list: () => Promise<Result<readonly ApproverAuthority[], ApproverAuthorityReadError>>;
}>;
