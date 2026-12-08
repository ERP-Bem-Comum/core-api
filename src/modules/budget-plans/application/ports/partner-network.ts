import type { Result } from '../../../../shared/primitives/result.ts';

export type NetworkPartnerView = Readonly<{
  kind: 'state' | 'municipality';
  ref: string;
  name: string;
  uf: string;
}>;

export type PartnerNetworkError = 'partner-network-unavailable';

export type PartnerNetworkPort = Readonly<{
  listNetworkPartners: () => Promise<Result<readonly NetworkPartnerView[], PartnerNetworkError>>;
}>;
