import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { ContentHasher } from '../../../../shared/ports/content-hasher.ts';
import { decodeUtf8 } from '../../../../shared/utils/bytes.ts';
import * as RemittanceId from '../../domain/remittance/remittance-id.ts';
import type { RemittanceRepository } from '../ports/remittance-repository.ts';
import type { VanObjectKey, VanStoragePort } from '../ports/van-storage.ts';

/** Baixa o arquivo que FOI ao banco — o objeto do bucket, nunca uma regeração. */
export type DownloadRemittanceFileDeps = Readonly<{
  remittances: RemittanceRepository;
  storage: VanStoragePort;
  /** O MESMO que gerou o `contentHash` na emissão — senão a conferência compara duas réguas. */
  contentHasher: Pick<ContentHasher, 'sha256HexOfText'>;
}>;

export type DownloadRemittanceFileOutput = Readonly<{
  fileName: string;
  /** Onde o objeto estava. */
  key: VanObjectKey;
  bytes: Uint8Array;
}>;

export type DownloadRemittanceFileError =
  | 'remittance-id-invalid'
  | 'remittance-not-found'
  | 'remittance-file-not-found'
  | 'remittance-file-prefix-drift'
  | 'remittance-file-corrupted'
  | 'remittance-repository-unavailable'
  | 'van-storage-unavailable';

export const downloadRemittanceFile =
  (deps: DownloadRemittanceFileDeps) =>
  async (
    id: string,
  ): Promise<Result<DownloadRemittanceFileOutput, DownloadRemittanceFileError>> => {
    const rehydrated = RemittanceId.rehydrate(id);
    if (!rehydrated.ok) return err('remittance-id-invalid');

    const found = await deps.remittances.findById(rehydrated.value);
    if (!found.ok) return err('remittance-repository-unavailable');
    if (found.value === null) return err('remittance-not-found');

    const object = await deps.storage.findRemittance(found.value.fileName);
    if (!object.ok) {
      switch (object.error) {
        case 'van-storage-object-not-found':
          return err('remittance-file-not-found');
        case 'van-storage-prefix-drift':
          return err('remittance-file-prefix-drift');
        case 'van-storage-invalid-file-name':
        case 'van-storage-unavailable':
          return err('van-storage-unavailable');
      }
    }

    const hash = deps.contentHasher.sha256HexOfText(decodeUtf8(object.value.bytes));
    if (hash !== found.value.contentHash) return err('remittance-file-corrupted');

    return ok({ fileName: found.value.fileName, key: object.value.key, bytes: object.value.bytes });
  };
