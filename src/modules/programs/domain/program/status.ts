export type ProgramStatus = 'ATIVO' | 'INATIVO';

export const isActive = (status: ProgramStatus): boolean => status === 'ATIVO';
export const isInactive = (status: ProgramStatus): boolean => status === 'INATIVO';
