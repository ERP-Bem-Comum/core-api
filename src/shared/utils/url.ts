export const withQueryParam = (baseUrl: string, name: string, value: string): string => {
  const url = new URL(baseUrl);
  url.searchParams.set(name, value);
  return url.toString();
};
