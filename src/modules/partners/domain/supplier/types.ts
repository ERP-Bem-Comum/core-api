import type { SupplierId } from './supplier-id.ts';
import type { ServiceCategory } from './service-category.ts';
import type { ServiceRating } from './service-rating.ts';
import type { CnpjDocument, CpfDocument, SupplierDocument } from './supplier-document.ts';
import type {
  BankAccount,
  PixKey,
  BankAccountInput,
  PixKeyInput,
} from '../shared/payment-target.ts';

/** Pessoa física — identificada por CPF; sem razão social e sem nome fantasia. */
export type IndividualIdentity = Readonly<{ personType: 'individual'; document: CpfDocument }>;

/** Pessoa jurídica — identificada por CNPJ; razão social e nome fantasia obrigatórios. */
export type CompanyIdentity = Readonly<{
  personType: 'company';
  document: CnpjDocument;
  corporateName: string;
  fantasyName: string;
}>;

export type SupplierIdentity = IndividualIdentity | CompanyIdentity;

type SupplierCore = Readonly<{
  id: SupplierId;
  name: string;
  email: string;
  identity: SupplierIdentity;
  serviceCategory: ServiceCategory;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  serviceRating: ServiceRating | null;
  ratingComment: string | null;
}>;

export type ActiveSupplier = SupplierCore & Readonly<{ status: 'Active' }>;

export type InactiveSupplier = SupplierCore & Readonly<{ status: 'Inactive'; deactivatedAt: Date }>;

export type Supplier = ActiveSupplier | InactiveSupplier;

export type RegisterSupplierInput = Readonly<{
  id: SupplierId;
  name: string;
  email: string;
  document: string;
  corporateName: string | null;
  fantasyName: string | null;
  serviceCategory: string;
  bankAccount: BankAccountInput | null;
  pixKey: PixKeyInput | null;
  serviceRating?: string | null;
  ratingComment?: string | null;
  registeredAt: Date;
}>;

/** Payload de edição (PUT total): campos cadastrais + payment target. `id`/estado preservados. */
export type EditSupplierInput = Readonly<{
  name: string;
  email: string;
  document: string;
  corporateName: string | null;
  fantasyName: string | null;
  serviceCategory: string;
  bankAccount: BankAccountInput | null;
  pixKey: PixKeyInput | null;
  serviceRating?: string | null;
  ratingComment?: string | null;
}>;

export type RehydrateSupplierInput = Readonly<{
  id: SupplierId;
  name: string;
  email: string;
  document: SupplierDocument;
  corporateName: string | null;
  fantasyName: string | null;
  serviceCategory: ServiceCategory;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  serviceRating: ServiceRating | null;
  ratingComment: string | null;
  status: 'Active' | 'Inactive';
  deactivatedAt: Date | null;
}>;
