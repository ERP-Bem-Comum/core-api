import { createFastXmlDocumentOpener } from '#src/modules/financial/adapters/document-reader/xml-document.fast-xml.ts';
import { runXmlDocumentOpenerContract } from './xml-document.contract.ts';

runXmlDocumentOpenerContract('fast-xml-parser + fast-xml-validator', createFastXmlDocumentOpener);
