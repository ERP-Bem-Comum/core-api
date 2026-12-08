const PRODUCTION_ALIASES: ReadonlySet<string> = new Set(['production', 'prod']);

export const isProductionEnv = (env: Readonly<Record<string, string | undefined>>): boolean => {
  const raw = env['NODE_ENV'];
  return raw === undefined ? false : PRODUCTION_ALIASES.has(raw.trim().toLowerCase());
};
