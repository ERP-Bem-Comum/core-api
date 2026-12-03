import { inflateSync, inflateRawSync, constants as zlibConstants } from 'node:zlib';
import { ok, err } from '../../../../shared/primitives/result.ts';
import type { Result } from '../../../../shared/primitives/result.ts';

/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- modulo de parsing de bytes: Uint8Array nao tem variant readonly no TS 6 */

export type PdfStructureError = 'unsupported-pdf-structure' | 'malformed-document';
export type InflateError = 'decompression-limit-exceeded' | 'malformed-document';

export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_INFLATE = 8 * 1024 * 1024;
export const MAX_TOTAL_INFLATE = 16 * 1024 * 1024;
export const MAX_STREAMS = 512;
const DICT_WINDOW = 2048;

const latin1 = (b: Uint8Array): string => Buffer.from(b).toString('latin1');

export type PdfStream = Readonly<{ dict: string; data: Uint8Array }>;

export const detectStructure = (bytes: Uint8Array): Result<true, PdfStructureError> => {
  const full = latin1(bytes);
  if (!full.startsWith('%PDF-')) return err('malformed-document');
  if (full.includes('/Encrypt')) return err('unsupported-pdf-structure');
  if (full.includes('/ObjStm')) return err('unsupported-pdf-structure');
  if (/\/Type\s*\/XRef/.test(full)) return err('unsupported-pdf-structure');
  if (!/(^|\s)xref(\s|$)/.test(full)) return err('unsupported-pdf-structure');
  return ok(true);
};

export const inflateGuarded = (data: Uint8Array): Result<Uint8Array, InflateError> => {
  const attempt = (
    fn: (d: Uint8Array, o: { maxOutputLength: number; finishFlush?: number }) => Buffer,
    opts: { finishFlush?: number } = {},
  ): Result<Uint8Array, InflateError> | 'format-error' => {
    try {
      return ok(new Uint8Array(fn(data, { maxOutputLength: MAX_INFLATE, ...opts })));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
        return err('decompression-limit-exceeded');
      }
      return 'format-error';
    }
  };
  const asZlib = attempt(inflateSync);
  if (asZlib !== 'format-error') return asZlib;
  const asRaw = attempt(inflateRawSync);
  if (asRaw !== 'format-error') return asRaw;
  const asSyncFlush = attempt(inflateSync, { finishFlush: zlibConstants.Z_SYNC_FLUSH });
  if (asSyncFlush !== 'format-error') {
    if (asSyncFlush.ok && asSyncFlush.value.length === 0) return err('malformed-document');
    return asSyncFlush;
  }
  return err('malformed-document');
};

export const extractStreams = (bytes: Uint8Array): readonly PdfStream[] => {
  const text = latin1(bytes);
  const streams: PdfStream[] = [];
  let i = 0;
  while (streams.length < MAX_STREAMS && (i = text.indexOf('stream', i)) !== -1) {
    if (text.slice(i - 3, i) === 'end') {
      i += 6;
      continue;
    }
    const win = text.slice(Math.max(0, i - DICT_WINDOW), i);
    const dictEndRel = win.lastIndexOf('>>');
    const dictStartRel = dictEndRel >= 0 ? win.lastIndexOf('<<', dictEndRel) : -1;
    const dict = dictStartRel >= 0 ? win.slice(dictStartRel, dictEndRel + 2) : '';
    let dataStart = i + 6;
    if (text[dataStart] === '\r') dataStart += 1;
    if (text[dataStart] === '\n') dataStart += 1;
    const lenMatch = /\/Length\s+(\d+)/.exec(dict);
    const len = lenMatch?.[1] !== undefined ? Number(lenMatch[1]) : -1;
    const endsAtLen =
      len >= 0 && /^\s*endstream/.test(text.slice(dataStart + len, dataStart + len + 16));
    if (endsAtLen) {
      streams.push({ dict, data: bytes.subarray(dataStart, dataStart + len) });
      i = dataStart + len;
    } else {
      const end = text.indexOf('endstream', dataStart);
      const stop = end >= 0 ? end : text.length;
      streams.push({ dict, data: bytes.subarray(dataStart, stop) });
      i = stop + 9;
    }
  }
  return streams;
};

export const isFlate = (s: PdfStream): boolean => s.dict.includes('/FlateDecode');
