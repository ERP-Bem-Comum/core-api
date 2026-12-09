export const withQueryParam = (baseUrl: string, name: string, value: string): string => {
  const url = new URL(baseUrl);
  url.searchParams.set(name, value);
  return url.toString();
};

/**
 * Diz se o texto é uma URL absoluta de esquema http ou https.
 *
 * @see tests/shared/utils/url.test.ts
 */
export const isAbsoluteHttpUrl = (value: string): boolean => {
  const url = URL.parse(value);
  return url !== null && (url.protocol === 'http:' || url.protocol === 'https:');
};
