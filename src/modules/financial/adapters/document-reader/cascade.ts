import { err } from '../../../../shared/primitives/result.ts';
import type {
  DocumentReaderPort,
  DocumentReaderInput,
} from '../../application/ports/document-reader.ts';
import type { DocumentReaderResult } from '../../domain/document-reader/types.ts';

export type CascadeReaders = Readonly<{
  xml: DocumentReaderPort;
  native: DocumentReaderPort;
  fallback: DocumentReaderPort;
}>;

const isResourceError = (e: string): boolean =>
  e === 'source-too-large' || e === 'decompression-limit-exceeded';

const hasFields = (r: DocumentReaderResult): boolean =>
  r.documentNumber !== undefined || r.grossValue !== undefined;

export const createCascadeReader = (readers: CascadeReaders): DocumentReaderPort => ({
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  read: async (input: DocumentReaderInput) => {
    const viaXml = await readers.xml.read(input);
    if (viaXml.ok) return viaXml;
    if (isResourceError(viaXml.error)) return viaXml;

    const viaNative = await readers.native.read(input);
    if (viaNative.ok && hasFields(viaNative.value)) return viaNative;
    if (!viaNative.ok && isResourceError(viaNative.error)) return viaNative;

    const viaFallback = await readers.fallback.read(input);
    if (viaFallback.ok) return viaFallback;
    if (isResourceError(viaFallback.error)) return viaFallback;
    if (viaNative.ok) return viaNative;
    return err('scanned-unsupported');
  },
});
