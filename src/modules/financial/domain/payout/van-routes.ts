import type { VanRoute } from './types.ts';

const ROUTES_WITH_ISSUER = ['transfer', 'billet', 'pix'] as const satisfies readonly VanRoute[];

export type RouteWithIssuer = (typeof ROUTES_WITH_ISSUER)[number];

const withIssuer: ReadonlySet<VanRoute> = new Set(ROUTES_WITH_ISSUER);

export const hasRemittanceIssuer = (route: VanRoute): route is RouteWithIssuer =>
  withIssuer.has(route);
