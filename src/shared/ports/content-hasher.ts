export type ContentHasher = Readonly<{
  sha256Hex: (bytes: Uint8Array) => string;
  sha256HexOfText: (text: string) => string;
}>;
