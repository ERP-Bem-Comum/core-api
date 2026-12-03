import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { DocumentReaderPort } from '../ports/document-reader.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';
import type { DocumentReaderResult, SupplierIdentity } from '../../domain/document-reader/types.ts';
import { READER_ERROR_CLASS, type ResolveSupplierByCnpj } from './ingest-document.ts';

export type ParseDocumentDeps = Readonly<{
  reader: DocumentReaderPort;
  resolveSupplierByCnpj?: ResolveSupplierByCnpj;
}>;

export type ParseDocumentCommand = Readonly<{
  bytes: Uint8Array;
  mimeType: string;
}>;

export type ParseDocumentOutput = Readonly<{
  resolvedVia: 'xml' | 'native-text' | 'unpdf' | null;
  supplierRef: string | null;
  supplier: SupplierIdentity | null;
  result: DocumentReaderResult | null;
}>;

export type ParseDocumentError = DocumentReaderError;

export const parseDocument =
  (deps: ParseDocumentDeps) =>
  async (
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- bytes: Uint8Array sem variant readonly no TS 6
    cmd: ParseDocumentCommand,
  ): Promise<Result<ParseDocumentOutput, ParseDocumentError>> => {
    const read = await deps.reader.read({ bytes: cmd.bytes, declaredMime: cmd.mimeType });
    if (!read.ok && READER_ERROR_CLASS[read.error] === 'resource') return err(read.error);
    const result = read.ok ? read.value : null;

    let supplierRef: string | null = null;
    const taxId = result?.supplier?.taxId;
    if (taxId !== undefined && deps.resolveSupplierByCnpj !== undefined) {
      const resolved = await deps.resolveSupplierByCnpj(taxId);
      if (resolved.ok && resolved.value !== null) supplierRef = resolved.value;
    }

    return ok({
      resolvedVia: result?.resolvedVia ?? null,
      supplierRef,
      supplier: result?.supplier ?? null,
      result,
    });
  };
