import type { Cnpj } from '#src/shared/kernel/cnpj.ts';
import type { Period } from '#src/shared/kernel/period.ts';
import type { ActId } from './act-id.ts';
import type { ActNumber } from './act-number.ts';
import type { OccupationArea } from '../collaborator/occupation-area.ts';
import type {
  BankAccount,
  PixKey,
  BankAccountInput,
  PixKeyInput,
} from '../shared/payment-target.ts';

type ActCore = Readonly<{
  id: ActId;
  actNumber: ActNumber;
  name: string;
  email: string;
  cnpj: Cnpj;
  corporateName: string;
  fantasyName: string;
  occupationArea: OccupationArea;
  legalRepresentative: string;
  validity: Period;
  hasFinancialTransfer: boolean;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
}>;

export type ActiveAct = ActCore & Readonly<{ status: 'Active' }>;

export type InactiveAct = ActCore & Readonly<{ status: 'Inactive'; deactivatedAt: Date }>;

export type Act = ActiveAct | InactiveAct;

export type RegisterActInput = Readonly<{
  id: ActId;
  actNumber: string;
  name: string;
  email: string;
  cnpj: string;
  corporateName: string;
  fantasyName: string;
  occupationArea: string;
  legalRepresentative: string;
  startDate: string;
  endDate: string;
  hasFinancialTransfer: boolean;
  bankAccount: BankAccountInput | null;
  pixKey: PixKeyInput | null;
  registeredAt: Date;
}>;

/** Payload de edição (PUT total): campos do acordo + payment target. `id`/estado preservados. */
export type EditActInput = Readonly<{
  actNumber: string;
  name: string;
  email: string;
  cnpj: string;
  corporateName: string;
  fantasyName: string;
  occupationArea: string;
  legalRepresentative: string;
  startDate: string;
  endDate: string;
  hasFinancialTransfer: boolean;
  bankAccount: BankAccountInput | null;
  pixKey: PixKeyInput | null;
}>;

export type RehydrateActInput = ActCore &
  Readonly<{
    status: 'Active' | 'Inactive';
    deactivatedAt: Date | null;
  }>;
