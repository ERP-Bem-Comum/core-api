import {
  MYSQL_ERRNO_DUP_ENTRY,
  readDriverError,
} from '../../../../../shared/persistence/driver-error.ts';

export const matchedRowsOf = (result: unknown): number =>
  (result as [{ affectedRows: number }])[0].affectedRows;

export const isCollisionOn = (cause: unknown, indexName: string): boolean => {
  const info = readDriverError(cause);
  return info?.errno === MYSQL_ERRNO_DUP_ENTRY && (info.sqlMessage?.includes(indexName) ?? false);
};
