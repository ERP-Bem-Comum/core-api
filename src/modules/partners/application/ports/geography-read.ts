import type { Result } from '#src/shared/primitives/result.ts';

export type PartnerGeographyReadError = 'partner-geography-read-unavailable';

export type PartnerStateView = Readonly<{ ref: string; name: string; uf: string }>;
export type PartnerMunicipalityView = Readonly<{ ref: string; name: string; uf: string }>;

export type PartnerGeographyReadPort = Readonly<{
  /** Estados parceiros ATIVOS, projeção mínima `{ ref: uf, name, uf }`. */
  listStates: () => Promise<Result<readonly PartnerStateView[], PartnerGeographyReadError>>;
  /** Municípios parceiros ATIVOS, projeção mínima `{ ref: ibgeCode, name, uf }`. */
  listMunicipalities: () => Promise<
    Result<readonly PartnerMunicipalityView[], PartnerGeographyReadError>
  >;
}>;
