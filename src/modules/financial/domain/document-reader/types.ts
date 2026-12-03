import type { Money } from '../../../../shared/kernel/money.ts';
import type { DocumentType } from '../document/types.ts';
import type { Competencia } from '../document/competencia.ts';
import type { Retention } from '../shared/retention.ts';

export type SupplierIdentity = Readonly<{
  legalName: string;
  taxId: string;
}>;

export type DocumentReaderResult = Readonly<{
  resolvedVia: 'xml' | 'native-text' | 'unpdf';
  type?: DocumentType;
  documentNumber?: string;
  competence?: Competencia;
  issueDate?: Date;
  supplier?: SupplierIdentity;
  grossValue?: Money;
  retentions?: readonly Retention[];
  description?: string;
}>;
