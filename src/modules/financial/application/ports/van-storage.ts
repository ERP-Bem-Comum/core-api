import type { Result } from '../../../../shared/primitives/result.ts';

export type VanStorageError =
  | 'van-storage-unavailable'
  | 'van-storage-object-not-found'
  | 'van-storage-invalid-file-name'
  | 'van-storage-prefix-drift';

export type VanObjectKey = string;

/** O objeto encontrado, com a chave em que ele ESTAVA — a chave é evidência, não parâmetro. */
export type VanRemittanceObject = Readonly<{
  key: VanObjectKey;
  bytes: Uint8Array;
}>;

export type VanStoragePort = Readonly<{
  putRemittance: (
    fileName: string,
    content: string,
  ) => Promise<Result<VanObjectKey, VanStorageError>>;
  putSandbox: (fileName: string, content: string) => Promise<Result<VanObjectKey, VanStorageError>>;
  listReturns: () => Promise<Result<readonly VanObjectKey[], VanStorageError>>;
  listStatus: () => Promise<Result<readonly VanObjectKey[], VanStorageError>>;
  getText: (key: VanObjectKey) => Promise<Result<string, VanStorageError>>;

  /** O conteúdo CRU, sem decodificar. */
  getBytes: (key: VanObjectKey) => Promise<Result<Uint8Array, VanStorageError>>;

  /**
   * O arquivo de remessa que está no bucket, procurado por NOME — onde quer que o agente o tenha
   * deixado.
   */
  findRemittance: (fileName: string) => Promise<Result<VanRemittanceObject, VanStorageError>>;
}>;
