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

/** Payload de edição (PUT total): campos cadastrais + payment target. `id`/estado preservados pela operação. */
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

/**
 * Input de reidratação (a partir de dados persistidos). VOs já reconstruídos
 * pela borda (mapper): `id` e `cnpj` chegam tipados. `rehydrate` só valida a
 * coerência do estado (`status` × `deactivatedAt`) e monta o agregado.
 */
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
