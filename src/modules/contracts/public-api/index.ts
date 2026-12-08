export {
  CONTRACTS_SCHEMA_VERSION,
  isContractsModuleEvent,
  decodeContractsModuleEventV1,
  decoderInvalidShape,
  decoderSchemaVersionMismatch,
  decoderInvalidPayload,
} from './events.ts';

export type {
  ContractsModuleEvent,
  DecoderError,
  DecoderInvalidShape,
  DecoderSchemaVersionMismatch,
  DecoderInvalidPayload,
  OutboxRow,
} from './events.ts';

export { CONTRACT_PERMISSION } from './permissions.ts';
export type { ContractPermission } from './permissions.ts';

export type {
  S3StorageConfig,
  AwsS3ConfigInput,
  AwsS3EnvError,
} from '../adapters/storage/s3-config-aws.ts';
export {
  awsS3Config,
  parseAwsS3Env,
  describeAwsS3EnvError,
} from '../adapters/storage/s3-config-aws.ts';

export { createS3DocumentStorage } from '../adapters/storage/document-storage.s3.ts';

export type {
  MagaluRegion,
  MagaluCloudConfigInput,
  MagaluCloudEnvError,
} from '../adapters/storage/magalu-cloud-config.ts';
export { magaluCloudConfig, parseMagaluCloudEnv } from '../adapters/storage/magalu-cloud-config.ts';

export type {
  ContractDocument,
  ContractDocumentStatus,
  DocumentCategory,
  CreateContractDocumentInput,
} from '../domain/document/types.ts';

export type { DocumentEvent } from '../domain/document/events.ts';

export type { ContractDocumentError } from '../domain/document/errors.ts';

export type { DocumentRepository, DocumentRepositoryError } from '../domain/document/repository.ts';

export * as Document from '../domain/document/document.ts';

export { InMemoryDocumentRepository } from '../adapters/persistence/repos/document-repository.in-memory.ts';
export type { InMemoryDocumentRepositoryHandle } from '../adapters/persistence/repos/document-repository.in-memory.ts';

export { DocumentRepositoryDrizzle } from '../adapters/persistence/repos/document-repository.drizzle.ts';

export { uploadDocument } from '../application/use-cases/upload-document.ts';
export type {
  UploadDocumentCommand,
  UploadDocumentOutput,
  UploadDocumentError,
  UploadDocumentDeps,
} from '../application/use-cases/upload-document.ts';

export { deleteDocument } from '../application/use-cases/delete-document.ts';
export type {
  DeleteDocumentCommand,
  DeleteDocumentOutput,
  DeleteDocumentError,
  DeleteDocumentDeps,
} from '../application/use-cases/delete-document.ts';

export { supersedeDocument } from '../application/use-cases/supersede-document.ts';
export type {
  SupersedeDocumentCommand,
  SupersedeDocumentOutput,
  SupersedeDocumentError,
  SupersedeDocumentDeps,
} from '../application/use-cases/supersede-document.ts';

export { buildContractsReadPort, createInMemoryContractCategorizationReadStore } from './read.ts';
export type {
  ContractsReadPort,
  BuildContractsReadPortOptions,
  BuildContractsReadPortError,
  ContractCategorizationReadPort,
  ContractCategorizationReadError,
  ContractCategorizationView,
} from './read.ts';

export { buildContractsContractCountReadPort, makeInMemoryContractCountRead } from './read.ts';
export type {
  ContractsContractCountReadPort,
  BuildContractsContractCountReadPortOptions,
  BuildContractsContractCountReadPortError,
  ContractCountReadPort,
  ContractCountReadError,
  ContractCountByContractor,
} from './read.ts';

export { buildContractsContractNumberReadPort, makeInMemoryContractNumberRead } from './read.ts';
export type {
  ContractsContractNumberReadPort,
  BuildContractsContractNumberReadPortOptions,
  BuildContractsContractNumberReadPortError,
  ContractNumberReadPort,
  ContractNumberReadError,
} from './read.ts';
