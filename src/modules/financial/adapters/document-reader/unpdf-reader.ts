import { extractText } from 'unpdf';
import { err } from '../../../../shared/primitives/result.ts';
import { structureText } from './native-pdf.ts';
import { MAX_BYTES } from './pdf-lowlevel.ts';
import type {
  DocumentReaderPort,
  DocumentReaderInput,
} from '../../application/ports/document-reader.ts';

const UNPDF_TIMEOUT_MS = 5000;

export const createUnpdfDocumentReader = (): DocumentReaderPort => ({
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  read: async (input: DocumentReaderInput) => {
    if (input.bytes.length === 0) return err('empty-input');
    if (input.bytes.length > MAX_BYTES) return err('source-too-large');
    try {
      const { text } = await Promise.race([
        extractText(input.bytes, { mergePages: true }),
        new Promise<never>((_, reject) => {
          setTimeout(() => {
            reject(new Error('unpdf-timeout'));
          }, UNPDF_TIMEOUT_MS).unref();
        }),
      ]);
      if (text.trim() === '') return err('scanned-unsupported');
      return structureText(text, 'unpdf');
    } catch {
      return err('malformed-document');
    }
  },
});
