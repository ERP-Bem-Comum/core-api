import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as RemittanceId from '../../domain/remittance/remittance-id.ts';
import type { RemittanceRepository } from '../ports/remittance-repository.ts';
import type { VanObjectKey, VanStoragePort } from '../ports/van-storage.ts';

/**
 * Baixa o arquivo que FOI ao banco — o objeto do bucket, nunca uma regeração.
 *
 * A distinção não é purismo. Regerar produziria outro NSA (o contador não volta) e outro carimbo de
 * tempo, então o arquivo "equivalente" teria bytes diferentes dos que o banco recebeu. Para conferir
 * uma divergência com o banco, um arquivo parecido não serve para nada: ou é o mesmo, ou não é
 * evidência.
 *
 * ⚠️ Rota de HOMOLOGAÇÃO. Quem decide isso é a borda, que não registra a rota em produção — ver o
 * comentário do registro em `adapters/http/plugin.ts`. Este use case não conhece ambiente, e é
 * deliberado: gate de ambiente é decisão de exposição, não de negócio, e enterrá-lo aqui o
 * espalharia por uma camada que não tem como testá-lo.
 */
export type DownloadRemittanceFileDeps = Readonly<{
  remittances: RemittanceRepository;
  storage: VanStoragePort;
  /** O MESMO que gerou o `contentHash` na emissão — senão a conferência compara duas réguas. */
  hashContent: (content: string) => string;
}>;

export type DownloadRemittanceFileOutput = Readonly<{
  fileName: string;
  /** Onde o objeto estava. `falhas/` é diagnóstico: o envio não completou. */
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

    const hash = deps.hashContent(new TextDecoder('utf-8').decode(object.value.bytes));
    if (hash !== found.value.contentHash) return err('remittance-file-corrupted');

    return ok({ fileName: found.value.fileName, key: object.value.key, bytes: object.value.bytes });
  };
