import type { DocumentReaderPort } from '../../application/ports/document-reader.ts';
import { createCascadeReader } from './cascade.ts';
import { createXmlDocumentReader } from './xml.ts';
import { createFastXmlDocumentOpener } from './xml-document.fast-xml.ts';
import { createNativePdfDocumentReader } from './native-pdf.ts';
import { createUnpdfDocumentReader } from './unpdf-reader.ts';

export const createDocumentReader = (): DocumentReaderPort =>
  createCascadeReader({
    xml: createXmlDocumentReader({ xmlDocuments: createFastXmlDocumentOpener() }),
    native: createNativePdfDocumentReader(),
    fallback: createUnpdfDocumentReader(),
  });
