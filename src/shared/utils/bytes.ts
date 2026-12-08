const encoder = new TextEncoder();

export const utf8ByteLength = (text: string): number => encoder.encode(text).length;

export const decodeUtf8 = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);
