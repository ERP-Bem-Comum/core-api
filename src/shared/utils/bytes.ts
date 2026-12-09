const utf8LengthOfCodePoint = (codePoint: number): number => {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  if (codePoint < 0x10000) return 3;
  return 4;
};

export const utf8ByteLength = (text: string): number => {
  let total = 0;
  for (const character of text) total += utf8LengthOfCodePoint(character.codePointAt(0) ?? 0);
  return total;
};

export const decodeUtf8 = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);
