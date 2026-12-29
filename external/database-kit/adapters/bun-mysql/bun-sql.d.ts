declare module 'bun' {
  export type SqlQuery = PromiseLike<unknown> & Readonly<{ simple: () => PromiseLike<unknown> }>;

  export type SqlOptions = Readonly<{
    max: number;
    idleTimeout: number;
    foundRows: boolean;
    tls?: 'verify-full';
    allowPublicKeyRetrieval?: boolean;
  }>;

  export type ReservedSql = Readonly<{
    unsafe: (text: string, params?: readonly unknown[]) => SqlQuery;
    release: () => void;
    close: () => Promise<void>;
  }>;

  export type SqlPool = Readonly<{
    unsafe: (text: string, params?: readonly unknown[]) => SqlQuery;
    reserve: () => Promise<ReservedSql>;
    close: () => Promise<void>;
  }>;

  export const SQL: new (url: string, options: SqlOptions) => SqlPool;
}
