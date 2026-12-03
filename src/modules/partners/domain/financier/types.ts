import type { Cnpj } from '#src/shared/kernel/cnpj.ts';
import type { FinancierId } from './financier-id.ts';
import type {
  BankAccount,
  PixKey,
  BankAccountInput,
  PixKeyInput,
} from '../shared/payment-target.ts';

type FinancierCore = Readonly<{
  id: FinancierId;
  name: string;
  corporateName: string;
  legalRepresentative: string;
  cnpj: Cnpj;
  telephone: string;
  address: string;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
}>;

export type ActiveFinancier = FinancierCore & Readonly<{ status: 'Active' }>;

export type InactiveFinancier = FinancierCore &
  Readonly<{ status: 'Inactive'; deactivatedAt: Date }>;

export type Financier = ActiveFinancier | InactiveFinancier;

/** Payload de edição (PUT total): campos cadastrais + payment target. */
export type EditFinancierInput = Readonly<{
  name: string;
  corporateName: string;
  legalRepresentative: string;
  cnpj: string;
  telephone: string;
  address: string;
  bankAccount?: BankAccountInput | null;
  pixKey?: PixKeyInput | null;
}>;

export type RegisterFinancierInput = Readonly<{
  id: FinancierId;
  name: string;
  corporateName: string;
  legalRepresentative: string;
  cnpj: string;
  telephone: string;
  address: string;
  bankAccount?: BankAccountInput | null;
  pixKey?: PixKeyInput | null;
  registeredAt: Date;
}>;

/** Input de reidratação (a partir de dados persistidos). */
export type RehydrateFinancierInput = Readonly<{
  id: FinancierId;
  name: string;
  corporateName: string;
  legalRepresentative: string;
  cnpj: Cnpj;
  telephone: string;
  address: string;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  status: 'Active' | 'Inactive';
  deactivatedAt: Date | null;
}>;
