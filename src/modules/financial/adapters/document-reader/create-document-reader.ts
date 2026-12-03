import type { DocumentReaderPort } from '../../application/ports/document-reader.ts';
import { createCascadeReader } from './cascade.ts';
import { createXmlDocumentReader } from './xml.ts';
import { createNativePdfDocumentReader } from './native-pdf.ts';
import { createUnpdfDocumentReader } from './unpdf-reader.ts';

export const createDocumentReader = (): DocumentReaderPort =>
  createCascadeReader({
    xml: createXmlDocumentReader(),
    native: createNativePdfDocumentReader(),
    fallback: createUnpdfDocumentReader(),
  });
