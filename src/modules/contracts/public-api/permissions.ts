export const CONTRACT_PERMISSION = {
  read: 'contract:read',
  write: 'contract:write',
  massApprove: 'contract:mass-approve',
} as const;

export type ContractPermission = (typeof CONTRACT_PERMISSION)[keyof typeof CONTRACT_PERMISSION];
