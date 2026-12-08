import type { AuthUserReadPort } from '#src/modules/auth/public-api/read.ts';

export const resolveUserName = async (
  port: AuthUserReadPort | null,
  id: string | null,
): Promise<string | null> => {
  if (port === null || id === null) return null;
  const result = await port.getUserName(id);
  if (!result.ok || result.value === null) return null;
  return result.value.name;
};
